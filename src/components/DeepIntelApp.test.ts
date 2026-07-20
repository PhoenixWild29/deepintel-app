// @vitest-environment jsdom

import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MyBriefing } from "./DeepIntelApp";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

const scanItem = { id: "scan-1", source: "test", source_category: "news", source_name: "Test",
  url: "https://example.test/scan-1", headline: "A useful background signal", ai_summary: "Context",
  ai_actions: {}, severity: "low", persona_relevance: [], tags: [], published_at: "2026-07-20T12:00:00Z" };

function briefing(worth_a_scan: typeof scanItem[]) {
  return { user: { id: "steve", name: "Steve Feuerstein", role: "CEO" },
    generated_at: "2026-07-20T12:00:00Z", morning_brief: null, top_three: [], sections: {},
    worth_a_scan, sales_context: {}, total_items: 0, source: "live" };
}

describe("MyBriefing worth a scan fallback", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  function mockResponse(body: unknown) {
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => body } as Response);
  }

  it("renders fallback items beneath the quiet-threshold message", async () => {
    mockResponse(briefing([scanItem]));
    render(React.createElement(MyBriefing, { personaId: "steve" }));
    expect(await screen.findByText("WORTH A SCAN")).toBeTruthy();
    expect(screen.getByText("No new items above your threshold. We'll keep watching.")).toBeTruthy();
    expect(screen.getByText("Below your threshold, included so the picture is never blank.")).toBeTruthy();
    expect(screen.getByText("A useful background signal")).toBeTruthy();
  });

  it("keeps the true empty state unchanged when no fallback exists", async () => {
    mockResponse(briefing([]));
    render(React.createElement(MyBriefing, { personaId: "steve" }));
    expect(await screen.findByText("No new items above your threshold. We'll keep watching.")).toBeTruthy();
    expect(screen.queryByText("WORTH A SCAN")).toBeNull();
  });
});
