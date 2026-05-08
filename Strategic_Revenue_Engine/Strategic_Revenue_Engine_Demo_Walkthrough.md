% Strategic Revenue Engine — Demo Walkthrough
% Sam Shamber
% May 8, 2026

# Strategic Revenue Engine — Demo Walkthrough

A scripted run-through of the live Revenue Engine. Designed for a 10–15 minute screenshare. Every action below is real — no fixtures, no fake data, no rehearsed-only paths.

**Live URL:** [https://deepintel-app.vercel.app](https://deepintel-app.vercel.app) → *Revenue Engine* tab
**As of:** May 8, 2026 — main `8db3e8b`

---

## Before you start

Have these open:

1. **Browser tab 1** — DeepIntel signed in as one of the seeded personas (Steve / Dave / Sarah / Jason). Steve is the most representative for the principal demo because he sees the broadest signal weights.
2. **Browser tab 2** — Supabase SQL Editor (only needed if you want to show forensic queries during the demo). Optional.

If the page wasn't already open, click the **REVENUE ENGINE** tab in the top nav.

---

## Step 1 — The signal stream is real

Point at the **PICK A PROSPECT** section. Five cards. Each one is a real sports-tech investment signal pulled from the live feed (Google News + Crunchbase + SportTechie). The chip in the corner shows whether the prospect is matched to a known SportsBiz target account.

**Talking point:** *"These aren't fixtures. The signal comes from the same source pipeline that powers Team Feed and the morning briefing. If we built fake prospects we'd be lying about what the system can do — so we don't."*

If a card with a cyan account chip exists (e.g., *Genius Sports*), pick that one for the rest of the demo — it gives you the linked-account paths to demonstrate. If only "Investment signal" cards exist, pick the most interesting headline.

---

## Step 2 — Implementation generates first

Click the prospect card. Three things happen in sequence:

1. **Implementation pane (left of the two-pane row)** shows a "Generating brief…" state.
2. ~15-25 seconds later, the brief appears: five sections — *Who they are*, *Why this signal matters now*, *Why SportsBiz might be a fit*, *Suggested outreach angle*, *Risk flags & things to verify*.
3. **The Outreach pane (right) shows "Queued — generates after the brief"**, then it fires automatically as soon as Implementation completes.

**Talking point:** *"The brief is grounded in the prospect's signal and the verbatim Strategy.md content — that's the SportsBiz capability document. Every claim about who SportsBiz is and what we do has to trace back to that doc; if it can't, the model omits it. That's the §3 verbatim system prompt — the preventive guard."*

If the prospect has prior approved outreach (you'll know because the gold **PREVIOUS OUTREACH TO ...** panel appeared at the top), point at that panel and explain:

**Talking point:** *"Every approved draft for this prospect is recorded in `comms_history`. The generator sees the most recent prior touch as a labeled input — and a locked rule from spec §2.3 says: don't repeat the angle of the most recent prior touch. Build on what came before. Treat silence as data and shift angle. So the new draft is informed by the conversation already in flight."*

Click *"View full history"* on the panel to expand the accordion and show one prior approved Outreach in full.

---

## Step 3 — Outreach generates against the brief

The Outreach pane fills in (~10-15 seconds). Subject line, body, optional "Needs verification" footer.

**Talking point:** *"This is the email draft. 60–200 words. Subject + Body. Every claim — about SportsBiz capabilities, about the prospect, about market context — has to ground in Strategy.md or in the brief above. If it can't ground, the model surfaces the gap under 'Needs verification' rather than fabricating."*

**If a "Needs verification" section is visible**, point at it: *"That's the model self-disclosing what it couldn't ground. A reviewer either fills the gap by hand or removes the claim before sending."*

---

## Step 4 — Oversight flags

Scroll down. If the Strategy Oversight Agent flagged anything on this generation, the **OVERSIGHT FLAGS** panel renders below the approval gate. Severity tally chips in the header (red HIGH, amber MEDIUM, yellow LOW). Each flag row shows:

- The severity badge.
- The artifact (Implementation or Outreach).
- The exact quoted claim from the artifact that didn't ground.
- What the agent expected to ground it against (Strategy.md, ITEM_SIGNAL, IMPLEMENTATION_MD, or COMMS_HISTORY).
- A one-sentence explanation of the drift.

**Talking point:** *"The Oversight Agent is a separate LLM call — different from the generator that produced the artifact. Asking the generator to grade itself is structurally weaker than a separate review pass. The agent reads everything the generator saw, plus the artifact it produced, and flags every claim that doesn't ground. Severities are: High = fabricated relationship/capability/customer, Medium = overstatement, Low = voice/tone drift."*

**If no flags appear**, that's also worth saying: *"Zero flags means the agent looked at this draft and concluded everything in it grounds in our source content. The detective layer isn't producing noise — it's silent when things are clean. That's the right behavior."*

---

## Step 5 — Resolution actions

For any open flag, point at the three buttons.

### 5a. Acknowledge

Click **Acknowledge** on a Medium or Low flag. An inline reason input appears.

**Talking point:** *"Acknowledge means the reviewer has read the flag and is taking responsibility for it. The reason field is required by spec §5 — empty acknowledgments aren't allowed. The reason is stored on the audit row, so anyone reviewing the audit log later can see why the reviewer accepted the drift."*

Type a real-sounding reason (e.g., *"Approver judgment: this is consistent with public investor signaling and we've cleared this language with comms before"*) and click **Confirm acknowledge**. The flag drops out of the panel; the count decrements.

### 5b. Escalate

Click **Escalate** on another flag. Same inline reason input, but the reason is optional.

**Talking point:** *"Escalate routes the flag to a senior reviewer. In v0.2 this would notify the next reviewer in the chain. For v0.1 it just changes the flag status to 'escalated' and records who escalated it."*

Confirm with or without a reason.

### 5c. Regenerate

Click **Regenerate** on a remaining flag.

**Talking point:** *"Regenerate is the strongest action. The original artifact is archived to a new table — `regenerated_artifacts` — verbatim, with hash chain stamping. The generator re-runs. A fresh oversight pass runs on the new artifact. If the flag was on the Outreach, only the Outreach regenerates. If it was on the Implementation, the Outreach automatically re-fires too — that cascade is visible on screen."*

Wait ~15-30 seconds for the LLM call. The corresponding pane swaps in the new artifact. The cascade message *"Implementation regenerated — Outreach is regenerating against the new brief."* appears if the regen was on Implementation.

The flag panel refreshes — old flags from the regenerated artifact are gone, replaced by any flags from the fresh oversight pass on the new artifact.

---

## Step 6 — Approval gate enforcement

Scroll back up to the **APPROVAL GATE**. If any High flag is still open, the Send button reads **"Send (resolve N High flags first)"** and is disabled.

**Talking point:** *"This is spec §2.3's hard rule: a High-severity flag must be resolved before the Outreach can be approved through the gate. Medium and Low flags are advisory — the reviewer can approve through them. High flags can't be approved through. They have to be Acknowledged with a reason, Escalated, or Regenerated first. Server-side block + UI lock; both have to agree before Send."*

Resolve any remaining High flags. The button text changes to plain **Send**.

Tick the *"I confirm every claim in this outreach is grounded in our strategic positioning"* checkbox. Click **Send**.

A green ✓ Approved pill appears.

**Talking point:** *"That click wrote the approved Outreach verbatim to `comms_history` — the substantive content store — plus an audit_log row that references the comms_history id, the implementation hash, the outreach hash, and the persona who approved it. No actual email is sent in v0.1; v0.2 wires the Gmail API. The hash chain means anyone reviewing this approval six months from now can prove the content of what was sent matches what's stored matches what was approved matches what the model originally produced."*

The Previous Outreach panel updates immediately — total touch count increments, the just-approved draft appears at the top of the accordion list.

---

## Step 7 — The forensic chain (optional, depending on audience)

Switch to the Supabase SQL Editor. Run:

```sql
select
  audit_log.created_at,
  audit_log.agent_id,
  audit_log.result_hash,
  audit_log.args
from audit_log
where args->>'item_id' = '<the prospect's item_id>'
order by audit_log.created_at desc
limit 20;
```

**Talking point:** *"Every generation, oversight pass, resolution, regenerate, and approval has an audit row. They chain by hash. From any one row you can trace: what the model produced → what the oversight saw → what the reviewer did → what the regenerate replaced → what was finally sent. That chain is the structural answer to Steve's hallucination-tolerance question. If a fabricated claim ever escapes to a real prospect, this query tells us exactly which agent in which run with which input produced it. Forensic completeness, not policy."*

---

## Step 8 — Close

**Closing talking point:** *"Two and a half months in, the Revenue Engine is no longer a one-shot generator. It's a learning, self-auditing system. Every approved touch teaches the next generation. Every claim is graded by a separate review pass. Every drift is surfaced for a human. Every regenerate preserves what came before. The remaining piece is the Strategy Dev Agent — the layer that proposes Strategy.md edits when the oversight pass keeps flagging the same capability gap. That's design-stage; we'll build it next."*

---

## Cheat sheet — the layers in one page

| Layer | What it does | When it runs | Surface in the app |
|---|---|---|---|
| Capability-grounded generator | Produces Implementation + Outreach drafts grounded in Strategy.md | Every prospect pick | Implementation + Outreach panes |
| Comms History | Records every approved draft + feeds it back into future generations | At Send + at every Outreach generation | "Previous outreach" panel |
| Strategy Oversight Agent | Separate-LLM review of every generation | Every Implementation + Outreach success | "Oversight flags" panel |
| Resolution actions | Reviewer acts on flags | When a flag is open | Acknowledge / Escalate / Regenerate buttons |
| High-flag block | Locks Send until High flags are resolved | When a High flag exists | Send button copy + server gate |
| Regenerate archive | Preserves the discarded artifact + lineage | On every Regenerate click | `regenerated_artifacts` table (forensic only) |

---

*Generated May 8, 2026 — main `8db3e8b`. For internal use; do not share outside the principal team without redacting any prospect names.*
