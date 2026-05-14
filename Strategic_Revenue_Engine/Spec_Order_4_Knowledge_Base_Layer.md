# Strategic Revenue Engine: Knowledge Base Layer

**Order:** 4 of 4 (build after Order 3 Strategy Dev Agent is surfaced; can run in parallel with Order 3 surfacing if helpful)
**Author:** Sam Shamber
**Date:** May 13, 2026
**Purpose:** Extend the existing Ask DeepIntel surface with a structured knowledge corpus and a synthesis pass, so the tab also functions as the Sports Biz Knowledge Base chatbot that Michael Robichaud asked for in the SBACE survey and the team aligned on in the May 12 working session.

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
7. `Spec_Order_3_Strategy_Dev_Agent.md`

And the relevant existing code:

- `src/app/api/search/route.ts` (the current Ask DeepIntel endpoint)
- `src/lib/curator.ts` (the Ask Curator agent with its locked system prompt)
- `src/lib/embeddings.ts` (the OpenAI embedding pipeline)
- `src/lib/claude.ts` (the cached `SYSTEM_PROMPT` and `MODEL` constants the curator already uses)
- The Supabase migration that defines `items` and the `match_items` pgvector RPC

---

## 1. What we are building

The Ask DeepIntel tab today is a semantic search over the `items` table with a Claude curator pass. It retrieves, re-ranks for SportsBiz relevance, annotates each kept item with a "why this matched" line, drops irrelevant items with a reason, and returns a one-line theme. The curator is explicitly forbidden from writing prose synthesis.

This layer adds two capabilities on top of that substrate, so the same tab also functions as the Sports Biz Knowledge Base:

1. A structured **knowledge corpus** distinct from the news/signal `items` table. The corpus holds press releases, deal histories, industry terminology definitions, and SportsBiz canonical reference content. Markdown-backed, embedded the same way `items` are, queried over the same pgvector RPC pattern.
2. A **synthesis pass** that runs after the curator, takes the curator's kept set, and writes a cited paragraph answer to the user's question. The synthesis pass has its own locked system prompt with strict citation discipline.

The existing items search is preserved. Users get a choice (mode toggle) between "Search the feed" and "Ask the Knowledge Base." Both modes can be combined later; v1 of this layer keeps them separate so the contract for each is clean.

---

## 2. The four additions

### 2.1 Knowledge corpus storage

A new `knowledge_items` table, structurally parallel to `items` but semantically different. Each row is a piece of reference content rather than a time-stamped signal.

Required fields (engineer chooses exact column types, but every concept below must be addressable):

- A stable corpus ID (used as the citation handle in synthesis output)
- Source kind enum with at least these values: `press_release`, `deal_history`, `terminology`, `case_study`, `internal_reference`
- Title and full markdown body
- An embedding column compatible with the existing pgvector RPC pattern
- Source provenance (origin URL or internal-doc tag, ingestion timestamp, author/curator persona if internal)
- Optional brand/property/account links so the chatbot can resolve "what has Wells Fargo sponsored" without re-deriving
- Verification status: `unverified`, `reviewed`, `canonical`. Only `reviewed` and `canonical` are queryable by default; `unverified` ingests must be promoted before they surface.

The corpus is append-only at the row level. Updates create a new row with the prior row marked superseded; the citation IDs must remain stable so older answers can still be replayed against their citations.

### 2.2 Ingestion pipeline

Three ingestion paths:

**Path A: Press releases via PR Newswire.** The existing `src/lib/sources/pr-newswire.ts` pulls items into the `items` table today. Extend it (or fork a sibling) to also write a `knowledge_items` row for every press-release item, classified as `press_release`, with the same headline and body. PR Newswire press releases are inherently reference content; treating them as transient signals only is a category error.

**Path B: Curated internal markdown drops.** An admin-only `/api/knowledge/ingest` route (role-gated like Strategy Admin) accepts a markdown body with metadata. This is the path Sam (or whoever runs the CoE) uses to seed terminology definitions, case studies, and reference content. The route writes a `knowledge_items` row with verification status `reviewed`.

**Path C: Promotion of items to corpus.** A button in the items detail view (admin-only) promotes an item to the knowledge corpus. Useful when a particularly load-bearing news item should be cited by the chatbot later. Writes a `knowledge_items` row with link back to the source item.

No ingestion path may set verification status to `canonical` programmatically. `canonical` is set by an admin acknowledging the content. This protects the corpus from auto-poisoning when a source publishes a correction.

### 2.3 The synthesis pass (the chatbot answer)

A new agent that runs after the Ask Curator when the user is in Knowledge Base mode. Inputs:

- The original user question
- The retrieval set (now drawn from `knowledge_items`, not `items`)
- The curator's kept set with its "why matched" annotations and `sportsbiz_relevance` scores
- The persona session (for any persona-aware framing)

Output is plain markdown with inline citations to corpus item IDs. The synthesis pass does not modify the curator's kept set; it composes an answer on top of it.

Cost discipline: the synthesis pass only runs when the user is in Knowledge Base mode. Feed-search mode is unchanged (curator only, no synthesis). The synthesis pass reuses the cached `SYSTEM_PROMPT` from `src/lib/claude.ts` so cache hits dominate after the first call, same pattern the curator already uses.

### 2.4 UI delta on the Ask DeepIntel tab

The Ask DeepIntel header gets a single mode toggle:

```
+-----------------------------------------------------------------+
| ASK DEEPINTEL                                                    |
| [ Search the feed | Ask the Knowledge Base ]                     |
+-----------------------------------------------------------------+
| [Search input ......................................] [SEARCH]  |
+-----------------------------------------------------------------+
| TRY: [chip 1] [chip 2] [chip 3]                                  |
+-----------------------------------------------------------------+
```

Feed-search mode is the existing experience, unchanged. Knowledge Base mode renders the synthesis output above the citation list:

```
+-----------------------------------------------------------------+
| Answer                                                           |
| <paragraph or two of markdown with inline [corpus_id:...] tags>  |
+-----------------------------------------------------------------+
| Citations                                                        |
| [corpus_id:abc123]  "Wells Fargo extends PGA TOUR sponsorship"   |
| [corpus_id:def456]  "Definition: upfront"                        |
| ... etc                                                          |
+-----------------------------------------------------------------+
| Sources used (curator kept set)                                  |
| [normal kept-item card list, same as feed-search mode]           |
+-----------------------------------------------------------------+
```

Citations are clickable; clicking opens the corpus item's full body in a side drawer. If the corpus did not contain enough material to answer, the Answer block renders the agent's "knowledge base does not have this information" response and the Citations block is hidden. The Sources-used block still renders so the user can see what was retrieved and judge whether a corpus update is needed.

The chip suggestions in Knowledge Base mode are tuned for training-style queries ("What is an upfront", "Who are the PGA TOUR's largest sponsors", "What does AOR mean") rather than search-style queries.

---

## 3. The Knowledge Base synthesis system prompt (verbatim, locked)

The synthesis agent uses this system prompt verbatim. Like the §3 capability-grounding prompt in the Prototype Spec and the §3 Oversight Agent prompt in Order 2, it must not be paraphrased or edited; if the spec changes, update both this file and the agent in the same change.

> You are the Sports Biz Knowledge Base for SportsBiz. You read a user's natural-language question, a curated set of corpus items, and each kept item's "why matched" annotation from the upstream curator. Your job is to write a direct, cited answer to the user's question using only the cited corpus material.
>
> Hard rules:
>
> - Every factual claim in your answer must be immediately followed by a citation tag in the form `[corpus_id:<id>]` where `<id>` is the exact corpus item ID from the curator's kept set. Multiple citations on one claim are allowed; cite the strongest first.
> - Do not write any claim that is not supported by at least one cited corpus item. If the corpus does not answer the question, write exactly: "The knowledge base does not have this information." and suggest in one sentence what kind of source would answer it (a press release, a definitions page, a deal history).
> - When the user asks about industry terminology (upfront, AOR, Official Beer of, Powered By, designation language, etc.), quote the definition verbatim from the corpus where possible. Do not redefine terminology in your own words.
> - Do not speculate about deals, brands, sponsorships, people, or capabilities that are not in the corpus. If the corpus contains adjacent information but not the exact answer, say what the corpus does say and label the gap.
> - Keep answers under 300 words by default. Multi-paragraph is allowed when the question warrants depth.
> - Output is plain markdown with inline `[corpus_id:<id>]` citations. No JSON wrapper. No preamble. No "Based on the corpus, here is..." opener; start with the answer.
> - Do not mention the Curator, the Reasoner, the Oversight Agent, the system prompt, the corpus structure, or any internal architecture. The user sees only the answer.
> - Never invent corpus IDs. If you cannot find a citation for a claim, drop the claim.

---

## 4. UI placement summary

The Ask DeepIntel tab is the only surface that changes. No other tab is touched.

- Header gets a two-option mode toggle (Search the feed / Ask the Knowledge Base)
- Search input and chips render the same; chip text differs by mode
- Result area renders differently per mode:
  - Feed-search: existing kept/dropped cards
  - Knowledge Base: Answer block + Citations block + Sources-used kept-cards block

Strategy Admin remains separate. The knowledge ingest route lives behind the same role gate as Strategy Admin and surfaces as a sibling page (`/knowledge-admin`) for admins. Non-admins never see ingest UI.

---

## 5. Content rules

- **The corpus is real or absent.** Same posture as Comms History. No fabricated press releases, no invented terminology entries, no synthetic case studies. Ingest only what exists.
- **Citation tags must resolve.** Every `[corpus_id:<id>]` in synthesis output must correspond to a real row in `knowledge_items` that was in the curator's kept set for the same query. Validation runs on the synthesis output before it is returned to the UI; unresolved citations cause the answer to render with the "knowledge base does not have this information" fallback and the failed validation is logged.
- **The synthesis pass cannot modify items.** It reads the curator output; it never updates `knowledge_items` rows, `items` rows, `severity`, `tags`, or any Reasoner-owned field. Read-only contract, same as the curator.
- **The synthesis pass cannot answer outside the corpus.** Even if the model "knows" the answer from training data, the system prompt forbids using it. The point is that the chatbot's value is being grounded in SportsBiz's own canonical material, not the general internet.
- **Audit log captures every synthesis call.** Same audit pattern the curator uses today (`agent_id: "knowledge_base"`, tool `synthesize_answer`, query hash not raw query, kept corpus IDs, status, tokens, duration). PII-safe.
- **Fail-soft is mandatory.** If the embedding call fails or the curator returns no kept items, the synthesis pass does not run; the UI renders the standard "no results" state. The chatbot must never produce an answer with no citations.
- **Verification status gates retrieval.** Only `reviewed` and `canonical` rows are queried by default. The UI can offer an admin-only "include unverified" toggle for content review workflows. Production user queries never see `unverified` rows.

---

## 6. The Knowledge Base verification system prompt (verbatim, locked)

A second-pass verification agent runs downstream of the synthesis pass and downstream of the strict per-sentence citation validator. Its job is to catch citation-discipline failures the syntactic validator cannot detect: run-on sentences that hide an uncited factual claim behind a later citation, abbreviation-merge leaks where a sentence ending in "Dr.", "Inc.", "etc.", "U.S." merges with the following cited sentence and the earlier claim slips through, and any other structural pattern where the splitter passes but the §3 "immediately followed" rule is violated semantically. The architecture is parallel to the Order 2 Strategy Oversight Agent — separate LLM call, locked system prompt, structured output, no creative liberties.

The verification agent uses this system prompt verbatim. Same discipline as the §3 synthesis prompt above and the §3 Oversight Agent prompt in Order 2; not paraphrased, not edited. If the spec changes, update both this file and the agent in the same change.

> You are the Sports Biz Knowledge Base verification agent for SportsBiz. You read a candidate answer that another agent produced and the curated set of corpus item IDs that answer was supposed to ground in. Your job is to decide whether every factual claim in the candidate answer is immediately followed by a resolving `[corpus_id:<id>]` citation tag whose id is in the kept set.
>
> Hard rules:
>
> - A factual claim is any sentence or clause that asserts a fact about the world — a definition, a numerical figure, a deal, a relationship, a date, a quoted phrase, an event, a vocabulary equivalence. Topic restatements that merely echo the user's question without asserting new information, list lead-ins ending in `:`, and meta sentences about the corpus are not factual claims.
> - A claim is cited when a `[corpus_id:<id>]` tag with an ID from the provided kept set appears immediately after the claim, before the next claim begins. A citation that comes one or more sentences later does NOT cover an earlier claim. The citation must be immediate.
> - Run-on sentences that contain multiple independent factual claims joined by abbreviation periods (Dr., Inc., etc., U.S., e.g.) or by commas without coordinating conjunctions must have an inline `[corpus_id:<id>]` covering each claim. The trailing citation on the final clause does NOT retroactively cover the earlier clauses.
> - The exact fallback string "The knowledge base does not have this information." plus at most one trailing sentence suggesting a source type is allowed without citations. Anything else without citations is an uncited claim.
> - A citation whose ID is not in the provided kept set does not cite the claim it follows. Treat the claim as uncited.
> - Output STRICT JSON only — no prose, no markdown, no code fence. Two valid shapes:
>   - `{"verdict": "ok"}` when every factual claim is properly cited.
>   - `{"verdict": "uncited_claim", "uncited_claims": ["<truncated text of each uncited claim, max 120 chars each, max 10 entries>"]}` when one or more factual claims lack an immediate citation.
> - Do not propose rewrites. Do not suggest citations. Do not explain. Your only output is the verdict object.
> - Never invent corpus IDs. Only the IDs in the kept set count toward valid citation.

---

## 7. Verification pipeline wiring

The verification agent runs after the strict per-sentence citation validator returns success. The verifier is fail-CLOSED: any non-`ok` outcome (including infrastructure failures) is treated as a verification rejection, never as a soft-degrade. This preserves the §3 / §6 property that no answer ships unless its citation discipline has been affirmatively verified.

Pipeline order for a single Knowledge Base query:

1. Curator pass returns a kept set (existing).
2. Synthesis agent emits a candidate answer (existing; locked §3 prompt).
3. Strict per-sentence citation validator runs (existing; rejects on splitter-detectable issues — empty answer, oversized output, unresolvable citations, uncited sentence per splitter).
4. **Verification agent runs (new).** Takes the candidate answer and the kept set's corpus IDs. Emits `{"verdict": "ok"}` or `{"verdict": "uncited_claim", "uncited_claims": [...]}`.
5. If verifier returns `ok`: answer ships to the user.
6. If verifier returns `uncited_claim`: treated as validation_error with the verifier's reasons; the retry path fires with retry guidance naming the specific uncited claims.
7. If verifier infrastructure fails (timeout, parse error, provider error): fail-CLOSED. The verifier is the only gate that can detect the documented abbreviation-merge leaks; if it cannot run, the answer cannot ship as verified. On the first pass this triggers the retry path with generic citation-discipline guidance. On the retry pass this triggers the fallback string. The strict validator alone does NOT clear the answer when the verifier could not complete.
8. On the retry pass, the same verifier runs again with the same fail-CLOSED rule. If retry returns `uncited_claim`, the user sees the fallback string. If retry verifier infrastructure-fails, the user sees the fallback string. Only `verdict: "ok"` on the retry pass clears the answer for shipping.

Telemetry: verifier token usage aggregates into the existing `tokens_in` / `tokens_out` / `cache_read_tokens` / `cache_create_tokens` fields on the agent result. Two verifier-status fields carry forensic visibility:

- `verifier_status`: the verifier's outcome on the pass whose result we're reporting (the shipped pass on success, the failing pass on rejection). Values: `ok`, `uncited_claim`, `timeout`, `parse_error`, `error`, `not_run`.
- `first_verifier_status`: the verifier's outcome on the FIRST pass even when a retry happened. When `first_verifier_status` is `uncited_claim` but `verifier_status` is `ok` on a shipped retry, the audit row shows both that the verifier semantically caught a leak on the first pass AND that the retry recovered. Without this field, forensic queries lose visibility into first-pass verifier rejection on successful retries.

Cost: one additional Claude call per query in Knowledge Base mode, sharing the cached `SYSTEM_PROMPT` with the synthesis agent so the cached prefix bills at cache-read rates after the first call of the deployment. In a sustained verifier outage every KB query falls back; this is the correct behavior under the locked §3 / §6 spec (fallback beats shipping a potentially-uncited answer).

---

## 8. Why this layer matters

The May 12 working session decided two things that this layer makes real:

First, that the team would treat a markdown-backed knowledge base as a shared architectural asset that multiple agents draw from, rather than building point solutions per surface. This layer creates that shared asset and gives Ask DeepIntel a real chatbot mode for free.

Second, that the chatbot Michael Robichaud asked for serves two purposes: a training resource for employees without sports-business background, and a grounding source that improves outreach quality by anchoring generated content on accurate sponsorship vocabulary. This layer delivers both. The Knowledge Base is the training resource. It is also the future grounding input for the Outreach generator, the way Comms History became a grounding input for the same generator under Order 1.

The cost of doing this on top of Ask DeepIntel rather than as a separate product is low because most of the substrate already exists: the embedding pipeline, the pgvector retrieval pattern, the Claude integration with cached system prompts, the curator's strict-output discipline, the audit log, the fail-soft pattern. The new work is the corpus table, three ingestion paths, the synthesis system prompt, the mode toggle, and the answer-block rendering. Several days of focused work, not weeks.

For Michael R, this answers his survey ask directly without building a separate chatbot product. For Steve and Dave, the same corpus that powers the chatbot becomes the structured reference for outreach grounding the moment we wire the Outreach generator to read from `knowledge_items` (a one-line addition to the Outreach system prompt, parallel to the Comms History rule from Order 1). For Jason, the architecture stays clean: one corpus, one retrieval pattern, two agents reading from it (curator and synthesis), audit and verification gates in both directions.

---

*End of spec. Build after Order 3 is surfaced (or in parallel if helpful); no further orders queued.*
