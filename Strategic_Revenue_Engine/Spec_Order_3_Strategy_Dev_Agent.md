# Strategic Revenue Engine: Strategy Dev Agent

**Order:** 3 of 3 (build last, after Comms History Layer and Strategy Oversight Agent are live)
**Author:** Sam Shamber
**Date:** May 6, 2026
**Purpose:** Add the Strategy Dev Agent Jason's architecture diagram calls for. It turns Strategy.md from a static markdown file into a living artifact maintained by an Ops Team Member through structured capability inputs, with versioning and Reviewer approval.

This is a product spec. It describes what to build. Engineering decisions are the engineer's call.

---

## 0. Read these docs first

Before building anything, read the four canonical docs in this folder:

1. `Strategic_Revenue_Engine_Plan.md` (the 18-page working plan)
2. `Strategic_Revenue_Engine_Overview_for_Steve.md` (the 2-pager)
3. `Strategic_Revenue_Engine_Deferred_Items.md` (what is intentionally not in scope)
4. `Strategic_Revenue_Engine_Prototype_Spec.md` (the v0.1 spec the live Revenue Engine was built against)

Plus the prior layers:

5. `Spec_Order_1_Comms_History_Layer.md`
6. `Spec_Order_2_Strategy_Oversight_Agent.md`

---

## 1. What we are building

Per Jason's architecture diagram, the Strategy Dev Agent is the agent that maintains Strategy.md. The Ops Team Member feeds it seven structured capability inputs (Certifications, Locations, Capabilities, Tech stack and tools, Pricing including surge, Recruiting ability, Goals and expectations). The agent synthesizes those inputs into Strategy.md content. A Reviewer approves the result. The approved version becomes the new canonical Strategy.md that every downstream agent grounds against.

Today, the Revenue Engine reads Strategy.md as a static extract from the Plan file. After this layer ships, the Plan-extracted version becomes v0.1 baseline; future versions are produced by the Strategy Dev Agent and approved by Reviewers.

Three additions:

1. An admin surface where an Ops Team Member can enter and edit the seven capability blocks Jason's diagram lists.
2. The Strategy Dev Agent itself, which ingests those structured inputs and emits Strategy.md in the format every downstream agent expects.
3. A version history of Strategy.md with diff view, plus a Reviewer approval workflow that gates which version is current.

---

## 2. The three additions

### 2.1 The seven-block capability input surface

The Ops Team Member sees an admin section (admin role only, restricted) inside the Revenue Engine. Per Jason's diagram, the seven blocks are:

- Certifications
- Locations
- Capabilities
- Tech stack and tools
- Pricing including surge
- Recruiting ability
- Goals and expectations

Each block is a structured input field (text area, list, or appropriate shape per content type). The Compliance and Privacy Boundary content from §6.5 of the Plan is also surfaced as a separate read-only block, sourced verbatim from the canonical Plan; the Ops Team Member cannot edit it because it represents Steve's directive from the May 4 conversation.

Each save creates a Strategy.md draft (not yet current). The Ops Team Member can iterate the inputs as many times as they want before submitting for review.

### 2.2 The Strategy Dev Agent

When the Ops Team Member submits a draft for review, the Strategy Dev Agent runs. It takes the seven structured inputs plus the read-only compliance block and produces a Strategy.md draft in the same shape as the v0.1 baseline:

- §2.1 framing (why this is the highest-leverage app)
- §2.2 framing (why standalone, when applicable)
- §2.3 (two sides, one engine)
- §6.2 (the two ICPs, sourced from inputs the Ops Team Member provides about target customer profile and target investor profile)
- §6.5 (compliance and privacy boundary, verbatim from the canonical baseline)

The agent does not invent content beyond what the seven inputs supply. If an input block is empty, the corresponding section in Strategy.md is empty (or marked "to be defined") rather than padded.

The agent's output is a Strategy.md draft, not the new canonical version. It becomes canonical only after Reviewer approval (§2.3 below).

### 2.3 Version history and Reviewer approval

Every Strategy.md draft and every approved version is preserved. The version history surface shows a list of versions in reverse chronological order, each with:

- Version number (v0.1, v0.2, v1.0; Reviewer assigns)
- Status (draft / approved / archived)
- Author (the Ops Team Member who submitted)
- Approver (the Reviewer who approved, blank for drafts)
- Timestamp
- A diff view comparing this version to the previous approved version (or to v0.1 baseline)

A draft becomes the new canonical Strategy.md only when a Reviewer approves it. The Reviewer's approval action records: who approved, when, with optional notes. Archive is the inverse action: any approved version can be archived, but only by approving a different version as the new canonical.

The Revenue Engine downstream agents (Research Agent for Implementation.md, Sales & BizDev Support Agent for Outreach.mds, Strategy Oversight Agent for flag detection) always read the currently-approved Strategy.md, not drafts.

---

## 3. The Strategy Dev Agent system prompt (verbatim, locked)

The agent uses this system prompt verbatim:

> You are the Strategy Dev Agent for the SportsBiz Strategic Revenue Engine. You take seven structured capability inputs from an Ops Team Member (Certifications, Locations, Capabilities, Tech stack and tools, Pricing including surge, Recruiting ability, Goals and expectations) plus a verbatim Compliance and Privacy Boundary block, and you produce a Strategy.md draft in the canonical shape: §2.1 (why this is the highest-leverage app), §2.2 (why standalone), §2.3 (two sides, one engine), §6.2 (the two ICPs), §6.5 (compliance and privacy boundary).
>
> Hard rules. Do not invent content beyond the seven structured inputs. If a block is empty, mark the corresponding section "to be defined" rather than padding it. Preserve the Compliance and Privacy Boundary block verbatim from the input; never paraphrase, soften, or extend it. Do not add capabilities, certifications, customer relationships, locations, or pricing detail that is not in the inputs. The Strategy.md you produce is the ground-truth source every downstream agent grounds against; if you fabricate here, every Outreach.md downstream inherits the fabrication.
>
> Output Strategy.md as markdown only, no preamble, no JSON.

---

## 4. UI placement

The Revenue Engine grows a new admin section accessible only to admin-role users. The section has three views:

```
+-------------------------------------------------------------------+
| STRATEGY (admin)                                                   |
|                                                                    |
| [Edit inputs]   [Version history]   [Diff view]                   |
+-------------------------------------------------------------------+
```

**Edit inputs view:** seven editable blocks plus the read-only compliance block. A "Submit for Reviewer approval" button at the bottom. Saving without submitting keeps the draft local to the Ops Team Member.

**Version history view:** a list of every draft and approved version, newest first, with status badges and the metadata listed in §2.3. Click a version to see its full content. A "set as canonical" button appears for any approved version (Reviewer role only).

**Diff view:** side-by-side comparison of any two versions. Default comparison is current draft vs. current canonical.

The Revenue Engine tab itself is unchanged for non-admin users. Strategy.md still appears in the read-only pane as it did before; the only difference is that the content now comes from the currently-approved Strategy.md version rather than the static Plan extract.

---

## 5. Migration of v0.1 baseline

When this layer ships, the Plan-extracted Strategy.md content (the §2.1, §2.2, §2.3, §6.2, §6.5 sections from `Strategic_Revenue_Engine_Plan.md`) becomes the seed for v0.1. The Ops Team Member opens the admin section, sees the seven input blocks pre-filled with content extracted from those sections (or empty for blocks the Plan does not cover), and can edit and resubmit. v0.1 stays as the canonical version until v0.2 is approved.

---

## 6. Content rules

- **The Compliance and Privacy Boundary is immutable through this surface.** It came from Steve's May 4 directive and is preserved verbatim from the canonical Plan. The Ops Team Member can see it but cannot edit it. Any change to that boundary is a separate decision made outside this admin surface.
- **Drafts never reach downstream agents.** Implementation.md and Outreach.mds always ground against the currently-approved Strategy.md, never against pending drafts.
- **No inventions in the agent output.** The Strategy Dev Agent is the most upstream point in the entire system; fabrication here pollutes every downstream artifact. The verbatim system prompt enforces this.
- **Version history is append-only.** Approved versions are preserved forever. Archived versions are still readable in the version history; only their canonical status changes.

---

## 7. Why this layer matters

This is the layer that makes Strategy.md a living artifact. Without it, every Outreach.mds for the next ten years grounds against the May 6 Plan content; SportsBiz can't update what the engine knows about itself. With it, when SportsBiz adds a new capability, opens a new location, or adjusts pricing, the Ops Team Member updates the inputs and the Reviewer approves; from that moment forward, every Outreach grounds against the new reality.

It is also the layer that completes Jason's architecture diagram. Once this ships, every box and every arrow in the May 6 diagram has a corresponding product surface in the live app. Strategy Dev Agent ↔ Strategy.md, Ops Team Member, Reviewer, Strategy.md feeding Research Agent, all wired.

For Steve and Jason: this is the loop closure. Strategy.md goes from "frozen extract" to "the company's living description of what it can offer," and the Strategic Revenue Engine starts updating itself as SportsBiz updates itself.

---

*End of spec. Build after Order 1 (Comms History Layer) and Order 2 (Strategy Oversight Agent) are live.*
