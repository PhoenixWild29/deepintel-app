import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => {
    throw new Error("relationship-context tests do not read from Supabase");
  }),
}));

import {
  relationshipContextTestHooks,
  type RelationshipContext,
} from "@/lib/relationship-context";
import type { WarmPathSummary } from "@/lib/warm-paths";

function summary(paths: WarmPathSummary["paths"]): WarmPathSummary {
  return {
    account_id: "acct-1",
    brand_ids: ["brand-1"],
    paths,
    pending_candidate_count: 0,
  };
}

describe("relationship context", () => {
  it("returns null when there are no reviewed paths", () => {
    const ctx = relationshipContextTestHooks.buildRelationshipContextFromWarmPaths(
      summary([
        {
          id: "pending-path",
          status: "pending",
          rank_strength: "explicit",
          rank_accessed_at: "2026-07-08T00:00:00Z",
          rank_confidence: 0.9,
          elements: [
            {
              status: "pending",
              relationship_id: null,
              person: { id: "person-1", name: "Jane Smith", title: "CMO" },
              relationship_kind: "decision_maker_for",
              target_label: "Acme",
              source_label: "Queue evidence",
              source_url: "https://example.com/pending",
              source_accessed_at: "2026-07-08T00:00:00Z",
              relationship_strength: "explicit",
            },
          ],
        },
      ])
    );

    expect(ctx).toBeNull();
    expect(relationshipContextTestHooks.renderRelationshipContextBlock(ctx).block).toBeNull();
  });

  it("keeps only reviewed relationship edges and renders provenance", () => {
    const ctx = relationshipContextTestHooks.buildRelationshipContextFromWarmPaths(
      summary([
        {
          id: "path-1",
          status: "reviewed",
          rank_strength: "explicit",
          rank_accessed_at: "2026-07-08T00:00:00Z",
          rank_confidence: 0.9,
          elements: [
            {
              status: "reviewed",
              relationship_id: "rel-1",
              person: { id: "person-1", name: "Jane Smith", title: "Chief Marketing Officer" },
              relationship_kind: "decision_maker_for",
              target_label: "Acme Sports",
              source_label: "Company leadership page",
              source_url: "https://example.com/leadership",
              source_accessed_at: "2026-07-08T12:00:00Z",
              relationship_strength: "explicit",
            },
            {
              status: "pending",
              relationship_id: null,
              person: { id: "person-2", name: "Jordan Lee", title: "Advisor" },
              relationship_kind: "advisor_to",
              target_label: "Acme Sports",
              source_label: "Unreviewed article",
              source_url: "https://example.com/pending",
              source_accessed_at: "2026-07-07T00:00:00Z",
              relationship_strength: "weak_public",
            },
          ],
        },
      ])
    );

    expect(ctx).toEqual<RelationshipContext>({
      account_id: "acct-1",
      brand_ids: ["brand-1"],
      paths: [
        {
          path_id: "path-1",
          edge_ids: ["rel-1"],
          elements: [
            {
              relationship_id: "rel-1",
              person_name: "Jane Smith",
              person_title: "Chief Marketing Officer",
              relationship_kind: "decision_maker_for",
              target_label: "Acme Sports",
              relationship_strength: "explicit",
              source_label: "Company leadership page",
              source_accessed_at: "2026-07-08T12:00:00Z",
            },
          ],
        },
      ],
    });

    const rendered = relationshipContextTestHooks.renderRelationshipContextBlock(ctx);
    expect(rendered.block).toContain("RELATIONSHIP_CONTEXT");
    expect(rendered.block).toContain("Jane Smith, Chief Marketing Officer");
    expect(rendered.block).toContain("source=Company leadership page; accessed=2026-07-08");
    expect(rendered.relationship_context_path_ids).toEqual(["path-1"]);
    expect(rendered.relationship_context_edge_ids).toEqual(["rel-1"]);
    expect(rendered.relationship_context_path_count).toBe(1);
  });
});
