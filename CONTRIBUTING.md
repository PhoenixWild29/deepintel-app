# Contributing to DeepIntel

Internal SportsBiz prototype. Small team. The conventions below exist to keep `main` always-deployable, the audit trail clean, and PRs review-able in 5 minutes.

## The two-agent review chain

Every non-trivial change goes through both agents:

1. **Build agent (Claude Code)** — implements the change on a feature branch + opens the PR. Briefing in `CLAUDE.md`. Build prompts in `docs/CLAUDE_CODE_PROMPTS.md`.
2. **Review agent (Codex)** — independently reviews the diff + verifies tests. Briefing in `CODEX.md`. Review prompts in `docs/CODEX_REVIEW_PROMPTS.md`.
3. **Human (Sam or designated maintainer)** — reads Codex's structured findings, decides what's blocking vs. non-blocking, hands blocking issues back to Claude Code, merges when clean.

This is the same pattern that took CompoundIQ from a 28% QA false-positive rate to 0%. Don't skip the second agent — different models have different blind spots, and that's the entire point.

## Branch model

- `main` is always deployable. Vercel auto-deploys every push to `main` to production.
- All non-trivial changes happen on a feature branch.
- Trivial changes (typo fixes, query tuning, copy edits) can go straight to `main`.

## Branch naming

| Prefix | Use for |
|---|---|
| `feat/` | New functionality (e.g., `feat/reddit-source`, `feat/realtime-alerts`) |
| `fix/` | Bug fixes (e.g., `fix/cron-timeout`) |
| `chore/` | Tooling, deps, infra (e.g., `chore/dependabot`) |
| `docs/` | Documentation-only changes |
| `refactor/` | Code restructuring without behavior change |

Example: `feat/reddit-source`, `fix/sec-edgar-rate-limit`.

## Commit message format

```
type(scope): one-line summary in imperative mood

Optional longer body explaining what and why, not how.
Wrap at 72 characters.

Refs: WO-NN, issue #NN, etc.
```

Examples:
- `feat(sources): add Reddit RSS source agent`
- `fix(reasoner): handle Claude returning code-fenced JSON`
- `chore(deps): bump @anthropic-ai/sdk to 0.32.1`

Types: `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `perf`.

## Pull request rules

- **One concern per PR.** A new source agent is one PR. A schema change is another. Don't combine.
- **Always include a screenshot** if the change affects the UI.
- **Always test locally before opening.** Run `npm run dev`, hit the affected route or page.
- **Keep PRs under ~400 lines of diff.** Bigger ones get split.
- **Self-review first.** Walk your own diff in GitHub before tagging anyone.

The PR template auto-fills the structure. Fill it in.

## Adding a new source agent

1. Create `src/lib/sources/<name>.ts` exporting `async fetch<Name>(): Promise<RawItem[]>`.
2. Each `RawItem` needs a stable `external_id` (used for dedup), `source_category`, `headline`, `raw_summary`, `published_at`.
3. Register in `src/lib/sources/index.ts` by adding to `SOURCE_AGENTS`.
4. Manually trigger cron locally and confirm items show up.
5. Open PR with screenshot of the new items in the Team Feed.

## Adding a new persona

1. Insert a row into `profiles` (Supabase SQL editor or Dashboard).
2. Add to `PERSONAS` in `src/components/DeepIntelApp.tsx`.
3. Update the Claude system prompt in `src/lib/claude.ts` so the Reasoner knows what they care about.

## Schema changes

1. Create `supabase/migrations/<four-digit-sequence>_<name>.sql` using the next zero-padded sequence number (for example, `0024_new_table.sql`).
2. Apply locally first via Supabase SQL editor.
3. Update TypeScript types in `src/types/index.ts` to match.
4. PR description must include the SQL — anyone reviewing can see exactly what changed.

## Environment variable changes

If you add a new env var:
1. Add it to `.env.example` with a placeholder value and a comment.
2. Add it to the README's setup section if it's user-required.
3. Update Vercel project env vars when deploying.

Never commit `.env.local` or any file containing real keys. The `.gitignore` already excludes it; double-check before pushing.

## Code style

- TypeScript strict mode is on. No `any` unless commented why.
- `noEmit: true` — `tsc` only type-checks. Run `npm run type-check` before pushing.
- ESLint via `eslint .` (`npm run lint`). Fix warnings before merging.
- Vitest covers focused unit tests. Run `npm run test:run` before pushing; `npm test` is the watch mode.
- Tailwind only — no inline `<style>` and no separate CSS files except `globals.css`.

## Security

- Never log API keys, even partially.
- Service-role Supabase client (`getServiceClient()`) is server-only. If you ever import it from a `"use client"` component, the build will leak the key. Don't.
- All write paths to user data go through API routes that validate input.
- Source agents are read-only by design. They cannot post, edit, or delete in any external system.

## Questions

Open an issue and tag `@sshamber01` (or whoever's the current maintainer).
