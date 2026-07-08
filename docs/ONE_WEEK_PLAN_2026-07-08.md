# DeepIntel: One-Week Delivery Plan

**For:** Steve Feuerstein
**From:** Sam Shamber
**Date:** July 8, 2026
**Purpose:** The written expectations-and-timeline document requested in today's meeting. Demo: week of July 13.

---

## Where the system already is

The proof of concept discussed in May is no longer a proof of concept. Since May 4, the following shipped to a private production deployment, verified by smoke testing:

- **Daily briefings + team feed** from seven public sources (Google News, SEC EDGAR, Federal Register, Reddit, HackerNews, PR Newswire, sports-tech investments), scored by an AI reasoner, per-person actions, feedback buttons.
- **The "sponsor united database" from the May 4 discussion — built.** Brands, properties, and sponsorships are first-class records: designation (official/presenting/etc.), status, term dates, fees where public. Every feed item auto-links to the brands and properties it mentions; ambiguous matches go to a human review queue. Public brand and property detail pages exist.
- **Deal maintenance**: contract end-date tracking, renewal tasks, escalation reminders, daily maintenance job — the push-notification groundwork from May.
- **Revenue Engine**: prospect → strategy-grounded Implementation and Outreach drafts, with a two-pass AI oversight reviewer, approval gates, full audit trail. No email is ever sent without human approval.
- **Ask DeepIntel**: semantic search over everything ingested, plus a cited knowledge-base answer mode.
- **People & relationships layer (Order 6) — landing this week.** Decision-maker records with public-source provenance, relationship graph, and "warm paths to this prospect" — every claim carries its source; nothing enters the system without admin approval.
- Security posture per the May discussion: role-based access, row-level security on every table, locked AI prompts, append-only audit logs.

## What lands this week (July 8–15)

| Day | Delivery |
|---|---|
| Wed 7/8 | Order 6 people layer merges (resolver + admin review surface). Production data pipeline re-verified. |
| Thu 7/9 | Warm-paths panel in Revenue Engine; "People" section on brand pages; historical backfill. **Follow-up meeting: this plan + open decisions.** |
| Fri 7/10 | **The four sources named today**: Sports Business Journal, Bleacher Report, ESPN, Bloomberg Sports — public feeds first, wired so paid/subscriber access drops in the moment credentials arrive. |
| Sat–Mon 7/13 | **Activation & ambush tracking v1**: activation signals (collateral, in-store, outdoor) tagged to properties and brands, including non-sponsor (ambush) activity around an event — World Cup-style view. Deal metrics (amounts, designation, official status, term lengths) surfaced across brand/property/deal views. |
| Tue 7/14 | End-to-end production check, demo dry run. |
| Wed 7/15 | **Demo.** |

## Decisions needed from Steve

1. **Paid source access.** Per today's meeting, you offered to facilitate subscriptions — SBJ is the priority (Bloomberg Sports second). The agents ship Friday against public feeds; paid access upgrades depth, not timeline.
2. **Alumni connections.** Fully supported as *admin-curated* relationships from day one (anyone on the team records "X knows Y from Stanford" with attribution, and it appears in warm paths). *Automated* alumni discovery from education data is deliberately held back — consistent with the privacy posture you set in the May 4 discussion (avoiding automated personal-information harvesting). If you want automation here, it needs a short counsel review first; say the word and it gets scoped.
3. **Demo scope.** Recommend: morning briefing → a live deal signal → its brand page (sponsorships, people, activations) → warm path → generated outreach draft with oversight flags. Confirm or adjust.

## Explicitly parked (so nothing is silently assumed)

- **HubSpot two-way sync** — schema hooks exist; wiring starts when a HubSpot workspace credential is provisioned.
- **AWS migration** — current hosting (Vercel + Supabase) is production-grade for the pilot team; migration is an infrastructure decision to schedule separately, not a feature blocker.
- **LLM-as-judge (DeepScore), VARE QA automation, Claude-in-Slack/Jira** — the other May 4 pillars; separate workstreams with Jason, untouched by this week's push.
