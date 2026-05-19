# Strategic Revenue Engine: Overview for Steve (HISTORICAL — May 6, 2026)

> **HISTORICAL DOCUMENT.** This is the pre-implementation overview from the May 6, 2026 strategy meeting. It predates Orders 1 through 5, all of which have since shipped. For the current production state, read **Strategic_Revenue_Engine_Whats_Live.md** and **Strategic_Revenue_Engine_Overview_for_Steve_v2.md**. Retained for historical context: this is the framing that scoped the build.

**Author:** Sam Shamber · **Date:** May 6, 2026 (preserved as-of-meeting)
**Companion docs:** Strategic_Revenue_Engine_Plan.pdf (full plan, 18 pages) · Strategic_Revenue_Engine_Deferred_Items.pdf (second-pass tracker)

---

## The ask, in one line

Build a standalone strategic revenue generation app, branched out of DeepIntel with the Deal Ops module as the foundation. Two-sided engine: client acquisition and investor acquisition, sharing the same underlying components.

## Sam's recommendation

Standalone, client-side first, foundation is the Deal Ops module already shipped in DeepIntel. Treat as a timing-sensitive build: the moat is real today and is at risk on a 12 to 18 month horizon as agency tools commoditize.

---

## The strategic case (3 bullets)

1. **Steve's instinct is right.** Every other AI initiative SportsBiz is investing in (DeepIntel, CVAT QA Agent, DeepScore Judge, the agent harness pattern) makes the existing business more efficient. This one makes the business larger. ROI realizes inside one year if the engine produces one new enterprise client per quarter or accelerates one investor commitment by a quarter.

2. **The category exists; the bundle does not exist as a purchasable product.** Outreach.io, Apollo, Clay, Affinity, Crunchbase, Two Circles (which now owns KORE), SponsorUnited each cover a piece. None bundle the pieces into a sports-business-specific revenue engine that a sports company can buy. Two Circles, Elevate, and WolfCycle are each building variants internally for their agency clients. That window closes if a competitor productizes first.

3. **The Deal Ops module is the foundation, dependency made explicit.** Renewal tracking, escalation, account context, and the recommender layer already shipped in DeepIntel. The Strategic Revenue Engine extends that foundation with the agent layer (Strategy Dev, Research, Sales & BizDev Support) and the artifact files (Strategy.md, Implementation.md, Outreach.mds) per Jason's architecture. We are not starting from zero. The dependency on the DeepIntel data layer is manageable but should be visible.

---

## The market, in four lines

- **Two Circles is the entity to watch.** Acquired KORE Software (October 16, 2024; combined-entity valuation ~$650M) and absorbed Hookit. SBJ reported in August 2025 that Two Circles is internally piloting an AI sponsorship-outreach tool with select clients that is functionally adjacent to what we propose to build.
- **SponsorUnited 4.0 (February 2026)** added Proposal Evaluator and Surface AI, moving from "read-only intelligence" toward outbound-adjacent. The build-vs-partner question reopens for the sponsorship slice specifically.
- **Salesloft is now Clari + Salesloft** (merger announced August 7, 2025; closed December 3, 2025; "Predictive Revenue System").
- **11x.ai is a cautionary case, not a model.** TechCrunch reported March 24, 2025 that 11x listed customer relationships it did not have. Anti-impersonation grounding is now a non-negotiable design principle: every claim in any outreach traces back to Strategy.md.

---

## Six decisions Steve owns coming out of the next meeting

1. **Standalone vs feature in DeepIntel.** Sam's recommendation: standalone (different governance, different approval workflow, different risk profile).
2. **Naming.** Working internal name is "Strategic Revenue Engine." Steve's call.
3. **Client-first, investor-first, or parallel.** Sam's recommendation: client side first (Deal Ops infrastructure already exists; replicate to investor side once engine is calibrated).
4. **Resource and timeline commitment.** Phase 0 is roughly two to three person-weeks; Phase 1 through Phase 3 is roughly six to eight person-weeks beyond that. Steve sets the cap.
5. **Anchor customer or anchor investor.** If there is one transformative target, the engine gets tuned against it first.
6. **Approval workflow ceiling for AI-generated outreach.** The agent never autonomously sends. Steve sets how much agent autonomy is acceptable in drafting.

---

## Four questions Steve must answer before Phase 0 starts

(There are 14 more in the full plan, §7. These four are the ones that change what Phase 0 actually does.)

- **A. Reg D 506(b) vs 506(c) for investor outreach.** 506(b) prohibits general solicitation and limits outreach to pre-existing relationships; 506(c) permits general solicitation but requires accredited-investor verification. Determines whether the engine can draft cold investor outreach at all.
- **B. Engineering capacity protection rule.** What fraction of engineering can be on this build at any one time without DeepIntel slipping? The most common failure mode for internal AI builds is engineering distraction, not the tool itself.
- **C. Hallucination tolerance threshold.** B2B sports is a closed network of a few hundred to roughly a thousand prospects. One outbound email containing a fabricated claim circulates. At what error rate does the engine pull back from outbound generation?
- **D. Posture toward Two Circles.** Two Circles is now simultaneously a competitor (functional analog), an integration target (KORE CRM is inside Two Circles), and the most likely entity to productize this stack first. Compete, integrate, or co-opetition.

---

## What this overview leaves out (and where to find it)

- **Architecture walkthrough** of Jason's five-agent diagram and the Markdown artifact files: full plan §4.
- **Phased build plan** (Phase 0 foundation through Phase 6 Case Study Agent): full plan §5.
- **Phase 0 foundation work** including Strategy.md baseline, two ICPs, case study library, Comms History inventory, approval workflow, and the new DMARC/SPF/DKIM + subdomain isolation step: full plan §5.1.
- **Vendor research across all categories**: full plan §3, with seven competitor rows in §3.4 anchored on Two Circles.
- **Strategy.md schema, ICP starting questions, approval workflow, integration with HubSpot/DeepIntel/email tooling, compliance boundary**: full plan §6.
- **All 18 open questions** including confidentiality posture, deal-announcement scope, AI CoE harness alignment, investor data source, build-vs-partner for sponsorship: full plan §7.
- **What is intentionally not in the plan yet** (MEDDPICC schema expansion, pre-send compliance gate, secondary vendor adds, regulatory framework mapping, Sapphire Sport rename): companion Deferred Items tracker.

---

*Working overview for the Steve conversation. Anchor the discussion on the six decisions and four questions above; bring the 18-page plan into the room as the deeper reference.*
