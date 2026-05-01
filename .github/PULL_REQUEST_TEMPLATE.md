<!--
  Thanks for opening a PR. Fill in each section. Keep it tight.
-->

## What this PR does

<!-- One or two sentences. -->

## Why

<!-- The problem you're solving, not the solution. -->

## Type of change

- [ ] feat — new capability
- [ ] fix — bug fix
- [ ] chore — tooling / deps / infra
- [ ] docs — documentation only
- [ ] refactor — no behavior change
- [ ] perf — performance improvement

## How I tested

<!--
  Be specific. e.g.:
  - Ran `npm run dev`
  - Triggered cron via curl
  - Verified 12 new items showed up in Team Feed
  - Switched all 4 personas, briefings rendered
-->

## Screenshots

<!-- Required if UI changed. Drag-and-drop into the PR description. -->

## Database changes

- [ ] No schema changes
- [ ] Schema migration included in `supabase/migrations/`
- [ ] Types updated in `src/types/index.ts`

## Environment variables

- [ ] No new env vars
- [ ] Added to `.env.example` with placeholder + comment
- [ ] Added to README setup steps
- [ ] Added to Vercel project (if deploying)

## Risk assessment

- [ ] Low — additive only, no path changes
- [ ] Medium — changes existing behavior, tested in dev
- [ ] High — schema migration, auth, or cron change. Needs careful review.

## Reviewer checklist

- [ ] Code follows the conventions in CONTRIBUTING.md
- [ ] Type-check passes (`npm run type-check`)
- [ ] Lint passes (`npm run lint`)
- [ ] No secrets in the diff
- [ ] If a new source agent: dedup works, rate-limit respected, error path tested
