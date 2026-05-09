# Strategic Revenue Engine: Deferred Items

**Companion to:** Strategic_Revenue_Engine_Plan.md
**Author:** Sam Shamber
**Date:** May 6, 2026 (original); **post-build review May 9, 2026**
**Status:** **Historical pre-meeting tracker.** As of May 9, 2026 the v0.1 build is complete — all three Orders shipped to production (main `af74e69`). The Phase 0 → Phase 4 work this document was originally framed against has happened. Items below are still useful as a research backlog for v0.2+, but the "deferred until Steve confirms direction / when Phase X starts" framing is now outdated. Treat references to Phase 0 / Phase 1 below as historical context, not active sequencing — current status lives in `Strategic_Revenue_Engine_Whats_Live.md`.

---

## What this document is

A tracker for items the Perplexity research extension surfaced that are real, well-sourced, and worth doing: but are not in the current revision of the Strategic Revenue Engine Plan because they are second-pass content rather than pre-meeting-with-Steve content.

The principle: the version of the plan walking into the next Steve meeting should be tight on the Steve-facing decisions (§3 examples, §7 open questions, §9 strategic case). Schema expansions, regulatory pre-send gates, and long vendor-list additions all turn the plan into a directory and dilute the strategic message. They go in once Steve confirms direction.

Each deferred item below has:

- **What it is**: the addition itself
- **Why it was deferred**: why it is not in the current revision
- **When to add**: the trigger that pulls it back in
- **Source**: where in the research extension it came from

---

## Section 6.1: Strategy.md schema expansion (11 new blocks)

**What it is.** The current §6.1 schema lists 9 foundational blocks (company snapshot, capabilities, differentiators, two ICPs, pricing posture, reference customers, voice and tone, compliance and privacy boundaries). The research extension recommends adding 11 more blocks, all grounded in published B2B sales frameworks (MEDDPICC, Command of the Message, Forrester Wave, Gartner MQ, IDC MarketScape):

1. Win/Loss Intelligence block
2. Competitive Landscape block (separate from Differentiators)
3. Buying Committee Map per ICP role (MEDDPICC roles: Champion, Economic Buyer, Decision Criteria owner, Decision Process owner, Pain owner)
4. SLA Commitments per service line
5. Contract Paper Preference + MSA URL
6. Positive Business Outcomes (PBO) matrix per capability with metric and timeframe
7. Proof point schema (outcome + metric + timeframe + reference customer)
8. Reference visibility classification (public / private / do-not-name)
9. Roadmap horizon (6-month / 12-month / 3-year capability horizon)
10. Technographic ICP overlay (target tech stack: HubSpot vs. Salesforce, Outreach vs. Salesloft)
11. Procurement identity block (UEI, CAGE code, NAICS code, if league-association procurement is in scope)

**Why deferred.** Schema expansion is content for the artifact file the Strategy Dev Agent maintains. It does not affect Steve's decisions in the next meeting (standalone vs feature, naming, client-first vs investor-first, resource commitment, anchor target, approval ceiling). Adding 11 schema rows now turns §6.1 into a heavier ask without changing what Steve has to decide.

**When to add.** Pulled forward at the start of Phase 0, once Steve confirms direction. Becomes the schema starter Strategy Dev Agent uses for the v1.0 Strategy.md.

**Source.** Research extension §6.1.

---

## Section 6.3: Pre-send compliance gate

**What it is.** The current §6.3 lists who approves outreach. The research extension recommends adding a "what is checked at approval" pre-send gate covering:

- **CAN-SPAM compliance**: physical address, accurate from/subject lines, working unsubscribe within 10 business days. FTC penalty up to $53,088 per email.
- **GDPR Legitimate Interest Assessment (LIA)**: per campaign segment, not once globally; required for any EU contact in the target list.
- **CCPA**: the B2B exemption ended January 1, 2023; all California-resident B2B contacts now have full CCPA rights.
- **CASL** (Canadian): explicit consent requirement, separate from GDPR.
- **EU AI Act Article 50** (effective August 2, 2026): disclosure requirement for AI-generated content directed at EU recipients, with a human-review carve-out.
- **Capability grounding**: every claim in the outreach traces back to Strategy.md (anti-hallucination, anti-impersonation gate; the lesson from 11x.ai).
- **Email-infrastructure**: SPF + DKIM + DMARC alignment, RFC 8058 one-click unsubscribe, complaint rate below 0.10%.

**Why deferred.** This is Phase 0 governance work, not Steve-facing strategy. The current §6.3 already captures the principle (no autonomous send, human approval gate). The detailed pre-send checklist is the operational implementation of that principle.

**When to add.** Pulled forward in Phase 0 before any Outreach.md is sent. The EU AI Act Aug 2, 2026 effective date is a calendar item to track regardless.

**Source.** Research extension §6.3.

---

## Section 6.4: Integration tooling expansions

**What it is.** Two service categories not in the current §6.4:

- **Email warm-up service**: Lemwarm, Warmbox, Mailreach. Standard for any new outbound subdomain ramping deliverability.
- **List-hygiene / verification service**: NeverBounce, ZeroBounce, Kickbox. Required to keep bounce rates below ~2% to avoid sender-reputation damage.

**Why deferred.** Tool-category additions, not strategic decisions. They live alongside the existing HubSpot, DeepIntel, and outbound-email-tool integration points and become real once Phase 0 picks the outbound stack.

**When to add.** Pulled forward when the outbound email tool is selected (Phase 0).

**Source.** Research extension §6.4.

---

## Section 6.5: Privacy boundary mapped to regulatory frameworks

**What it is.** A sentence noting that Steve's company-level privacy boundary is more restrictive than CAN-SPAM but less restrictive than GDPR's consent regime. Any EU-directed outreach requires a separate review.

**Why deferred.** The current §6.5 hard rule is correct and should be preserved verbatim. The regulatory mapping is implementation detail that becomes relevant once an EU pilot is on the table.

**When to add.** Before any EU-directed outreach is generated.

**Source.** Research extension §6.5.

---

## Section 3.1: Sales-engagement vendor expansion

**What it is.** Four vendors not in the current §3.1 table:

- **Artisan AI**: autonomous AI BDR, raised funding 2024, similar positioning to 11x but distinct product
- **Cognism**: B2B prospecting + GDPR/CCPA-compliant data, stronger EU coverage than Apollo
- **HubSpot Breeze**: outcome-based pricing for AI agents; relevant because Dave's domain is HubSpot
- **Salesforce Agentforce SDR**: Salesforce's agentic BDR layer, relevant if any account already runs Salesforce

**Why deferred.** Adding four more vendors to §3.1 turns the table into a directory. The three Steve-facing changes already made (Salesloft + Clari merger, 11x.ai cautionary, the seven §3.4 row updates) carry the strategic weight.

**When to add.** When a build-vs-buy decision per §3 category is run in Phase 0, the Cognism (GDPR data) and Salesforce Agentforce SDR (CRM-native) options are the most relevant additions.

**Source.** Research extension §3.1.

---

## Section 3.2: Revenue-intelligence vendor refresh

**What it is.** Two refreshes and three additions:

- **Refresh Gong row** to "Revenue AI Operating System + 18 agents launched April 2025 + Gartner MQ leader for Revenue Action Orchestration December 2025." Source doc currently treats Gong as "call recording + deal-risk scoring": that is roughly a year stale.
- **Refresh Chorus row** with caveat acknowledging ZoomInfo financial pressure (workforce reductions, NRR pressure): risk that Chorus may not be a stable third-party dependency.
- **Add Clari Copilot** (formerly Wingman): Clari's conversation-intelligence layer, now bundled with Salesloft post-merger.
- **Add Avoma**: meeting intelligence + conversation analysis, lower-tier pricing than Gong.
- **Add Salesforce Einstein Conversation Insights / Agentforce**: embedded in Salesforce CRM.

**Why deferred.** §3.2 is correctly framed as "Phase 0 deferral" (heavy infrastructure, expensive, not first-priority). Refreshing the Gong row matters when conversation intelligence becomes a real Phase 4+ decision. Until then, the directional framing is correct enough.

**When to add.** When conversation intelligence becomes a real build-vs-buy question (Phase 4+).

**Source.** Research extension §3.2.

---

## Section 3.3: Investor-tools vendor expansion

**What it is.** Vendor additions and pricing footnotes:

- **DocSend pricing footnote**: Personal tier ~$15/mo, Standard ~$65/mo (verify before each meeting since pricing pages refresh frequently)
- **Affinity row update**: Affinity launched Affinity Sourcing in November 2025; this changes the "VC-side tool, not founder-side" critique
- **PitchBook pricing footnote**: $12K to $30K+/year range, gated
- **Crunchbase Pro pricing footnote**: $29/user/month annual
- **Add SportsTechX**: sports-tech-specific data layer, free tier available, more sports-specific than PitchBook for early-stage sports tech
- **Add Harmonic, Tracxn, CB Insights, DealCloud, 4Degrees, Attio, Carta**: alternative investor data and CRM layers

**Sapphire Sport correction.** Sapphire Sport spun out and rebranded as 359 Capital in November 2025 with $300M AUM. Not in the current plan body, but relevant for Phase 0 investor-list work: any working investor list referencing "Sapphire Sport" needs the rename.

**Why deferred.** Investor-side ICP work is Phase 5 by current sequencing (client side first). Most of these tools become real choices when the investor side activates. The Sapphire Sport rename is the only correction with a near-term touchpoint, since any informal investor list Sam maintains should already use the new name.

**When to add.** Phase 0 if Steve picks an investor data source now (open question 14 in §7); otherwise Phase 5.

**Source.** Research extension §3.3.

---

## Section 3.4: Sports-business-specific secondary additions

**What it is.** Vendor additions beyond the seven Two-Circles / KORE / SponsorUnited / Hookit / Relo / Elevate / WolfCycle rows already added:

- **SponsorCX**: raised $4.6M Series A April 2025; sponsorship workflow + CRM
- **Anvara**: $3.1M seed February 2026; programmatic sponsorship marketplace (different model: marketplace, not outreach)
- **Trajektory**: sponsorship valuation analytics
- **SponsorPulse**: sponsorship-fit scoring across industries
- **Nielsen Sports**: measurement at the high end (overlaps Relo)
- **Note on Sports Innovation Lab**: acquired by Genius Sports September 2025; meaningful consolidation in fan-data analytics adjacent to outreach

**Why deferred.** The current §3.4 already added the seven highest-leverage rows. Adding five more creates a directory and dilutes the strategic message that Two Circles is the entity to watch. These are second-pass §3.4 additions for the post-Steve revision.

**When to add.** After Steve confirms direction and the plan moves to engineering kickoff. The full sports-tech competitor map becomes a Strategy.md asset (Competitive Landscape block) rather than a §3.4 table.

**Source.** Research extension §3.4.

---

## Section 1: Governance differential note

**What it is.** One sentence acknowledging that "investor" governance differs from "client" governance, with the specifics deferred to the Reg D 506(b) vs 506(c) question (now open question 11 in §7).

**Why deferred.** The §7 question was added; the §1 framing sentence is the second-pass tightening. Doable in 30 seconds but not Steve-facing.

**When to add.** Next revision after Steve answers the Reg D question.

**Source.** Research extension §1.

---

## Section 4: Architecture clarifications

**What it is.** Three small additions:

- Reconciling sentence between §4.4 and §6.3 making clear that "no human in the loop on every generation" applies to drafting, not sending. Avoids engineering building on the assumption of auto-send.
- Note in §4.5 that the DeepIntel data-layer dependency is itself a dependency to manage (already partially captured in §9 bullet 3 update).
- Add Comms History database as an explicit line item in §4.6's "net new" list.

**Why deferred.** Internal-consistency tightening, not Steve-facing. Once Steve confirms standalone-vs-feature, the architectural clarifications matter for Jason and engineering, not for the Steve conversation.

**When to add.** Engineering kickoff revision.

**Source.** Research extension §4.

---

## Section 5: Phase 0 build-vs-buy decision per category

**What it is.** Adding a Phase 0 task: "Per-category build-vs-buy decision based on §3 pricing benchmarks." Converts §3 from a research artifact into an actionable Phase 0 deliverable.

**Why deferred.** Build-vs-buy is downstream of Steve confirming the build at all. Pulling it forward presupposes the answer.

**When to add.** Phase 0, immediately after Steve confirms standalone-vs-feature.

**Source.** Research extension §5.

---

## Section 9: One-page architecture visual

**What it is.** A one-page visual of the architecture from §4, plus a one-page build-vs-buy slide per §3 category. Both are §8-step prep items the research extension recommended adding.

**Why deferred.** These are slide / visual deliverables, not document-revision items. They live as separate artifacts for the Steve meeting itself.

**When to add.** Before the next Steve meeting if time permits; otherwise during the engineering kickoff.

**Source.** Research extension §8.

---

## Risk vectors not currently elevated to §2

**What it is.** Three risk vectors flagged in the research extension §2:

1. **Engineering distraction risk**: internal AI tooling consumes more engineering capacity than projected (HIGH).
2. **Hallucination in a finite sports-buyer universe**: one bad email circulates in a closed network of a few hundred to a thousand prospects (HIGH; sports-specific).
3. **Agency tools commoditize first**: Two Circles, Elevate, WolfCycle each building variants internally (MEDIUM).

**Why partially deferred.** Risk 3 (agency timing) is now in §3.5 and §9 as the timing-sensitive moat language. Risks 1 and 2 are now §7 open questions (Q12: engineering capacity protection rule; Q13: hallucination tolerance threshold), but a "could fail because" clause inside §2 with all three named risks is not in the current revision.

**When to add.** Once Steve sets the engineering capacity rule and hallucination threshold (§7 Q12 and Q13), promote both into a §2 risk paragraph.

**Source.** Research extension §2.

---

## What is not deferred: actively in the current revision

For clarity on what was actually changed today versus what is here in this tracker:

- §3.1 Salesloft row updated for Clari merger
- §3.1 11x.ai row reframed as cautionary
- §3.4 expanded from 3 rows to 7 (Two Circles, KORE, SponsorUnited 4.0, Elevate, WolfCycle, Hookit, Relo)
- §3.5 synthesis tightened with timing-risk language
- §5.1 Phase 0 added DMARC/SPF/DKIM + subdomain task
- §7 added 8 new open questions (numbered 11 through 18)
- §9 bullet 2 tightened with Two Circles / Elevate / WolfCycle timing-risk
- §9 bullet 3 tightened with DeepIntel-dependency acknowledgment

---

*Working tracker, originally written as pre-meeting prep for the May 6 Steve+Jason discussion. The Phase 0 → Phase 4 build is now complete (main `af74e69`, May 9, 2026). Items above remain useful as a v0.2+ research backlog; sequencing language should be re-read as historical.*
