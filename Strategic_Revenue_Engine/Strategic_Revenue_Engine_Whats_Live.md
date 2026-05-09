% Strategic Revenue Engine — What's Live in Production
% Sam Shamber
% May 9, 2026

# Strategic Revenue Engine — What's Live in Production

**Live URL:** [https://deepintel-app.vercel.app](https://deepintel-app.vercel.app) → *Revenue Engine* tab. Admin surface at *Strategy admin →* (in the Revenue Engine header, admin/reviewer roles only).

**As of:** May 9, 2026 — main is at commit `af74e69`. All migrations applied (latest: 0016). All smoke tests green. **All three Orders of the Strategic Revenue Engine are now live.**

---

## Bottom line for Steve, Jason, and Dave

Three months in, the Strategic Revenue Engine is the full five-layer learning system the May 6 architecture diagram describes — every box and every arrow has a corresponding product surface:

1. **The capability-grounded generator** ships email drafts that cite Strategy.md or stay silent — the §3 verbatim system prompt is the preventive layer.
2. **The Comms History layer** records every approved draft and feeds it back into future generations so the engine doesn't repeat itself.
3. **The Strategy Oversight Agent** runs after every draft as a separate-LLM review pass, emits structured flags when claims don't ground in source content, and blocks approval for High-severity flags.
4. **The Reviewer surface** lets a human acknowledge, escalate, or regenerate any flag, with full audit chain.
5. **The Strategy Dev Agent** turns Strategy.md from a static Plan extract into a living, versioned, Reviewer-approved artifact. An Ops Team Member edits seven structured capability inputs through the admin surface, the agent synthesizes the canonical Strategy.md draft preserving the verbatim Compliance and Privacy Boundary, and a Reviewer approves the new version. Every downstream agent grounds against the new canonical from the next request forward.

This is the structural answer to Steve's §7 Q13 hallucination-tolerance question (Plan): a generation-time guard, a separate review-time guard, a Reviewer surface to act on what slips through, and a strategic-update loop so the source-of-truth document evolves with the business. Not policy. Mechanism.

---

## What you'll see in the app

Open the **REVENUE ENGINE** tab. Pick a real prospect from the live signal stream (currently 5 sports-tech investment candidates including Genius Sports). Top-to-bottom, the page now does this:

### 1. Prospect picker

Five real candidates from the live investment-signal feed (Google News, Crunchbase, SportTechie). Each card shows the headline, source, freshness, and either an "Investment signal" chip (no linked account) or a cyan account name (linked to a known SportsBiz target account).

### 2. Previous outreach panel *(only when prior touches exist)*

If you've approved any outreach to this account before — same item OR same linked account — the gold **"PREVIOUS OUTREACH TO ..."** panel appears with the touch count, the most recent date and approver, and the angle summary of the most recent touch. Click "View full history" to see every prior approved draft, expandable in place.

### 3. Two generated panes

**IMPLEMENTATION** — a per-prospect strategic brief grounded in Strategy.md and the prospect's signal. Five required sections; ~250-450 words.

**OUTREACH** — the email draft itself. Subject + Body, 60-200 words, every claim grounded in Strategy.md or Implementation. If the model can't ground a claim, it's omitted or surfaced under a "Needs verification" footer.

### 4. Approval gate

Checkbox: *"I confirm every claim in this outreach is grounded in our strategic positioning."* Send writes the verbatim approved Outreach to `comms_history` (the substantive content store) plus an `audit_log` row (governance metadata). No actual email is sent in v0.1.

**Send is locked when High-severity oversight flags are open.** The button reads *"Send (resolve N High flags first)"* until every High flag has been Acknowledged, Escalated, or Regenerated.

### 5. Oversight flags panel *(only when flags are open)*

Below the approval gate. For each open flag:

- **Severity badge** — red for High, amber for Medium, yellow for Low.
- **Source artifact** — Implementation or Outreach (depending on which generation triggered the flag).
- **The quoted claim** that didn't ground.
- **What it should have grounded against** (Strategy.md, Implementation, the prospect signal, or Comms History).
- **One-sentence explanation** of why it didn't ground.

Three resolution buttons per row:

- **Acknowledge** — accept the flag with a required reason. Reviewer takes responsibility for the claim.
- **Escalate** — flag it for a senior reviewer with optional context.
- **Regenerate** — discard the artifact and re-run the generator. Original is archived to `regenerated_artifacts`; new oversight pass runs on the new artifact. Implementation regenerate cascades — the downstream Outreach automatically re-fires against the new brief.

Resolution mutations are persisted, idempotent, and forensically chained back to the original generation event.

---

## What shipped this round (May 7–9, 2026)

| Layer | What it does | PRs | Surfaces in the app |
|---|---|---|---|
| **Comms History** (Order 1) | Persists every approved Outreach. Surfaces prior touches in a Previous-outreach panel. Feeds prior-touch context into the generator with a locked "don't repeat the most recent angle" rule. | #45, #46, #48 | "Previous outreach to ..." panel; new approved drafts inform every future generation |
| **UI cleanup** | Stripped all dev jargon ("Strategy.md", "Implementation.md", "Outreach.mds", "(in prototype)", "(in next 2 PRs)") from the user-facing copy. Strategy pane removed from the UI; data path retained for re-enable. | #47 | Revenue Engine page now reads as a product, not a scratchpad |
| **Strategy Oversight Agent — schema + Pass 1** (SO-1) | New `oversight_flags` table. Separate LLM agent runs after every successful Implementation generation, grades the brief against Strategy.md + signal, emits structured flags. | #49 | Detective layer engaged on every Implementation. Audit row stamps full provenance. |
| **Strategy Oversight Agent — Pass 2 + reader + UI** (SO-2) | Same agent runs after every successful Outreach generation, against Strategy.md + signal + Implementation + Comms History. Reader API + the Oversight Flags panel that surfaces flags below the approval gate. | #50 | New Oversight Flags panel; Pass 2 catches the broader claim space (the email is where fabrication risk lives) |
| **Resolution + High-flag block** (SO-3a) | Reviewer can Acknowledge (with reason) or Escalate any flag. High flags lock the approval Send button server-side and client-side until resolved. | #51 | Acknowledge / Escalate buttons; Send copy changes to "Send (resolve N High flags first)" |
| **Regenerate + archive + cascade** (SO-3b) | Reviewer can Regenerate the flagged artifact. Original archived verbatim with old-and-new lineage. New oversight pass runs immediately on the regenerated artifact. Implementation regen cascades — Outreach auto-re-fires. | #52 | Regenerate button (active for the first time); cascade message for Implementation regens |
| **Strategy Dev Agent — schema + dormant agent + DB-first reader** (SD-1) | New `strategy_versions` table with v0.1 seed (the prior Plan-extracted Strategy.md, byte-for-byte). Strategy Dev Agent ships dormant with a verbatim §3 system prompt that preserves the Compliance and Privacy Boundary character-for-character. `getStrategyMarkdown()` now reads the canonical row from the DB, falling back to Plan extract on read failure. | #55 | Zero behavior change at deploy time; downstream agents now ground against the DB row instead of the static extract |
| **Strategy Dev Agent — admin draft submission** (SD-2) | New `/strategy-admin` admin surface (admin role only). Seven editable capability blocks + read-only Compliance and Privacy Boundary block + "Submit for Reviewer approval" button that runs the Strategy Dev Agent and persists a draft row. Server-side validation rejects the SD-1 seed placeholder. | #56 | Strategy Admin link in the Revenue Engine header (admin only); admin form with localStorage save + submit |
| **Strategy Dev Agent — Reviewer approval + version history + diff view** (SD-3) | Three-tab admin UI: Edit inputs, Version history, Diff view. Reviewer (Steve / Dave) can approve a draft → version_number assigned, prior canonical archived, new approved row written, all in one Postgres transaction. "Set as canonical" reverts to any archived version. Diff view shows side-by-side line-level diff of any two versions. | #57 | New tabs in `/strategy-admin`; Reviewer Approve / Set-as-canonical actions in Version history modal; jsdiff-style colored diff in Diff view |

**Four new database tables this build, all RLS service-role-only:** `comms_history`, `oversight_flags`, `regenerated_artifacts`, `strategy_versions`. Two new Postgres functions: `approve_strategy_version()` (atomic Reviewer approval primitive) and `list_strategy_versions_summary()` (metadata-only list payload). No customer-personal-data anywhere — only public-source signals + persona attribution.

---

## The forensic chain — for Steve's hallucination question

Every generated artifact carries a **16-hex sha256-truncated content hash** that chains by construction across the entire flow. A single forensic query can reconstruct any approved or regenerated outreach end-to-end:

```
Implementation generation (audit_log.result_hash)
  → Outreach generation (args.implementation_md_hash matches above
                         + audit_log.result_hash = new hash)
    → Approval (comms_history.outreach_md_hash matches above
                + outreach_md = verbatim content stored)
      → Oversight pass (oversight_flags.source_result_hash = same)
        → Resolution audit (audit_log.result_hash = same;
                            args carry flag_id, action, reason)
        → Regenerate archive (regenerated_artifacts.source_result_hash = old;
                              new_result_hash = the artifact that superseded it)
```

If a fabricated claim ever lands in front of a prospect, the chain tells us exactly which generation event produced it, who approved it, what the oversight agent saw at the time, who reviewed any flags, and what the source content was. Forensic completeness is the structural guarantee — not a policy promise.

---

## What's next

With Orders 1–3 live, the v0.1 architecture is complete. Future work is v0.2+ extensions, not core wiring:

- **Real email send** via Gmail API (Phase 3 deliverable per Plan §5.4). The Send button currently writes to `comms_history` + `audit_log`; v0.2 wires the actual outbound.
- **Response / outcome tracking** that feeds reply rates and meeting-set rates back into Comms History so the Outreach generator can learn from what worked.
- **HubSpot CRM integration** (blocked on Dave's workspace access).
- **Strategy-Oversight → Strategy-Dev feedback loop.** Today the two agents are independent: Oversight flags drift, Strategy Dev edits the source-of-truth. The natural next step is auto-suggesting Strategy.md edits when Oversight flags repeatedly fire on the same capability gap — Reviewer still gates approval, but the Ops Team Member's draft starts pre-populated with what the system already knows is missing.
- **Investor-side replication.** Today the engine runs on the client-acquisition side. Once the calibration is proven, the same flow replicates to investor outreach.

---

## Bottom line

The Revenue Engine is a learning, self-auditing, human-in-the-loop outreach system with a living strategic source-of-truth. Every claim is grounded by construction, every approval is recorded, every flagged drift is surfaced and resolvable, every regeneration preserves what came before, and the canonical Strategy.md document evolves through a versioned Reviewer-approved workflow rather than living as a frozen extract. The May 6 architecture diagram is now end-to-end wired.

---

*Generated May 9, 2026 — main `af74e69`. Source: Strategic_Revenue_Engine spec series + production deploy.*
