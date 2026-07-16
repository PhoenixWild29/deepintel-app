// One-shot admin script that creates the Supabase Auth users for
// the DeepIntel demo personas, links them to the matching profiles
// rows via profiles.auth_user_id, and idempotently re-applies app_metadata
// on subsequent runs.
//
// Usage from the deepintel-app directory:
//   node scripts/seed-auth-users.mjs
//
// Required env (from .env.local):
//   NEXT_PUBLIC_SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//
// Idempotent: re-runs find existing users by email and patch their
// app_metadata + the profiles.auth_user_id link. Skips creation when
// the email already exists.
//
// Security note: app_metadata.persona_id is the authorization claim
// for B4b. user_metadata is intentionally NOT used because it is
// user-editable; setting persona_id there would create a privilege-
// escalation footgun.

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Load .env.local because Node doesn't read it automatically. Tiny
// hand-parser; avoids pulling in dotenv as a dep.
function loadEnvLocal() {
  try {
    const text = readFileSync(resolve(".env.local"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!m) continue;
      const [, k, vRaw] = m;
      if (process.env[k]) continue;
      const v = vRaw.replace(/^['"]|['"]$/g, "");
      process.env[k] = v;
    }
  } catch (e) {
    console.warn(`[seed-auth-users] could not read .env.local: ${e.message}`);
  }
}
loadEnvLocal();

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in env. Aborting.");
  process.exit(1);
}

const PERSONAS = [
  { id: "steve", email: "steve@deepintel-demo.com", password: "steve2026" },
  { id: "dave",  email: "dave@deepintel-demo.com",  password: "dave2026"  },
  { id: "sarah", email: "sarah@deepintel-demo.com", password: "sarah2026" },
  { id: "jason", email: "jason@deepintel-demo.com", password: "jason2026" },
  { id: "ryan", email: "ryan@deepintel-demo.com", password: "ryan2026" },
  { id: "michael", email: "michael@deepintel-demo.com", password: "michael2026" },
];

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function findUserByEmail(email) {
  // Page through admin.listUsers; with 4 users this is one page, but
  // do it properly so it's safe if persona count grows.
  let page = 1;
  const perPage = 200;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`listUsers error (page ${page}): ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (data.users.length < perPage) return null;
    page++;
  }
}

async function ensureAuthUser({ id, email, password }) {
  const existing = await findUserByEmail(email);
  if (existing) {
    // Patch app_metadata so the persona_id claim is correct even if a
    // prior run created the user without it.
    const wantedPersona = id;
    const currentPersona = existing.app_metadata?.persona_id;
    if (currentPersona !== wantedPersona) {
      const { error } = await supabase.auth.admin.updateUserById(existing.id, {
        app_metadata: { ...(existing.app_metadata || {}), persona_id: wantedPersona },
      });
      if (error) throw new Error(`updateUserById ${id}: ${error.message}`);
      console.log(`  patched app_metadata.persona_id for ${id}`);
    } else {
      console.log(`  ${id} already linked, app_metadata correct`);
    }
    return existing.id;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { persona_id: id },
    user_metadata: { display_name: id },
  });
  if (error) throw new Error(`createUser ${id}: ${error.message}`);
  console.log(`  created ${id} (auth user ${data.user.id})`);
  return data.user.id;
}

async function linkProfile(personaId, authUserId) {
  const { error } = await supabase
    .from("profiles")
    .update({ auth_user_id: authUserId })
    .eq("user_id", personaId);
  if (error) throw new Error(`profiles update for ${personaId}: ${error.message}`);
  console.log(`  linked profiles.user_id="${personaId}" -> auth_user_id=${authUserId}`);
}

async function main() {
  console.log(`Seeding ${PERSONAS.length} Supabase Auth users against ${SUPABASE_URL}`);
  for (const p of PERSONAS) {
    console.log(`\n[${p.id}]`);
    const authUserId = await ensureAuthUser(p);
    await linkProfile(p.id, authUserId);
  }
  console.log("\nDone. Verify with:");
  console.log(`  - Supabase dashboard -> Authentication -> Users (${PERSONAS.length} confirmed)`);
  console.log(`  - select user_id, auth_user_id from profiles  (all ${PERSONAS.length} populated)`);
}

main().catch((e) => {
  console.error("\nSeed script failed:", e.message);
  process.exit(1);
});
