-- 0009_seed_demo_deals.sql
--
-- ============================================================
-- OPTIONAL — DEMO SEED ONLY. SKIP IN PRODUCTION.
-- ============================================================
-- This migration ONLY exists to populate a demo. Production
-- deployments should skip it entirely; the deal-maintenance
-- dashboard renders empty cleanly until real deals are upserted
-- via POST /api/deals/upsert.
--
-- Runbook for skipping:
--   - When applying migrations manually via the Supabase SQL Editor,
--     simply do not paste 0009_seed_demo_deals.sql.
--   - When using a migration tool, exclude this file by name pattern
--     (`*_seed_*.sql`) or add it to the tool's ignore list.
-- ============================================================
--
-- All facts in this seed are PUBLIC KNOWLEDGE sponsorship pairings
-- (Wells Fargo / PGA TOUR, AAA / NASCAR, etc.) with PLAUSIBLE BUT NOT
-- REAL end dates designed to cluster within the next 12-24 months so
-- the renewal cron has something to surface during a demo.
--
-- Every row carries notes = 'demo seed — public knowledge, manual
-- entry' so they're trivially distinguishable from real deals later.
--
-- Idempotent via the deals_unique_idx (account_id, deal_name,
-- coalesce(start_date, '1900-01-01')).

with deal_inputs(account_name, deal_name, end_date, amount, notes_extra) as (
  values
    ('Wells Fargo', 'Wells Fargo Championship Title Sponsorship', '2027-06-30'::date, 12000000, 'PGA TOUR title sponsorship demo seed'),
    ('Wells Fargo', 'Wells Fargo PGA TOUR Anchor Partnership',    '2026-12-31'::date, 8500000,  'Tournament marketing partnership demo seed'),
    ('Prudential',  'Prudential Center Naming Rights',            '2027-09-30'::date, 5500000,  'NJ Devils arena naming rights demo seed'),
    ('AAA',         'AAA NASCAR Cup Series Partnership',          '2026-10-15'::date, 4200000,  'Roadside services activation demo seed'),
    ('AWS',         'AWS NFL Next Gen Stats Cloud Partnership',   '2027-02-28'::date, 18000000, 'Data infrastructure partnership demo seed'),
    ('AWS',         'AWS Bundesliga Match Facts Cloud Deal',      '2026-08-31'::date, 9500000,  'Soccer analytics demo seed'),
    ('HSBC',        'HSBC World Rugby Sevens Series Sponsorship', '2027-05-31'::date, 6500000,  'Rugby sevens title sponsorship demo seed'),
    ('UnitedHealth','UnitedHealth Tour Championship Sponsorship', '2026-11-30'::date, 4750000,  'PGA TOUR Championship presenting sponsor demo seed'),
    ('Nike',        'Nike NFL On-Field Apparel Renewal',          '2028-03-31'::date, 120000000,'League apparel rights demo seed'),
    ('PGA TOUR',    'PGA TOUR Comcast Business Tour Top 10',      '2026-12-31'::date, 25000000, 'Season-long competition sponsorship demo seed')
)
insert into deals (account_id, deal_name, deal_type, status, start_date, end_date, renewal_target_date, amount, notes)
select
  a.id as account_id,
  d.deal_name,
  'sponsorship' as deal_type,
  'active' as status,
  (d.end_date - interval '3 years')::date as start_date,
  d.end_date,
  -- Business rule: renewal_target_date = end_date - 180 days.
  -- Dashboard will display anything within 200 days for buffer.
  (d.end_date - interval '180 days')::date as renewal_target_date,
  d.amount,
  'demo seed — public knowledge, manual entry. ' || d.notes_extra as notes
from deal_inputs d
join accounts a on a.canonical_name = d.account_name
on conflict do nothing;
