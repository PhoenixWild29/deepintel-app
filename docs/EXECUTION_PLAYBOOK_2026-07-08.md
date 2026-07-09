# DeepIntel Execution Playbook — Demo Week (July 8–15, 2026)

**Audience: any agent (Codex, Claude, or other) picking up this work.** This is the single source of truth for the demo-week push. Read this first, then the referenced specs. Companion Steve-facing doc: `docs/ONE_WEEK_PLAN_2026-07-08.md`.

## Ground rules (non-negotiable, inherited from CLAUDE.md)

- Every change lands via PR off `main` with conventional-commit titles, the PR template, and gates green: `npm run type-check && npm run lint && npm run test:run && npm run build` (export `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co` and `NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder` before build).
- Never touch the locked verbatim system prompts (marked LOCKED in the lib agents) or shorten `SYSTEM_PROMPT` in `src/lib/claude.ts`. No new npm dependencies. Never commit `.env*`. Migrations: 4-digit sequence, RLS in the same migration that creates a table, idempotent style per 0018/0019.
- Source agents are read-only and return `RawItem[]`. `reasonAndStore()` is the only write path for items; its DEDUP/MAX_PER_RUN/CONCURRENCY constants are load-bearing.
- Reviews: Claude (orchestrator, in Cowork) reviews every PR before merge; merges happen through Sam's account after review. Do not self-merge.
- Git auth on this machine is native GCM. For GitHub API calls: `export GH_TOKEN=$(printf 'protocol=https\nhost=github.com\n\n' | git credential fill | grep '^password=' | cut -d= -f2-)` — never print it. Work from `C:\Users\PhoenixWild29\codex-git-repair\deepintel-app` (never the OneDrive copy; its .git is corrupt).

## State as of July 9 (morning) — BUILD COMPLETE, ops + smoke remain

- ALL BUILD RUNS MERGED: Order 6 complete (P6-1..P6-7, PRs #94-#102), Run E four sources (#103: bleacher_report + espn + bloomberg_sports enabled, sports_business_journal registered-disabled pending licensed feed via SPORTS_BUSINESS_JOURNAL_ENABLED/SPORTS_BUSINESS_JOURNAL_FEED_URL), Run F activation & ambush v1 (#104 backend incl. migration 0027 live-apply-tested, #105 UI).
- Migrations now run 0001-0027. Prod DB is applied through 0022 ONLY until Sam's ops pass.
- Remaining: Sam's ops checklist below (now includes 0027), then Run G (smoke + fix-forward only, no features). Run G known follow-up list: paginate people-backfill fetchSeenSourceItemIds; partial unique on pending relationship_review_queue rows; countPendingForEntity double-count; seniority display sort; activation classifier per-batch LLM cap + detach-sponsorship support in the Activations tab confirm flow; chunk getActivationBadgesBulk .in() (URL-cap); ESPN UA 403 yield check + volume/signal tuning vs the 30-call scoring cap; relationship_context_cap_engaged telemetry fidelity; reviewed_by FK ON DELETE SET NULL vs lifecycle CHECKs (0027 + 0024 pattern) on profile deletes.

## Superseded state (July 8 evening)

- `main` includes: full hardening sprint (#85–#93), Order 6 ratified spec + P6-1 schema (migrations 0024/0025, live-apply-tested).
- **In flight:** PRs #96 (P6-2 relationship resolver) and #97 (P6-3 people-admin + migration 0026) — reviewed, fix-up round dispatched (XOR clamp + per-row insert fallback + seniority regex on #96; canonical-person gate in approve_edge + authored 23505 + audit override flags + NME filter on #97). Merge after fix-up verification.
- **Prod (Vercel, deepintel-app.vercel.app):** code is current with main; `/api/health` = 503 unknown (run-log empty) pending ops items below. DB migrations applied through 0022 only.
- Meeting drivers: see `docs/ONE_WEEK_PLAN_2026-07-08.md` §Decisions and the July 8 Steve meeting — priority is sourcing/news intelligence for deal tracking, daily team use, paid sources, activation/ambush tracking, decision-maker warm paths.

## Run queue (sequential; each run = one Codex /goal; Claude reviews + merges between runs)

### Run B-fix (DONE — merged #96/#97)
Fix-up commits on #96/#97 per review findings, then merge both. Owner: Codex (dispatched); verification: Claude (live-Postgres re-test of 0026 changes).

### Run C (DONE — merged #99/#100/#101) — Order 6 surfaces (P6-4 + P6-5 + P6-6, parallel workstreams)
Authority: `Strategic_Revenue_Engine/Spec_Order_6_People_Relationship_Intelligence.md` §4, §7 (P6-4/5/6 gates), §8 resolved decisions.
- **P6-4** Revenue Engine "Warm paths to this prospect" panel: reviewed-canonical-only by default, admin toggle for pending, per-edge provenance rendering, ranked explicitness→recency→strength; reviewed warm-path context passed as structured input to Implementation/Outreach generators (additive block, do NOT touch locked prompts — that is Run D's lockstep job). Owns: src/components/RevenueEngine.tsx, new src/app/api/revenue-engine/warm-paths route, src/lib warm-path reader.
- **P6-5** Brand detail "People and warm paths" section: canonical people + reviewed edges + provenance lines; pending candidates visible to admin only; soft-deleted never render; page useful with zero data. Owns: src/app/brand/[id]/page.tsx (and property page if trivial), src/lib/brand-property-store.ts additions.
- **P6-6** Bounded people/relationship backfill: admin endpoint(s) under /api/admin/backfill/people, queue-only, batch-bounded with scan_exhausted, idempotent re-runs, mirrors BP-6 (src/lib/bp6-backfill.ts pattern + resolver in queue-only mode). Owns: new lib + route + (if needed) migration 0027 per spec §6.
File-ownership discipline as in prior runs; SCHEMA FACTS from the Run B prompt still apply (see docs/CODEX_ORDER6_RUN_B_2026-07-08.md if present, else the Run B PR descriptions).

### Run D (DONE — merged #102) — P6-7 generator/oversight grounding (solo, lockstep)
Reviewed relationship context becomes optional grounding for Implementation, Outreach, and Oversight. Locked-prompt changes REQUIRED here: update spec §-text and agent constants in the same commit (Outreach verbatim contract + Oversight §3), exactly like BP-5b (PRs #77/#78). Rules: context omitted when no reviewed paths; Outreach forbidden from inventing/overstating warm paths; Oversight treats relationship claims as grounded only when from reviewed context. Gates per spec §7 P6-7.

### Run E (DONE — merged #103) — Steve's four sources (Order 10 accelerated)
New source agents under `src/lib/sources/` following the seven existing patterns (register in index.ts, respect rate limits, 10s fetch timeouts, provenance link per item): **sports-business-journal.ts, bleacher-report.ts, espn.ts, bloomberg-sports.ts.** Public feeds/RSS first (each file's header documents which feed URLs and their ToS posture); design each with a clearly-marked `AUTH_MODE` seam so paid/subscriber credentials (env vars, names documented in .env.example) can be added without restructure — Steve is procuring subscriptions. Add source_weights defaults for the 4 personas. Category-aware parsing (deal/sponsorship signals prioritized). If a source has no usable public feed, ship the agent behind a disabled flag with the paid path stubbed and say so in the PR body — do not scrape paywalled content.

### Run F (DONE — merged #104/#105) — Activation & ambush tracking v1 + deal-metrics surfacing
Authority: `Strategic_Revenue_Engine/Spec_Activation_Intel_v1.md` (mini-spec, in this repo). Summary: classify activation-related signals (collateral/in-store/outdoor/campaign) onto properties+brands; flag non-sponsor activators as ambush candidates (vs the sponsorships table); "Activations" panel on brand+property pages replacing the reserved stub; review-queue for ambiguous classifications; deal-metrics surfacing (designation, status, term dates, fees) on brand/property/deal views. Plus demo polish listed in the spec §6.

### Run G (Tue) — smoke + fixes only
Prod end-to-end smoke per `Strategic_Revenue_Engine/smoke_2026-05-21.md` format; fix-forward anything broken; no new features.

## Human ops (Sam) — DEMO BLOCKERS, do before Thursday

1. Vercel env: confirm/add `CRON_SECRET`; add `ALERT_WEBHOOK_URL`. Redeploy.
2. Supabase prod SQL editor, in order: 0023, then blank-name pre-check (`select id from account_people where length(lower(regexp_replace(trim(coalesce(full_name,'')),'[[:space:]]+',' ','g')))=0;` — fix any hits), then 0024, 0025, 0026, 0027 (all merged; 0027 is the activation table).
3. Trigger crons once (`curl -X POST .../api/cron/refresh-sources -H "Authorization: Bearer $CRON_SECRET"`), verify `/api/health` → 200.
4. Run BP-6 backfills until `scan_exhausted`, clear entity review queue in /entity-admin; after Run C merges, same for people backfill.
5. Rotate demo passwords (scripts/seed-auth-users.mjs) — before any demo URL circulates.
6. Chase SBJ subscription credentials from Steve (unblocks Run E's paid tier — not needed for the demo itself).

## Demo (Wed 7/15) — script skeleton

Login as steve → morning briefing (fresh items) → click a deal signal → brand page: sponsorships w/ deal metrics, People & warm paths, Activations panel → Revenue Engine: pick that prospect, warm path visible → generate Implementation → Outreach draft w/ oversight flags → approval gate. One admin beat: resolver review queue (approve a person live). Fallback: if live cron data is thin, seed via admin ingest the night before.

## Decision log pointers

- Order 6 §8 ratified decisions: in the spec §8 (repo).
- Alumni connections: admin-curated only for v1 (D4); automation awaits counsel — surfaced to Steve in the plan doc.
- AWS migration, HubSpot, DeepScore/VARE/Slack-Jira pillars: parked, named in the plan doc.
