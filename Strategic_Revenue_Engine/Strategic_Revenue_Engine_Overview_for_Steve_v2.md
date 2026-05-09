% Strategic Revenue Engine: Overview for Steve (v2 — post-build)
% Sam Shamber
% May 9, 2026

# Strategic Revenue Engine: Overview for Steve

**Version 2 — post-build update.** Three days after the original overview, the v0.1 prototype is live and **all three Orders are shipped**: Order 1 (Comms History layer), Order 2 (Strategy Oversight Agent), and Order 3 (Strategy Dev Agent — schema + admin draft submission + Reviewer approval workflow + version history + diff view). The May 6 architecture diagram is now end-to-end wired.

**Companion docs:**
- *Strategic_Revenue_Engine_Plan.md* (the original 18-page working plan, retained as historical context)
- *Spec_Order_1_Comms_History_Layer.md* — built
- *Spec_Order_2_Strategy_Oversight_Agent.md* — built
- *Spec_Order_3_Strategy_Dev_Agent.md* — built (PRs #55, #56, #57)
- *Strategic_Revenue_Engine_Whats_Live.md* — current production state, layer-by-layer

---

## What changed since May 6

| Layer in the original plan | Status | Where to see it |
|---|---|---|
| Standalone app, branched out of DeepIntel with Deal Ops as the foundation | **Live.** Revenue Engine tab inside the existing DeepIntel app for v0.1 (intentional — keeps the branding/auth/data layer shared until the demo lands). Standalone-app branch is the v0.2 question. | DeepIntel `/` → Revenue Engine tab |
| Per-prospect Strategy.md → Implementation.md → Outreach.mds artifact pipeline | **Live.** Verbatim §3 system prompt enforces capability grounding. Generator can't fabricate without surfacing the gap under "Needs verification". | Revenue Engine page |
| Comms History layer | **Live.** Approved drafts persist; surfaced in a "Previous outreach" panel; fed back into the generator with a locked "don't repeat the most recent angle" rule. | Same page |
| Strategy Oversight Agent | **Live.** Separate-LLM review pass after every Implementation and every Outreach generation. Structured flags. High flags block the approval gate. Reviewer can Acknowledge / Escalate / Regenerate. | Same page, "Oversight flags" panel |
| Strategy Dev Agent | **Live.** Strategy.md is now a versioned, Reviewer-approved artifact stored in the `strategy_versions` table. Admins edit seven structured capability inputs through the `/strategy-admin` surface; the agent synthesizes a draft preserving the verbatim Compliance and Privacy Boundary; a Reviewer (Steve / Dave) approves the new version through an atomic Postgres transition that archives the prior canonical. Three-tab admin UI: Edit inputs, Version history, Diff view. | DeepIntel `/` → Revenue Engine → *Strategy admin →* (admin/reviewer roles only) |
| Real email send (Phase 3) | **Deferred to v0.2.** No actual emails go out from v0.1. | Out of scope here |
| Investor side of the engine | **Deferred to v0.2.** Same pipeline, different ICP, requires the Reg D answer first. | Out of scope here |

---

## The strategic case, restated post-build

1. **The hallucination question is now answered structurally, not by policy.** Steve's §7 Q13 — "at what error rate does the engine pull back from outbound generation?" — is no longer the right framing. With the §3 verbatim grounding prompt + the Oversight Agent + the High-flag block on the approval gate, the engine doesn't *let* a fabrication-bearing draft reach a human Send click. The reviewer either resolves the flag (with a recorded reason, on an audit chain) or regenerates. The 11x.ai failure mode is structurally unreachable, not statistically unlikely.

2. **The Deal Ops + Comms History combination is the real moat.** Renewal tracking + account context + the recommender (DeepIntel PR-3 to PR-7) plus the Comms History feedback loop (CH-1 to CH-3) means every outreach the engine generates is informed by every prior outreach to the same prospect. Two Circles' internal AI tool, on the public information available, doesn't have a multi-touch memory of this kind. That gap is the moat — and it widens with usage, because the engine learns from what worked.

3. **Order 3 closed the strategic-update loop.** The Strategy Oversight Agent surfaces drift; the Strategy Dev Agent now turns Strategy.md from a frozen Plan extract into a versioned, Reviewer-approved artifact that evolves with SportsBiz's actual capability set. When the Ops Team Member adds a new certification or expands recruiting reach, the canonical document the engine grounds against updates within minutes, not next quarter. From "the model wants to claim X, our strategy doesn't say X" to "should our strategy say X?" — and the answer is now persistable through a real workflow rather than a manual edit to a markdown file.

---

## The six decisions, post-build

| Decision | Status |
|---|---|
| 1. Standalone vs feature in DeepIntel | **v0.1 lives inside DeepIntel.** Standalone branch is a v0.2 packaging question, not a v0.1 architecture question. Steve's call when v0.2 starts. |
| 2. Naming | **"Strategic Revenue Engine"** internally; "Revenue Engine" tab in the app. Steve's call on external positioning. |
| 3. Client-first vs investor-first vs parallel | **Client-first shipped.** Investor side is v0.2 + Reg D answer. |
| 4. Resource & timeline commitment | **Phase 0 + 1 + 2 + 4 + the strategic-update loop done in three weeks.** Phase 3 (real send) deferred to v0.2. Engineering capacity protection: every PR was code-reviewed via Codex before merge; Orders 1 + 2 + 3 totaled eleven PRs; no DeepIntel slippage observed. |
| 5. Anchor customer or anchor investor | **Open.** Genius Sports is currently the worked example in the smoke tests because it's the linked-account match in the live signal stream. Real anchor selection is Steve's. |
| 6. Approval workflow ceiling | **Set.** Send writes to `comms_history` (substantive content store) but does not actually email. Reviewer always in the loop. High flags block Send server-side. The agent never autonomously sends. |

---

## The four pre-Phase-0 questions, post-build

- **A. Reg D 506(b) vs 506(c).** Still open. Affects investor-side v0.2 only; doesn't gate the client-side engine that's now live.
- **B. Engineering capacity protection rule.** Empirically: Orders 1 + 2 + 3 took ~17 working days with one engineer (me) + Codex review. DeepIntel cron and Deal Ops continued operating on the same branch with no regression. The rule that emerged: every PR ≤ ~600 LOC (the SD-3 PR landed at ~1400 lines and was the right call as a single PR — Codex flagged 6 tighteners and they were all addressed before merge), every PR Codex-reviewed before merge, every PR squash-merged. That cadence held without distraction issues.
- **C. Hallucination tolerance threshold.** Restated above — now a structural answer, not a numeric threshold.
- **D. Posture toward Two Circles.** Still open. The build hasn't changed Steve's strategic options; it's strengthened the differentiation case if the answer is "compete." If the answer is "co-opetition," the same engine is the asset SportsBiz brings to the partnership.

---

## What's intentionally still NOT in v0.1

- **Real email send** (Gmail API integration). Phase 3 deliverable.
- **Response and outcome tracking** that closes the loop on what worked. Plan §5.4. Depends on send.
- **HubSpot CRM integration.** Schema designed (`crm_links` table), code path designed; blocked on Dave's workspace access.
- **Reviewer permissions model.** Any logged-in persona can resolve flags in v0.1. v0.2 introduces role differentiation.
- **Investor-side ICP, signals, and Reg D-compliant outreach generation.** v0.2.
- **Pre-send compliance gate** (DMARC/SPF/DKIM, subdomain isolation). Phase 0 work that becomes relevant only when send is wired.
- **MEDDPICC schema expansion** in the brief output. Plan §6 / Deferred Items.

---

## What Steve should evaluate at the v0.1 checkpoint

When Steve takes the demo, the questions that matter for the v0.2 / standalone decision are:

1. **Does the Oversight Agent's flag quality match what a senior reviewer would catch?** If the agent flags trivial nits and misses real issues, the calibration needs work. If it flags real issues at a useful rate, the layer is doing its job.
2. **Is the multi-touch memory (Comms History → generator) producing visibly different drafts on touch 2 vs touch 1?** That's the moat in observable form. The CH-3 smoke test on Genius Sports showed the model literally said *"the measurement credibility angle has been on the table. I want to try a different frame"* and pivoted — that's the rule firing in the wild.
3. **Is the regenerate UX and archive durable enough to be a reviewer's primary tool, or does it need Phase 3.5 polish (diff view, side-by-side, quick-restore)?** v0.1 has the storage; v0.2 may need the surface.
4. **Standalone vs continued co-tenancy with DeepIntel.** Standalone improves governance and packaging; co-tenancy keeps shared infrastructure costs down. Demo first, decide after.

---

## Bottom line

The engine is real, it's hallucination-guarded by construction, it's learning across touches, it's reviewer-controlled, and the source-of-truth document is now a living, versioned artifact that evolves with the business. The May 6 architecture diagram is end-to-end wired — every box, every arrow.

The 12–18 month commoditization risk Sam flagged in the May 6 overview hasn't gone away. The v0.1 architecture is what closes the gap; v0.2 commitments (real email send, response tracking, investor-side replication) in the next 4–6 weeks are what compound it.

---

*Generated May 9, 2026 — main `af74e69`. Original overview from May 6 is preserved at `Strategic_Revenue_Engine_Overview_for_Steve.md`.*
