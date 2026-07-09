import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionPersonaMock, fromMock, db } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  fromMock: vi.fn(),
  db: {
    activationRow: null as Record<string, unknown> | null,
    sponsorshipRow: null as Record<string, unknown> | null,
    updates: [] as Array<{ table: string; patch: Record<string, unknown> }>,
    inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  },
}));

vi.mock("@/lib/auth", () => ({
  getSessionPersona: getSessionPersonaMock,
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => ({ from: fromMock })),
}));

const { POST } = await import("./route");

const uuid = "11111111-1111-4111-8111-111111111111";
const sponsorshipUuid = "22222222-2222-4222-8222-222222222222";
const params = { params: Promise.resolve({ id: uuid }) };

function req(body: Record<string, unknown>) {
  return new Request(`https://example.test/api/entity-admin/activations/${uuid}`, {
    method: "POST",
    body: JSON.stringify(body),
  }) as never;
}

function makeBuilder(table: string) {
  let patch: Record<string, unknown> | null = null;
  const builder = {
    select() {
      return builder;
    },
    eq() {
      return builder;
    },
    update(nextPatch: Record<string, unknown>) {
      patch = nextPatch;
      db.updates.push({ table, patch: nextPatch });
      return builder;
    },
    insert(row: Record<string, unknown>) {
      db.inserts.push({ table, row });
      return Promise.resolve({ data: null, error: null });
    },
    maybeSingle() {
      if (table === "activation_signals") {
        if (!patch) return Promise.resolve({ data: db.activationRow, error: null });
        if (!db.activationRow || db.activationRow.status !== "review_pending") {
          return Promise.resolve({ data: null, error: null });
        }
        db.activationRow = { ...db.activationRow, ...patch };
        return Promise.resolve({ data: db.activationRow, error: null });
      }
      if (table === "sponsorships") {
        return Promise.resolve({ data: db.sponsorshipRow, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  };
  return builder;
}

describe("entity-admin activation review route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    db.activationRow = {
      id: uuid,
      brand_id: "brand-1",
      property_id: "property-1",
      sponsorship_id: null,
      source_item_id: "item-1",
      source_url: "https://example.com/item-1",
      asset_kind: "in_store_promotion",
      status: "review_pending",
    };
    db.sponsorshipRow = {
      id: sponsorshipUuid,
      brand_id: "brand-1",
      property_id: "property-1",
    };
    db.updates = [];
    db.inserts = [];
    fromMock.mockImplementation((table: string) => makeBuilder(table));
  });

  it("rejects non-admin personas", async () => {
    getSessionPersonaMock.mockResolvedValue("dave");

    const res = await POST(req({ action: "reject" }), params);

    expect(res.status).toBe(403);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("rejects malformed route UUIDs", async () => {
    const res = await POST(req({ action: "reject" }), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "id must be a UUID" });
  });

  it("confirms a pending activation and attaches a matching sponsorship", async () => {
    const res = await POST(req({ action: "confirm", sponsorship_id: sponsorshipUuid }), params);

    expect(res.status).toBe(200);
    expect(db.updates[0]).toMatchObject({
      table: "activation_signals",
      patch: {
        status: "confirmed",
        sponsorship_id: sponsorshipUuid,
        reviewed_by_persona_id: "steve",
      },
    });
    expect(db.updates[0].patch.reviewed_at).toEqual(expect.any(String));
    expect(db.inserts[0]).toMatchObject({
      table: "audit_log",
      row: {
        agent_id: "entity_admin",
        tool: "activation_signal_review",
      },
    });
  });

  it("rejects sponsorship attachments for the wrong brand/property pair", async () => {
    db.sponsorshipRow = {
      id: sponsorshipUuid,
      brand_id: "other-brand",
      property_id: "property-1",
    };

    const res = await POST(req({ action: "confirm", sponsorship_id: sponsorshipUuid }), params);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: "sponsorship_id does not match activation brand/property",
    });
    expect(db.updates).toEqual([]);
  });

  it("maps not-pending rows to 409", async () => {
    db.activationRow = { ...db.activationRow!, status: "confirmed" };

    const res = await POST(req({ action: "reject", reason: "already handled" }), params);

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "activation signal is not pending" });
  });

  it("validates supported actions", async () => {
    const res = await POST(req({ action: "archive" }), params);

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: "action must be 'confirm' or 'reject'",
    });
  });
});
