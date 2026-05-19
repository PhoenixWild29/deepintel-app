% Strategic Revenue Engine: Architecture and Flow
% Sam Shamber
% May 19, 2026

# Strategic Revenue Engine: Architecture and Flow

ASCII reference diagrams for the Revenue Engine layers as deployed. For an interactive walkthrough see *Strategic_Revenue_Engine_Demo_Walkthrough*. For business framing see *Strategic_Revenue_Engine_Whats_Live*.

**As of:** May 19, 2026. Migrations applied through 0022: `0012_comms_history.sql`, `0013_oversight_flags.sql`, `0014_regenerated_artifacts.sql`, `0015_strategy_versions.sql`, `0016_approve_strategy_version.sql`, `0017_knowledge_items.sql`, `0018_brand_property_entities.sql`, `0019_brand_property_resolver_invariants.sql`, `0020_admin_approve_review_row.sql`, `0021_bp6_deal_candidates.sql`, `0022_bp6_approve_deal_candidates.sql`.

---

## 1. The high-level layer stack

```
+-----------------------------+             +-----------------------------+
|     REVENUE ENGINE TAB      |             |     STRATEGY ADMIN PAGE     |
| (src/components/            |             | (src/app/strategy-admin/    |
|  RevenueEngine.tsx)         |             |  page.tsx + StrategyAdmin*) |
|                             |             |                             |
|  Per-prospect Implementation|             |  Edit inputs | History |    |
|  + Outreach generation      |             |  Diff view                  |
+--------------+--------------+             +--------------+--------------+
               |                                           |
               v                                           v
+----------------------+    +-----------------------------++-----------------------+
|  GENERATIVE LAYER    |    |  DETECTIVE LAYER            ||  STRATEGY DEV LAYER  |
|  (preventive guard)  |    |  (review-time guard)        ||  (source-of-truth)   |
|                      |    |                             ||                      |
|  - Implementation    |    |  - Strategy Oversight Agent ||  - Strategy Dev Agent|
|    generator         |--->|    (separate LLM call)      ||    (SD-1/2/3)        |
|  - Outreach          |flag|  - Reviewer surface         ||  - Reviewer approve  |
|    generator         |    |  - Acknowledge / Escalate   ||    (atomic RPC,      |
|                      |    |  - Regenerate + archive     ||    archives prior)   |
+----------+-----------+    +--------------+--------------++-----------+----------+
           |                               |                           |
           | approved drafts (verbatim)    | resolved flags +          | new canonical
           |                               | regenerate audits         | Strategy.md
           v                               v                           v
+--------------------------------------------------------------------------------+
|                              PERSISTENCE LAYER                                 |
|                                                                                |
|  comms_history          | substantive content store (CH-1)                     |
|  oversight_flags        | flag store (SO-1)                                    |
|  regenerated_artifacts  | archive store (SO-3b)                                |
|  strategy_versions      | versioned/Reviewer-approved Strategy.md (SD-1)       |
|  knowledge_items        | curated reference corpus (KB-1)                      |
|  brands                 | canonical Brand entities (BP-1)                      |
|  properties             | canonical Property entities (BP-1)                   |
|  sponsorships           | canonical Brand × Property relationships (BP-1)      |
|  sponsorship_activations| marketing/advertising/promotional collateral (BP-1)  |
|  resolver_review_queue  | pending resolver candidates awaiting admin (BP-1/6)  |
|  audit_log              | metadata-only forensic chain                         |
+--------------------------------------------------------------------------------+
```

Downstream generators (Implementation, Outreach, and the two Oversight passes) always read the currently-approved row from `strategy_versions` via `getStrategyMarkdown()`. The static Plan extract is the v0.1 seed but no longer the canonical source.

The Knowledge Base layer adds a parallel surface on the Ask DeepIntel tab with a second-pass LLM verifier (Order 4.5) that gates user-facing answers. It does not yet feed the Revenue Engine generators; that wiring is queued as a follow-up (Outreach generator reads `knowledge_items` as an additional grounding input alongside Strategy.md, the prospect signal, Implementation.md, Comms History, and the entity portfolio).

The Brand/Property entity layer (Order 5) sits underneath all of the above. The sponsorship resolver agent runs forward-only on every new ingested item; admin curates pending candidates in `/entity-admin`. Public Brand and Property detail pages at `/brand/[id]` and `/property/[id]`. The Implementation and Outreach generators now receive the prospect's existing portfolio as an `ENTITY_PORTFOLIO_CONTEXT` block — see §6 for the dataflow.

---

## 2. Per-prospect generation flow (left-to-right)

```
USER PICKS PROSPECT
       |
       v
+---------------------+
| Hydrate signal      |   getProspectFullSignal(itemId)
| Hydrate Strategy.md |   getStrategyMarkdown()
+---------+-----------+
          |
          v
+---------------------+         +------------------------------+
| Implementation      |         | Comms History reader         |
| generator (LLM 1)   |         | getCommsHistoryForProspect() |
| §3 verbatim prompt  |         |                              |
+---------+-----------+         +-------+----------------------+
          |                             |
          | result_hash                 | history summary
          v                             |
+---------------------+                 |
| Pass 1 oversight    |                 |
| (LLM 2 — separate)  |                 |
+---------+-----------+                 |
          |                             |
          v                             |
+---------------------+                 |
| Persist any flags   |                 |
| -> oversight_flags  |                 |
+---------+-----------+                 |
          |                             |
          | + audit_log row             |
          | (single row carries         |
          |  generation + oversight)    |
          v                             v
+---------------------+   +------------------------------+
| Outreach            |<--+ Comms History fed in as 4th  |
| generator (LLM 3)   |   | data input + §2.3 locked rule|
| §3 verbatim +       |   +------------------------------+
| §2.3 locked rule    |
| (when CH non-empty) |
+---------+-----------+
          |
          | result_hash
          v
+---------------------+
| Pass 2 oversight    |   Sees: Strategy.md + signal +
| (LLM 4 — separate)  |          Implementation + Comms +
| Same agent, Pass 2  |          the Outreach itself
+---------+-----------+
          |
          v
+---------------------+
| Persist any flags   |
| -> oversight_flags  |
+---------+-----------+
          |
          | + audit_log row (carries Outreach
          |   generation + oversight Pass 2)
          v
       UI RENDER
```

---

## 3. Approval gate flow

```
USER CLICKS SEND
       |
       v
+----------------------------------------------------+
| 1. Sha16(outreach_md) == expected hash?            |
|    NO -> 400 chain mismatch                         |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 2. Any open High oversight flags for this prospect?|
|    YES -> 400 "approval blocked, N High flags..."  |
|    (uses SO-2 reader: same join-key scope as panel)|
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 3. comms_history INSERT (substantive content)      |
|    FAIL -> 500 (approval contract is persistence)  |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 4. audit_log INSERT (governance metadata, with     |
|    args.comms_history_id back-reference)           |
|    FAIL -> 200 with audit_warning: true            |
+--------------------+--------------------------------+
                     |
                     v
       200 { ok, correlation_id, comms_history_id }
                     |
                     v
       Previous-outreach panel updates immediately
       (per-item nonce bump triggers refetch)
```

---

## 4. Resolve flow (Acknowledge / Escalate)

```
REVIEWER CLICKS Acknowledge|Escalate ON A FLAG
       |
       v
+----------------------------------------------------+
| 1. Auth + UUID validate flag id                    |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 2. Action verb check (regenerate -> 400, ships     |
|    in SO-3b — but here's where SO-3a gates it)     |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 3. Reason validation                               |
|    Acknowledge: non-empty (server enforces)        |
|    Escalate:    optional                           |
|    Length cap:  1000 chars                         |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 4. UPDATE oversight_flags                          |
|    SET status = actionToStatus(action)             |
|        resolved_by_persona_id = $session           |
|        resolved_reason = $reason                   |
|        resolved_at = now()                         |
|    WHERE id = $id AND status = 'open'              |
|    (idempotency: if 0 rows, follow-up SELECT)      |
|       NOT FOUND -> 404                             |
|       ALREADY RESOLVED -> 409 with current state   |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 5. audit_log INSERT, result_hash chained to        |
|    flag.source_result_hash                         |
+--------------------+--------------------------------+
                     |
                     v
       200 { ok, correlation_id, flag }
       UI: cache invalidation + nonce bump -> refetch
```

---

## 5. Regenerate flow (the most complex, SO-3b)

```
REVIEWER CLICKS Regenerate ON A FLAG
       |
       v
+----------------------------------------------------+
| 1. Auth + UUID validate                            |
| 2. Read flag (404 if missing)                      |
| 3. flag.status == 'open'? else 409                 |
| 4. flag.item_id != null? else 409 (item pruned)    |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 5. sha16(submitted markdown)                       |
|    == flag.source_result_hash? else 400            |
|                                                    |
| (Outreach branch only):                            |
|   sha16(implementation_md) == expected? else 400   |
|   SELECT audit_log WHERE                           |
|     agent_id='revenue_engine_outreach' AND         |
|     args.correlation_id = flag.source_correlation_ |
|         id                                          |
|   verify result_hash == flag.source_result_hash    |
|        AND args.implementation_md_hash             |
|            == expected else 400/409                |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 6. Hydrate signal + strategyMd + (outreach only)   |
|    commsHistory                                     |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 7. archiveOriginalArtifact()                       |
|    INSERT INTO regenerated_artifacts ...           |
|    (UNIQUE PARTIAL INDEX on triggering_flag_id     |
|     enforces idempotency at DB layer)              |
|    UNIQUE VIOLATION (code 23505)                   |
|       -> 409 "regeneration already in progress"    |
|    OTHER ERROR -> 500 (fail-closed)                |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 8. Re-run generator (Implementation or Outreach)   |
|    LLM error -> 500                                |
|    Generation status != 'ok' -> 500                |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 9. Compute new result_hash                         |
|    UPDATE regenerated_artifacts                    |
|    SET new_correlation_id, new_result_hash         |
|    (best-effort; logged on failure)                |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 10. Run oversight pass on NEW artifact             |
|     Pass 1 for impl, Pass 2 for outreach           |
|     store_error semantics from SO-1/SO-2           |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 11. UPDATE oversight_flags                         |
|     SET status = 'regenerated' ...                 |
|     WHERE oversight_correlation_id =               |
|           flag.oversight_correlation_id            |
|       AND status = 'open'                          |
|     (open-only filter — never overwrites a row     |
|      a reviewer just acknowledged/escalated)       |
|     ERROR -> 500 (panel would be inconsistent)     |
+--------------------+--------------------------------+
                     |
                     v
+----------------------------------------------------+
| 12. audit_log INSERT with full lineage             |
|     archived_artifact_id, new_correlation_id,      |
|     new_result_hash, flags_marked count + ids,     |
|     generation telemetry, oversight telemetry      |
+--------------------+--------------------------------+
                     |
                     v
       200 { ok, regeneration_correlation_id,
              archived_artifact_id, flags_marked,
              new_artifact: { ... } }
                     |
                     v
       UI cascade:
       - Implementation regen: replace impl cache,
         drop outreach + approval + oversight caches,
         bump oversight nonce. Outreach effect re-fires
         automatically. Cascade message rendered.
       - Outreach regen: replace outreach cache,
         drop approval + oversight caches, bump nonce.
```

---

## 6. The hash chain (forensic backbone)

Every artifact carries a 16-hex sha256-truncated hash. Hashes chain across the flow so any single forensic query reconstructs the full lineage.

```
Implementation generation
    audit_log.result_hash    = sha16(impl_markdown)
    args.correlation_id      = impl_correlation_id
              |
              | forwarded to client as result_hash
              | client supplies as expected_implementation_hash
              v
Outreach generation
    args.implementation_md_hash = same (server validates)
    audit_log.result_hash       = sha16(outreach_markdown)
              |
              | forwarded to client as result_hash
              | client supplies as outreach_md_hash on Send
              v
Approval
    sha16(outreach_md) == outreach_md_hash? (server validates)
    comms_history.outreach_md_hash       = same
    comms_history.outreach_markdown      = verbatim
    audit_log.args.comms_history_id      = points back
              |
              v
Oversight pass (on either generation)
    oversight_flags.source_result_hash   = the artifact's
                                           result_hash
              |
              v
Resolution (Ack / Escalate)
    audit_log.result_hash                = flag.source_result_hash
              |
              v
Regenerate
    regenerated_artifacts.source_result_hash = old hash
    regenerated_artifacts.new_result_hash    = new hash
                                               (sha16 of new)
    regenerated_artifacts.regeneration_      = fresh UUID
                            correlation_id
```

A single forensic query starting from any artifact's hash can walk forward (what came after) or backward (what came before) through the entire history.

---

## 7. Database tables and what each one stores

| Table | Migration | Purpose | Content type |
|---|---|---|---|
| `items` | 0001 | Public-source signals (Google News, Crunchbase, SEC EDGAR, Reddit, ...) | News headlines + summaries — public information |
| `accounts` | 0001 | SportsBiz target companies | Company names, industries, anchor flags |
| `item_account_links` | 0001 | Resolves a signal to a target account | confidence-weighted |
| `profiles` | 0001 | The four seeded personas | persona_id, role, watchlist |
| `audit_log` | 0001 | Forensic metadata for every agent run, approval, resolution, regenerate | **Metadata only — never raw generated content** |
| `comms_history` | **0012** | Approved Outreach.mds drafts (CH-1) | Verbatim email markdown + persona + hashes + correlation IDs |
| `oversight_flags` | **0013** | Strategy Oversight Agent flag emissions (SO-1) | severity + quoted_claim + source_grounded_against + explanation + status |
| `regenerated_artifacts` | **0014** | Original artifacts archived on Regenerate (SO-3b) | Verbatim markdown of the discarded artifact + old/new lineage |
| `strategy_versions` | **0015** | Versioned, Reviewer-approved Strategy.md history (SD-1 / SD-2 / SD-3) | Rendered markdown body + 7 structured capability inputs + immutable Compliance and Privacy Boundary + status (draft/approved/archived) + version_number + approver + approved_at + archived_at |

**Postgres functions added in 0016 (SD-3):**
- `approve_strategy_version(target_id, version_number, approver, notes)` — atomic Reviewer approval primitive. Locks the prior canonical, archives it, then approves the target inside one transaction so the unique-partial-index on `status='approved'` is never violated mid-transaction.
- `list_strategy_versions_summary()` — metadata-only list with computed `length(rendered_markdown)` so the version-history list payload doesn't ship full markdown for each row.

**RLS posture:** every new table is `enable row level security` + service-role-only policy. Anonymous and authenticated clients are denied; the Next.js routes that need to write or read use the service-role client server-side. Both new functions in 0016 explicitly `revoke all from public` + `grant execute to service_role, postgres`.

---

## 8. The four LLM call types and their system stacks

```
+------+---------------------+---------------------------------------+
| Type | Where               | System prompt stack                   |
+------+---------------------+---------------------------------------+
|  A   | Implementation      | 1. SystemPrompt (cached)              |
|      | generator           | 2. Implementation §3 verbatim prompt  |
|      |                     | 3. Implementation task scoping        |
+------+---------------------+---------------------------------------+
|  B   | Outreach generator  | 1. SystemPrompt (cached)              |
|      |                     | 2. Outreach §3 verbatim prompt        |
|      |                     |    (capability grounding contract)    |
|      |                     | 3. Outreach task scoping              |
|      |                     | 4. CH-3 §2.3 locked rule              |
|      |                     |    (only when CommsHistory non-empty) |
+------+---------------------+---------------------------------------+
|  C   | Strategy Oversight  | 1. SystemPrompt (cached)              |
|      | Agent (Pass 1 or 2) | 2. Oversight §3 verbatim prompt       |
|      |                     |    (locked from Spec_Order_2 §3)      |
|      |                     | 3. Oversight task scoping             |
|      |                     |    (JSON-only output, no fence)       |
+------+---------------------+---------------------------------------+
|  D   | Strategy Dev Agent  | 1. SystemPrompt (cached)              |
|      | (SD-1/2/3)          | 2. Strategy Dev §3 verbatim prompt    |
|      |                     |    (locked from Spec_Order_3 §3 —     |
|      |                     |    preserves Compliance and Privacy   |
|      |                     |    Boundary character-for-character)  |
|      |                     | 3. Strategy Dev task scoping          |
|      |                     |    (5 required headings in order,     |
|      |                     |    16k char output cap)               |
+------+---------------------+---------------------------------------+
|  E   | Reasoner (legacy,   | 1. SystemPrompt (cached)              |
|      | scores items)       | 2. Reasoner task block                |
+------+---------------------+---------------------------------------+
```

Every "verbatim" prompt is locked to a specific spec section with an explicit /** locked verbatim — do not paraphrase */ comment in code. Spec changes update both the const and the spec file in the same commit.

---

## 9. Knowledge Base flow (Ask DeepIntel)

```
USER TYPES A QUESTION
         |
         v
+---------------------+      mode toggle
| /api/search?mode=   |----> "feed"           (existing items path)
|   feed | knowledge_ |----> "knowledge_base" (corpus path, below)
|   base              |
+---------+-----------+
          |
          v (mode = knowledge_base)
+---------------------+
| Embed query         |   embeddings.embed(query)
+---------+-----------+
          |
          v
+---------------------+
| match_knowledge_    |   pgvector RPC over knowledge_items
| items() RPC         |   WHERE verification_status IN
|                     |   ('reviewed','canonical')
+---------+-----------+
          |
          v
+---------------------+
| Ask Curator         |   re-rank for SportsBiz relevance,
| (existing agent)    |   annotate "why matched", emit theme
+---------+-----------+
          |
          v (curator.status == "ok" AND keptForSynthesis.length > 0)
+---------------------+
| Knowledge Base      |   knowledge-base-agent.ts
| synthesis agent     |   Locked verbatim system prompt
| (LLM call)          |   Cited paragraph answer with
|                     |   [corpus_id:<id>] tags
+---------+-----------+
          |
          v
+---------------------+
| Citation validation |   Every [corpus_id:<id>] must
| (validate())        |   resolve to a row in kept set.
|                     |   Sentence-by-sentence claim check.
+---------+-----------+
          |
          v
+---------------------+
| Audit log + return  |   agent_id="knowledge_base",
|                     |   tool="synthesize_answer".
|                     |   Query hash, not raw query.
+---------------------+

Fail-soft paths:
  - Embedding call fails -> keyword fallback over knowledge_items only
    (preserves verification gate, does NOT run synthesis)
  - Curator returns zero kept items -> synthesis skipped,
    UI renders "no results" state
  - Synthesis validation fails -> answer null,
    UI renders "knowledge base does not have this information"
    fallback line
```

The three ingestion paths into `knowledge_items` run independently of the query flow:

- **Path A (mirror):** `src/lib/knowledge-pr-newswire-mirror.ts` writes a corpus row for every PR Newswire press-release item, classified as `press_release`, `verification_status: unverified`.
- **Path B (admin ingest):** `POST /api/knowledge-admin/ingest` accepts markdown directly from an admin; rows land as `reviewed`.
- **Path C (promotion):** `POST /api/knowledge-admin/promote` promotes an `items` row to corpus with a `source_item_id` backlink.

Only `POST /api/knowledge-admin/acknowledge` can promote a `reviewed` row to `canonical`. Auto-promotion at insert is blocked in `src/lib/knowledge-items-store.ts`.

---

## 10. Brand and Property entity layer (Order 5)

```
                          NEW ITEM INGESTED
                                 |
                                 v
                  +-----------------------------+
                  | reasoner.ts                 |
                  | (existing score-and-store)  |
                  +---------------+-------------+
                                  |
                                  v (sponsorship-relevant categories only)
                  +-----------------------------+
                  | sponsorship-resolver.ts     |  Order 5 / BP-2
                  | - heuristic word-boundary   |  forward mode: allowAutoLink=true
                  |   match vs brands/props     |
                  | - LLM fallback (locked      |
                  |   §2.5 verbatim prompt)     |
                  +---------+----+--------------+
                            |    |
                  high-conf |    | low-conf / ambiguous
                            v    v
                +-----------------+   +-----------------------+
                | resolver_auto_  |   | resolver_review_queue |
                | link RPC        |   | (pending row)         |
                | (BP-2 0019)     |   |                       |
                +--------+--------+   +-----------+-----------+
                         |                        |
                         | append source_item_id  | admin curates
                         v                        v
                +------------------+      +----------------------+
                | sponsorships     |<-----| /entity-admin        |
                | (canonical)      |      | admin_approve_       |
                +------------------+      | review_row RPC       |
                                          | (BP-3 0020 / BP-6 0022)|
                                          +----------------------+
```

```
                BP-6 HISTORICAL BACKFILL (admin-triggered)

      POST /api/admin/backfill/items                POST /api/admin/backfill/deals
              (Bearer CRON_SECRET)                          (Bearer CRON_SECRET)
                       |                                            |
                       v                                            v
              +--------------------+                  +---------------------------+
              | backfillItemsBatch |                  | backfillDealsBatch        |
              | paginated scan     |                  | paginated scan            |
              | (200 × 25 = 5000   |                  | (200 × 25 = 5000          |
              |  rows examined)    |                  |  rows examined)           |
              +--------+-----------+                  +-------------+-------------+
                       |                                            |
                       v                                            v
              resolveSponsorshipEntities(..., {allowAutoLink:false})
                       |                                            |
                       | queue-only mode                            |
                       v                                            v
              +------------------------------+      +-----------------------------+
              | resolver_review_queue        |      | resolver_review_queue       |
              | source_item_id=<item>        |      | candidate_deal_id=<deal>    |
              | review_status='pending'      |      | review_status='pending'     |
              +------------------------------+      +-----------------------------+
                                  \                            /
                                   \                          /
                                    v                        v
                              +---------------------------------+
                              | /entity-admin Review Queue tab  |
                              | admin_approve_review_row RPC    |
                              | dispatches on:                  |
                              |   source_item_id present  -> append source_item_ids
                              |   candidate_deal_id present -> set sponsorships.deal_id
                              | XOR enforced at DB + in RPC.    |
                              +---------------------------------+
```

```
                BP-4 BRAND / PROPERTY DETAIL VIEWS

   GET /brand/[id]                                  GET /property/[id]
   getBrandDetail(id)                               getPropertyDetail(id)
        |                                                  |
        v                                                  v
  +---------------------------+                  +---------------------------+
  | Brand row + aliases       |                  | Property row + aliases    |
  | Sponsorships panel        |                  | Sponsors panel            |
  | (live sponsorships only)  |                  | (live sponsorships only)  |
  | Activation assets stub    |                  | Activation assets stub    |
  | Recent signals (chunked,  |                  | Recent signals (chunked,  |
  |  capped, soft-delete-     |                  |  capped, soft-delete-     |
  |  filtered)                |                  |  filtered)                |
  +---------------------------+                  +---------------------------+

                          GET /api/feed
                              |
                              v
                       +-----------------+
                       | getEntityBadges-|   sponsorships WHERE source_item_ids && [items]
                       | Bulk()          |   GIN-indexed overlap
                       +--------+--------+
                                |
                                v
                Team Feed item cards render brand pills (accent-blue)
                + property pills (emerald), deduped by type + entity_id
                + designation. Clicking opens the detail page.
```

```
                BP-5 ENTITY-AWARE REVENUE ENGINE INPUTS

         POST /api/revenue-engine/implementation (and /outreach)
                                |
                                v
              Promise.all([
                getStrategyMarkdown(),
                getEntityContextForItem(itemId),   // BP-5
                getCommsHistoryForProspect(itemId) // outreach only
              ])
                                |
                                v
                      +---------------------+
                      | renderEntityContext |
                      | Block(ctx)          |
                      | - budgeted tryPush  |
                      | - tracks rendered_  |
                      |   sponsorship_ids   |
                      | - hard-clipped at   |
                      |   ENTITY_CONTEXT_   |
                      |   BLOCK_CAP=4000    |
                      +---------+-----------+
                                |
                                v
                Generator system stack (conditional rule appended
                only when ENTITY_PORTFOLIO_CONTEXT is present):
                  1. cached SYSTEM_PROMPT (cache-read)
                  2. §3 verbatim (locked, untouched)
                  3. TASK_SCOPING_BLOCK (output format + voice)
                  4. ENTITY_PORTFOLIO_RULE (BP-5, conditional)
                  5. COMMS_HISTORY_RULE (CH-3, conditional)
```

---

## 11. What's NOT in this diagram (yet)

- **Oversight Agent enumerates `ENTITY_PORTFOLIO_CONTEXT` as a grounding source (Order 5b).** Lockstep update to Spec_Order_2 §3 verbatim + agent constant. Bounded gap: the BP-5 generator rules direct the model to use portfolio facts to shape angle rather than enumerate them in the body.
- **Knowledge Base feeds the Outreach generator.** Today the corpus powers the Ask DeepIntel synthesis + verifier surface only. Next natural wiring: Outreach generator reads `knowledge_items` as an additional grounding input alongside Strategy.md, the prospect signal, Implementation.md, Comms History, and the entity portfolio.
- **Auto-suggested Strategy.md edits from Oversight flag patterns.** Pre-populate the Strategy Admin form with proposed edits when the Oversight Agent's flag history shows a repeated capability gap.
- **People and Relationship Intelligence (Order 6).** Specced. Walks Brand → Property → Person graphs. Was waiting on Order 5; now next on deck.
- **Activation assets curation UI.** The `sponsorship_activations` table from BP-1 is reserved on the Brand/Property detail pages; an admin curation surface ships in a follow-up.
- **Real email send (Phase 3).** Gmail API integration plus outbound queue plus delivery plus bounce/reply ingestion plus a feedback loop into Comms History.
- **Investor side.** Mirror pipeline against an investor signal stream. Reg D 506(b) and 506(c) gating on the Outreach generator's task block.
- **HubSpot CRM integration.** `crm_links` table designed; sync route designed; blocked on workspace access.
- **Differentiated reviewer permissions inside Strategy approval.** Today a Reviewer is anyone in `STRATEGY_REVIEWER_PERSONAS` (Steve and Dave).

---

*ASCII-only. If a visual diagram is needed for a deck, this doc is the source of truth for what to render.*
