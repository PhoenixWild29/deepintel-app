# Strategic Revenue Engine: Comms History Layer

**Order:** 1 of 3 (build first, after the v0.1 Revenue Engine prototype is live)
**Author:** Sam Shamber
**Date:** May 6, 2026
**Purpose:** Add the Comms History layer Jason's architecture diagram calls for, so the Strategic Revenue Engine becomes a learning system instead of a one-shot generator.

This is a product spec. It describes what to build. Engineering decisions are the engineer's call.

---

## 0. Read these docs first

Before building anything, read the four canonical docs in this folder:

1. `Strategic_Revenue_Engine_Plan.md` (the 18-page working plan)
2. `Strategic_Revenue_Engine_Overview_for_Steve.md` (the 2-pager)
3. `Strategic_Revenue_Engine_Deferred_Items.md` (what is intentionally not in scope)
4. `Strategic_Revenue_Engine_Prototype_Spec.md` (the v0.1 spec the live Revenue Engine was built against)

These are the only canonical source for the Strategic Revenue Engine concept.

---

## 1. What we are building

A persistent Comms History layer behind the Revenue Engine. Per Jason's architecture diagram, Comms History is the cylinder feeding the Sales & BizDev Support Agent for personalization and pattern learning.

Three additions to the live Revenue Engine:

1. Every approved Outreach.mds gets persisted to Comms History with its prospect link, timestamp, approver, and the artifact hashes already produced by the v0.1 audit chain.
2. The Revenue Engine UI shows a "Previous outreach to this prospect" panel whenever the user picks a prospect that has been touched before.
3. The Sales & BizDev Support Agent (the Outreach generator) reads Comms History for the selected prospect as additional input alongside Strategy.md and Implementation.md.

---

## 2. The three additions

### 2.1 Comms History persistence

Every time the user clicks Send and the approval gate flips to "Approved", a Comms History entry is written. The entry contains everything needed to reconstruct what was sent: the Outreach.mds markdown content, the prospect link, the approver identity, the timestamp, and the hashes from the existing audit chain.

Comms History is independent of the audit log. The audit log records that an approval event happened (forensic). Comms History records what was sent (substantive). Both rows reference the same correlation ID so they can be joined for any forensic query.

If the same prospect gets approved again later, that's a new Comms History entry. The history grows; nothing is overwritten.

### 2.2 "Previous outreach to this prospect" panel

When the user picks a prospect in the Revenue Engine, the UI checks Comms History for prior approved outreach to that prospect (matched by `account_id` when present, else by `item_id` lineage).

If prior outreach exists, a panel appears showing:

- How many prior touches there have been
- The most recent touch with date, approver, and a one-line angle summary
- A "view full history" expansion that lists all prior touches in reverse chronological order, each with its full Outreach.mds markdown viewable

If no prior outreach exists, the panel is hidden. Empty-state should not be a panel; just don't render it.

### 2.3 Comms History feeds the Outreach generator

When the user generates a new Outreach.mds for a prospect that has prior touches, the generator receives a Comms History summary as a third input alongside Strategy.md and Implementation.md.

The Outreach system prompt gets one additional behavior rule:

> If COMMS_HISTORY contains prior outreach to this prospect, the new outreach must not repeat the angle of the most recent prior touch. Build on what came before. Reference the prior touch only if it was responded to; otherwise treat the silence as data and shift angle.

The capability-grounding rule from spec §3 of the Prototype Spec stays untouched. Comms History grounding is additive.

---

## 3. Content rules

- **Comms History is real or absent.** If there is no prior touch for a prospect, the panel does not render and the generator does not get a Comms History input. No fictitious history, no fabricated prior touches.
- **Outreach.mds content is preserved verbatim.** What was approved is what gets stored. Storage is append-only.
- **Prospect identity is the join key.** Use `account_id` when present (the linked account on the prospect signal), else fall back to the `item_id` lineage. Two different signals about the same company should resolve to the same Comms History thread.
- **Persona / approver identity is captured.** Every Comms History entry records who approved it. Required for the audit story Steve cares about.

---

## 4. UI placement

The Revenue Engine tab grows one new pane.

```
+-----------------------------------------------------------------+
| REVENUE ENGINE                                                   |
+-----------------------------------------------------------------+
| [Prospect picker: 3 to 5 real candidates, one selected]         |
+-----------------------------------------------------------------+
| Previous outreach to [Company Name]                              |
| 2 prior touches. Most recent: April 3, 2026, by Sam Shamber.    |
| Angle: "Funding round signal, sponsorship-fit pitch."           |
| [view full history ▾]                                            |
+-----------------------------------------------------------------+
| Strategy.md     | Implementation.md  | Outreach.mds              |
+-----------------------------------------------------------------+
| Approval gate                                                    |
+-----------------------------------------------------------------+
```

The Previous-outreach pane only shows when prior touches exist. Otherwise the layout is identical to v0.1.

---

## 5. Why this layer matters

This is the layer that makes the §9 strategic-case bullet "the engine learns from what worked" actually true. Without Comms History, the third email to a prospect looks identical to the first. With Comms History, every outreach is informed by every prior touch.

It's also the layer that makes the eventual Phase-3 send capability safe. When real send is wired, response and outcome data flow back into Comms History; the engine measures itself against actual reply rates and meeting-set rates, which is what the §5.4 deliverable in the Plan specifies.

For Steve and Jason: this is the missing cylinder from Jason's diagram, now wired.

---

*End of spec. Build after the v0.1 Revenue Engine prototype is live; build before Order 2 (Strategy Oversight Agent) and Order 3 (Strategy Dev Agent).*
