% Strategic Revenue Engine: Demo Walkthrough
% Sam Shamber
% May 19, 2026

# Strategic Revenue Engine: Demo Walkthrough

A scripted run-through of the live Revenue Engine plus the Knowledge Base on Ask DeepIntel plus the Brand and Property entity layer. Designed for a 20 to 25 minute screenshare. Every action below is real. No fixtures, no fake data, no rehearsed-only paths.

**Live URL:** [https://deepintel-app.vercel.app](https://deepintel-app.vercel.app). *Revenue Engine* tab for the main walkthrough; *Ask DeepIntel* tab for the Knowledge Base demo; *Team Feed* for entity badges; `/brand/[id]` and `/property/[id]` for entity detail pages. Admin surfaces: *Strategy admin* (admin and reviewer roles), *Knowledge admin* (admin role only), and *Entity admin* (admin role only), all reachable from the main app shell.

**As of:** May 19, 2026. The Revenue Engine, the Knowledge Base layer, and the Brand/Property entity layer (Order 5) are live in production.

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

## Step 9: Ask DeepIntel and the Knowledge Base

Switch to the **ASK DEEPINTEL** tab in the top nav.

**Talking point:** *"This tab used to be a search-only surface over the news and signal feed. As of this week, it also functions as the Sports Biz Knowledge Base that Michael R asked for in the survey. The same Ask Curator runs in both modes; the difference is the data behind it and the synthesis pass on top."*

### 9a. The mode toggle

Point at the two buttons in the Ask DeepIntel header: **Search the feed** and **Ask the Knowledge Base**. Make sure Knowledge Base mode is selected.

**Talking point:** *"In feed-search mode, the existing experience is unchanged. The curator re-ranks the items, annotates each with a 'why this matched' line, and returns a theme. No paragraph synthesis. Knowledge Base mode swaps the data source to the curated corpus and adds a synthesis step that writes a cited paragraph answer."*

### 9b. Ask a definitional question

Type something like: *What is an upfront in sports advertising?* Hit search.

Two things should happen:

1. The Curator runs over the `knowledge_items` corpus and returns the kept set (terminology entries, maybe a press release that defines the term in context).
2. The synthesis agent produces a paragraph answer with one or more `[corpus_id:<id>]` citation pills inline.

**Talking point:** *"Every factual claim carries a citation that resolves to a specific corpus row. Click any citation pill and a side drawer opens with the full corpus item, so anyone reading the answer can verify what the system grounded against. If the corpus does not contain the answer, the agent returns the fail-soft line 'The knowledge base does not have this information' plus a one-sentence pointer to the kind of source that would. The architecture forbids freeform synthesis without citations."*

### 9c. Ask a deal-history question

Type something like: *Who currently sponsors the PGA TOUR FedExCup?* (or any other property that has corpus entries).

**Talking point:** *"This is the question Dave's survey called out as the foundational sponsorship intelligence gap, the kind that public sources answer incompletely or incorrectly. The Knowledge Base answers it from curated rows with citation provenance. With Order 5 now live, we also have Brand and Property as first-class entities — so the same question is increasingly answerable directly from the relational layer too. Stay tuned for the next-wave wiring that lets the Outreach generator read both surfaces."*

### 9d. The verifier pass (Order 4.5)

**Talking point:** *"Behind the scenes there's a second LLM call after the synthesis answer. It re-reads the answer plus the cited corpus rows and emits a structured verdict — `ok` or `uncited_claim`. If the verifier sees an uncited claim or fails entirely on infrastructure, the answer is held back and the user sees the fallback line. This is the second wall against fabrication on the Knowledge Base surface, parallel to the Strategy Oversight Agent on the Revenue Engine surface."*

### 9e. The Knowledge Admin surface

Optionally, switch to **Knowledge admin** from the main app shell (admin role only). Show the recent corpus list with verification badges.

**Talking point:** *"This is where corpus rows are reviewed and acknowledged as canonical. PR Newswire press-release rows ingest as `unverified` and stay hidden from production queries until an admin promotes them to `reviewed` or `canonical`. The corpus is protected from auto-poisoning at the ingestion boundary, not after the fact."*

---

## Step 10 — Team Feed entity badges (Order 5 / BP-4)

Switch to the **Team Feed** tab. Find any card with one or more colored pills under the headline.

**Talking point:** *"Each card now carries entity badges. Blue pills are Brands, emerald pills are Properties. They only appear when the sponsorship resolver has actually linked the item to a real, non-soft-deleted Brand × Property pair — never inferred from headline text alone. Click any pill."*

Click a blue pill (Brand badge). The Brand detail page loads at `/brand/[id]`.

---

## Step 11 — Brand detail page (BP-4)

You should now be at `/brand/<uuid>`. Walk through the panels:

**Talking point:** *"Header shows canonical_name, aliases, vertical, country, and AOR if known. The Sponsorships panel underneath is the full live portfolio for this Brand — every non-deleted sponsorship row, with the linked Property's name, designation (Title Sponsor, Presenting Sponsor, Official Beer of, Powered By, etc.), dates, status, and rights fees when those fees are sourced. Activation assets is a placeholder for the next sub-PR — the table is reserved for the marketing, advertising, and promotional collateral grid Steve asked about. Recent signals lists the source items that contributed to the sponsorships above."*

Optionally click into a Sponsorship row to demonstrate that it links to the Property detail page at `/property/<uuid>`. Mirror the same walkthrough from the Property side: every Brand that sponsors this Property, every recent signal that named it.

**Talking point:** *"This is the structural answer to Dave's survey complaint that public sources answer 'which sponsors does this brand have' and 'which brands does this property have' incompletely or incorrectly. We answer it relationally."*

---

## Step 12 — Entity-aware Revenue Engine (BP-5)

Go back to **Revenue Engine** and pick a prospect whose linked Brand has at least one sponsorship in the system. Regenerate the Implementation brief.

**Talking point:** *"The brief now reasons about the Brand's existing portfolio. The generator sees a structured `ENTITY_PORTFOLIO_CONTEXT` block listing every sponsorship the brand currently holds, with property kind and sport category. When the suggested outreach angle overlaps with something the brand already has — same property kind and same sport category — the generator surfaces it explicitly in the Risk flags section instead of silently pitching a competing property. The Outreach generator does the same under Needs verification. The rule says 'flag the overlap; don't refuse the pitch' — a complementary angle in the same portfolio is often the right move, and the human decides."*

Point at any Risk flags / Needs verification section that calls out a portfolio overlap.

---

## Step 13 — Entity Admin curation surface (BP-3)

Switch to **Entity admin** from the main app shell (admin role only). The page has three tabs: Review Queue, Brands, Properties.

**Talking point:** *"This is where the sponsorship resolver's pending candidates land. Every time a new ingested item references what the resolver thinks is a known Brand × Property pair but isn't confident enough to auto-link, it lands here as a pending row with the candidate IDs and confidence scores. Admin approves, the system promotes the candidate to a canonical Sponsorship row via an atomic Postgres RPC that handles cross-sponsorship attribution and deal-link conflict checks all inside one transaction. Reject sends the row to the rejected pile with an audit trail; nothing canonical changes. The Brands and Properties tabs let admin create new entities directly or edit/soft-delete existing ones — same audit posture."*

Optionally click into a pending row and demonstrate the approval flow with the brand/property override dropdowns.

---

## Step 14 — Historical backfill operations (BP-6)

This step is operator-facing; show only if the audience cares about runbooks.

**Talking point:** *"Order 5 ships with two admin endpoints that backfill the entity layer over the existing items and deals corpus. `POST /api/admin/backfill/items` runs the BP-2 resolver in queue-only mode — even high-confidence matches land as pending rows that wait for admin approval. `POST /api/admin/backfill/deals` walks the existing `deals` table and writes one queue row per deal, with the brand candidate derived deterministically from `deal.account_id → brands.account_id` and the property candidate from a word-boundary heuristic against the deal name. Both endpoints are bounded — they walk up to 5000 candidate rows per call, with a `scan_exhausted` flag so admin loops know when the backlog is truly drained. Bearer CRON_SECRET auth, mirror of `/api/admin/resolve-accounts`. No canonical writes from the backfill — every decision passes through Entity Admin."*

---

## Step 15: Close

**Closing talking point:** *"The Revenue Engine is the full six-layer learning system the May 6 architecture diagram describes, plus a shared Knowledge Base substrate on the Ask DeepIntel surface, plus a relational Brand and Property entity layer underneath. Every approved outreach touch teaches the next generation. Every claim is graded by a separate review pass. Every drift is surfaced for a human. Every regenerate preserves what came before. The source-of-truth Strategy.md evolves through a versioned, Reviewer-approved workflow. The chatbot mode on Ask DeepIntel returns cited and verified paragraph answers from a curated corpus. And Brand and Property are first-class queryable entities with their own portfolio pages, with entity badges on every Team Feed card that links back into them, and with the Revenue Engine generators reasoning about each prospect's existing portfolio before they write a pitch. The architecture is end-to-end wired. Next on deck is People and Relationship Intelligence (Order 6) — warm paths into prospects walking the Brand-to-Property-to-Person graph — which was waiting on Order 5 and can now sequence."*

---

## Cheat sheet: the layers in one page

| Layer | What it does | When it runs | Surface in the app |
|---|---|---|---|
| Capability-grounded generator | Produces Implementation and Outreach drafts grounded in Strategy.md | Every prospect pick | Implementation and Outreach panes |
| Comms History | Records every approved draft and feeds it back into future generations | At Send and at every Outreach generation | "Previous outreach" panel |
| Strategy Oversight Agent | Separate-LLM review of every generation | Every Implementation and Outreach success | "Oversight flags" panel |
| Resolution actions | Reviewer acts on flags | When a flag is open | Acknowledge / Escalate / Regenerate buttons |
| High-flag block | Locks Send until High flags are resolved | When a High flag exists | Send button copy and server gate |
| Regenerate archive | Preserves the discarded artifact and lineage | On every Regenerate click | `regenerated_artifacts` table (forensic only) |
| Strategy Dev Agent | Synthesizes the seven capability inputs into a Strategy.md draft | On every "Submit for Reviewer approval" click | `/strategy-admin` Edit inputs tab |
| Reviewer approval primitive | Atomic archive-prior plus approve-target Postgres function | On every "Approve as canonical" click | `/strategy-admin` Version history modal |
| Version history and diff view | Audit trail and side-by-side diff of every Strategy.md version | Always | `/strategy-admin` Version history and Diff view tabs |
| Knowledge Base corpus | Curated `knowledge_items` table with verification status gating | Always (admin ingest, PR mirror, item promotion) | `/knowledge-admin` page |
| Ask DeepIntel mode toggle | Switches Ask DeepIntel between feed search and Knowledge Base | User toggle in tab header | Mode buttons on the Ask DeepIntel tab |
| Knowledge Base synthesis | Cited paragraph answer over the curated corpus | Every Knowledge Base query with kept items | Answer block plus Citations plus Sources-used |
| Citation validation | Every `[corpus_id:<id>]` must resolve to a curator kept-set row | Every synthesis output before render | Fallback "no information" line if validation fails |
| Knowledge Base LLM verifier (Order 4.5) | Second-pass LLM re-reads answer + cited rows and emits a structured verdict | Every successful synthesis | Held back to fallback line on `uncited_claim` or infrastructure error |
| Sponsorship resolver (Order 5 / BP-2) | Forward-only entity resolver runs after every new ingested item | Every cron ingest | Pending rows in `/entity-admin` Review Queue |
| Entity Admin curation (BP-3) | Approve/reject pending resolver rows; create/edit/soft-delete Brand and Property entities | Admin action | `/entity-admin` page (3 tabs) |
| Brand and Property detail pages (BP-4) | Server-rendered portfolio views for any canonical entity | On request | `/brand/[id]` and `/property/[id]` |
| Team Feed entity badges (BP-4) | Brand and Property pills under every item card that has a resolved sponsorship | Always | Team Feed item cards |
| Entity-aware Revenue Engine inputs (BP-5) | Implementation/Outreach generators receive prospect's existing portfolio as a structured prompt input; conditional rule appended to system stack | Every prospect generation | Risk flags / Needs verification surface portfolio overlaps |
| Historical backfill endpoints (BP-6) | Admin-triggered bounded batches over historical items and existing deals; queue-only mode (no auto-link) | Admin invokes via curl | `/api/admin/backfill/items` and `/api/admin/backfill/deals` |

---

*For internal use. Do not share outside the principal team without redacting any prospect names.*
