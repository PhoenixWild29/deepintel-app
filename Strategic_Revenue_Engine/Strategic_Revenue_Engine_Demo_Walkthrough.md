% Strategic Revenue Engine — Demo Walkthrough
% Sam Shamber
% May 9, 2026

# Strategic Revenue Engine — Demo Walkthrough

A scripted run-through of the live Revenue Engine. Designed for a 12–18 minute screenshare. Every action below is real — no fixtures, no fake data, no rehearsed-only paths.

**Live URL:** [https://deepintel-app.vercel.app](https://deepintel-app.vercel.app) → *Revenue Engine* tab. Admin surface: *Strategy admin →* link in the Revenue Engine header (admin / reviewer roles only).
**As of:** May 9, 2026 — main `af74e69`. All three Orders live.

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

## Step 8 — Strategy Admin (the source-of-truth)

Click the **Strategy admin →** link at the top of the Revenue Engine page. (You'll only see this link if you're signed in as Steve or Dave; non-admin/non-reviewer personas don't get the link, and the route is gated server-side.)

**Talking point:** *"Strategy.md — the document every downstream agent grounds against — used to be a frozen extract from the Plan file. As of Order 3 it's a living, versioned, Reviewer-approved artifact. This is the admin surface where it gets edited."*

The page has three tabs: **Edit inputs**, **Version history**, **Diff view**.

### 8a. Edit inputs

Seven editable capability blocks: *Certifications*, *Locations*, *Capabilities*, *Tech stack and tools*, *Pricing including surge*, *Recruiting ability*, *Goals and expectations*. Below them, a read-only **Compliance and Privacy Boundary** block.

**Talking point:** *"The Ops Team Member fills these seven blocks with the real state of what SportsBiz can offer. The Strategy Dev Agent synthesizes them into the canonical Strategy.md sections (§2.1, §2.2, §2.3, §6.2, §6.5). The Compliance and Privacy Boundary is read-only — Steve's May 4 directive on contact-info integration. The agent preserves it character-for-character; if the model ever paraphrases that block, the validation layer rejects the output and the draft never gets created."*

Add or edit a sentence in any field, click **Save draft locally** (persists to the browser), then click **Submit for Reviewer approval**. The Strategy Dev Agent runs (~10–20s); on success a green DRAFT SUBMITTED panel appears with the draft id, correlation id, and result hash.

### 8b. Version history

Switch to the **Version history** tab. Every draft and every approved version is listed newest-first with a status badge (DRAFT amber, APPROVED green, ARCHIVED grey). The just-submitted draft appears at the top above the v0.1 APPROVED row.

**Talking point:** *"This is the audit trail of every Strategy.md version that ever existed. Drafts never reach downstream agents — only the currently-approved row does. So the Outreach generator and the Oversight agent can't see this draft until a Reviewer promotes it."*

Click the draft row. The detail modal opens with the full rendered markdown plus, because you're a Reviewer, an **APPROVE DRAFT** form pre-filled with version_number = `v0.2` (the next minor bump from the current canonical v0.1). Type a real-sounding approval note and click **Approve as canonical**.

**Talking point:** *"That click ran a single Postgres function — `approve_strategy_version()`. It locked the prior canonical, archived it, and approved this draft, all in one transaction. The unique-partial-index on status='approved' guarantees there's never more than one canonical row mid-transaction. From this moment forward, every Outreach the engine generates grounds against v0.2."*

The list refreshes — v0.1 is now ARCHIVED, the draft is now APPROVED as v0.2.

### 8c. Diff view

Switch to the **Diff view** tab. Two pickers default to v0.1 (left) and v0.2 (right). The unified diff renders below: green `+` lines for additions, red `-` lines for removals, grey `_` for unchanged. A summary line shows `+N added · -M removed`.

**Talking point:** *"Standard diff view. Anyone reviewing the audit trail later can see exactly what changed between any two versions of Strategy.md."*

### 8d. The revert path

Optionally, demonstrate the revert: open the now-archived v0.1, the modal's title changes to **SET AS CANONICAL**, the version_number field pre-fills with `v0.1`. Click **Set as canonical**. Same atomic transition — v0.2 → archived, v0.1 → re-approved with a fresh approval timestamp and notes.

**Talking point:** *"Same primitive. Reverting to a known-good version is just approving an archived row instead of approving a draft. The version history is append-only — v0.1's original approval timestamp is preserved on its first record; the new approval gets stamped on the second. Full forensic trail."*

---

## Step 9 — Close

**Closing talking point:** *"Three months in, the Revenue Engine is the full five-layer system the May 6 architecture diagram describes. Every approved touch teaches the next generation. Every claim is graded by a separate review pass. Every drift is surfaced for a human. Every regenerate preserves what came before. And the source-of-truth document — Strategy.md — evolves through a versioned, Reviewer-approved workflow rather than living as a frozen extract. The architecture is end-to-end wired. Future work is v0.2 extensions: real email send, response tracking, investor-side replication, HubSpot. The mechanism is in place; we're now in calibration."*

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
| Strategy Dev Agent | Synthesizes the seven capability inputs into a Strategy.md draft | On every "Submit for Reviewer approval" click | `/strategy-admin` Edit inputs tab |
| Reviewer approval primitive | Atomic archive-prior + approve-target Postgres function | On every "Approve as canonical" click | `/strategy-admin` Version history modal |
| Version history + diff view | Audit trail + side-by-side diff of every Strategy.md version | Always | `/strategy-admin` Version history + Diff view tabs |

---

*Generated May 9, 2026 — main `af74e69`. For internal use; do not share outside the principal team without redacting any prospect names.*
