import { describe, expect, it } from "vitest";
import { getEmailForPersona, getPersonaForEmail, isPersonaId, PERSONA_IDS, PERSONAS } from "@/lib/personas";

describe("persona registry", () => {
  it("includes Ryan and Michael in the closed persona set", () => {
    expect(PERSONA_IDS).toEqual(["steve", "dave", "sarah", "jason", "ryan", "michael"]);
    expect(isPersonaId("ryan")).toBe(true);
    expect(isPersonaId("michael")).toBe(true);
    expect(isPersonaId("michael_r")).toBe(false);
  });

  it("uses the demo-persona display and auth mapping", () => {
    expect(PERSONAS.ryan).toMatchObject({ name: "Ryan Kooser", role: "Sales Lead" });
    expect(PERSONAS.michael).toMatchObject({
      name: "Michael Robichaud",
      role: "Sales, Golf and Premium Events",
    });
    expect(getEmailForPersona("ryan")).toBe("ryan@deepintel-demo.com");
    expect(getPersonaForEmail("MICHAEL@DEEPINTEL-DEMO.COM")).toBe("michael");
  });
});
