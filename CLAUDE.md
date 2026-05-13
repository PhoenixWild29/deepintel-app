# DeepIntel — Claude Code Project Briefing

This file is automatically loaded by Claude Code whenever it opens this repo. It tells Claude Code what this project is, where things live, and the conventions to follow without being asked.

## Project in 30 seconds

DeepIntel is a personalized intelligence app for SportsBiz. Per-employee morning briefings + a shared team feed, pulling from public data feeds (Google News RSS, SEC EDGAR, Federal Register, Reddit), scored by Claude Sonnet 4.6, served from a Next.js frontend, deployed to Vercel.

Live URL (after deploy): `https://deepintel.[domain]`
GitHub: `https://github.com/PhoenixWild29/deepintel-app`

## Stack

- Next.js 15 App Router (TypeScript strict mode)
- Tailwind CSS v3 — utility classes only, no inline `<style>`, no separate CSS files except `globals.css`. **Stadium-dark theme** (custom `stadium.*` and `accent.*` colors in `tailwind.config.ts`; Inter for body, Bebas Neue for display fonts). When adding UI, use these tokens — don't reach for raw Tailwind colors.
- Supabase (Postgres + Auth)
- Anthropic SDK (`@anthropic-ai/sdk` ^0.92) — model: `claude-sonnet-4-6`
- Vercel for hosting + Cron (every 4 hours: `0 */4 * * *`)
- `fast-xml-parser` ^5.7 for RSS feeds
- ESLint flat config v9 (lint script is `eslint .`, not `next lint`)

## Repo layout (memorize this)

```
src/
├── app/
│   ├── api/                          ← all backend routes (30 route.ts files as of 0016)
│   │   ├── auth/{login,logout}/route.ts
│   │   ├── briefing/[userId]/route.ts
│   │   ├── feed/route.ts
│   │   ├── search/route.ts
│   │   ├── feedback/route.ts
│   │   ├── items/[id]/sales-context/route.ts
│   │   ├── deals/                    ← deal lifecycle + maintenance (PR-5/6)
│   │   ├── admin/                    ← service-role admin endpoints
│   │   ├── revenue-engine/           ← prospects, implementation, outreach,
│   │   │                                approval, comms-history, oversight-flags
│   │   ├── strategy-admin/           ← Strategy Dev surface (SD-1/2/3):
│   │   │   ├── draft/route.ts        ← admin submits a draft via the agent
│   │   │   └── versions/             ← list, [id] detail, [id]/approve
│   │   └── cron/                     ← refresh-sources + deals-maintenance
│   ├── strategy-admin/page.tsx       ← admin Strategy.md page (3 tabs)
│   ├── login/page.tsx                ← Supabase Auth login form
│   ├── layout.tsx
│   ├── page.tsx                      ← thin shim that renders DeepIntelApp
│   └── globals.css
├── components/
│   ├── DeepIntelApp.tsx              ← the briefings/feed UI
│   ├── RevenueEngine.tsx             ← Revenue Engine tab + child panels
│   ├── StrategyAdmin.tsx             ← admin shell with three tabs
│   ├── StrategyAdminHistoryTab.tsx   ← version list + Reviewer approve modal
│   └── StrategyAdminDiffTab.tsx      ← side-by-side diff
├── lib/
│   ├── supabase.ts                   ← anon + service-role clients
│   ├── auth.ts                       ← Supabase Auth helpers (real auth, not demo)
│   ├── claude.ts                     ← LLM wrapper + cached system prompt
│   ├── reasoner.ts                   ← score-and-store pipeline
│   ├── strategy-md.ts                ← DB-first canonical Strategy.md reader
│   ├── strategy-versions-store.ts    ← SD-2/3 read/write helpers + approval RPC
│   ├── strategy-dev-agent.ts         ← Strategy Dev Agent (§3 verbatim prompt)
│   ├── strategy-roles.ts             ← admin / reviewer persona config
│   ├── comms-history-store.ts        ← CH-1 reader
│   ├── oversight-*.ts                ← Strategy Oversight Agent + flag store
│   └── sources/                      ← 7 source agents
│       ├── google-news.ts
│       ├── sec-edgar.ts
│       ├── federal-register.ts
│       ├── reddit.ts
│       ├── pr-newswire.ts
│       ├── hackernews.ts
│       ├── sports-tech-investments.ts
│       └── index.ts                  ← register new sources here
├── middleware.ts                     ← auth gate (B4b) for non-public routes
├── types/
│   └── index.ts                      ← shared types
supabase/
└── migrations/                       ← 16 migrations, run all of them in order:
    ├── 0001_init.sql                 ← base schema + 4 seeded personas
    ├── 0002 → 0011                   ← per-persona actions, pgvector, brief,
    │                                    sales/deal-ops, RLS, owner overrides
    ├── 0012_comms_history.sql        ← CH-1
    ├── 0013_oversight_flags.sql      ← SO-1
    ├── 0014_regenerated_artifacts.sql ← SO-3b
    ├── 0015_strategy_versions.sql    ← SD-1 versioned Strategy.md
    └── 0016_approve_strategy_version.sql ← SD-3 atomic approval RPC + list RPC
```

## Hard rules

- **Never commit `.env.local`** or any file with real keys. The `.gitignore` excludes it; double-check before staging.
- **Service-role Supabase client (`getServiceClient()`)** is server-only. Never import it from a `"use client"` component.
- **All source agents are read-only.** They return `RawItem[]`. They never write to external systems.
- **`reasonAndStore()` is the only path for new items.** It dedups by `external_id` via **chunked `.in()` queries** (DEDUP_BATCH=20 — Supabase REST URL has an ~8KB cap; long Google News URLs blow past it in a single unchunked `.in()` and silently return empty), caps Claude calls at MAX_PER_RUN=30, scores with CONCURRENCY=3, **upserts** with `onConflict: "external_id", ignoreDuplicates: true` (race-safe between concurrent cron runs).
- **`ai_actions` is a per-persona map**, not a single string. Each item carries `Record<PersonaId, string>` so different personas see different recommended actions on the same item. The UI shows attribution ("Recommended action for Sarah") when displaying a non-viewer's action.
- **The cron route streams NDJSON with a 10-second heartbeat ticker.** Don't refactor it to a single JSON response — Vercel's edge proxy enforces a ~60s response-start timeout independent of `maxDuration`. Without periodic output the connection dies before the function finishes.
- **The Claude system prompt is deliberately >2048 tokens** to trip Sonnet 4.6's minimum cacheable prefix. Don't shorten it. Per-item user prompts must stay small so the cached prefix shares across all ~30 calls in a run.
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
