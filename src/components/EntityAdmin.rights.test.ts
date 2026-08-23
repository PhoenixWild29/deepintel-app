import { describe, expect, it } from "vitest";
import {
  buildRightsAssessmentCards,
  marketSelectionValue,
  type RightsAdminSnapshot,
} from "./EntityAdmin";

const SIGNAL_ID = "11111111-1111-4111-8111-111111111111";
const OLD_ID = "22222222-2222-4222-8222-222222222222";
const NEW_ID = "33333333-3333-4333-8333-333333333333";

function snapshot(
  rightsAssessments: RightsAdminSnapshot["rights_assessments"],
): RightsAdminSnapshot {
  return {
    signals: [{
      id: SIGNAL_ID,
      ambusher: "Payments challenger",
      headline: "Payments activation",
      grade: "strong",
      market: null,
    }],
    rights_assessments: rightsAssessments,
    rights_territories: [
      "global", "worldwide", "us", "ca", "mx", "uk", "eu", "emea",
      "apac", "latam", "mena", "north_america", "other",
    ],
    pending_rights_assessments: rightsAssessments.filter(
      (assessment) => assessment.review_status === "review_pending",
    ),
    diagnostics: {
      pending_rights_assessment_count: rightsAssessments.filter(
        (assessment) => assessment.review_status === "review_pending",
      ).length,
    },
  };
}

describe("rights assessment admin cards", () => {
  it("keeps confirmed assessments visible when the pending queue is empty", () => {
    const cards = buildRightsAssessmentCards(snapshot([{
      id: OLD_ID,
      ambush_signal_id: SIGNAL_ID,
      proposed_strength: "strong",
      conflict_category: "payments",
      reasoning: "Market is unknown, so rights strength is capped at strong.",
      review_status: "confirmed",
      supersedes_assessment_id: null,
      created_at: "2026-08-10T12:00:00Z",
    }]));

    expect(cards).toHaveLength(1);
    expect(cards[0].history.map((assessment) => assessment.review_status))
      .toEqual(["confirmed"]);
  });

  it("shows the new pending strongest row with its superseded strong predecessor", () => {
    const cards = buildRightsAssessmentCards(snapshot([
      {
        id: OLD_ID,
        ambush_signal_id: SIGNAL_ID,
        proposed_strength: "strong",
        conflict_category: "payments",
        reasoning: "Market is unknown, so rights strength is capped at strong.",
        review_status: "confirmed",
        supersedes_assessment_id: null,
        created_at: "2026-08-10T12:00:00Z",
      },
      {
        id: NEW_ID,
        ambush_signal_id: SIGNAL_ID,
        proposed_strength: "strongest",
        conflict_category: "payments",
        reasoning: "Visa territory contains the resolved activation market.",
        review_status: "review_pending",
        supersedes_assessment_id: OLD_ID,
        created_at: "2026-08-23T16:00:00Z",
      },
    ]));

    expect(cards[0].history.map((assessment) => assessment.proposed_strength))
      .toEqual(["strongest", "strong"]);
    expect(cards[0].supersededIds).toEqual(new Set([OLD_ID]));
  });

  it("maps the explicit unknown option to a null market", () => {
    expect(marketSelectionValue("")).toBeNull();
    expect(marketSelectionValue("us")).toBe("us");
  });
});
