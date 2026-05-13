# Codex Review Prompt Playbook

Copy-paste prompts for OpenAI Codex (or any reviewer-mode coding agent) to perform structured reviews after each Phase A/B/C/D build prompt completes. Pairs 1:1 with `docs/CLAUDE_CODE_PROMPTS.md`.

**The loop:**
1. Paste a Claude Code build prompt → Claude Code does the work, opens a PR.
2. Paste the matching Codex review prompt below → Codex returns structured findings.
3. Decide: merge, ask Claude Code to address blocking findings, or close.

**How to use:** the established workflow is to send the PR diff to Codex Cloud (cloud.openai.com/codex) inline — paste the full diff in a fenced block within the prompt rather than referencing files by path. See `feedback_codex_prompt_format.md` in Claude Code's auto-memory for the exact prompt structure (the SD-3 PR #57 review pass is a good reference example).

> **Status note (May 13, 2026 — main `81184fe`):** The "What v0.1 actually shipped" section below has been brought in sync with current reality. The Phase A and Phase B review prompts that follow are still useful for any new repos cut from this template; for in-flight work on this codebase the relevant prompts are in Phase C and the newer SRE sub-PR review pattern (described at the end of this file).

---

## What v0.1 actually shipped (context every reviewer should have)

These are non-obvious facts about the codebase that reviewers regularly miss. Skim before your first review on this repo:

- **Seven source agents are live**: Google News RSS, SEC EDGAR, Federal Register, Reddit RSS, PR Newswire RSS, HackerNews, Sports Tech Investments. Don't flag absences from this list; do flag if a new agent doesn't follow the same pattern.
- **`ai_actions` is `Partial<Record<PersonaId, string>>`**, not a single `ai_action: string`. Every item carries different recommended actions for different personas. Any change that flattens this back to a single string is a 🛑 architectural regression.
- **The cron route streams NDJSON with a 10-second heartbeat** (`/api/cron/refresh-sources`). This is required because Vercel's edge proxy enforces a ~60s response-start timeout independent of `maxDuration`. Any PR that reverts to a single JSON response is breaking production.
- **The Reasoner dedup query is chunked (DEDUP_BATCH=20).** A single `.in("external_id", [...])` with long Google News URLs blows past PostgREST's ~8KB URL cap and silently returns empty data. Any PR that removes the chunking is a stealth bug.
- **Bulk insert is actually upsert** with `onConflict: "external_id", ignoreDuplicates: true`. Race-safe between concurrent cron runs. Don't refactor to plain insert.
- **The Claude system prompt is deliberately >2048 tokens** to trigger Sonnet 4.6 prompt caching. Don't let a PR shorten it without verifying the token count stays above the cache threshold.
- **UI uses the stadium-dark theme** — custom `stadium.bg`, `stadium.panel`, `accent.blue`, `accent.gold` from `tailwind.config.ts`, plus Inter and Bebas Neue fonts. Any new UI that uses raw Tailwind colors (e.g., `bg-slate-50`) instead of the stadium tokens is inconsistent.
- **Two crons run**: `0 */4 * * *` to `/api/cron/refresh-sources` for source refresh, plus `0 9 * * *` to `/api/cron/deals-maintenance` for the Deal Ops dashboard.
- **ESLint runs via flat config** — `npm run lint` is `eslint .`, not `next lint`.
- **16 migrations** in `supabase/migrations/`, run in order from `0001_init.sql` through `0016_approve_strategy_version.sql`. Any new feature that needs schema is `00NN_<name>.sql` next-numbered.
- **Real Supabase Auth is live** (B4b, May 2026). Middleware at `src/middleware.ts` 401s any unauthenticated `/api/*` request that isn't on the public-prefix allowlist (auth/cron/admin/login). New routes inherit this gate automatically.
- **The Strategic Revenue Engine is live in three Orders**: Comms History (CH-1/2/3 — `comms_history` table), Strategy Oversight Agent (SO-1/2/3a/3b — `oversight_flags` + `regenerated_artifacts`), Strategy Dev Agent (SD-1/2/3 — `strategy_versions` + the `approve_strategy_version` plpgsql function). Don't suggest reverting any of these layers. Reviews of new work in these areas should check that the three-block prompt pattern (cached SystemPrompt + verbatim §3 prompt + additive task-scoping) is followed and that audit_log rows stay metadata-only.
- **Personas + roles**: `steve = admin + reviewer`, `dave = reviewer`, `sarah` and `jason` are non-admin/non-reviewer. Role gates live in `src/lib/strategy-roles.ts`.

---

## Phase A reviews — initial setup

### Review A1 — git init + first commit

> Run after Claude Code finishes A1.

```
Review the result of the A1 build prompt (git initialization + first commit + push to GitHub).

Check:
1. Run `git log --oneline -5` and confirm there's exactly one commit on main with the conventional-commits message that starts "feat: initial DeepIntel v0.1 scaffold".
2. Run `git status` and confirm working tree is clean.
3. Run `git ls-files | wc -l` and tell me the count. Should be ~30 files.
4. Run `git ls-files | grep -E "(\.env|node_modules|\.next|\.DS_Store)"` and confirm zero matches. If any match, that's a 🛑 blocking finding — secrets or build artifacts got committed.
5. Open https://github.com/PhoenixWild29/deepintel-app and verify the push landed (file count matches, README displays).
6. Confirm the repo is set to Private (not Public).
7. Spot-check the commit author shows "Samuel Shamber" with the right email.

Use the standard review output format from CODEX.md.
```

### Review A2 — local dev setup

```
Review the result of A2 (npm install + .env.local + local dev + first cron seed).

Check:
1. `node_modules` exists and `npm ls` shows no missing peer deps.
2. `.env.local` exists. DO NOT print its contents. Just confirm it exists and that all 5 required keys (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, CRON_SECRET) are non-empty.
3. `npm run type-check` passes.
4. `npm run lint` passes (note: lint runs via `eslint .` flat config, not `next lint`).
5. Hit http://localhost:3000 and confirm the stadium-dark UI loads with the persona switcher visible.
6. Hit http://localhost:3000/api/feed and confirm a JSON response with items. Verify the items include `ai_actions` as an object (per-persona map), not `ai_action` as a string.
7. Curl the cron with the bearer secret and confirm the response is NDJSON streaming (multiple lines starting with {"event":...}), not a single JSON object. The stream should include "start", at least one "heartbeat", "fetched", and "complete" events.
8. In Supabase SQL editor, run `select count(*), source from items group by source` and confirm we have items from at least 3 of the 4 sources (google_news, sec_edgar, federal_register, reddit).

Use the standard review output format. Pay extra attention to whether real items have plausible AI summaries and per-persona recommended actions — not just headline echoes, and not just one generic action repeated across personas.
```

### Review A3 — Vercel production deploy

```
Review A3 (Vercel deployment).

Check:
1. The production URL returns 200 and renders the stadium-dark UI.
2. Vercel project env vars are all set (don't print values, just count: should be 5).
3. Vercel Cron is registered (vercel.json contains the entry with schedule "0 */4 * * *", Vercel dashboard shows it scheduled).
4. Manually triggered the production cron with the bearer secret. Response is NDJSON streaming — confirm at least one "heartbeat" event arrives within 15 seconds of "start", and a final "complete" event with `ok: true`.
5. Production Supabase has new items written within the last 5 minutes after the manual trigger. Spot-check one item and confirm `ai_actions` is a non-empty object with per-persona keys.
6. The Vercel function logs show no unhandled errors in the cron run.
7. The deployed git SHA matches `git log -1 --format=%H` locally.

Use the standard review output format. The cron should take 60–90 seconds — that's expected and the streaming design accounts for it. Flag only if it exceeds the 300s `maxDuration`.
```

### Review A4 — custom domain

```
Review A4 (custom domain on Vercel).

Check:
1. The custom domain resolves to the Vercel deployment via DNS.
2. HTTPS is active (no certificate errors).
3. The custom domain renders the same content as the Vercel-assigned URL.
4. www subdomain (if applicable) redirects properly.

Use the standard review output format.
```

---

## Phase B reviews — v0.2 features

### Review B1 — PR Newswire source — ✅ shipped (review prompt retained for template use)

```
Review the feat/pr-newswire-source PR.

Check the source-agent-specific items from CODEX.md:
- external_id stable + dedup works
- User-Agent set, polite spacing between requests
- Promise.allSettled wraps the fetch so PR Newswire failures don't kill other sources
- Registered in src/lib/sources/index.ts
- source_category logic matches the prompt (deals if sponsorship keywords, else news)

Plus:
- Verify with the live API: hit one of the PR Newswire RSS feeds in a browser and confirm the schema parsed matches reality.
- Spot-check 3 items in Supabase and confirm Claude scored them sensibly (severity is reasonable, persona_relevance non-empty, ai_summary captures the gist).
- Check the PR template was filled in completely.

Use the standard review output format.
```

### Review B2 — HackerNews source — ✅ shipped

```
Review the feat/hackernews-source PR.

Check:
- Source-agent checklist from CODEX.md.
- Algolia API URL is correct format (`hn.algolia.com/api/v1/search_by_date?query=...&tags=story`).
- Each topic gets its own fetch call — no merged queries.
- external_id format is `hn:[objectID]` for stable dedup.
- source_category is "competitor" for the AI/agent topics, "news" otherwise — verify a sample of items.
- Tag scheme makes Items findable later (e.g., tag includes "anthropic" or "goose").

Use the standard review output format.
```

### Review B3 — Slack alerts on critical severity — ⏸ deferred (no Slack workspace yet)

```
Review feat/slack-critical-alerts.

This is medium-risk because it touches the core reasoner. Be thorough.

Check:
1. SLACK_WEBHOOK_URL added to .env.example with comment.
2. README updated to mark Slack alerts as v0.2 capability.
3. The webhook POST happens AFTER the item is successfully upserted to items (not before) — so we don't alert on items that fail to persist. Note: the upsert is in `reasonAndStore`, after the chunked dedup + score loop.
4. Webhook failures are caught and logged but don't crash the cron — Slack being down shouldn't kill the entire refresh. The cron route's NDJSON streaming should still emit a "complete" event.
5. The audit_log entry includes notification metadata.
6. Rate limiting: if 5 critical items hit at once, do we send 5 separate messages or batch them? Either is valid but should be intentional.
7. The Slack message format is readable on mobile (test on a phone if possible) and includes a clickable link to the source. Per-persona context: the alert should reference WHICH persona the action is for (the `ai_actions` map), not a generic action.
8. NO sensitive data leaked into the webhook payload — sponsor data, internal account IDs, etc.
9. The webhook send doesn't break the streaming heartbeat — if Slack takes >10s, the cron's heartbeat ticker should still fire on schedule.

Use the standard review output format. Flag any IDOR-style concern even if it seems unlikely.
```

### Review B4 — Supabase Auth (HIGH risk) — ✅ shipped (B4a RLS + B4b real Auth)

```
Review feat/supabase-auth. This is HIGH risk — auth changes are where IDOR vulnerabilities hide. Be thorough and slow.

IDOR check (most important):
1. Walk every API route under src/app/api/. For each, identify how user_id is determined.
2. /api/briefing/[userId] — was [userId] removed from the URL and replaced with auth-session-derived user_id? If [userId] is still in the URL, can user A pass user B's id and get user B's briefing? That's a 🛑 blocking finding.
3. /api/feedback — same check. Body should not accept arbitrary user_id; it must come from session.
4. Any new route — same check.

Standard auth checks:
1. middleware.ts redirects unauthed users to /login on every protected route.
2. /login and /auth/callback are in the public allowlist.
3. Session cookies have HttpOnly, Secure (in prod), SameSite=Lax minimum.
4. Magic-link tokens are single-use and time-bounded by Supabase defaults — verify in Supabase dashboard.
5. Sign-out actually clears the session client AND server side.

Schema check:
1. Migration 0002_auth.sql is forward-only.
2. RLS policies are added to profiles table and any new tables that reference auth.users.
3. Backfill: existing 4 seeded personas need to be either linked to test users or marked as system rows.

UI check:
1. Persona switcher hidden when authed (or shown only to admins).
2. /login page has clear messaging.
3. SETUP.md updated with the manual Supabase auth provider configuration step.

Use the standard review output format. If you find an IDOR or auth-bypass, mark the verdict 🛑 and DO NOT downgrade.
```

### Review B5 — pgvector semantic search — ✅ shipped (migration 0003)

```
Review feat/pgvector-search.

Check:
1. Migration 0003_pgvector.sql enables the extension and adds the column with the right dimension count for the chosen embedding model (1024 for Voyage-3, 3072 for OpenAI text-embedding-3-large).
2. HNSW index is created with reasonable m and ef_construction params (m=16, ef_construction=64 are good defaults).
3. Embeddings are generated and stored on the same insert path as items (or in a follow-up update — either is fine but should be documented).
4. The /api/search route embeds the query then runs `<=> '[vector]'::vector` cosine similarity, with LIMIT.
5. The backfill script handles batches and errors gracefully — running it on 1000 items shouldn't OOM or rate-limit.
6. CLAUDE.md is updated to document which embedding model was chosen and why.
7. Cost analysis: how much does embedding generation add per cron run? (Should be ~$0.02 / 100 items with Voyage-3.)

Use the standard review output format. Flag if the chosen embedding dimension doesn't match the column dimension — that's a runtime crash waiting to happen.
```

### Review B6 — Goose orchestrator integration — ⏸ deferred (still v0.2)

```
Review feat/goose-orchestrator.

Check:
1. recipes/refresh-deepintel.yaml is a valid Goose recipe (parses without errors when loaded into Goose).
2. The recipe calls /api/cron/refresh-sources with the correct CRON_SECRET — but the secret should NOT be hardcoded in the YAML. Use a parameter or env reference.
3. Vercel Cron schedule was reduced to every 6 hours (not removed entirely, kept as backup).
4. AGENTS.md updated with how to install Goose locally and run the recipe.
5. scripts/install-goose-mcp.md is clear enough that a new dev can follow it without me.
6. The Slack summary post in the recipe doesn't expose any item details that shouldn't be in a public Slack channel.
7. The recipe handles partial failure — if one source fails, it should continue with the others (matches the existing Promise.allSettled pattern).

Use the standard review output format.
```

---

## Phase C reviews — operational changes

### Review C1 — Google News query tuning

```
Review chore/tune-google-news-queries.

Check:
1. Each query change is backed by data — the prompt asked for evidence from existing items showing the query underperformed.
2. New queries are syntactically valid Google News operators (quoted phrases, OR, etc.).
3. Tags array still includes the original tag for backwards compatibility (we don't want to break dedup).
4. No queries are so broad they'll explode the item count and burn LLM budget (e.g., a query like "sports" is too broad).
5. Diff is reviewable — query changes commented inline if non-obvious.

Use the standard review output format. Approve if changes are evidence-based and category-preserving.
```

### Review C2 — new persona added

```
Review feat/add-[persona-id]-persona.

Check:
1. Migration adds the persona via INSERT, not via re-seeding the whole profiles table.
2. The persona's source_weights JSON is well-formed and sums into a reasonable distribution (no all-zeros, no all-ones).
3. The persona's watchlist is non-empty.
4. PERSONAS array in DeepIntelApp.tsx is updated using the existing stadium-dark gradient color pattern (e.g., `bg-gradient-to-br from-X-500 to-Y-600`), not raw Tailwind solid colors.
5. SYSTEM_PROMPT in claude.ts mentions the new persona's role and concerns under the "## Personas" section — without this, the Reasoner won't tag items for them in `ai_actions` or `persona_relevance` and they'll get empty briefings. Watch the system prompt token count: this addition should NOT push the prompt below the 2048-token cache threshold (it should push it higher, which is fine).
6. PersonaId type in src/types/index.ts is updated to include the new persona's id.
7. The PR includes a screenshot of this persona's first briefing showing actual items with the new gradient avatar.

Use the standard review output format.
```

### Review C3 — diagnostic-only investigations

```
Review the diagnostic output from a C3 investigation. There's no PR — Claude Code just produced findings.

For diagnostic output, the standard review format doesn't apply. Instead:

1. Did Claude Code actually query the data, or did it speculate? Speculation = 🛑.
2. Are the layer assignments (source/reasoner/briefing) correct? Walk the data flow yourself to verify.
3. Is the suggested fix scoped to one layer, or does it span multiple? If it spans, recommend breaking into separate PRs.
4. Does the diagnosis name a root cause, or does it stop at a symptom?

Output a one-paragraph "diagnosis review" with confidence level (low/medium/high) and a one-line recommendation: "ready to fix" / "need more data" / "wrong diagnosis."
```

### Review C4 — dependency bumps

```
Review chore/dep-bumps.

Check:
1. For each bumped package, the changelog or release notes have been read — if not, flag.
2. No major-version bumps in this PR (Next, React, @anthropic-ai/sdk specifically). If present, that's a 🛑 blocking finding.
3. `npm run build` and `npm run type-check` and `npm run lint` all pass on the bumped versions.
4. package-lock.json updated.
5. Bumps are grouped sensibly — minor/patch in one PR, each major bump in its own PR.

Use the standard review output format.
```

---

## Phase D — Strategic Revenue Engine reviews

The Revenue Engine sub-PRs (CH-1/2/3, SO-1/2/3a/3b, SD-1/2/3, RE-1/2/3/3a) all followed the same review pattern: paste the full diff inline in a fenced block, give Codex the context (which sub-PR, what spec section, what tightener-categories to look extra hard for), and ask for a numbered tightener list with severity tags (blocker / important / nit). The SD-3 PR #57 first-round review is a representative example.

### Review D-template — sub-PR review prompt

```
Plan-only code review request. Do NOT propose patches; do NOT recommend implementations. Surface ONLY tighteners — concrete issues a reviewer should fix BEFORE merge — numbered, severity-tagged (blocker / important / nit), each with a short reason and the file:line it applies to. If the diff is clean, say so explicitly.

Context: <sub-PR id and one-sentence what-it-does>. <Relevant prior-Order context — what's already live underneath this sub-PR.>

Things to look extra carefully at (vary per sub-PR; pick 4-6):
1. <Atomic invariant the sub-PR depends on, e.g. "the unique-partial-index on status='approved'">
2. <Authorization split — what's admin-only vs reviewer-only vs both>
3. <Audit log coverage — every attempt should write one row, or define the exclusion>
4. <Input validation — regex / cap / shape gates>
5. <Concurrency / race conditions — what serializes>
6. <Anything else you'd catch in a serious pre-merge review>

Diff:

```diff
<inline full diff here, no file paths or links>
```

End of diff. Return only your numbered tightener list (or "no tighteners — clean").
```

### Review D-followup — verification pass

After the first review, the build agent addresses tighteners and pushes a follow-up commit on the same branch. Send Codex a second-pass prompt to confirm closure:

```
Plan-only verification pass. The previous review surfaced N tighteners on this PR (<sub-PR id>). Below is the follow-up commit that addresses them. Confirm each tightener is properly addressed (or call out anything still open). Do NOT propose patches; do NOT recommend implementations. Numbered, severity-tagged response only. If everything is addressed, say "all N clean".

Original tighteners:
1. <repeat the list>

Follow-up commit:

```diff
<inline follow-up diff here>
```

End of follow-up diff. Verify each of the N tighteners is properly addressed and report.
```

This two-round pattern (review → tighten → verify) is the standing flow for any sub-PR that touches schema, route logic, agent prompts, security, or hash chains. Copy/cosmetic UI changes can skip the loop.

---

## Meta — improving the loop

After every 3-4 reviews, ask yourself:
- Are findings clustering on the same kind of issue? (e.g., always missing the IDOR check)
- If yes, that pattern should be added to CLAUDE.md so the build agent prevents it in the first place.

Drop notes for Sam in a follow-up message: "I'm noticing [pattern] across reviews — consider adding [rule] to CLAUDE.md."

This is how the loop tightens over time. The build agent gets smarter, the reviewer gets faster, and the failure rate compounds downward.
