import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const QUICK_ACTIONS = ["ask", "get-account-portfolio", "get-people", "get-renewals", "get-comms-history", "get-ambush-signals"] as const;
export type QuickActionName = typeof QUICK_ACTIONS[number];
type Citation = { source_name: string; source_date: string; source_url: string | null };
type ActionResult = { data: unknown; citations: Citation[]; record_count: number };
type Cited = Citation & Record<string, unknown>;
const AMBUSH_SIGNAL_LIMIT = 100;
type RenewalTaskRow = {
  id: string;
  due_date: string;
  status: string;
  escalation_state: string | null;
  deals: {
    id: string;
    deal_name: string;
    accounts: { canonical_name: string } | { canonical_name: string }[] | null;
  } | Array<{
    id: string;
    deal_name: string;
    accounts: { canonical_name: string } | { canonical_name: string }[] | null;
  }> | null;
};

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function isQuickActionAuthorized(req: { headers: Headers }): boolean {
  const token = process.env.QUICK_ACTION_SERVICE_TOKEN;
  if (!token || token.length < 32 || token === process.env.CRON_SECRET) return false;
  return safeEqual(req.headers.get("authorization") ?? "", `Bearer ${token}`);
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function citationsFrom(records: Cited[]): Citation[] {
  return [...new Map(records.map((row) => [
    `${row.source_name}|${row.source_date}|${row.source_url ?? ""}`,
    { source_name: row.source_name, source_date: row.source_date, source_url: row.source_url },
  ])).values()];
}

export const actionApiTestHooks = { citationsFrom, ambushSignals };

class ActionInputError extends Error {}
class ActionNotFoundError extends Error {}

async function resolveAccount(url: URL) {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const id = url.searchParams.get("account_id")?.trim();
  const name = url.searchParams.get("account_name")?.trim();
  if (!id && !name) throw new ActionInputError("account_id or account_name is required");
  let query = supa.from("accounts").select("id, canonical_name, domain, industry, region, is_anchor");
  query = id ? query.eq("id", id) : query.eq("canonical_name", name!);
  const result = await query.maybeSingle();
  if (result.error) throw new Error(result.error.message);
  if (!result.data) throw new ActionNotFoundError("account not found");
  return { supa, account: result.data };
}

async function ask(url: URL): Promise<ActionResult> {
  const q = (url.searchParams.get("q") ?? "").trim();
  if (!q || q.length > 200) throw new ActionInputError("q is required and must be at most 200 characters");
  const pattern = `%${q.replace(/[%_(),]/g, " ")}%`;
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const [items, knowledge] = await Promise.all([
    supa.from("items")
      .select("id, headline, ai_summary, severity, source_name, source, url, published_at, fetched_at")
      .ilike("headline", pattern).order("published_at", { ascending: false }).limit(10),
    supa.from("knowledge_items")
      .select("id, title, body_markdown, source_kind, source_url, ingested_at, verification_status")
      .ilike("title", pattern).in("verification_status", ["reviewed", "canonical"])
      .is("superseded_by", null).order("ingested_at", { ascending: false }).limit(10),
  ]);
  if (items.error) throw new Error(items.error.message);
  if (knowledge.error) throw new Error(knowledge.error.message);
  const itemRows: Cited[] = (items.data ?? []).map((row) => ({
    id: row.id, kind: "item", title: row.headline, summary: row.ai_summary, severity: row.severity,
    source_name: row.source_name || row.source || "DeepIntel item store",
    source_date: (row.published_at || row.fetched_at).slice(0, 10), source_url: row.url,
  }));
  const kbRows: Cited[] = (knowledge.data ?? []).map((row) => ({
    id: row.id, kind: "knowledge_item", title: row.title, summary: row.body_markdown.slice(0, 500),
    verification_status: row.verification_status, source_name: `DeepIntel Knowledge Base (${row.source_kind})`,
    source_date: row.ingested_at.slice(0, 10), source_url: row.source_url,
  }));
  const records = [...itemRows, ...kbRows].slice(0, 15);
  return { data: { query: q, results: records }, citations: citationsFrom(records), record_count: records.length };
}

async function accountPortfolio(url: URL): Promise<ActionResult> {
  const { supa, account } = await resolveAccount(url);
  const brands = await supa.from("brands").select("id, canonical_name, vertical, public_website")
    .eq("account_id", account.id).eq("is_deleted", false);
  if (brands.error) throw new Error(brands.error.message);
  const brandIds = (brands.data ?? []).map((row) => row.id);
  const empty = { data: [], error: null };
  const [sponsorships, activations] = brandIds.length ? await Promise.all([
    supa.from("sponsorships")
      .select("id, brand_id, designation, designation_text, status, start_date, end_date, renewal_target_date, updated_at, properties(canonical_name)")
      .in("brand_id", brandIds).eq("is_deleted", false).order("updated_at", { ascending: false }),
    supa.from("activation_signals")
      .select("id, brand_id, asset_kind, headline, summary, status, source_url, source_label, source_accessed_at, observed_at, updated_at")
      .in("brand_id", brandIds).eq("is_deleted", false).order("updated_at", { ascending: false }),
  ]) : [empty, empty];
  if (sponsorships.error) throw new Error(sponsorships.error.message);
  if (activations.error) throw new Error(activations.error.message);
  const sponsorshipRows: Cited[] = (sponsorships.data ?? []).map((row) => ({
    id: row.id, property: one(row.properties)?.canonical_name ?? "Unknown property",
    designation: row.designation_text || row.designation, status: row.status,
    start_date: row.start_date, end_date: row.end_date, renewal_target_date: row.renewal_target_date,
    source_name: "DeepIntel entity graph", source_date: row.updated_at.slice(0, 10), source_url: null,
  }));
  const activationRows: Cited[] = (activations.data ?? []).map((row) => ({
    id: row.id, asset_kind: row.asset_kind, headline: row.headline, summary: row.summary, status: row.status,
    source_name: row.source_label, source_date: (row.observed_at || row.source_accessed_at || row.updated_at).slice(0, 10),
    source_url: row.source_url,
  }));
  const cited = [...sponsorshipRows, ...activationRows];
  return { data: { account, brands: brands.data ?? [], sponsorships: sponsorshipRows, activation_flags: activationRows }, citations: citationsFrom(cited), record_count: cited.length };
}

async function people(url: URL): Promise<ActionResult> {
  const { supa, account } = await resolveAccount(url);
  const result = await supa.from("account_people")
    .select("id, full_name, current_title, title, department, seniority, primary_source_url, primary_source_label, primary_source_accessed_at, last_verified_at")
    .eq("account_id", account.id).eq("profile_status", "canonical").eq("is_deleted", false)
    .order("full_name", { ascending: true });
  if (result.error) throw new Error(result.error.message);
  const records: Cited[] = (result.data ?? []).map((row) => ({
    id: row.id, name: row.full_name, title: row.current_title || row.title, department: row.department, seniority: row.seniority,
    source_name: row.primary_source_label || "DeepIntel People Admin",
    source_date: (row.last_verified_at || row.primary_source_accessed_at || new Date().toISOString()).slice(0, 10),
    source_url: row.primary_source_url,
  }));
  const { getWarmPathsForAccount } = await import("@/lib/warm-paths");
  const warm = await getWarmPathsForAccount(account.id, { includePending: false, limit: 10, supa });
  const warmRows: Cited[] = warm.paths.map((path) => ({
    id: path.id, status: path.status, relationship_strength: path.rank_strength, elements: path.elements,
    source_name: path.elements[0]?.source_label || "DeepIntel relationship graph",
    source_date: (path.rank_accessed_at || new Date().toISOString()).slice(0, 10),
    source_url: path.elements[0]?.source_url || null,
  }));
  const cited = [...records, ...warmRows];
  return { data: { account, people: records, warm_paths: warmRows }, citations: citationsFrom(cited), record_count: cited.length };
}

async function renewals(): Promise<ActionResult> {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const today = new Date().toISOString().slice(0, 10);
  const horizon = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
  const [deals, overdue, escalated] = await Promise.all([
    supa.from("deals").select("id, deal_name, end_date, renewal_target_date, amount, currency, accounts(canonical_name)")
      .eq("status", "active").gte("renewal_target_date", today).lte("renewal_target_date", horizon).order("renewal_target_date", { ascending: true }),
    supa.from("deal_tasks").select("id, due_date, status, escalation_state, deals(id, deal_name, accounts(canonical_name))")
      .eq("status", "overdue").order("due_date", { ascending: true }),
    supa.from("deal_tasks").select("id, due_date, status, escalation_state, deals(id, deal_name, accounts(canonical_name))")
      .eq("escalation_state", "aged").neq("status", "done").order("due_date", { ascending: true }),
  ]);
  for (const result of [deals, overdue, escalated]) if (result.error) throw new Error(result.error.message);
  const upcoming: Cited[] = (deals.data ?? []).map((row) => ({
    deal_id: row.id, deal_name: row.deal_name, account_name: one(row.accounts)?.canonical_name ?? "Unknown",
    end_date: row.end_date, renewal_target_date: row.renewal_target_date, amount: row.amount, currency: row.currency,
    source_name: "DeepIntel Deal Ops", source_date: row.renewal_target_date, source_url: null,
  }));
  const taskRow = (row: RenewalTaskRow): Cited => {
    const deal = one(row.deals);
    return {
      task_id: row.id, deal_id: deal?.id ?? null, deal_name: deal?.deal_name ?? "Unknown",
      account_name: one(deal?.accounts)?.canonical_name ?? "Unknown", due_date: row.due_date,
      status: row.status, escalation_state: row.escalation_state,
      source_name: "DeepIntel Deal Ops", source_date: row.due_date, source_url: null,
    };
  };
  const overdueRows = ((overdue.data ?? []) as RenewalTaskRow[]).map(taskRow);
  const escalatedRows = ((escalated.data ?? []) as RenewalTaskRow[]).map(taskRow);
  const cited = [...upcoming, ...overdueRows, ...escalatedRows];
  return { data: { upcoming, overdue: overdueRows, escalated: escalatedRows }, citations: citationsFrom(cited), record_count: cited.length };
}

async function commsHistory(url: URL): Promise<ActionResult> {
  const { supa, account } = await resolveAccount(url);
  const result = await supa.from("comms_history")
    .select("id, subject, angle_summary, outreach_markdown, persona_id, created_at, profiles(name)")
    .eq("account_id", account.id).order("created_at", { ascending: false }).limit(50);
  if (result.error) throw new Error(result.error.message);
  const records: Cited[] = (result.data ?? []).map((row) => ({
    id: row.id, subject: row.subject, angle_summary: row.angle_summary, outreach_markdown: row.outreach_markdown,
    persona_id: row.persona_id, persona_name: one(row.profiles)?.name ?? null,
    source_name: "DeepIntel Comms History", source_date: row.created_at.slice(0, 10), source_url: null,
  }));
  return { data: { account, touches: records }, citations: citationsFrom(records), record_count: records.length };
}

async function ambushSignals(): Promise<ActionResult> {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const [ambush, activations] = await Promise.all([
    supa.from("ambush_signals")
      .select("id, source_item_id, category_id, ambusher, official, grade, confidence, usage_type, headline, summary, review_state, reviewed_at, created_at")
      .neq("review_state", "dismissed")
      .order("created_at", { ascending: false })
      .limit(AMBUSH_SIGNAL_LIMIT),
    supa.from("activation_signals")
      .select("id, property_id, brand_id, sponsorship_id, is_ambush_candidate, asset_kind, headline, summary, confidence, status, reviewed_at, source_url, source_label, source_accessed_at, observed_at, created_at")
      .eq("is_deleted", false)
      .not("status", "in", "(rejected,archived)")
      .order("created_at", { ascending: false })
      .limit(AMBUSH_SIGNAL_LIMIT),
  ]);
  if (ambush.error) throw new Error(ambush.error.message);
  if (activations.error) throw new Error(activations.error.message);

  const ambushRows: Cited[] = (ambush.data ?? []).map((row) => ({
    id: row.id,
    signal_type: "ambush",
    seeded_demo_data: row.source_item_id === null,
    category_id: row.category_id,
    ambusher: row.ambusher,
    official: row.official,
    grade: row.grade,
    confidence: Number(row.confidence),
    usage_type: row.usage_type,
    headline: row.headline,
    summary: row.summary,
    review_status: row.review_state,
    reviewed_at: row.reviewed_at,
    source_name: "DeepIntel Ambush Radar",
    source_date: row.created_at.slice(0, 10),
    source_url: null,
  }));
  const activationRows: Cited[] = (activations.data ?? []).map((row) => ({
    id: row.id,
    signal_type: "activation",
    property_id: row.property_id,
    brand_id: row.brand_id,
    sponsorship_id: row.sponsorship_id,
    is_ambush_candidate: row.is_ambush_candidate,
    asset_kind: row.asset_kind,
    headline: row.headline,
    summary: row.summary,
    confidence: Number(row.confidence),
    review_status: row.status,
    reviewed_at: row.reviewed_at,
    source_name: row.source_label,
    source_date: (row.observed_at || row.source_accessed_at || row.created_at).slice(0, 10),
    source_url: row.source_url,
  }));
  const cited = [...ambushRows, ...activationRows];
  return {
    data: { ambush_signals: ambushRows, activation_signals: activationRows },
    citations: citationsFrom(cited),
    record_count: cited.length,
  };
}

async function runAction(action: QuickActionName, url: URL): Promise<ActionResult> {
  if (action === "ask") return ask(url);
  if (action === "get-account-portfolio") return accountPortfolio(url);
  if (action === "get-people") return people(url);
  if (action === "get-renewals") return renewals();
  if (action === "get-comms-history") return commsHistory(url);
  return ambushSignals();
}

async function writeAudit(args: { action: string; requestId: string; authorized: boolean; status: number; durationMs: number; queryHash: string; result?: unknown }): Promise<string | null> {
  try {
    const { getServiceClient } = await import("@/lib/supabase");
    const saved = await getServiceClient().from("audit_log").insert({
      agent_id: "quick_action_connector",
      tool: args.action,
      args: { request_id: args.requestId, authorized: args.authorized, http_status: args.status, duration_ms: args.durationMs, query_hash: args.queryHash },
      result_hash: args.result === undefined ? null : hash(JSON.stringify(args.result)),
      security_flags: args.authorized ? [] : ["auth_failed"],
    });
    return saved.error?.message ?? null;
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}

export async function handleQuickAction(req: NextRequest, actionRaw: string): Promise<NextResponse> {
  const started = Date.now();
  const requestId = randomUUID();
  const action = QUICK_ACTIONS.includes(actionRaw as QuickActionName) ? actionRaw as QuickActionName : null;
  const queryHash = hash(req.nextUrl.searchParams.toString());
  const authorized = isQuickActionAuthorized(req);
  if (!authorized) {
    await writeAudit({ action: actionRaw, requestId, authorized: false, status: 401, durationMs: Date.now() - started, queryHash });
    return NextResponse.json({ error: "Unauthorized", request_id: requestId }, { status: 401 });
  }
  if (!action) {
    const result = { error: "Unknown action", request_id: requestId };
    const auditError = await writeAudit({ action: actionRaw, requestId, authorized: true, status: 404, durationMs: Date.now() - started, queryHash, result });
    return auditError ? NextResponse.json({ error: "Audit unavailable", request_id: requestId }, { status: 503 }) : NextResponse.json(result, { status: 404 });
  }
  try {
    const result = await runAction(action, req.nextUrl);
    const payload = { action, request_id: requestId, generated_at: new Date().toISOString(), ...result };
    const auditError = await writeAudit({ action, requestId, authorized: true, status: 200, durationMs: Date.now() - started, queryHash, result: payload });
    if (auditError) return NextResponse.json({ error: "Audit unavailable", request_id: requestId }, { status: 503 });
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    const status = error instanceof ActionInputError ? 400 : error instanceof ActionNotFoundError ? 404 : 500;
    const result = { error: error instanceof Error ? error.message : String(error), request_id: requestId };
    const auditError = await writeAudit({ action, requestId, authorized: true, status, durationMs: Date.now() - started, queryHash, result });
    return auditError ? NextResponse.json({ error: "Audit unavailable", request_id: requestId }, { status: 503 }) : NextResponse.json(result, { status });
  }
}
