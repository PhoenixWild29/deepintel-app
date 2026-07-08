import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionPersonaMock, rpcMock } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  rpcMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionPersona: getSessionPersonaMock,
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => ({ rpc: rpcMock })),
}));

const { POST } = await import("./route");

const uuid = "11111111-1111-4111-8111-111111111111";
const params = { params: Promise.resolve({ id: uuid }) };

function req(body: Record<string, unknown>) {
  return new Request(`https://example.test/api/people-admin/review-queue/${uuid}`, {
    method: "POST",
    body: JSON.stringify(body),
  }) as never;
}

describe("people-admin review queue action route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    rpcMock.mockResolvedValue({ data: true, error: null });
  });

  it("rejects non-admin personas", async () => {
    getSessionPersonaMock.mockResolvedValue("dave");

    const res = await POST(req({ action: "reject" }), params);

    expect(res.status).toBe(403);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("rejects malformed route UUIDs", async () => {
    const res = await POST(req({ action: "reject" }), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "id must be a UUID" });
  });

  it("calls the approval RPC for approve_both with override fields", async () => {
    rpcMock.mockResolvedValueOnce({
      data: { person_id: uuid, relationship_id: uuid },
      error: null,
    });

    const res = await POST(
      req({
        action: "approve_both",
        full_name: "Jane Smith",
        relationship_kind: "decision_maker_for",
        object_account_id: uuid,
      }),
      params
    );

    expect(res.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith(
      "admin_approve_relationship_review_row",
      expect.objectContaining({
        p_queue_id: uuid,
        p_reviewer_persona_id: "steve",
        p_action: "approve_both",
        p_override_full_name: "Jane Smith",
        p_override_relationship_kind: "decision_maker_for",
        p_override_object_account_id: uuid,
      })
    );
  });

  it("calls the reject RPC", async () => {
    const res = await POST(req({ action: "reject", reason: "bad source" }), params);

    expect(res.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("admin_reject_relationship_review_row", {
      p_queue_id: uuid,
      p_reviewer_persona_id: "steve",
      p_reason: "bad source",
    });
  });

  it("calls the needs-more-evidence RPC", async () => {
    const res = await POST(
      req({ action: "needs_more_evidence", reason: "need primary source" }),
      params
    );

    expect(res.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("admin_relationship_review_needs_more_evidence", {
      p_queue_id: uuid,
      p_reviewer_persona_id: "steve",
      p_reason: "need primary source",
    });
  });

  it("maps not-pending RPC responses to 409", async () => {
    rpcMock.mockResolvedValueOnce({ data: false, error: null });

    const res = await POST(req({ action: "reject", reason: "already handled" }), params);

    expect(res.status).toBe(409);
  });

  it("maps unique conflicts to 409", async () => {
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: "duplicate key value violates unique constraint", code: "23505" },
    });

    const res = await POST(req({ action: "approve_person", full_name: "Jane Smith" }), params);

    expect(res.status).toBe(409);
  });
});
