import { describe, expect, it, vi } from "vitest";
import { moveTourIndex, selectTourPlayback } from "./AmbushTourPlayer";
import { TOUR_STEPS } from "@/lib/tour-script";

describe("AmbushTourPlayer logic", () => {
  it("advances and wraps in either direction", () => {
    expect(moveTourIndex(2, 1, 7)).toBe(3);
    expect(moveTourIndex(6, 1, 7)).toBe(0);
    expect(moveTourIndex(0, -1, 7)).toBe(6);
  });

  it("uses recorded audio only when its HEAD request succeeds", async () => {
    const available = vi.fn().mockResolvedValue({ ok: true });
    const unavailable = vi.fn().mockResolvedValue({ ok: false });

    await expect(selectTourPlayback(TOUR_STEPS[0], available)).resolves.toBe("audio");
    await expect(selectTourPlayback(TOUR_STEPS[0], unavailable)).resolves.toBe("speech");
    expect(available).toHaveBeenCalledWith(TOUR_STEPS[0].audioSrc, {
      method: "HEAD",
      cache: "no-store",
    });
  });

  it("falls back to speech when the HEAD request fails", async () => {
    const failed = vi.fn().mockRejectedValue(new Error("offline"));
    await expect(selectTourPlayback(TOUR_STEPS[0], failed)).resolves.toBe("speech");
  });
});
