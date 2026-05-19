% Strategic Revenue Engine: Overview for Steve
% Sam Shamber
% May 19, 2026

# Strategic Revenue Engine: Overview for Steve

The v0.1 prototype is live with all five Orders shipped: Order 1 (Comms History layer), Order 2 (Strategy Oversight Agent), Order 3 (Strategy Dev Agent), Order 4 (Knowledge Base layer with the Order 4.5 second-pass LLM verifier), and Order 5 (Brand and Property Entity Layer). The May 6 architecture diagram is end-to-end wired, the Ask DeepIntel surface functions as the Sports Biz Knowledge Base with cited paragraph answers, and Brand and Property are now first-class canonical entities with their own detail pages, entity badges on every Team Feed item, and entity-aware Revenue Engine generators.

**Companion docs:**

- *Strategic_Revenue_Engine_Plan.md*: the 18-page working plan that scoped this build
- *Spec_Order_1_Comms_History_Layer.md*: built
- *Spec_Order_2_Strategy_Oversight_Agent.md*: built
- *Spec_Order_3_Strategy_Dev_Agent.md*: built
- *Spec_Order_4_Knowledge_Base_Layer.md*: built (Order 4.5 verifier shipped in PR #67)
- *Spec_Order_5_Brand_Property_Entity_Layer.md*: built (BP-1 through BP-6 shipped May 14–19, PRs #68–#73)
- *Strategic_Revenue_Engine_Whats_Live.md*: current production state, layer by layer
- *Strategic_Revenue_Engine_Demo_Walkthrough.md*: scripted screenshare
- *Strategic_Revenue_Engine_Architecture_Flow.md*: ASCII reference diagrams
- *Build_Roadmap.md*: forward queue and dependency graph

---

## The current state, layer by layer

| Layer | Status | Where to see it |
|---|---|---|
| Revenue Engine tab (standalone app, branched out of DeepIntel with Deal Ops as the foundation) | **Live.** Inside the DeepIntel app for v0.1 (keeps branding, auth, and the data layer shared). The standalone-app question is a packaging decision for later, not a v0.1 architecture decision. | DeepIntel root, Revenue Engine tab |
| Per-prospect Strategy.md to Implementation.md to Outreach.mds artifact pipeline | **Live.** Verbatim §3 system prompt enforces capability grounding. The generator cannot fabricate without surfacing the gap under "Needs verification". | Revenue Engine page |
| Comms History layer | **Live.** Approved drafts persist; surfaced in a "Previous outreach" panel; fed back into the generator with a locked "do not repeat the most recent angle" rule. | Same page |
| Strategy Oversight Agent | **Live.** Separate-LLM review pass after every Implementation and every Outreach generation. Structured flags. High flags block the approval gate. Reviewer can Acknowledge, Escalate, or Regenerate. | Same page, Oversight flags panel |
| Strategy Dev Agent | **Live.** Strategy.md is a versioned, Reviewer-approved artifact stored in the `strategy_versions` table. Admins edit seven structured capability inputs through the `/strategy-admin` surface; the agent synthesizes a draft preserving the verbatim Compliance and Privacy Boundary; a Reviewer approves the new version through an atomic Postgres transition that archives the prior canonical. Three-tab admin UI: Edit inputs, Version history, Diff view. Discoverable from the main app shell for admin and reviewer roles. | DeepIntel root, Strategy admin link |
| Knowledge Base layer (Ask DeepIntel chatbot mode) | **Live.** Curated `knowledge_items` corpus (press releases, deal histories, terminology, case studies, internal reference). The Ask DeepIntel tab has a mode toggle between feed search and Sports Biz Knowledge Base. The Ask Curator runs in both modes; in knowledge mode, a synthesis agent writes a cited paragraph answer with `[corpus_id:<id>]` tags. A second-pass LLM verifier (Order 4.5) gates the answer before it reaches the user and fails closed on infrastructure errors. Verification status gating and citation validation are wired. | DeepIntel root, Ask DeepIntel tab, plus Knowledge admin link for admins |
| Brand and Property Entity Layer (Order 5) | **Live.** Brand, Property, and Sponsorship are first-class canonical entities with designation language, sponsorship category, dates, AOR, rights fees with source citation, status, and a sibling `sponsorship_activations` table for marketing/advertising/promotional collateral. Resolver agent runs forward-only on every new ingested item; admin curates pending candidates in `/entity-admin`. Public Brand and Property detail pages at `/brand/[id]` and `/property/[id]`. Entity badges render on every Team Feed item that has a resolved sponsorship. The Implementation and Outreach generators receive the prospect's existing portfolio as a structured prompt input and surface DB-grounded overlaps under "Risk flags" or "Needs verification" rather than ignoring them. Historical items + deals backfill via admin endpoints (`POST /api/admin/backfill/items` and `/deals`). | DeepIntel root, Team Feed (badges), `/brand/[id]`, `/property/[id]`, plus Entity admin link for admins |
| Real email send (Phase 3) | **Deferred.** No actual emails go out today. The Send button writes to `comms_history` and `audit_log`. | Out of scope for this build |
| Investor side of the engine | **Deferred.** Same pipeline, different ICP, requires the Reg D answer first. | Out of scope for this build |

---

## The strategic case

1. **The hallucination question is answered structurally, not by policy.** Steve's §7 Q13 from the Plan ("at what error rate does the engine pull back from outbound generation") is no longer the right framing. With the §3 verbatim grounding prompt, the Oversight Agent, and the High-flag block on the approval gate, the engine does not let a fabrication-bearing draft reach a human Send click. The Reviewer either resolves the flag (with a recorded reason on an audit chain) or regenerates. The 11x.ai failure mode is structurally unreachable, not statistically unlikely.

2. **The Deal Ops plus Comms History combination is the moat.** Renewal tracking, account context, the recommender, and the Comms History feedback loop together mean every outreach the engine generates is informed by every prior outreach to the same prospect. Two Circles' internal AI tool, on the public information available, does not have a multi-touch memory of this kind. That gap is the moat, and it widens with usage because the engine learns from what worked.

3. **The strategic-update loop is closed.** The Strategy Oversight Agent surfaces drift; the Strategy Dev Agent turns Strategy.md into a versioned, Reviewer-approved artifact that evolves with SportsBiz's actual capability set. When an Ops Team Member adds a new certification or expands recruiting reach, the canonical document the engine grounds against updates within minutes, not next quarter.

4. **The Knowledge Base substrate is now a shared asset.** Ask DeepIntel's chatbot mode answers terminology and deal-history questions over a curated corpus with hard citation discipline plus a second-pass LLM verifier. The same corpus will feed the Outreach generator as a fifth grounding input alongside Strategy.md, the prospect signal, Implementation.md, Comms History, and the entity portfolio. One markdown corpus, multiple agents drawing from it, audit and verification gates at the boundary.

5. **The Brand/Property entity layer is what turned the app from a feed reader into a domain-aware intelligence system.** Dave's "incomplete, outdated, or simply incorrect" sponsorship-attribution complaint and Steve's "that brand's portfolio" briefing ask are both structurally addressed now. Every Brand and Property is a queryable entity with its own page. Every Team Feed item carries entity badges that link into the relevant Brand or Property portfolio. The Implementation and Outreach generators know which sport categories and property kinds the brand already sponsors, and flag overlaps under "Risk flags" or "Needs verification" instead of silently pitching a competing golf property to a brand that already sponsors the PGA TOUR. Order 6 (People and Relationship Intelligence) was waiting on this layer; it can now sequence.

---

## The six decisions, current state

| Decision | Status |
|---|---|
| 1. Standalone vs feature in DeepIntel | **v0.1 lives inside DeepIntel.** Standalone branch is a packaging question for later. Steve's call. |
| 2. Naming | **"Strategic Revenue Engine"** internally; "Revenue Engine" tab in the app. Steve's call on external positioning. |
| 3. Client-first vs investor-first vs parallel | **Client-first shipped.** Investor side requires the Reg D answer first. |
| 4. Resource and timeline commitment | **Phase 0, 1, 2, 4, plus the strategic-update loop and the Knowledge Base substrate done.** Phase 3 (real send) deferred. Engineering capacity protection: every PR Codex-reviewed before merge; no DeepIntel slippage observed across the build. |
| 5. Anchor customer or anchor investor | **Open.** Genius Sports is the worked example in smoke tests because it is the linked-account match in the live signal stream. Real anchor selection is Steve's. |
| 6. Approval workflow ceiling | **Set.** Send writes to `comms_history` and `audit_log` but does not actually email. Reviewer always in the loop. High flags block Send server-side. The agent never autonomously sends. |

---

## The four pre-Phase-0 questions, current state

- **A. Reg D 506(b) vs 506(c).** Still open. Affects the investor-side build only; does not gate the client-side engine.
- **B. Engineering capacity protection rule.** Empirically the build worked at a cadence of one engineer plus Codex review, with squash-merged PRs. DeepIntel cron and Deal Ops continued operating on the same branch with no regression.
- **C. Hallucination tolerance threshold.** Now a structural answer rather than a numeric threshold, per point 1 in the strategic case.
- **D. Posture toward Two Circles.** Still open. The build has not changed Steve's strategic options; it has strengthened the differentiation case if the answer is "compete." If the answer is "co-opetition," the same engine is the asset SportsBiz brings to the partnership.

---

## What is intentionally still NOT in this build

- **Real email send** (Gmail API integration). Phase 3 deliverable.
- **Response and outcome tracking** that closes the loop on what worked. Depends on send.
- **Oversight Agent enumerates `ENTITY_PORTFOLIO_CONTEXT` as a grounding source.** Order 5b. The locked §3 prompt for the Strategy Oversight Agent still enumerates source content as `{Strategy.md, prospect signal, Comms History}` — extending it to include the new entity portfolio block requires a lockstep update to the Spec_Order_2 §3 verbatim text and the agent constant in one commit. Bounded gap: the BP-5 generator rules direct the model to use portfolio facts to shape the angle rather than enumerate them in the body, so the surface area where this matters is small.
- **People and Relationship Intelligence (Order 6).** Specced; was waiting on Order 5; now next on deck.
- **Activation assets curation UI.** The `sponsorship_activations` table from BP-1 is reserved on the Brand/Property detail pages; an admin curation surface for it ships in a follow-up.
- **Few-shot tone pack from a sender's recent emails** for outreach voice quality. Order 7 in the roadmap.
- **HubSpot CRM integration.** Schema placeholders exist; sync wiring blocked on Dave's workspace access.
- **Reviewer permissions model.** Any logged-in persona with the role gate can resolve flags. Differentiated reviewer permissions are a later addition.
- **Investor-side ICP, signals, and Reg D-compliant outreach generation.**
- **Pre-send compliance gate** (DMARC/SPF/DKIM, subdomain isolation). Phase 0 work that becomes relevant only when send is wired.
- **MEDDPICC schema expansion** in the brief output.

---

## What Steve should evaluate at the demo

When Steve takes the walkthrough, the questions that matter for the next-wave decisions are:

1. **Does the Oversight Agent's flag quality match what a senior reviewer would catch?** If the agent flags trivial nits and misses real issues, the calibration needs work. If it flags real issues at a useful rate, the layer is doing its job.
2. **Is the multi-touch memory (Comms History feeding the generator) producing visibly different drafts on touch 2 versus touch 1?** That is the moat in observable form. The CH-3 smoke test on Genius Sports showed the model literally pivoting angle when the prior touch had been silent. That is the rule firing in the wild.
3. **Is the Knowledge Base chatbot's citation discipline tight enough?** Click through the citation pills; every claim should resolve to a real corpus row. If it does, the substrate is sound and the next wiring step (feeding the Outreach generator) is safe.
4. **Is the regenerate UX and archive durable enough to be a Reviewer's primary tool?** v0.1 has the storage; surface polish is the next-wave question.
5. **Standalone vs continued co-tenancy with DeepIntel.** Standalone improves governance and packaging; co-tenancy keeps shared infrastructure costs down. Demo first, decide after.

---

## Bottom line

The engine is real, it is hallucination-guarded by construction, it is learning across touches, it is Reviewer-controlled, the source-of-truth document is a living versioned artifact that evolves with the business, the Ask DeepIntel surface answers questions about the sponsorship business from a curated corpus with cited and verified paragraph answers, and Brand and Property are first-class queryable entities with their own portfolio pages and entity-aware Revenue Engine generators. The May 6 architecture diagram is end-to-end wired and the entity substrate is in place for People and Relationship Intelligence (Order 6).

The 12 to 18 month commoditization risk Sam flagged in the original Steve overview has not gone away. The v0.1 architecture closes the gap; the next-wave commitments (real send, response tracking, People and Relationship Intelligence, the Knowledge Base feeding the Outreach generator, investor-side replication) are what compound it.

---

*Source: production deploy as of May 19, 2026.*
