"""Late-May 2026 docs update.

Adds an addendum to the operational DeepIntel docs covering everything
shipped between May 1 (last update via update-deepintel-docs.py) and
May 5: PR-1 (sales-intel schema), PR-3 (resolver + UI), PR-A (sports-
tech investment source), PR-5/6 (deal ops + maintenance cron), B4a
(RLS hardening), PR-7 (owner-correction loop).

Run from the deepintel-app directory:
    python scripts/update-deepintel-docs-late-may-2026.py

Edits in place. Backups copied to %TMP%/docx_backups before any change.
"""

import sys
import os
import shutil
from docx import Document

sys.stdout.reconfigure(encoding="utf-8")

DOCS_DIR = "docs"
BACKUP_DIR = os.path.join(os.environ.get("TMP", os.environ.get("TEMP", "/tmp")), "docx_backups_late_may")

TARGETS = [
    "DeepIntel_Progress_Addendum.docx",
    "DeepIntel_What_Youre_Seeing.docx",
    "DeepIntel_Demo_Script.docx",
    "DeepIntel_Live_Spec.docx",
    "DeepIntel_Architecture_Deep_Dive.docx",
]


def _add_heading(doc, text, level=1):
    """add_heading() chokes on these docs because their style dict contains
    duplicate 'Heading N' entries. Workaround: add a paragraph then assign
    the style by walking the iterator and matching on name."""
    p = doc.add_paragraph(text)
    target_name = "Heading 1" if level == 1 else f"Heading {level}"
    for style in doc.styles:
        if (
            hasattr(style, "name")
            and style.name == target_name
            and getattr(style, "type", None)
            and int(getattr(style.type, "value", 0)) == 1
        ):
            p.style = style
            return p
    if p.runs:
        p.runs[0].bold = True
    return p


os.makedirs(BACKUP_DIR, exist_ok=True)
for f in TARGETS:
    src = os.path.join(DOCS_DIR, f)
    if not os.path.exists(src):
        print(f"  - SKIP {f} (not found)")
        continue
    shutil.copy2(src, os.path.join(BACKUP_DIR, f))
    print(f"Backed up {f} -> {BACKUP_DIR}")
print()


# ============================================================
# Reusable content blocks — same story in three voices.
# ============================================================

def append_progress_addendum(d):
    """Append-only chronological log of what landed."""
    _add_heading(d, "Late-May 2026 — Sales Intel + Deal Ops + Security Hardening", level=1)
    d.add_paragraph(
        "Six PRs landed between May 4 and May 5 covering the four asks Dave "
        "and Steve raised in the May 4 meeting plus Steve's "
        "\"RBAC before HubSpot\" security gate. All shipped to production. "
        "Listed in merge order:"
    )

    _add_heading(d, "PR-1 — Sales-intel schema foundation (commit 72a2133)", level=2)
    d.add_paragraph(
        "Five new tables: accounts (company directory, no PII), account_people "
        "(empty by design — Steve's privacy concern), crm_links (HubSpot IDs only), "
        "item_account_links (joins news items to companies), "
        "item_owner_recommendations (per-item suggested owner). All FK on-delete "
        "policies follow the rule: cascade for strict children, set null for "
        "history-bearing references. Schema-only PR — no UI, no API surface yet."
    )

    _add_heading(d, "PR-3 — Heuristic resolver + UI (commit 1f78f9d)", level=2)
    d.add_paragraph(
        "First demo-visible sales-intel piece. Three things on every card now: "
        "(1) cyan \"Likely Account\" chips for any company DeepIntel can match "
        "in the headline / summary (Wells Fargo, PGA TOUR, ESPN, Nike, etc.); "
        "(2) gold \"RECOMMENDED FOR X\" badge picking the best persona for that "
        "item; (3) thumbs-up / thumbs-down + \"Save\" buttons unchanged. Resolver "
        "is word-boundary regex against ~36 seeded public sports brands. Owner "
        "recommender scores each persona on watchlist hits, persona_relevance "
        "match, profile.source_weights, severity bonus — deterministic "
        "tiebreak (steve > dave > sarah > jason). Cron runs the resolver "
        "inline after scoring; admin backfill route covers existing items."
    )

    _add_heading(d, "PR-A — Sports tech investment source (commits 6d013c6, f3ed0b6)", level=2)
    d.add_paragraph(
        "New \"investment\" source_category with a dedicated lime filter chip on "
        "the Team Feed. Three feeds: 7 Google News RSS queries scoped tightly "
        "to sports-tech VC (\"sports tech funding OR Series A/B/C/D\", \"sports "
        "betting funding round\", \"esports investment\", etc.), Crunchbase "
        "News RSS filtered to sports-tech keyword + entity allowlist matches, "
        "SportTechie RSS as passthrough. 8-second per-feed timeout via "
        "AbortController so a slow feed can't dominate the cron. Per-persona "
        "weights: Steve 0.95 (capital strategy + investment narrative), "
        "Jason 0.9 (AI/tech moves), Dave 0.6 (account context), Sarah 0.3 "
        "(low priority — Wells Fargo focus). Backfilled the existing feed "
        "and ~15 real items with source_category \"investment\" landed."
    )

    _add_heading(d, "PR-5 + PR-6 — Deal Ops dashboard + renewal cron (commit 2c728a2)", level=2)
    d.add_paragraph(
        "Brand-new top-level \"DEAL OPS\" tab between TEAM FEED and ASK. Three "
        "panels: UPCOMING RENEWALS / OVERDUE FOLLOW-UPS / ESCALATIONS. Each "
        "card shows account chip, \"renewal in N days\", contract end date, "
        "deal amount, owner badge, and a \"Mark followed up\" button. Three new "
        "tables (deals, deal_tasks, reminder_events) with the same FK on-delete "
        "rule as PR-1, plus a partial unique index ensuring one open "
        "renewal_outreach task per deal at a time."
    )
    d.add_paragraph(
        "Daily deals-maintenance cron at 09:00 UTC runs four phases: "
        "(1) generate renewal_outreach tasks for deals 180 days from end_date "
        "(200-day display window gives a 20-day buffer); "
        "(2) mark tasks overdue when due_date passes without a follow-up; "
        "(3) escalate tasks where last_follow_up_at is older than 14 days; "
        "(4) write auditable reminder_events rows for every action. NDJSON "
        "streaming with the same heartbeat pattern as refresh-sources. Owner "
        "assignment is deterministic: prefer item_owner_recommendation if the "
        "deal has a source_item_id, else fall back to Dave (anchor-relationship "
        "owner). Seed migration ships ~10 public-knowledge sponsorship deals "
        "(Wells Fargo / PGA TOUR, AAA / NASCAR, AWS / Bundesliga, etc.) so the "
        "dashboard isn't empty for the demo."
    )

    _add_heading(d, "B4a — RLS hardening before HubSpot (commit cb7313a)", level=2)
    d.add_paragraph(
        "Steve's literal ask: \"review LLM-to-database security risks to ensure "
        "RBAC is robust before HubSpot integration.\" Done. RLS enabled on every "
        "public table (14 total). Service-role-only by default — anon and "
        "authenticated have no direct policies, which means deny-by-default. "
        "Every existing API route uses getServiceClient(), which bypasses RLS, "
        "so zero behavior change for the app. Even if a future bug exposed the "
        "anon client, the database itself denies the read. profiles.auth_user_id "
        "column added (NULL for now) so B4b can map Supabase Auth users to "
        "personas. Belt-and-suspenders: explicit service_role policies on every "
        "table catch any future config change that disables RLS-bypass."
    )

    _add_heading(d, "PR-7 — Owner-correction feedback loop (commit de230a0)", level=2)
    d.add_paragraph(
        "Closes the loop on the thumbs-up / thumbs-down feedback the system has "
        "been collecting. Click any \"RECOMMENDED FOR X\" badge — popover opens "
        "with four persona chips. Pick the right one and the system writes an "
        "owner_overrides row keyed by (account_id, corrected_user_id). Future "
        "items linked to that account auto-route to the corrected persona, "
        "bypassing the heuristic. Override-sourced badges show in emerald with "
        "checkmark + \"(corrected)\" subtag so users see the system has learned. "
        "Atomic Postgres RPC for vote-increment safety; DB-layer CHECK "
        "constraint enforces feedback coherence (caught one three-valued-logic "
        "bug in review). One vote = one override for v0.1; min_votes threshold "
        "deferred until oscillation is observed in practice. Admin route "
        "GET /api/admin/owner-overrides lists everything the system has learned."
    )

    _add_heading(d, "v0.2 priority order — updated", level=1)
    d.add_paragraph(
        "After this batch the four meeting asks are fully demo-visible plus the "
        "security gate. Remaining work, in priority order:"
    )
    priorities = [
        "B4b — Real Supabase Auth. Replace the demo cookie with magic-link or password sign-in, pre-seed Supabase Auth users for the four personas, populate profiles.auth_user_id, tighten RLS policies to auth.uid() scoping. Necessary before any non-demo user accesses the app.",
        "PR-2 — HubSpot owner sync. Now unblocked from the security side. Still needs Dave's HubSpot workspace access + the \"proactive deal alignment\" parameters Dave is supposed to define.",
        "PR-8 — Governance. Audit-log inserts around CRM sync, retention pass on reminder_events (currently grows unbounded), proper notes/metadata jsonb column on reminder_events to stop overloading error_message.",
        "Real-time Slack alerts — still deferred until SportsBiz Slack workspace access is available.",
        "Reflector agent split — separate hallucination + dedup pass.",
        "Evaluator agent — partially shipped via PR-7's override loop. The remaining piece is a weekly batch that adjusts source_weights from accumulated overrides + thumbs feedback.",
        "Internal Signals agent — hooks DeepIntel into the AssetROI database. Strategic moat.",
        "Goose orchestrator — replace Vercel Cron with a Goose recipe.",
        "Paid data sources — Crunchbase Pro, NewsAPI, IEG, On3, Twitter/X.",
    ]
    for i, text in enumerate(priorities, 1):
        d.add_paragraph(f"{i}. {text}", style="List Paragraph")


def append_what_youre_seeing(d):
    """User-facing 'what's new' beats."""
    _add_heading(d, "What's new since the last walkthrough (late May 2026)", level=1)
    d.add_paragraph(
        "Five product surfaces shipped between May 4 and May 5. Each is "
        "visible the moment you log in:"
    )

    _add_heading(d, "Account chips on every card", level=2)
    d.add_paragraph(
        "Cyan tags identify which public companies DeepIntel matched in each "
        "headline — Wells Fargo, PGA TOUR, ESPN, Nike, NFL, AWS, etc. Up to "
        "two per card with a \"+N more\" overflow. PII-safe by design: the "
        "decision-maker contact info Dave asked about in the May 4 meeting is "
        "out of scope per Steve's privacy concern, so the system tracks "
        "companies, not people."
    )

    _add_heading(d, "\"Recommended for X\" owner badge", level=2)
    d.add_paragraph(
        "Each card with a linked account also shows a gold badge naming the "
        "best persona for it (Steve / Dave / Sarah / Jason). Computed from "
        "persona watchlist matches, source-category weights, and severity. "
        "Different personas see different recommendations on the same card — "
        "the badge is hidden when the recommended persona is the one viewing."
    )

    _add_heading(d, "Owner-correction popover (the new headline feature)", level=2)
    d.add_paragraph(
        "Click any owner badge — a small popover opens with the four persona "
        "chips. Pick the right one. The badge updates immediately to emerald "
        "with a checkmark and \"(corrected)\" subtag, and the system records "
        "an override keyed to that account. From the next cron run forward, "
        "every item linked to the same account auto-routes to your pick. "
        "This is the visible feedback loop — DeepIntel learns who owns what."
    )

    _add_heading(d, "Sports Tech Investments filter", level=2)
    d.add_paragraph(
        "New lime chip on the Team Feed: SPORTS TECH INVESTMENTS. Click it to "
        "see only funding rounds, M&A, and investment news in sports-tech and "
        "adjacent (sports betting, fan engagement, esports). Pulls from "
        "Crunchbase News, SportTechie, and seven targeted Google News queries. "
        "This is the concrete answer to Dave's ask in the May 4 meeting for "
        "\"connectivity to the investment side of the industry.\""
    )

    _add_heading(d, "DEAL OPS tab", level=2)
    d.add_paragraph(
        "Brand-new top-level tab between TEAM FEED and ASK. Three panels: "
        "UPCOMING RENEWALS / OVERDUE FOLLOW-UPS / ESCALATIONS. Each card "
        "shows the account chip, days-to-renewal countdown, contract end "
        "date, deal amount, the assigned owner, and a \"Mark followed up\" "
        "button. A daily cron at 09:00 UTC generates renewal tasks 180 days "
        "before each contract ends — the six-month notification Dave asked "
        "for in the May 4 meeting. Demo seed: ten public-knowledge "
        "sponsorship deals (Wells Fargo / PGA TOUR, AAA / NASCAR, AWS / "
        "Bundesliga, etc.) clustered in the next 12-24 months so the panels "
        "have something to show."
    )

    _add_heading(d, "Behind the scenes: RLS hardening", level=2)
    d.add_paragraph(
        "No UI change, but worth flagging because Steve specifically asked for "
        "it. Row-Level Security is now enabled on every database table. "
        "Service-role-only by default — even if a future bug exposed the "
        "public/anon client, the database itself denies the read. This is the "
        "defense-in-depth gate Steve called out as a prerequisite to wiring up "
        "HubSpot."
    )


def append_demo_script(d):
    """Demo-day walkthrough beats."""
    _add_heading(d, "Late-May 2026 update — Sales Intel + Deal Ops beats", level=1)
    d.add_paragraph(
        "Five new beats for the demo arc. Slot them into the existing "
        "walkthrough as described:"
    )

    _add_heading(d, "Beat 2.5 — Account chips (slot after Top Items)", level=2)
    d.add_paragraph(
        "After walking the morning brief and the top items, point at the "
        "cyan account chips on a card. Say:"
    )
    d.add_paragraph(
        "\"Every card now shows which public companies DeepIntel pulled out of "
        "the headline. This is the sales-tool layer Dave asked about — "
        "company-level only, no contact info, per Steve's privacy concern. "
        "Wells Fargo lights up here, PGA TOUR there, AWS on the Bundesliga "
        "deal. Companies, not people.\""
    )

    _add_heading(d, "Beat 2.6 — \"Recommended for X\" + the owner-correction loop", level=2)
    d.add_paragraph(
        "Find a card with a gold \"RECOMMENDED FOR X\" badge that names a "
        "persona other than yours. Click the badge. The popover opens. Pick "
        "a different persona. The badge flips to emerald with a checkmark and "
        "\"(corrected)\" appended. Say:"
    )
    d.add_paragraph(
        "\"This is the part that I want to spend a beat on. Dave said in our "
        "last meeting: make the tool more proactive — have it learn which "
        "team member is right for which deal. That's exactly what this is. "
        "I just told the system Sarah owns Wells Fargo, not Dave. From the "
        "next cron forward, every Wells Fargo card routes to Sarah. The "
        "system gets smarter as we use it. No HubSpot needed — though when "
        "Dave gives me HubSpot access, that becomes the seed signal instead "
        "of the heuristic.\""
    )
    d.add_paragraph(
        "This is the strongest \"learning system, not a static rule book\" "
        "beat in the demo. Don't skip it."
    )

    _add_heading(d, "Beat 3.5 — Sports Tech Investments filter", level=2)
    d.add_paragraph(
        "Open the Team Feed. Click the lime SPORTS TECH INVESTMENTS chip. "
        "The feed reshuffles to investment-only items. Say:"
    )
    d.add_paragraph(
        "\"Dave asked for sports-tech investment connectivity in the last "
        "meeting. This is that. New source category, dedicated chip, real "
        "items today — DAZN acquiring ViewLift, Diamond Kinetics raising "
        "$12M, SportVot Series A. Steve's briefing weights this at 0.95, "
        "Jason's at 0.9, Sarah's at 0.3 — different priority by role.\""
    )

    _add_heading(d, "Beat 5 — DEAL OPS tab (NEW arc segment)", level=2)
    d.add_paragraph(
        "Click the DEAL OPS tab. The three panels load. Walk the Upcoming "
        "Renewals first. Pick the AAA NASCAR deal showing \"renewal in N "
        "days.\" Say:"
    )
    d.add_paragraph(
        "\"Dave asked for six-month renewal alerts in the last meeting — "
        "this is that, plus the dashboard around it. AAA NASCAR ends "
        "October 15; the system generated a renewal task for Dave 180 days "
        "out. If the task ages past 14 days without a follow-up, it shows "
        "in Escalations. If due_date passes, it shows in Overdue. Click "
        "Mark Followed Up — the system records the touch and resets the "
        "aging clock. Daily cron at 09:00 UTC drives the whole thing.\""
    )
    d.add_paragraph(
        "Note for the room: the demo deals are public-knowledge sponsorship "
        "facts with plausible end dates. Real renewals from HubSpot once "
        "Dave provides workspace access."
    )

    _add_heading(d, "Setup change — security posture", level=2)
    d.add_paragraph(
        "If anyone asks about security before HubSpot lands real CRM data — "
        "Steve specifically called this out — point at the RLS hardening. "
        "Every database table is now service-role-only by default. Anon and "
        "public roles are denied at the database layer, so even if the API "
        "has a bug that exposed the anon key, no data leaks. \"Defense in "
        "depth before HubSpot\" was Steve's literal phrase; this is what "
        "satisfies it."
    )


def append_live_spec(d):
    """Update the live state-of-app spec."""
    _add_heading(d, "Late-May 2026 update", level=1)
    d.add_paragraph(
        "Substantial scope expansion since the previous spec snapshot. "
        "Summarized below; see DeepIntel_Progress_Addendum.docx for the "
        "PR-by-PR log."
    )

    _add_heading(d, "New tables (migrations 0005, 0006, 0008, 0009, 0011)", level=2)
    d.add_paragraph(
        "accounts, account_people, crm_links, item_account_links, "
        "item_owner_recommendations, deals, deal_tasks, reminder_events, "
        "owner_overrides. Plus the migration 0010_rls_policies.sql adding "
        "profiles.auth_user_id and enabling RLS on all 14 public tables."
    )

    _add_heading(d, "New API routes", level=2)
    d.add_paragraph(
        "GET /api/items/:id/sales-context — per-item account chips + "
        "recommended owner. POST /api/admin/resolve-accounts — backfill the "
        "resolver across N days of items. GET /api/admin/owner-overrides — "
        "list every learned override. POST /api/deals/upsert — admin manual "
        "deal entry. POST /api/deals/:id/generate-renewal-task — admin force-"
        "create. POST /api/tasks/:id/mark-followup — demo-cookie gated, "
        "resets escalation. GET /api/deals/maintenance/dashboard — three-"
        "panel aggregator for the DEAL OPS UI. POST /api/cron/deals-"
        "maintenance — daily NDJSON-streaming cron at 09:00 UTC."
    )

    _add_heading(d, "Source agent count", level=2)
    d.add_paragraph(
        "7 source agents now (was 6): Google News, SEC EDGAR, Federal Register, "
        "Reddit, HackerNews, PR Newswire, sports_tech_investments. The new "
        "investment agent fans into Crunchbase News, SportTechie, and seven "
        "Google News RSS queries."
    )

    _add_heading(d, "New source_category", level=2)
    d.add_paragraph(
        "\"investment\" added to the SourceCategory enum — sports-tech VC, "
        "M&A, valuations. Distinguished in the SYSTEM_PROMPT from the "
        "existing \"capital\" category which now scopes to anchor sponsor "
        "IPO/SPAC and adjacent-industry M&A."
    )

    _add_heading(d, "New UI surfaces", level=2)
    d.add_paragraph(
        "Account chips on every card. \"RECOMMENDED FOR X\" gold badge with "
        "click-to-correct popover (emerald variant for override-sourced). "
        "DEAL OPS tab with Upcoming Renewals / Overdue Follow-ups / "
        "Escalations panels. SPORTS TECH INVESTMENTS filter chip on Team Feed. "
        "Hidden audit channels: Bearer-gated admin route lists learned "
        "overrides."
    )

    _add_heading(d, "Security posture", level=2)
    d.add_paragraph(
        "RLS enabled on all 14 public tables. Service-role-only by default. "
        "Anon and authenticated roles denied at the DB layer. profiles."
        "auth_user_id column ready for B4b's Supabase Auth wire-up. Function-"
        "level grants on the record_owner_override RPC restricted to "
        "service_role with security-definer + pinned search_path."
    )


def append_architecture_deep_dive(d):
    """Update the architecture overview."""
    _add_heading(d, "Late-May 2026 architectural additions", level=1)
    d.add_paragraph(
        "Three architectural pieces added since the previous deep dive:"
    )

    _add_heading(d, "Sales-intel resolver pipeline (new agent layer)", level=2)
    d.add_paragraph(
        "The reasonAndStore() pipeline now has a third stage after Claude "
        "scoring and embedding generation: account resolution + owner "
        "recommendation. The resolver scans each item's headline + ai_summary "
        "with word-boundary regex against the accounts table, writing hits "
        "into item_account_links. The recommender scores each persona on "
        "watchlist + persona_relevance + source_weights + severity, picks the "
        "winner with a deterministic tiebreak, and writes "
        "item_owner_recommendations. Admin backfill route covers historical "
        "items. Sales-context aggregator (src/lib/sales-context.ts) reads "
        "both tables for inline hydration on /api/feed and "
        "/api/briefing/[userId]."
    )

    _add_heading(d, "Owner-override learning layer (new closed loop)", level=2)
    d.add_paragraph(
        "PR-7 turns the owner-recommender from a static heuristic into a "
        "learning system. Two new pieces: (1) the owner_overrides table "
        "records per-account corrections; (2) the recommender consults it "
        "first, falling back to the heuristic only when no override exists. "
        "Vote increments are atomic via the record_owner_override Postgres "
        "function (single INSERT ... ON CONFLICT DO UPDATE). Coherence is "
        "enforced both at the API layer and via a CHECK constraint on the "
        "feedback table. Override-sourced recommendations get confidence 1.0 "
        "and source = 'override' so the UI can render the \"corrected\" "
        "styling distinctly."
    )

    _add_heading(d, "Deal-lifecycle pipeline (new daily cron)", level=2)
    d.add_paragraph(
        "Independent of the source-refresh cron, a second daily cron at "
        "09:00 UTC drives the deal-maintenance lifecycle: scan deals nearing "
        "renewal, generate tasks, mark overdue, escalate aged. Same NDJSON "
        "streaming pattern with 10-second heartbeat as refresh-sources. "
        "Owner assignment uses the same deterministic resolver logic — "
        "prefer item_owner_recommendation if the deal has a source_item_id, "
        "fall back to Dave."
    )

    _add_heading(d, "Defense-in-depth at the DB layer (B4a)", level=2)
    d.add_paragraph(
        "RLS on every public table. Service-role bypass keeps existing API "
        "routes working unchanged (every route uses getServiceClient()). "
        "Anon and authenticated have no policies, which means deny-by-default. "
        "Belt-and-suspenders: explicit service_role policies on every table "
        "catch any future config change that disables RLS-bypass. Secured "
        "the record_owner_override Postgres function with security-definer + "
        "pinned search_path + grant-only-to-service_role."
    )

    _add_heading(d, "What's NOT changed", level=2)
    d.add_paragraph(
        "The Reasoner pipeline (dedup chunked queries, MAX_PER_RUN = 30, "
        "concurrency 3, upsert with ignoreDuplicates) is untouched. The "
        "system prompt remains above the cache threshold; cache pricing on "
        "scoring + morning-brief calls is preserved. match_items() RPC and "
        "its return shape are unchanged — every PR audited for that. Demo "
        "cookie auth gate is unchanged (B4b is the next PR)."
    )


# ============================================================
# Apply.
# ============================================================
HANDLERS = {
    "DeepIntel_Progress_Addendum.docx": append_progress_addendum,
    "DeepIntel_What_Youre_Seeing.docx": append_what_youre_seeing,
    "DeepIntel_Demo_Script.docx": append_demo_script,
    "DeepIntel_Live_Spec.docx": append_live_spec,
    "DeepIntel_Architecture_Deep_Dive.docx": append_architecture_deep_dive,
}

for filename, handler in HANDLERS.items():
    path = os.path.join(DOCS_DIR, filename)
    if not os.path.exists(path):
        print(f"  - SKIP {filename} (not found)")
        continue
    print(f"Updating {filename}...")
    d = Document(path)
    handler(d)
    d.save(path)
    print(f"  - saved")

print()
print("All targeted docs updated successfully.")
print(f"Backups: {BACKUP_DIR}")
