# DeepIntel — Claude Code Project Briefing

This file is automatically loaded by Claude Code whenever it opens this repo. It tells Claude Code what this project is, where things live, and the conventions to follow without being asked.

## Project in 30 seconds

DeepIntel is a personalized intelligence app for SportsBiz. Per-employee morning briefings + a shared team feed, pulling from public data feeds (Google News RSS, SEC EDGAR, Federal Register, Reddit), scored by Claude Sonnet 4.6, served from a Next.js frontend, deployed to Vercel.

Live URL (after deploy): `https://deepintel.[domain]`
GitHub: `https://github.com/PhoenixWild29/deepintel-app`

## Stack

- Next.js 15 App Router (TypeScript strict mode)
- Tailwind CSS v3 (utility classes only — no inline `<style>`, no separate CSS files except `globals.css`)
- Supabase (Postgres + Auth)
- Anthropic SDK (`@anthropic-ai/sdk`) — model: `claude-sonnet-4-6`
- Vercel for hosting + Cron
- `fast-xml-parser` for RSS feeds

## Repo layout (memorize this)

```
src/
├── app/
│   ├── api/                          ← all backend routes
│   │   ├── briefing/[userId]/route.ts
│   │   ├── feed/route.ts
│   │   ├── search/route.ts
│   │   ├── feedback/route.ts
│   │   └── cron/refresh-sources/route.ts
│   ├── layout.tsx
│   ├── page.tsx                      ← thin shim that renders DeepIntelApp
│   └── globals.css
├── components/
│   └── DeepIntelApp.tsx              ← the entire UI
├── lib/
│   ├── supabase.ts                   ← anon + service-role clients
│   ├── claude.ts                     ← Reasoner (LLM wrapper) + system prompt
│   ├── reasoner.ts                   ← score-and-store pipeline
│   └── sources/
│       ├── google-news.ts
│       ├── sec-edgar.ts
│       ├── federal-register.ts
│       ├── reddit.ts
│       └── index.ts                  ← register new sources here
├── types/
│   └── index.ts                      ← shared types
supabase/
└── migrations/
    └── 0001_init.sql                 ← schema + 4 seeded personas
```

## Hard rules

- **Never commit `.env.local`** or any file with real keys. The `.gitignore` excludes it; double-check before staging.
- **Service-role Supabase client (`getServiceClient()`)** is server-only. Never import it from a `"use client"` component.
- **All source agents are read-only.** They return `RawItem[]`. They never write to external systems.
- **`reasonAndStore()` is the only path for new items.** It dedups by `external_id`, caps Claude calls at 30/run, scores with concurrency=3, bulk-inserts to Postgres.
- **Branch naming:** `feat/`, `fix/`, `chore/`, `docs/`, `refactor/`. See `CONTRIBUTING.md`.
- **Commit messages:** conventional-commits style. `feat(sources): add Reddit RSS source` etc.
- **PRs always use the template** in `.github/PULL_REQUEST_TEMPLATE.md`. Don't open empty PRs.

## Common tasks — go here for the playbook

For step-by-step prompts to do common tasks (initial setup, deploy, add sources, etc.), see **`docs/CLAUDE_CODE_PROMPTS.md`**.

For dev conventions, **`CONTRIBUTING.md`**.

For agent-specific context (Goose, Cursor, Cline), **`AGENTS.md`**.

## Sensitive context

This project is built for a specific business relationship between Samuel Shamber and SportsBiz Group Inc. Be careful with:

- Real anchor sponsor names (Wells Fargo, Prudential, AAA, AWS, HSBC, UnitedHealth) — fine in code that runs against public sources, but never log them in publicly readable error messages.
- The Claude system prompt in `src/lib/claude.ts` describes SportsBiz competitive strategy — that's IP. Don't refactor it into a public template.
- The repo is private. Keep it that way.

## What "good" looks like for a change

A change is good if:
1. It builds (`npm run build` succeeds).
2. Type-check passes (`npm run type-check`).
3. Lint passes (`npm run lint`).
4. The relevant route or page renders without console errors.
5. If it's a new source agent: dedup works, rate-limit respected, error path tested by manually breaking the network.
6. If it's a UI change: screenshot in the PR.
7. The diff is under ~400 lines.
8. There's a one-sentence "why" in the commit message body.

If the user asks you to make a change that violates these, push back briefly — don't just do it.
