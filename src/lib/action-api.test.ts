import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";

const { auditInsertMock, fromMock } = vi.hoisted(() => ({
  auditInsertMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => ({
    from: fromMock,
  })),
}));

const { actionApiTestHooks, handleQuickAction, isQuickActionAuthorized, QUICK_ACTIONS } = await import("@/lib/action-api");

const TOKEN = "quick-action-token-that-is-at-least-32-characters";

function request(path: string, token = TOKEN) {
  return new NextRequest(`https://example.test/api/actions/${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

describe("Quick Action service authentication and audit", () => {
  beforeEach(() => {
    auditInsertMock.mockReset();
    auditInsertMock.mockResolvedValue({ error: null });
    fromMock.mockReset();
    fromMock.mockImplementation(() => ({ insert: auditInsertMock }));
    process.env.QUICK_ACTION_SERVICE_TOKEN = TOKEN;
    process.env.CRON_SECRET = "separate-cron-secret-that-is-long-enough";
  });

  afterEach(() => {
    delete process.env.QUICK_ACTION_SERVICE_TOKEN;
    delete process.env.CRON_SECRET;
  });

  it("fails closed when the token is missing, short, wrong, or reused from cron", () => {
    expect(isQuickActionAuthorized(request("ask", "wrong-token"))).toBe(false);
    delete process.env.QUICK_ACTION_SERVICE_TOKEN;
    expect(isQuickActionAuthorized(request("ask"))).toBe(false);
    process.env.QUICK_ACTION_SERVICE_TOKEN = process.env.CRON_SECRET;
    expect(isQuickActionAuthorized(request("ask", process.env.CRON_SECRET!))).toBe(false);
  });

  it("accepts only the distinct dedicated bearer token", () => {
    expect(isQuickActionAuthorized(request("ask"))).toBe(true);
  });

  it("audit-logs unauthorized and invalid action calls without raw query values", async () => {
    const unauthorized = await handleQuickAction(request("ask", "wrong-token"), "ask");
    expect(unauthorized.status).toBe(401);
    const invalid = await handleQuickAction(request("unknown?account_name=Sensitive+Account"), "unknown");
    expect(invalid.status).toBe(404);
    expect(auditInsertMock).toHaveBeenCalledTimes(2);
    const auditArgs = auditInsertMock.mock.calls[1][0].args;
    expect(auditArgs).toHaveProperty("query_hash");
    expect(JSON.stringify(auditArgs)).not.toContain("Sensitive Account");
  });

  it("fails an authorized response closed when its audit write fails", async () => {
    auditInsertMock.mockResolvedValue({ error: { message: "audit offline" } });
    const res = await handleQuickAction(request("unknown"), "unknown");
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "Audit unavailable" });
  });
});

describe("Quick Action OpenAPI contract", () => {
  it("deduplicates citations without dropping source name, date, or URL", () => {
    expect(actionApiTestHooks.citationsFrom([
      { source_name: "NBA PR", source_date: "2026-07-11", source_url: "https://example.test/nba", id: "1" },
      { source_name: "NBA PR", source_date: "2026-07-11", source_url: "https://example.test/nba", id: "2" },
    ])).toEqual([{
      source_name: "NBA PR",
      source_date: "2026-07-11",
      source_url: "https://example.test/nba",
    }]);
  });

  it("publishes exactly the six read-only operations with bearer auth", () => {
    const spec = readFileSync(join(process.cwd(), "docs", "openapi", "deepintel-quick-actions.openapi.yaml"), "utf8");
    for (const action of QUICK_ACTIONS) expect(spec).toContain(`/api/actions/${action}:`);
    expect(spec).toContain("bearerAuth:");
    expect(spec).toContain("openapi: 3.0.3");
    expect(spec).toContain("https://deepintel-app.vercel.app");
    expect(spec).not.toMatch(/^\s+post:/m);
    expect(spec).not.toContain("const:");
    expect(spec).not.toMatch(/type:\s*\[/);
    expect((spec.match(/^\s{4}get:/gm) ?? [])).toHaveLength(6);
    expect((spec.match(/^\s{8}'500':/gm) ?? [])).toHaveLength(6);
    for (const operationId of [
      "askDeepIntel",
      "getAccountPortfolio",
      "getAccountPeople",
      "getRenewals",
      "getAccountCommsHistory",
      "getAmbushSignals",
    ]) expect(spec).toContain(`operationId: ${operationId}`);
    for (const schema of [
      "AskResponse",
      "AccountPortfolioResponse",
      "PeopleResponse",
      "RenewalsResponse",
      "CommsHistoryResponse",
      "AmbushSignalsResponse",
    ]) expect(spec).toContain(`$ref: '#/components/schemas/${schema}'`);
  });
});

describe("get-ambush-signals", () => {
  beforeEach(() => {
    auditInsertMock.mockReset();
    auditInsertMock.mockResolvedValue({ error: null });
    fromMock.mockReset();
    process.env.QUICK_ACTION_SERVICE_TOKEN = TOKEN;
    process.env.CRON_SECRET = "separate-cron-secret-that-is-long-enough";
  });

  afterEach(() => {
    delete process.env.QUICK_ACTION_SERVICE_TOKEN;
    delete process.env.CRON_SECRET;
  });

  it("returns both signal families with confidence, normalized review status, and citations", async () => {
    const query = (result: unknown) => {
      const builder = {
        select: vi.fn(() => builder),
        eq: vi.fn(() => builder),
        neq: vi.fn(() => builder),
        not: vi.fn(() => builder),
        order: vi.fn(() => builder),
        limit: vi.fn(() => Promise.resolve({ data: result, error: null })),
      };
      return builder;
    };
    const builders = new Map<string, ReturnType<typeof query>>();
    fromMock.mockImplementation((table: string) => {
      if (table === "audit_log") return { insert: auditInsertMock };
      if (table === "ambush_signals") {
        const builder = query([{
        id: "ambush-1", source_item_id: null, category_id: "payments", ambusher: "Mastercard", official: "Visa",
        grade: "strongest", confidence: "0.91", usage_type: "campaign", headline: "Spend race",
        summary: "A sourced ambush signal", review_state: "confirmed", reviewed_at: "2026-07-15T12:00:00Z",
        created_at: "2026-07-14T12:00:00Z",
        }]);
        builders.set(table, builder);
        return builder;
      }
      if (table === "activation_signals") {
        const builder = query([{
        id: "activation-1", property_id: "property-1", brand_id: "brand-1", sponsorship_id: null,
        is_ambush_candidate: true, asset_kind: "event_presence", headline: "Event activation",
        summary: "A sourced activation signal", confidence: "0.72", status: "review_pending",
        reviewed_at: null, source_url: "https://example.test/source", source_label: "Example source",
        source_accessed_at: "2026-07-16T12:00:00Z", observed_at: "2026-07-15", created_at: "2026-07-16T12:00:00Z",
        }]);
        builders.set(table, builder);
        return builder;
      }
      throw new Error(`unexpected table ${table}`);
    });

    const response = await handleQuickAction(request("get-ambush-signals"), "get-ambush-signals");
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.record_count).toBe(2);
    expect(payload.data.ambush_signals[0]).toMatchObject({
      signal_type: "ambush", confidence: 0.91, review_status: "confirmed", seeded_demo_data: true,
    });
    expect(payload.data.activation_signals[0]).toMatchObject({
      signal_type: "activation", confidence: 0.72, review_status: "review_pending",
      is_ambush_candidate: true,
    });
    expect(payload.citations).toEqual(expect.arrayContaining([
      { source_name: "DeepIntel Ambush Radar", source_date: "2026-07-14", source_url: null },
      { source_name: "Example source", source_date: "2026-07-15", source_url: "https://example.test/source" },
    ]));
    expect(builders.get("ambush_signals")?.neq).toHaveBeenCalledWith("review_state", "dismissed");
    expect(builders.get("activation_signals")?.not).toHaveBeenCalledWith("status", "in", "(rejected,archived)");
    expect(builders.get("ambush_signals")?.select).toHaveBeenCalledWith(expect.stringContaining("source_item_id"));
    expect(builders.get("ambush_signals")?.limit).toHaveBeenCalledWith(100);
    expect(builders.get("activation_signals")?.limit).toHaveBeenCalledWith(100);
  });
});
