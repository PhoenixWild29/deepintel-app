import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KEYS = new Set([
  "category_id", "territory", "pct_correct", "sample_size",
  "method", "reading_date", "notes",
]);
const METHODS = new Set(["survey", "inferred"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type ReadingInput = {
  category_id: string; territory: string; pct_correct: number;
  sample_size: number | null; method: "survey" | "inferred";
  reading_date: string; notes: string;
};

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value.trim();
}

function parseReading(body: Record<string, unknown>): ReadingInput {
  const unsupported = Object.keys(body).find((key) => !KEYS.has(key));
  if (unsupported) throw new Error(`${unsupported} is not a supported field`);
  if (typeof body.pct_correct !== "number" || !Number.isFinite(body.pct_correct)
      || body.pct_correct < 0 || body.pct_correct > 100) {
    throw new Error("pct_correct must be a number from 0 to 100");
  }
  if (body.sample_size !== undefined && body.sample_size !== null
      && (!Number.isInteger(body.sample_size) || (body.sample_size as number) <= 0)) {
    throw new Error("sample_size must be null or a positive integer");
  }
  const method = body.method ?? "survey";
  if (typeof method !== "string" || !METHODS.has(method)) {
    throw new Error("method must be survey or inferred");
  }
  const readingDate = requiredText(body.reading_date, "reading_date");
  if (!DATE_RE.test(readingDate)
      || new Date(`${readingDate}T00:00:00Z`).toISOString().slice(0, 10) !== readingDate) {
    throw new Error("reading_date must be a valid YYYY-MM-DD date");
  }
  if (body.notes !== undefined && typeof body.notes !== "string") {
    throw new Error("notes must be a string");
  }
  return {
    category_id: requiredText(body.category_id, "category_id"),
    territory: body.territory === undefined ? "US" : requiredText(body.territory, "territory"),
    pct_correct: body.pct_correct,
    sample_size: body.sample_size == null ? null : body.sample_size as number,
    method: method as ReadingInput["method"],
    reading_date: readingDate,
    notes: (body.notes as string | undefined) ?? "",
  };
}

export async function GET(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const category = req.nextUrl.searchParams.get("category")?.trim();
    let query = getServiceClient().from("mindshare_readings").select("*")
      .order("reading_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100);
    if (category) query = query.eq("category_id", category);
    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ readings: data ?? [] });
  } catch (error: unknown) {
    console.warn("[admin/ambush/mindshare-readings] GET:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to list mindshare readings" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  let input: ReadingInput;
  try {
    input = parseReading((await req.json().catch(() => ({}))) as Record<string, unknown>);
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
  try {
    const db = getServiceClient();
    const { data, error } = await db.from("mindshare_readings")
      .insert({ ...input, created_by: persona }).select("*").single();
    if (error?.code === "23503") {
      return NextResponse.json({ error: "category_id must reference an existing ambush category" }, { status: 400 });
    }
    if (error) throw error;
    try {
      const audit = await db.from("audit_log").insert({
        agent_id: "mindshare_reading_entry",
        tool: "create_mindshare_reading",
        args: {
          category_id: input.category_id,
          pct_correct: input.pct_correct,
          reading_date: input.reading_date,
        },
        security_flags: [],
      });
      if (audit.error) console.warn("[admin/ambush/mindshare-readings] audit:", audit.error.message);
    } catch (auditError: unknown) {
      console.warn("[admin/ambush/mindshare-readings] audit:", auditError instanceof Error ? auditError.message : String(auditError));
    }
    return NextResponse.json({ reading: data }, { status: 201 });
  } catch (error: unknown) {
    console.warn("[admin/ambush/mindshare-readings] POST:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to create mindshare reading" }, { status: 500 });
  }
}
