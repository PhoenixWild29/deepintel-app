"""Refresh the body of DeepIntel_Architecture_Deep_Dive.docx so it
reflects the actual late-May 2026 production state.

Body of the doc was still written for v0.1 with 4 source agents, 6
tables, keyword-only Ask, planned-for-v0.2 RLS, etc. This script:

  1. Applies idempotent string substitutions for stale phrasing.
  2. Inserts/replaces bullet lists in-place via lxml element
     manipulation (so new bullets land in their actual section, not
     appended to end of doc).

Run from the deepintel-app directory:
    python scripts/fix-architecture-deep-dive.py
"""

import os
import sys
import shutil
from copy import deepcopy
from docx import Document

sys.stdout.reconfigure(encoding="utf-8")

DOC_PATH = "docs/DeepIntel_Architecture_Deep_Dive.docx"
BACKUP_DIR = os.path.join(
    os.environ.get("TMP", os.environ.get("TEMP", "/tmp")),
    "docx_backups_arch_fix",
)
os.makedirs(BACKUP_DIR, exist_ok=True)
shutil.copy2(DOC_PATH, os.path.join(BACKUP_DIR, "DeepIntel_Architecture_Deep_Dive.docx"))
print(f"Backed up to {BACKUP_DIR}")

d = Document(DOC_PATH)


def set_paragraph_text(p, text: str) -> None:
    """Replace the text content of a paragraph while preserving its style."""
    for run in list(p.runs):
        run.text = ""
    if p.runs:
        p.runs[0].text = text
    else:
        p.add_run(text)


def insert_after(template_p, text: str):
    """Clone template_p, set its text, insert it immediately after template_p
    in the document body. Returns the new paragraph's element."""
    new_el = deepcopy(template_p._element)
    template_p._element.addnext(new_el)
    # Walk the new element's runs and clear/set text.
    # Simpler: rebuild the paragraph wrapper from the element.
    from docx.text.paragraph import Paragraph
    new_p = Paragraph(new_el, template_p._parent)
    set_paragraph_text(new_p, text)
    return new_el


def replace_bullet_list_in_place(anchor_text: str, new_bullets: list, label: str):
    """Find the paragraph whose text matches anchor_text (the section heading
    above the bullet list). Walk forward through consecutive List Paragraph
    items, replacing their text. If new_bullets has more items than existing
    bullets, insert new ones after the last existing bullet using insert_after.
    If fewer, leave the extra existing bullets alone (caller responsible for
    cleanup if needed). Returns the count of writes + inserts."""
    # Find anchor.
    anchor_idx = -1
    for i, p in enumerate(d.paragraphs):
        if anchor_text in p.text:
            anchor_idx = i
            break
    if anchor_idx == -1:
        print(f"  - WARNING: anchor '{anchor_text[:40]}' not found ({label})")
        return 0
    # Walk forward to gather existing List Paragraph items immediately after.
    existing_indices = []
    cursor = anchor_idx + 1
    while cursor < len(d.paragraphs):
        p = d.paragraphs[cursor]
        sn = p.style.name if p.style and hasattr(p.style, "name") else ""
        if sn == "List Paragraph":
            existing_indices.append(cursor)
            cursor += 1
        elif p.text.strip() == "":
            # Empty paragraph in between bullets — skip but don't break.
            cursor += 1
        else:
            break
    pool = list(new_bullets)
    writes = 0
    for idx in existing_indices:
        if not pool:
            break
        set_paragraph_text(d.paragraphs[idx], pool.pop(0))
        writes += 1
    inserts = 0
    if pool:
        # Insert remaining bullets right after the LAST existing bullet using addnext
        # (in reverse order so they end up in correct order).
        if existing_indices:
            last_idx = existing_indices[-1]
            anchor_p = d.paragraphs[last_idx]
        else:
            anchor_p = d.paragraphs[anchor_idx]
        # Insert in reverse so the first remaining bullet ends up directly after anchor.
        for extra in reversed(pool):
            insert_after(anchor_p, extra)
            inserts += 1
    print(f"  - {label}: rewrote {writes}, inserted {inserts} new bullets in-place")
    return writes + inserts


# ============================================================
# String-level fixes (idempotent — safe to re-run)
# ============================================================

SUBSTITUTIONS = [
    ("four free public source agents", "seven free public source agents"),
    ("All four source agents (Google News, SEC EDGAR, Federal Register, Reddit)",
     "All seven source agents (Google News, SEC EDGAR, Federal Register, Reddit, HackerNews, PR Newswire, sports_tech_investments)"),
    ("Source agents (4 currently live)", "Source agents (7 currently live)"),
    ("Same pattern across all four", "Same pattern across all seven"),
    ("Four free public source agents (Google News, SEC EDGAR, Federal Register, Reddit)",
     "Seven free public source agents (Google News, SEC EDGAR, Federal Register, Reddit, HackerNews, PR Newswire, sports_tech_investments)"),
    ("Four are live. Six are scoped.", "Seven are live. Three are scoped."),
    ("Six tables in Supabase Postgres. RLS-ready (auth migration coming in v0.2).",
     "Fifteen tables in Supabase Postgres. RLS is enabled on every table as of B4a (May 2026); service-role-only by default with anon/authenticated denied. Real Supabase Auth (B4b) replaces the demo cookie next."),
    ("Ask — keyword search across all stored items. v0.1 is keyword-based via Postgres ilike; v0.2 will be semantic search via pgvector.",
     "Ask — semantic search across all stored items via OpenAI text-embedding-3-large (1024 dim) + pgvector with HNSW cosine similarity. Falls back to keyword ILIKE if the embedding API is unreachable. A server-side Claude synthesis pass still runs after the match (telemetry preserved); the UI no longer renders the synthesis paragraph above the results."),
    ("Persona switcher in the top-right cycles between Steve / Dave / Sarah / Jason. The whole briefing reshuffles when you switch — same source corpus, materially different briefings per role.",
     "Demo login gate replaces the old persona switcher. Sign in as one of Steve / Dave / Sarah / Jason and the briefing reshuffles to that role — same source corpus, materially different briefings per role. Sign-out + re-login swaps personas during a demo."),
    ("Single React component at src/components/DeepIntelApp.tsx. About 320 lines. Renders three views:",
     "Single React component at src/components/DeepIntelApp.tsx. About 700 lines. Renders four views:"),
    ("Planned for v0.2 (next 2-4 weeks)", "Recently shipped (May 2026) + planned"),
]

print("\nApplying string substitutions...")
hits = 0
for p in d.paragraphs:
    original = p.text
    new_text = original
    for needle, replacement in SUBSTITUTIONS:
        if needle in new_text:
            new_text = new_text.replace(needle, replacement)
    if new_text != original:
        set_paragraph_text(p, new_text)
        hits += 1
print(f"  - {hits} paragraphs updated")

# ============================================================
# Bullet list rewrites (in-place via element insertion).
# ============================================================

print("\nReplacing bullet lists in place...")

# Section 13: "Live in v0.1"
LIVE_BULLETS = [
    "Multi-persona UI with demo login gate (Steve, Dave, Sarah, Jason)",
    "Seven free public source agents (Google News, SEC EDGAR, Federal Register, Reddit, HackerNews, PR Newswire, sports_tech_investments)",
    "Claude Sonnet 4.6 Reasoner with severity scoring + per-persona action generation + cached system prompt",
    "AI morning summary on every persona's briefing (3-5 sentence Claude analyst note)",
    "Semantic Ask via OpenAI embeddings + pgvector (synthesis runs server-side; UI shows ranked results only)",
    "Sales Intel layer: account chips on every card + 'RECOMMENDED FOR X' owner badge with click-to-correct popover (PR-3 + PR-7)",
    "DEAL OPS tab: deal lifecycle dashboard with renewal cron at 09:00 UTC, overdue detection, escalation logic (PR-5/6)",
    "Sports Tech Investments filter chip on Team Feed (PR-A)",
    "Cron-driven refresh every 4 hours with NDJSON streaming + heartbeat",
    "RLS hardening on every public table (15 total) — service-role-only default (B4a)",
    "Feedback buttons (thumbs / save) + owner-correction loop wired into the recommender",
    "Stadium-dark UI (Bebas Neue + Inter, navy/cyan/gold)",
    "Two-agent review chain (Claude Code + Codex)",
    "Hosted on Vercel with auto-deploy on git push to main",
]
replace_bullet_list_in_place("Live in v0.1", LIVE_BULLETS, "Live in v0.1")

# Section 13: previously "Planned for v0.2 (next 2-4 weeks)" — sub'd to
# "Recently shipped (May 2026) + planned" — bullets need a refresh too.
V02_BULLETS = [
    "[shipped May 2026] AI morning summary, semantic search, sales-intel layer + deal ops + RLS hardening + owner-correction loop — all listed under 'Recently shipped' above.",
    "[planned next] B4b — Real Supabase Auth (replaces demo cookie). Pre-seed Auth users for the 4 personas, populate profiles.auth_user_id, tighten RLS to auth.uid() scoping.",
    "[planned next] PR-2 — HubSpot owner sync. Schema and route designed; waiting on Dave's HubSpot workspace access + 'proactive deal alignment' parameter definitions.",
    "[planned] PR-8 — Governance. audit_log on CRM sync, retention pass on reminder_events, proper notes/metadata column to stop overloading reminder_events.error_message.",
    "[planned] Reflector agent — separate hallucination + dedup pass after the Reasoner.",
    "[planned] Evaluator agent — partially shipped via PR-7 owner overrides. Remaining piece is a weekly batch that adjusts source_weights from accumulated feedback.",
    "[deferred] Real-time Slack alerts on critical severity — still blocked on SportsBiz Slack workspace access.",
    "[deferred] Internal Signals Agent — wires into AssetROI database. Strategic moat.",
    "[deferred] Goose orchestrator — replace Vercel Cron with a Goose recipe.",
    "[deferred] Paid data sources — Crunchbase Pro, NewsAPI, IEG, On3, Twitter/X.",
]
replace_bullet_list_in_place("Recently shipped (May 2026) + planned", V02_BULLETS, "v0.2 status")

# Section 11 — Security model — v0.1 (current) bullets need an
# "RLS shipped" update.
V01_SECURITY_BULLETS = [
    "Service-role Supabase client is server-only. Never imported from a \"use client\" file.",
    "API routes use service-role; frontend never reads the anon client (audited before B4a).",
    ".env.local in .gitignore. .env.example contains placeholder values only.",
    "CRON_SECRET protects /api/cron/refresh-sources, /api/cron/deals-maintenance, and every /api/admin/* route.",
    "Repo is private on GitHub. Steve, Dave, Jason can be added as collaborators at any time.",
    "All source agents are read-only — they fetch from public APIs and return data. They never write to external systems.",
    "RLS enabled on every public table (B4a, May 2026). Service-role-only by default; anon and authenticated have no policies = deny-by-default.",
    "Demo login gate replaces the persona switcher. Real Supabase Auth (B4b) is the next major PR.",
]
replace_bullet_list_in_place("v0.1 (current)", V01_SECURITY_BULLETS, "v0.1 security")

# v0.2 (planned) heading sub'd to "Updated May 2026 + still-planned".
# Refresh those bullets.
V02_SECURITY_BULLETS = [
    "[shipped] Postgres RLS — every public table has RLS enabled with service-role-only default (B4a, May 2026). Defense-in-depth before any HubSpot data lands.",
    "[shipped] profiles.auth_user_id column ready for B4b's Supabase Auth wire-up.",
    "[planned] Supabase Auth — email magic-link or password sign-in. Each user only sees their own persona; team feed visible to all authed users. (B4b — next major PR.)",
    "[planned] Multi-agent security framework wrapper — Agent-RBAC for any agent that gains write access.",
    "[planned] OpenTelemetry traces — every agent action logged with the action's tool, args, result hash, security flags.",
    "[planned] Two-step MCP review when adding new MCP servers — engineering review + security review (Block playbook).",
]
# Sub the heading first if substitution didn't already.
heading_sub_target = "Updated May 2026 + still-planned"
if not any(heading_sub_target in p.text for p in d.paragraphs):
    for p in d.paragraphs:
        if "v0.2 (planned)" in p.text and len(p.text) < 30:
            set_paragraph_text(p, heading_sub_target)
            break
replace_bullet_list_in_place(heading_sub_target, V02_SECURITY_BULLETS, "v0.2 security")

d.save(DOC_PATH)
print(f"\nSaved {DOC_PATH}")
print(f"Backup: {BACKUP_DIR}")
