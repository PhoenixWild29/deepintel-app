import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { claudeCreateMock } = vi.hoisted(() => ({
  claudeCreateMock: vi.fn(),
}));

vi.mock("@/lib/claude", () => ({
  claude: { messages: { create: claudeCreateMock } },
  MODEL: "test-model",
  SYSTEM_PROMPT: "cached-system-prompt",
}));

import {
  RELATIONSHIP_RESOLVER_VERBATIM_SYSTEM_PROMPT,
  resolveRelationshipCandidates,
  relationshipResolverTestHooks,
} from "@/lib/relationship-resolver";

interface FixtureRow {
  [key: string]: unknown;
}

interface FixtureData {
  items?: FixtureRow[];
  item_account_links?: FixtureRow[];
  accounts?: FixtureRow[];
  account_people?: FixtureRow[];
  brands?: FixtureRow[];
  properties?: FixtureRow[];
  relationship_review_queue?: FixtureRow[];
  insertErrors?: Record<string, Array<string | null>>;
}

function makeSupaFixture(data: FixtureData) {
  const inserts: Record<string, FixtureRow[]> = {};
  const insertErrors = data.insertErrors ?? {};
  const tableData: Record<string, FixtureRow[]> = {
    items: data.items ?? [],
    item_account_links: data.item_account_links ?? [],
    accounts: data.accounts ?? [],
    account_people: data.account_people ?? [],
    brands: data.brands ?? [],
    properties: data.properties ?? [],
    relationship_review_queue: data.relationship_review_queue ?? [],
    audit_log: [],
  };

  function rowsFor(table: string, filters: Array<{ col: string; values: unknown[] }>) {
    return (tableData[table] ?? []).filter((row) =>
      filters.every((filter) => filter.values.includes(row[filter.col]))
    );
  }

  return {
    inserts,
    client: {
      from(table: string) {
        const filters: Array<{ col: string; values: unknown[] }> = [];
        const builder = {
          select() {
            return builder;
          },
          in(col: string, values: unknown[]) {
            filters.push({ col, values });
            return builder;
          },
          eq(col: string, value: unknown) {
            filters.push({ col, values: [value] });
            return builder;
          },
          insert(rows: FixtureRow | FixtureRow[]) {
            const nextError = insertErrors[table]?.shift();
            if (nextError) {
              return Promise.resolve({
                data: null,
                error: { message: nextError, code: "23514" },
              });
            }
            const batch = Array.isArray(rows) ? rows : [rows];
            inserts[table] = [...(inserts[table] ?? []), ...batch];
            return Promise.resolve({ data: null, error: null });
          },
          then<TResult1 = unknown, TResult2 = never>(
            onfulfilled?: ((value: { data: FixtureRow[]; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
          ) {
            return Promise.resolve({ data: rowsFor(table, filters), error: null }).then(
              onfulfilled,
              onrejected
            );
          },
        };
        return builder;
      },
    },
  };
}

const baseItem = (overrides: Partial<FixtureRow> = {}): FixtureRow => ({
  id: "item-1",
  headline: "Capital One names Jane Smith Chief Marketing Officer",
  ai_summary: "Jane Smith will oversee sponsorship strategy.",
  raw_summary: "Jane Smith was announced as Chief Marketing Officer.",
  source: "pr_newswire",
  source_name: "PR Newswire",
  source_category: "deals",
  url: "https://example.com/item-1",
  published_at: "2026-07-08T00:00:00Z",
  ...overrides,
});

function commonFixture(overrides: FixtureData = {}): FixtureData {
  return {
    items: [baseItem()],
    item_account_links: [{ item_id: "item-1", account_id: "acct-1" }],
    accounts: [{ id: "acct-1", canonical_name: "Capital One", domain: "capitalone.com" }],
    account_people: [],
    brands: [{ id: "brand-1", canonical_name: "Capital One", aliases: [], account_id: "acct-1" }],
    properties: [],
    relationship_review_queue: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  claudeCreateMock.mockResolvedValue({
    content: [{ type: "text", text: "{}" }],
    usage: { input_tokens: 0, output_tokens: 0 },
  });
});

describe("relationship resolver prompt", () => {
  it("matches the approved spec section 2.5 blockquote exactly", () => {
    const spec = readFileSync(
      join(process.cwd(), "Strategic_Revenue_Engine", "Spec_Order_6_People_Relationship_Intelligence.md"),
      "utf8"
    );
    const section = spec.split("## 2.5 The relationship-resolution system prompt")[1].split("---")[0];
    const blockquote = section
      .split(/\r?\n/)
      .filter((line) => line.startsWith(">"))
      .map((line) => line.replace(/^> ?/, ""))
      .join("\n")
      .trimEnd();

    expect(RELATIONSHIP_RESOLVER_VERBATIM_SYSTEM_PROMPT).toBe(blockquote);
  });
});

describe("relationshipResolverTestHooks", () => {
  it("normalizes names with lower/trim/collapsed whitespace", () => {
    expect(relationshipResolverTestHooks.normalizePersonName("  Jane   Q.   Smith  ")).toBe(
      "jane q. smith"
    );
  });

  it("classifies VP titles before the plain president pattern", () => {
    expect(relationshipResolverTestHooks.parseSeniority("Senior Vice President, Partnerships")).toBe(
      "evp_svp"
    );
    expect(relationshipResolverTestHooks.parseSeniority("Vice President Marketing")).toBe("vp");
    expect(relationshipResolverTestHooks.parseSeniority("President")).toBe("c_suite");
  });
});

describe("resolveRelationshipCandidates", () => {
  it("queues a known canonical person edge via alias matching without LLM", async () => {
    const fixture = makeSupaFixture(
      commonFixture({
        items: [baseItem({ headline: "Capital One names Jane S. Chief Marketing Officer" })],
        account_people: [
          {
            id: "person-1",
            account_id: "acct-1",
            full_name: "Jane Smith",
            title: "Chief Marketing Officer",
            current_title: "Chief Marketing Officer",
            linkedin_url: null,
            normalized_full_name: "jane smith",
            aliases: ["Jane S."],
            seniority: "c_suite",
            profile_status: "canonical",
            is_deleted: false,
          },
        ],
      })
    );

    const stats = await resolveRelationshipCandidates(["item-1"], fixture.client as never);

    expect(claudeCreateMock).not.toHaveBeenCalled();
    expect(stats.queued_pending).toBe(1);
    const row = fixture.inserts.relationship_review_queue?.[0];
    expect(row).toMatchObject({
      source_item_id: "item-1",
      candidate_person_id: "person-1",
      candidate_subject_person_id: "person-1",
      candidate_object_account_id: "acct-1",
      candidate_relationship_kind: "decision_maker_for",
      review_status: "pending",
      source_url: "https://example.com/item-1",
      source_label: "PR Newswire",
      resolver_used_llm: false,
    });
    expect(row?.source_accessed_at).toEqual(expect.any(String));
    expect(row?.source_hash).toEqual(expect.any(String));
    expect(String(row?.candidate_evidence_snippet).length).toBeLessThanOrEqual(300);
  });

  it("drops manager and contractor candidates from automated ingestion", async () => {
    const fixture = makeSupaFixture(
      commonFixture({
        items: [
          baseItem({
            headline: "Taylor Reed Marketing Manager. Casey Jones Contractor.",
            raw_summary: "Taylor Reed Marketing Manager; Casey Jones Contractor.",
          }),
        ],
      })
    );

    const stats = await resolveRelationshipCandidates(["item-1"], fixture.client as never);

    expect(stats.skipped_seniority).toBe(2);
    expect(fixture.inserts.relationship_review_queue).toBeUndefined();
  });

  it("drops signals that name no person", async () => {
    const fixture = makeSupaFixture(
      commonFixture({
        items: [baseItem({ headline: "Capital One expands sponsorship analytics program", raw_summary: "" })],
      })
    );

    const stats = await resolveRelationshipCandidates(["item-1"], fixture.client as never);

    expect(stats.skipped_personless).toBe(1);
    expect(fixture.inserts.relationship_review_queue).toBeUndefined();
  });

  it("queues a new senior candidate with DB-required source and correlation fields", async () => {
    const fixture = makeSupaFixture(commonFixture());

    const stats = await resolveRelationshipCandidates(["item-1"], fixture.client as never);

    expect(stats.queued_pending).toBe(1);
    const row = fixture.inserts.relationship_review_queue?.[0];
    expect(row).toMatchObject({
      source_item_id: "item-1",
      candidate_full_name: "Jane Smith",
      candidate_title: "Chief Marketing Officer",
      candidate_account_person_account_id: "acct-1",
      candidate_object_account_id: "acct-1",
      candidate_relationship_kind: "decision_maker_for",
      source_url: "https://example.com/item-1",
      source_label: "PR Newswire",
      review_status: "pending",
      resolver_used_llm: false,
    });
    expect(row?.resolver_correlation_id).toEqual(expect.any(String));
    expect(row?.source_accessed_at).toEqual(expect.any(String));
    expect(row?.source_hash).toEqual(expect.any(String));
    expect(String(row?.candidate_evidence_snippet).length).toBeLessThanOrEqual(300);
    const objectTargetCount = [
      row?.candidate_object_person_id,
      row?.candidate_object_account_id,
      row?.candidate_object_brand_id,
      row?.candidate_object_property_id,
    ].filter(Boolean).length;
    expect(objectTargetCount).toBeLessThanOrEqual(1);
  });

  it("queues LLM parse failures with refusal metadata and no canonical writes", async () => {
    claudeCreateMock.mockResolvedValueOnce({
      content: [{ type: "text", text: "not json" }],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const fixture = makeSupaFixture(
      commonFixture({
        items: [baseItem({ headline: "Capital One names Jane Smith Chief Marketing Officer" })],
        account_people: [
          {
            id: "person-1",
            account_id: "acct-1",
            full_name: "Jane Smith",
            title: "Chief Marketing Officer",
            current_title: "Chief Marketing Officer",
            linkedin_url: null,
            normalized_full_name: "jane smith",
            aliases: [],
            seniority: "c_suite",
            profile_status: "canonical",
            is_deleted: false,
          },
          {
            id: "person-2",
            account_id: "acct-1",
            full_name: "Jane Smith",
            title: "SVP Partnerships",
            current_title: "SVP Partnerships",
            linkedin_url: null,
            normalized_full_name: "jane smith",
            aliases: [],
            seniority: "evp_svp",
            profile_status: "canonical",
            is_deleted: false,
          },
        ],
      })
    );

    const stats = await resolveRelationshipCandidates(["item-1"], fixture.client as never);

    expect(claudeCreateMock).toHaveBeenCalledTimes(1);
    expect(stats.llm_failures).toBe(1);
    const row = fixture.inserts.relationship_review_queue?.[0];
    expect(row).toMatchObject({
      resolver_used_llm: true,
      refusal_reason: "parse_error",
      confidence_band: "refuse",
      review_status: "pending",
    });
    expect(fixture.inserts.account_people).toBeUndefined();
    expect(fixture.inserts.relationships).toBeUndefined();
  });

  it("normalizes multi-target LLM edges to the highest-priority person target", async () => {
    claudeCreateMock.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            person_match: {
              person_id: "person-1",
              candidate_name: null,
              confidence: 0.91,
              confidence_band: "high",
              rationale: "Evidence names Jane Smith.",
              source_url: "https://example.com/item-1",
            },
            relationship_edge: {
              relationship_kind: "worked_with",
              subject_person_id: "person-1",
              object_person_id: "person-2",
              object_account_id: "acct-1",
              object_brand_id: "brand-1",
              object_property_id: "prop-1",
              confidence: 0.86,
              confidence_band: "high",
              rationale: "Evidence says Jane Smith worked with Jordan Lee.",
              source_url: "https://example.com/item-1",
              evidence_quote: "Jane Smith worked with Jordan Lee.",
            },
            refusal_reason: null,
          }),
        },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const fixture = makeSupaFixture(
      commonFixture({
        account_people: [
          {
            id: "person-1",
            account_id: "acct-1",
            full_name: "Jane Smith",
            title: "Chief Marketing Officer",
            current_title: "Chief Marketing Officer",
            linkedin_url: null,
            normalized_full_name: "jane smith",
            aliases: [],
            seniority: "c_suite",
            profile_status: "canonical",
            is_deleted: false,
          },
          {
            id: "person-2",
            account_id: "acct-1",
            full_name: "Jane Smith",
            title: "SVP Partnerships",
            current_title: "SVP Partnerships",
            linkedin_url: null,
            normalized_full_name: "jane smith",
            aliases: [],
            seniority: "evp_svp",
            profile_status: "canonical",
            is_deleted: false,
          },
        ],
        properties: [{ id: "prop-1", canonical_name: "Arena", aliases: [], is_deleted: false }],
      })
    );

    const stats = await resolveRelationshipCandidates(["item-1"], fixture.client as never);

    expect(stats.queued_pending).toBe(1);
    const row = fixture.inserts.relationship_review_queue?.[0];
    expect(row).toMatchObject({
      resolver_used_llm: true,
      candidate_subject_person_id: "person-1",
      candidate_object_person_id: "person-2",
      candidate_object_account_id: null,
      candidate_object_brand_id: null,
      candidate_object_property_id: null,
    });
  });

  it("falls back to per-row queue inserts when the batch insert fails", async () => {
    const fixture = makeSupaFixture(
      commonFixture({
        items: [
          baseItem({
            id: "item-1",
            headline: "Capital One names Jane Smith Chief Marketing Officer",
            raw_summary: "Jane Smith Chief Marketing Officer.",
          }),
          baseItem({
            id: "item-2",
            headline: "Capital One hires Casey Jones Senior Vice President Partnerships",
            raw_summary: "Casey Jones Senior Vice President Partnerships.",
            url: "https://example.com/item-2",
          }),
        ],
        item_account_links: [
          { item_id: "item-1", account_id: "acct-1" },
          { item_id: "item-2", account_id: "acct-1" },
        ],
        insertErrors: {
          relationship_review_queue: ["batch xor failure", null, "row failure"],
        },
      })
    );

    const stats = await resolveRelationshipCandidates(["item-1", "item-2"], fixture.client as never);

    expect(stats.queued_pending).toBe(1);
    expect(stats.errors).toBe(1);
    expect(fixture.inserts.relationship_review_queue).toHaveLength(1);
  });
});
