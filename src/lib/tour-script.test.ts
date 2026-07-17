import { describe, expect, it } from "vitest";
import { TOUR_STEPS } from "./tour-script";

describe("TOUR_STEPS", () => {
  it("defines seven complete, spoken narration steps", () => {
    expect(TOUR_STEPS).toHaveLength(7);
    expect(new Set(TOUR_STEPS.map((step) => step.id)).size).toBe(7);
    for (const step of TOUR_STEPS) {
      expect(step.targetId).not.toBe("");
      expect(step.title).not.toBe("");
      expect(step.narration).not.toBe("");
      expect(step.narration).not.toContain("—");
      expect(step.audioSrc).toBe(`/audio/tour/${step.id}.mp3`);
    }
  });
});
