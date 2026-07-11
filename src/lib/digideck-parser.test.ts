import { describe, expect, it } from "vitest";
import {
  DigideckParseError,
  dwellSeconds,
  parseDigideckAlert,
  resolveDigideckAccount,
} from "@/lib/digideck-parser";

const FORWARDED_ALERT = `
---------- Forwarded message ----------
From: DigiDeck Notifications <notifications@sportsdigita.com>
Subject: Rob Temple viewed 2026 Sponsorship Proposal

DigiDeck View Alert
Recipient: Rob Temple <rob.temple@acmesports.com>
Company: Acme Sports
Deck: 2026 Sponsorship Proposal
Deck Version: v3.2
Viewed At: 2026-07-10T14:14:00-04:00

Page Engagement
Page 1. Cover — 00:18
Page 2. Audience Overview — 01:42
Page 3. Pricing & Valuation — 45 seconds
`;

describe("parseDigideckAlert", () => {
  it("extracts the recipient, company, deck, version, view time, and page dwell", () => {
    const signal = parseDigideckAlert(FORWARDED_ALERT);
    expect(signal).toMatchObject({
      source_category: "digideck",
      recipient_name: "Rob Temple",
      recipient_email: "rob.temple@acmesports.com",
      company_name: "Acme Sports",
      deck_name: "2026 Sponsorship Proposal",
      deck_version: "v3.2",
      viewed_at: "2026-07-10T18:14:00.000Z",
      total_dwell_seconds: 165,
    });
    expect(signal.page_dwell).toEqual([
      { page_number: 1, page_title: "Cover", dwell_seconds: 18 },
      { page_number: 2, page_title: "Audience Overview", dwell_seconds: 102 },
      { page_number: 3, page_title: "Pricing & Valuation", dwell_seconds: 45 },
    ]);
    expect(signal.external_id).toMatch(/^digideck:[a-f0-9]{32}$/);
    expect(signal.raw_message_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(signal)).not.toContain("Forwarded message");
  });

  it("supports a second synthetic label/line layout", () => {
    const signal = parseDigideckAlert(`
Viewer: Jane Example
Viewer Email: jane@example.com
Organization: Example Co
Presentation: Partnership Overview
Version: 7
View Time: July 10, 2026 2:14 PM EDT
1) Intro | 12 sec
2) Rights package | 1 min 5 sec
`);
    expect(signal.recipient_name).toBe("Jane Example");
    expect(signal.total_dwell_seconds).toBe(77);
    expect(signal.page_dwell).toHaveLength(2);
  });

  it("uses a stable event external_id and includes deck version in identity", () => {
    const first = parseDigideckAlert(FORWARDED_ALERT).external_id;
    expect(parseDigideckAlert(FORWARDED_ALERT).external_id).toBe(first);
    expect(parseDigideckAlert(FORWARDED_ALERT.replace("v3.2", "v3.3")).external_id).not.toBe(first);
  });

  it("fails closed when required alert fields are absent", () => {
    expect(() => parseDigideckAlert("Recipient: Rob <rob@example.com>"))
      .toThrowError(DigideckParseError);
  });
});

describe("DigiDeck dwell parsing", () => {
  it.each([
    ["00:18", 18],
    ["01:42", 102],
    ["1:02:03", 3723],
    ["1 min 5 sec", 65],
    ["45 seconds", 45],
  ])("parses %s", (raw, expected) => expect(dwellSeconds(raw)).toBe(expected));
});

describe("resolveDigideckAccount", () => {
  const accounts = [
    { id: "acme", canonical_name: "Acme Sports", domain: "acmesports.com" },
    { id: "other", canonical_name: "Other Co", domain: "other.example" },
  ];

  it("resolves by exact normalized company name", () => {
    expect(resolveDigideckAccount("Acme Sports", null, accounts)?.id).toBe("acme");
  });

  it("falls back to the recipient email domain", () => {
    expect(resolveDigideckAccount(null, "rob@updates.acmesports.com", accounts)?.id).toBe("acme");
  });

  it("returns null rather than guessing when matches are ambiguous", () => {
    const duplicate = [...accounts, { id: "duplicate", canonical_name: "Acme Sports", domain: "alt.example" }];
    expect(resolveDigideckAccount("Acme Sports", null, duplicate)).toBeNull();
  });
});
