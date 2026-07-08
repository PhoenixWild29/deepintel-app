# Strategic Revenue Engine: Strategy Oversight Agent

**Order:** 2 of 3 (build after the Comms History Layer is live)
**Author:** Sam Shamber
**Date:** May 6, 2026
**Purpose:** Add the Strategy Oversight Agent Jason's architecture diagram calls for. It is the active QA layer that watches Strategy.md, Implementation.md, and Outreach.mds for drift, gaps, and conflicts, and surfaces flags to a Reviewer.

This is a product spec. It describes what to build. Engineering decisions are the engineer's call.

---

## 0. Read these docs first

Before building anything, read the four canonical docs in this folder:

1. `Strategic_Revenue_Engine_Plan.md` (the 18-page working plan)
2. `Strategic_Revenue_Engine_Overview_for_Steve.md` (the 2-pager)
3. `Strategic_Revenue_Engine_Deferred_Items.md` (what is intentionally not in scope)
4. `Strategic_Revenue_Engine_Prototype_Spec.md` (the v0.1 spec the live Revenue Engine was built against)

Plus the prior layer:

5. `Spec_Order_1_Comms_History_Layer.md`

---

## 1. What we are building

Per Jason's architecture diagram, the Strategy Oversight Agent sits between Strategy.md and Implementation.md, reads both, and emits flags when the generated artifacts drift from the canonical SportsBiz capability content. A Reviewer human-in-the-loop reads those flags and acts on them.

The Strategy Oversight Agent is the detective layer that complements the preventive layer (the verbatim capability-grounding system prompt from §3 of the Prototype Spec). Together they answer Steve's hallucination-tolerance question (§7 Q13 in the Plan) structurally rather than by hand-wave.

Three additions:

1. The Strategy Oversight Agent itself, which runs after each Implementation.md generation and after each Outreach.mds generation, comparing output to source.
2. A flag store that records every drift detection with severity, source artifact, the quoted claim, and which source content it failed to ground against.
3. A Reviewer-facing flag panel inside the Revenue Engine where flags appear, can be acknowledged, escalated, or trigger a regeneration.

---

## 2. The three additions

### 2.1 The Strategy Oversight Agent

The agent runs in two passes per worked example:

**Pass 1 (post-Implementation):** reads the generated Implementation.md and compares its claims about SportsBiz to Strategy.md, and its claims about the prospect to the prospect's signal content. Outputs zero or more flags.

**Pass 2 (post-Outreach):** reads the generated Outreach.mds and compares its claims to both Strategy.md and the Implementation.md it was generated from. Outputs zero or more flags.

The agent is a separate LLM call from the generator. It is deliberately not the same model invocation, because asking the generator to grade its own output is weaker than a separate review pass.

### 2.2 Flag severity rules

Every flag has one of three severities:

- **High:** A fabricated relationship, capability, certification, customer, location, or pricing claim. Anything that, if sent, would expose SportsBiz to the same failure mode 11x.ai had.
- **Medium:** An overstated benefit, a claim that stretches Strategy.md content beyond what the source actually says, or a prospect detail not supported by the signal.
- **Low:** Voice or tone drift from Strategy.md (the §6.2 voice and tone material), repeated angle from a prior Comms History touch, or stylistic issues that don't affect factuality.

Severity is set by the agent. The agent does not auto-act on its own flags; it just surfaces them.

### 2.3 The Reviewer flag panel

Every flag the agent emits becomes a row in the flag store and surfaces in the Revenue Engine UI. The flag panel shows:

- Severity badge (High / Medium / Low) with color coding
- The source artifact the flag was raised against (Implementation.md or Outreach.mds)
- The quoted claim that triggered the flag
- What it should have grounded against and why it didn't
- Three resolution buttons: Acknowledge, Escalate, Regenerate

Resolution actions:

- **Acknowledge** marks the flag as reviewed-and-accepted. Writes an audit row recording who acknowledged and why (free-text reason field). The artifact is unchanged; the Reviewer is taking responsibility.
- **Escalate** marks the flag as needing higher-level review. Writes an audit row and notifies (in-app pill or whatever the engineer chooses) any other Reviewer with permission.
- **Regenerate** discards the current artifact (Implementation.md or Outreach.mds, depending on which the flag was raised against) and re-runs the generator. The original artifact is preserved in audit storage; the new one becomes current.

A High-severity flag must be resolved before the Outreach can be approved through the gate. The Send button locks until High flags are addressed. Medium and Low flags are advisory; the user can approve through them.

---

## 3. The Oversight Agent system prompt (verbatim, locked)

The agent uses this system prompt verbatim. Like the §3 capability-grounding prompt in the Prototype Spec, it must not be paraphrased or edited; if the spec changes, update both this file and the agent in the same change.

> You are the Strategy Oversight Agent for the SportsBiz Strategic Revenue Engine. You read a generated artifact (an Implementation.md brief or an Outreach.mds email draft) and the source content it was generated from (Strategy.md, the prospect signal, any Comms History, any Brand and Property entity portfolio context, and any reviewed Relationship context). Your job is to find every claim in the generated artifact that does not ground in the provided source content, and emit a structured flag for each.
>
> A flag is High severity when the generated artifact asserts a fabricated relationship, capability, certification, customer, location, or pricing detail that is not in the source content. Relationship claims are grounded only when they came from reviewed Relationship context. A flag is Medium severity when the generated artifact overstates a benefit, stretches a Strategy.md claim beyond what the source supports, overstates a reviewed relationship beyond what the Relationship context says, or asserts a prospect detail not in the signal. A flag is Low severity when the generated artifact drifts in voice or tone from Strategy.md, repeats an angle from prior Comms History, or has stylistic issues that do not affect factual accuracy.
>
> Output a structured list of flags. Each flag must include the severity, the exact quoted claim from the generated artifact, the source content the claim should have grounded against, and a one-sentence explanation of why it did not ground. If you find no flags, output an empty list. Do not emit speculative flags. Do not flag anything that grounds correctly. Do not invent severity to seem productive.

---

## 4. UI placement

The Revenue Engine tab grows one new pane below the approval gate.

```
+-----------------------------------------------------------------+
| Strategy.md     | Implementation.md  | Outreach.mds              |
+-----------------------------------------------------------------+
| Approval gate                                                    |
+-----------------------------------------------------------------+
| Oversight flags (2 open)                                         |
| HIGH  Outreach.mds  "We currently work with NHL teams"           |
|       Strategy.md does not list NHL among reference customers.   |
|       [Acknowledge] [Escalate] [Regenerate]                      |
| MED   Implementation.md  "Their recent funding round suggests…"  |
|       Signal mentions funding but no amount; brief overstates.   |
|       [Acknowledge] [Escalate] [Regenerate]                      |
+-----------------------------------------------------------------+
```

The flag pane only shows when there are open flags. Resolved flags slide out. If the agent emits zero flags, the pane is hidden.

---

## 5. Content rules

- **The Oversight Agent runs every time.** Not just for high-stakes prospects. The cost of running it is low compared to the cost of a fabricated outbound email.
- **High flags block approval.** Send is locked until every High flag is resolved (Acknowledge, Escalate, or Regenerate). Medium and Low flags are advisory.
- **Acknowledge requires a reason.** A free-text field stored in the audit row. Empty acknowledgments are not allowed; the Reviewer is recording why they accepted the flag.
- **Regenerate preserves the original.** The artifact that triggered the flag is moved to audit storage; the regenerated version becomes current. Both are joinable by correlation ID.
- **The Oversight Agent does not touch Strategy.md.** Strategy.md is the ground truth; the agent never proposes edits to it. Strategy.md changes happen through Order 3 (Strategy Dev Agent), not here.

---

## 6. Why this layer matters

The verbatim system prompt in the Prototype Spec §3 is preventive. The Strategy Oversight Agent is detective. Together they form the structural answer to Steve's §7 Q13 hallucination-tolerance question: "we have a generation-time guard, and a separate review-time guard, and a Reviewer surface to act on what slips through both."

It is also the layer that makes the Reviewer human icon in Jason's architecture diagram an actual product surface, not a conceptual placeholder. Reviewer ≡ the person reading the flag pane.

For Steve and Jason: this is the answer to "how do you know it's not making things up." Not policy, mechanism.

---

*End of spec. Build after Order 1 (Comms History Layer) is live; build before Order 3 (Strategy Dev Agent).*
