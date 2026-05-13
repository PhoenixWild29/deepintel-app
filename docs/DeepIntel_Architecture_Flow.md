# DeepIntel --- Strategic Revenue Engine Architecture & Flow

> **Status note (May 13, 2026):** This document was relocated and
> superseded by `Strategic_Revenue_Engine/Strategic_Revenue_Engine_Architecture_Flow.md`
> in PR #54. The canonical version (main `81184fe`) covers all three
> Orders of the Strategic Revenue Engine including the Strategy Dev
> Agent layer + `strategy_versions` table + atomic Reviewer approval
> RPC --- none of which exist in the snapshot below. The body of this
> file is preserved as a historical pre-Order-3 record; do not treat
> it as current.

ASCII reference diagrams for the Revenue Engine layers as deployed. For
an interactive walkthrough see *DeepIntel_Demo_Walkthrough*. For
business framing see *DeepIntel_Whats_Live*.

**As of:** May 8, 2026 --- main `8db3e8b`. All migrations applied
(`0012_comms_history.sql`, `0013_oversight_flags.sql`,
`0014_regenerated_artifacts.sql`).

------------------------------------------------------------------------

## 1. The high-level layer stack

    +-------------------------------------------------------------+
    |                       REVENUE ENGINE TAB                     |
    |                  (src/components/RevenueEngine.tsx)          |
    +-------------------------------------------------------------+
                                  |
                  +---------------+----------------+
                  |                                |
                  v                                v
    +----------------------+         +-----------------------------+
    |  GENERATIVE LAYER    |         |  DETECTIVE LAYER            |
    |  (preventive guard)  |         |  (review-time guard)        |
    |                      |         |                             |
    |  - Implementation    |         |  - Strategy Oversight Agent |
    |    generator         |  ---->  |    (separate LLM call)      |
    |  - Outreach          |  flags  |  - Reviewer surface         |
    |    generator         |         |  - Acknowledge / Escalate   |
    |                      |         |  - Regenerate + archive     |
    +----------------------+         +-----------------------------+
                  |                                |
                  | approved drafts                | resolved flags +
                  | (verbatim)                     | regenerate audits
                  v                                v
    +-------------------------------------------------------------+
    |                       PERSISTENCE LAYER                      |
    |                                                              |
    |  comms_history    | substantive content store (CH-1)         |
    |  oversight_flags  | flag store (SO-1)                        |
    |  regenerated_     | archive store (SO-3b)                    |
    |    artifacts      |                                          |
    |  audit_log        | metadata-only forensic chain             |
    +-------------------------------------------------------------+

------------------------------------------------------------------------

## 2. Per-prospect generation flow (left-to-right)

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

------------------------------------------------------------------------

## 3. Approval gate flow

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

------------------------------------------------------------------------

## 4. Resolve flow (Acknowledge / Escalate)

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

------------------------------------------------------------------------

## 5. Regenerate flow (the most complex, SO-3b)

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

------------------------------------------------------------------------

## 6. The hash chain (forensic backbone)

Every artifact carries a 16-hex sha256-truncated hash. Hashes chain
across the flow so any single forensic query reconstructs the full
lineage.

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

A single forensic query starting from any artifact's hash can walk
forward (what came after) or backward (what came before) through the
entire history.

------------------------------------------------------------------------

## 7. Database tables and what each one stores

  -------------------------------------------------------------------------------------
  Table                     Migration       Purpose         Content type
  ------------------------- --------------- --------------- ---------------------------
  `items`                   0001            Public-source   News headlines + summaries
                                            signals (Google --- public information
                                            News,           
                                            Crunchbase, SEC 
                                            EDGAR, Reddit,  
                                            ...)            

  `accounts`                0001            SportsBiz       Company names, industries,
                                            target          anchor flags
                                            companies       

  `item_account_links`      0001            Resolves a      confidence-weighted
                                            signal to a     
                                            target account  

  `profiles`                0001            The four seeded persona_id, role, watchlist
                                            personas        

  `audit_log`               0001            Forensic        **Metadata only --- never
                                            metadata for    raw generated content**
                                            every agent     
                                            run, approval,  
                                            resolution,     
                                            regenerate      

  `comms_history`           **0012**        Approved        Verbatim email markdown +
                                            Outreach.mds    persona + hashes +
                                            drafts (CH-1)   correlation IDs

  `oversight_flags`         **0013**        Strategy        severity + quoted_claim +
                                            Oversight Agent source_grounded_against +
                                            flag emissions  explanation + status
                                            (SO-1)          

  `regenerated_artifacts`   **0014**        Original        Verbatim markdown of the
                                            artifacts       discarded artifact +
                                            archived on     old/new lineage
                                            Regenerate      
                                            (SO-3b)         
  -------------------------------------------------------------------------------------

**RLS posture:** every new table is `enable row level security` +
service-role-only policy. Anonymous and authenticated clients are
denied; the Next.js routes that need to write or read use the
service-role client server-side.

------------------------------------------------------------------------

## 8. The four LLM call types and their system stacks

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
    |  D   | Reasoner (legacy,   | 1. SystemPrompt (cached)              |
    |      | scores items)       | 2. Reasoner task block                |
    +------+---------------------+---------------------------------------+

Every "verbatim" prompt is locked to a specific spec section with an
explicit /\*\* locked verbatim --- do not paraphrase \*/ comment in
code. Spec changes update both the const and the spec file in the same
commit.

------------------------------------------------------------------------

## 9. What's NOT in this diagram (yet)

- **Strategy Dev Agent (Order 3).** Will sit between the Oversight Agent
  and Strategy.md, monitoring flag patterns and proposing Strategy.md
  edits when the same drift fires repeatedly. Reviewer-approved edits
  feed back into the cached SystemPrompt.
- **Real email send (Phase 3).** Gmail API integration. After Send, an
  outbound queue + delivery + bounce/reply ingestion + a feedback loop
  into Comms History (was the angle effective? did the prospect reply?
  did a meeting get set?).
- **Investor side (v0.2).** Mirror pipeline against an investor signal
  stream. Reg D 506(b)/506(c) gating on the Outreach generator's task
  block.
- **HubSpot CRM integration.** `crm_links` table designed; sync route
  designed; blocked on workspace access.
- **Reviewer permissions model.** v0.1 lets any logged-in persona
  resolve any flag. v0.2 adds role differentiation (e.g., only senior
  reviewers can resolve High flags via Acknowledge).

------------------------------------------------------------------------

*Generated May 8, 2026 --- main* `8db3e8b`*. ASCII-only; if a visual
diagram is needed for a deck, this doc is the source of truth for what
to render.*
