-- 0015_strategy_versions.sql
-- SD-1 of the Strategic Revenue Engine Order 3 series.
--
-- Strategy.md goes from "static extract from the Plan file" to
-- "DB-backed, versioned, reviewer-approved artifact." Per
-- Spec_Order_3 §2 + §6, the Strategy Dev Agent will (in SD-2) ingest
-- seven structured capability inputs from an Ops Team Member and
-- emit a Strategy.md draft; the draft becomes canonical only after a
-- Reviewer approves it. SD-3 ships the version-history UI and the
-- approval workflow.
--
-- SD-1 ships:
--   - this schema (strategy_versions table)
--   - the v0.1 seed (current Plan-extracted Strategy.md, status='approved')
--   - a unique partial index that enforces "at most one approved row at a time"
--   - a unique partial index on version_number when not null
--   - lifecycle CHECK constraints for approved/archived rows
--
-- Seed strategy: insert v0.1 with status='approved' so every
-- downstream agent (Implementation, Outreach, Strategy Oversight)
-- continues reading the same Strategy.md content after SD-1 deploys.
-- The rendered_markdown column carries today's
-- getStrategyMarkdown() output BYTE-FOR-BYTE (Codex SD-1 tightener
-- #1). The seven input columns get a clearly-marked placeholder so
-- the SD-2 admin UI can detect and replace them.
--
-- Codex SD-1 plan-only review tighteners (all six applied):
--   #1 Seed rendered_markdown matches today's getStrategyMarkdown()
--      byte-for-byte (5951 bytes), including the intro block.
--   #2 Caller (strategy-md.ts) catches DB read errors / missing-table
--      errors and falls back to Plan extract.
--   #3 unique partial index on version_number when non-null.
--   #4 lifecycle CHECK constraints for approved/archived rows.
--   #5 compliance-boundary verbatim validation in the agent normalizes
--      \r\n -> \n + trim before substring match.
--   #6 next.config.ts outputFileTracingIncludes covers every route
--      that may call getStrategyMarkdown() so the Plan-extract fallback
--      is bundled.

create table if not exists strategy_versions (
  id uuid primary key default uuid_generate_v4(),
  version_number text,
  status text not null default 'draft',
  author_persona_id text references profiles(user_id) on delete set null,
  approver_persona_id text references profiles(user_id) on delete set null,
  rendered_markdown text not null,
  input_certifications text,
  input_locations text,
  input_capabilities text,
  input_tech_stack_and_tools text,
  input_pricing_including_surge text,
  input_recruiting_ability text,
  input_goals_and_expectations text,
  input_compliance_boundary text not null,
  agent_correlation_id uuid not null,
  approval_notes text,
  approved_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz default now()
);

-- Status, version-number, and lifecycle CHECK constraints.

alter table strategy_versions
  drop constraint if exists strategy_versions_status_check;
alter table strategy_versions
  add constraint strategy_versions_status_check
  check (status in ('draft', 'approved', 'archived'));

alter table strategy_versions
  drop constraint if exists strategy_versions_version_number_format_check;
alter table strategy_versions
  add constraint strategy_versions_version_number_format_check
  check (version_number is null or version_number ~ '^v[0-9]+\.[0-9]+$');

alter table strategy_versions
  drop constraint if exists strategy_versions_rendered_markdown_nonempty;
alter table strategy_versions
  add constraint strategy_versions_rendered_markdown_nonempty
  check (length(trim(rendered_markdown)) > 0);

alter table strategy_versions
  drop constraint if exists strategy_versions_compliance_boundary_nonempty;
alter table strategy_versions
  add constraint strategy_versions_compliance_boundary_nonempty
  check (length(trim(input_compliance_boundary)) > 0);

-- Lifecycle invariants (Codex SD-1 tightener #4):
-- An approved row MUST have version_number, approver_persona_id,
-- approved_at populated. An archived row MUST have archived_at.

alter table strategy_versions
  drop constraint if exists strategy_versions_approved_lifecycle_check;
alter table strategy_versions
  add constraint strategy_versions_approved_lifecycle_check
  check (
    status <> 'approved'
    or (
      version_number is not null
      and approver_persona_id is not null
      and approved_at is not null
    )
  );

alter table strategy_versions
  drop constraint if exists strategy_versions_archived_lifecycle_check;
alter table strategy_versions
  add constraint strategy_versions_archived_lifecycle_check
  check (
    status <> 'archived'
    or archived_at is not null
  );

-- At most one approved row at any time. SD-3 approval flow archives
-- the prior approved row before approving the new one.
create unique index if not exists strategy_versions_one_approved_idx
  on strategy_versions((status))
  where status = 'approved';

-- Codex SD-1 tightener #3: version_number is unique when assigned.
create unique index if not exists strategy_versions_version_number_unique_idx
  on strategy_versions(version_number)
  where version_number is not null;

-- Forensic indexes.
create index if not exists strategy_versions_status_created_at_idx
  on strategy_versions(status, created_at desc);

create index if not exists strategy_versions_author_idx
  on strategy_versions(author_persona_id, created_at desc)
  where author_persona_id is not null;

create index if not exists strategy_versions_approver_idx
  on strategy_versions(approver_persona_id, approved_at desc)
  where approver_persona_id is not null;

-- B4a posture: RLS on, service-role-only.
alter table strategy_versions enable row level security;
drop policy if exists strategy_versions_service_role on strategy_versions;
create policy strategy_versions_service_role on strategy_versions
  for all to service_role using (true) with check (true);

-- v0.1 seed. status='approved' so downstream agents keep reading the
-- same content after SD-1 deploys; behavior change is zero. The
-- rendered_markdown is byte-for-byte today's getStrategyMarkdown()
-- output (5951 bytes); SD-2 will replace it on the next admin edit.
insert into strategy_versions (
  id,
  version_number,
  status,
  author_persona_id,
  approver_persona_id,
  rendered_markdown,
  input_certifications,
  input_locations,
  input_capabilities,
  input_tech_stack_and_tools,
  input_pricing_including_surge,
  input_recruiting_ability,
  input_goals_and_expectations,
  input_compliance_boundary,
  agent_correlation_id,
  approval_notes,
  approved_at
) values (
  '00000000-0000-0000-0000-000000000002'::uuid,
  'v0.1',
  'approved',
  'steve',
  'steve',
  $STRATEGY_V01_SEED$## What SportsBiz can offer (from the Plan)

*Read-only. Drawn verbatim from `Strategic_Revenue_Engine_Plan.md`. The Outreach generator (RE-3) grounds every claim against this content.*


### 2.1 Why this is the most important app SportsBiz can build right now

Every other AI initiative SportsBiz is investing in (DeepIntel, the CVAT QA Agent, the LLM-as-Judge for DeepScore, the agent harness pattern) makes the existing business more efficient. This new app makes the business larger. Efficiency improvements compound; revenue engines compound faster. If the strategic revenue engine produces one new enterprise client per quarter that would not otherwise have closed, or accelerates one investor commitment by a quarter, the ROI on the build is realized inside a single year.

### 2.2 Why it should be standalone, not a feature in DeepIntel

DeepIntel's frame is "intelligence delivered to internal personas based on what is happening in the world." Its users are SportsBiz employees consuming insights. The strategic revenue engine's frame is "external outreach generated by SportsBiz to the world." Its outputs are external communications going to prospective clients and investors. These are different products with different governance, different approval workflows, and different risk profiles. Standalone is the cleaner architecture.

What carries over from DeepIntel: the Deal Ops module (renewals, follow-ups, escalations), the account-level intelligence chips, the persona / recommender layer, and the underlying data model for accounts, deals, and personas. What does not carry over: the briefing UI, the team feed, and the consumption-oriented presentation.

### 2.3 Two sides, one engine

| Side | Target audience | What we generate | Decision velocity |
|---|---|---|---|
| **Client acquisition** | Brands, sponsors, sports rights-holders, agencies, leagues | Personalized outreach (email, intro decks, account-specific case studies), follow-up cadences, deal-status tracking | Weeks to months |
| **Investor acquisition** | Sports tech VCs, growth-stage investors, strategic acquirers, angels in the SportsBiz network | Investor briefs, capital-raise outreach, investor-specific deal memos, follow-up cadences | Months to years |

The engine is the same. The Strategy.md file (per Jason's architecture) describes what SportsBiz can offer. The Research Agent finds the right targets on each side. The Sales & BizDev Support Agent generates outreach tailored to that target. The Comms History layer learns from what worked.

---

## 3. Examples in the market (Steve's question, answered directly)

Steve asked whether there are examples of what we are looking for. The answer is yes. The category exists, with strong competitors on each individual function. What does not exist (to Sam's knowledge) is a single product that combines all the functions for a sports-business specifically. That is the gap SportsBiz can fill.

Below is a curated list of what is in the market today. Each entry has what they do well, what is missing for our use case, and what we would borrow.

### 6.2 The two ICPs

Client-side ICP starting questions:

- What size of brand or rights-holder is the right fit? (Mid-market sponsors, enterprise leagues, both?)
- What sports verticals are in scope? (All, North American leagues only, growth-stage international?)
- What deal sizes are worth pursuing? (Annual contract value floor and ceiling)
- What disqualifies a target? (Geographic restrictions, regulatory exclusions, competitive conflicts)

Investor-side ICP starting questions:

- What stage of investor? (Seed-extension through Series C? Growth equity? Strategic acquirers only?)
- What investor profile? (Sports-tech-focused funds, generalist B2B SaaS funds, sports-industry strategics?)
- What check size are we optimizing for?
- What disqualifies an investor? (Conflicting portfolio companies, geographic limitations, fund-vintage restrictions)

### 6.5 Compliance and privacy boundary

Steve overrode contact-info integration in the original DeepIntel Dave's asks (May 4 conversation) on privacy grounds. That same boundary applies here. The agent works at company-level intelligence and outreach to publicly listed corporate emails or via warm-intro paths. No scraping of personal contact data. This needs to be in Strategy.md as a hard rule and enforced at the Sales & BizDev Support Agent prompt level.

---

## 7. Open questions for the next conversation with Steve

These are the questions Sam should walk into the next meeting with. Sam has a recommendation for each; Steve confirms or changes.

1. **Standalone product vs feature in DeepIntel?** Sam's recommendation: standalone, for the reasons in §2.2. Steve confirms.
2. **Naming and branding.** This is Steve's call. Working internal name: "Strategic Revenue Engine." Other candidates worth raising for Steve: PlayMaker, Closer, Pipeline, Scout, Outpost, RevDrive. Or a name that ties to the SportsBiz family (DeepIntel was first; this is second).
3. **Client side first, investor side first, or parallel?** Sam's recommendation: client side first (because Deal Ops infrastructure already exists; replicate to investor side once the engine is calibrated on one side). Steve confirms or directs differently.
4. **Resource and timeline expectations.** Sam needs to understand what Steve is willing to invest. Phase 0 is roughly two to three person-weeks of foundation work; Phase 1 through Phase 3 (the first useful end-to-end loop) is roughly six to eight person-weeks beyond Phase 0. To validate with Jason once architectural specifics are committed.
5. **Integration with the AI Center of Excellence and the agent harness pattern.** This product is the second concrete instance (after CVAT QA Agent / DeepScore Judge) where the agent harness pattern matters. Should the Strategic Revenue Engine use the same harness substrate (versioned prompts, swappable models, Comms History as th$STRATEGY_V01_SEED$,
  '(seeded from Plan extract -- original inputs not preserved)',
  '(seeded from Plan extract -- original inputs not preserved)',
  '(seeded from Plan extract -- original inputs not preserved)',
  '(seeded from Plan extract -- original inputs not preserved)',
  '(seeded from Plan extract -- original inputs not preserved)',
  '(seeded from Plan extract -- original inputs not preserved)',
  '(seeded from Plan extract -- original inputs not preserved)',
  $STRATEGY_V01_SEED_C$### 6.5 Compliance and privacy boundary

Steve overrode contact-info integration in the original DeepIntel Dave's asks (May 4 conversation) on privacy grounds. That same boundary applies here. The agent works at company-level intelligence and outreach to publicly listed corporate emails or via warm-intro paths. No scraping of personal contact data. This needs to be in Strategy.md as a hard rule and enforced at the Sales & BizDev Support Agent prompt level.
$STRATEGY_V01_SEED_C$,
  '00000000-0000-0000-0000-000000000001'::uuid,
  'Seeded from the Plan-extracted Strategy.md content as the v0.1 baseline. SD-2 will produce v0.2+ via the Strategy Dev Agent.',
  now()
)
on conflict (id) do nothing;
