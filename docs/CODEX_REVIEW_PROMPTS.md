# Codex Review Prompt Playbook

Copy-paste prompts for OpenAI Codex (or any reviewer-mode coding agent) to perform structured reviews after each Phase A/B/C build prompt completes. Pairs 1:1 with `docs/CLAUDE_CODE_PROMPTS.md`.

**The loop:**
1. Paste a Claude Code build prompt → Claude Code does the work, opens a PR.
2. Paste the matching Codex review prompt below → Codex returns structured findings.
3. Decide: merge, ask Claude Code to address blocking findings, or close.

**How to use:** open the same VS Code workspace, switch to the Codex panel, paste the prompt block. Codex reads `CODEX.md` automatically as ambient context.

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
4. `npm run lint` passes.
5. Hit http://localhost:3000 and confirm the DeepIntel UI loads with the persona switcher visible.
6. Hit http://localhost:3000/api/feed and confirm a JSON response with items.
7. In Supabase SQL editor, run `select count(*), source from items group by source` and confirm we have items from at least 2 sources (google_news + sec_edgar minimum).

Use the standard review output format. Pay extra attention to whether real items have plausible AI summaries and recommended actions, not just headline echoes.
```

### Review A3 — Vercel production deploy

```
Review A3 (Vercel deployment).

Check:
1. The production URL returns 200 and renders the UI.
2. Vercel project env vars are all set (don't print values, just count: should be 5).
3. Vercel Cron is registered (vercel.json contains the entry, Vercel dashboard shows it scheduled).
4. Manually triggered the production cron and got a 200 response with `{ ok: true, ... }`.
5. Production Supabase has new items written within the last 5 minutes after the manual trigger.
6. The Vercel function logs show no unhandled errors in the cron run.
7. The deployed git SHA matches `git log -1 --format=%H` locally.

Use the standard review output format. Flag if the cron took >60s — that's a yellow flag for a future maxDuration issue.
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

### Review B1 — PR Newswire source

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

### Review B2 — HackerNews source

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

### Review B3 — Slack alerts on critical severity

```
Review feat/slack-critical-alerts.

This is medium-risk because it touches the core reasoner. Be thorough.

Check:
1. SLACK_WEBHOOK_URL added to .env.example with comment.
2. README updated to mark Slack alerts as v0.2 capability.
3. The webhook POST happens AFTER the item is successfully inserted (not before) — so we don't alert on items that fail to persist.
4. Webhook failures are caught and logged but don't crash the cron — Slack being down shouldn't kill the entire refresh.
5. The audit_log entry includes notification metadata.
6. Rate limiting: if 5 critical items hit at once, do we send 5 separate messages or batch them? Either is valid but should be intentional.
7. The Slack message format is readable on mobile (test on a phone if possible) and includes a clickable link to the source.
8. NO sensitive data leaked into the webhook payload — sponsor data, internal account IDs, etc.

Use the standard review output format. Flag any IDOR-style concern even if it seems unlikely.
```

### Review B4 — Supabase Auth (HIGH risk)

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

### Review B5 — pgvector semantic search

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

### Review B6 — Goose orchestrator integration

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
4. PERSONAS array in DeepIntelApp.tsx is updated with consistent color/initial scheme.
5. SYSTEM_PROMPT in claude.ts mentions the new persona's role and concerns — without this, the Reasoner won't tag items for them and they'll get empty briefings.
6. The PR includes a screenshot of this persona's first briefing showing actual items.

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

## Meta — improving the loop

After every 3-4 reviews, ask yourself:
- Are findings clustering on the same kind of issue? (e.g., always missing the IDOR check)
- If yes, that pattern should be added to CLAUDE.md so the build agent prevents it in the first place.

Drop notes for Sam in a follow-up message: "I'm noticing [pattern] across reviews — consider adding [rule] to CLAUDE.md."

This is how the loop tightens over time. The build agent gets smarter, the reviewer gets faster, and the failure rate compounds downward.
