-- DeepIntel — initial schema
-- Run this in Supabase SQL Editor on a fresh project.

-- Enable required extensions (most are on by default in Supabase)
create extension if not exists "uuid-ossp";

-- =========================================================
-- profiles — per-persona DeepIntel profile (versioned)
-- =========================================================
create table if not exists profiles (
  user_id text primary key,
  name text not null,
  role text not null,
  watchlist text[] default '{}',           -- entities they care about
  source_weights jsonb default '{}',       -- per-source priority 0.0-1.0
  severity_threshold text default 'high',  -- below this = no realtime push
  cadence text default 'daily-7am',        -- briefing schedule
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- =========================================================
-- items — every signal pulled from a source, scored by Claude
-- =========================================================
create table if not exists items (
  id uuid primary key default uuid_generate_v4(),
  external_id text unique,                 -- source-side id for dedup
  source text not null,                    -- 'google_news', 'sec_edgar', etc.
  source_category text not null,           -- 'capital', 'client', 'deals', ...
  source_name text,                        -- "Sports Business Journal", etc.
  url text,
  headline text not null,
  raw_summary text,                        -- raw text from feed
  ai_summary text,                         -- Claude-rewritten summary
  ai_action text,                          -- Claude-generated recommended action
  severity text not null default 'low',    -- critical/high/medium/low
  persona_relevance text[] default '{}',   -- which personas this matters for
  tags text[] default '{}',
  published_at timestamptz,
  fetched_at timestamptz default now(),
  reasoned_at timestamptz                  -- null until Reasoner has scored it
);

create index if not exists items_published_at_idx on items(published_at desc);
create index if not exists items_source_category_idx on items(source_category);
create index if not exists items_severity_idx on items(severity);
create index if not exists items_persona_relevance_idx on items using gin(persona_relevance);

-- =========================================================
-- briefings — pre-assembled per-user daily briefings
-- =========================================================
create table if not exists briefings (
  id uuid primary key default uuid_generate_v4(),
  user_id text references profiles(user_id) on delete cascade,
  date date not null,
  top_three_ids uuid[] default '{}',
  section_ids jsonb default '{}',          -- { "capital": [uuid, ...], "client": [...] }
  generated_at timestamptz default now(),
  unique(user_id, date)
);

-- =========================================================
-- feedback — implicit + explicit signals from users
-- =========================================================
create table if not exists feedback (
  id uuid primary key default uuid_generate_v4(),
  user_id text references profiles(user_id) on delete cascade,
  item_id uuid references items(id) on delete cascade,
  action text not null,                    -- 'open', 'dismiss', 'forward', 'thumbs_up', 'thumbs_down', 'save'
  note text,
  created_at timestamptz default now()
);

create index if not exists feedback_user_action_idx on feedback(user_id, action);

-- =========================================================
-- alerts — real-time pushes above severity threshold
-- =========================================================
create table if not exists alerts (
  id uuid primary key default uuid_generate_v4(),
  user_id text references profiles(user_id) on delete cascade,
  item_id uuid references items(id) on delete cascade,
  severity text not null,
  channels text[] default '{}',
  pushed_at timestamptz default now(),
  acknowledged_at timestamptz
);

-- =========================================================
-- audit_log — every agent action, for governance
-- =========================================================
create table if not exists audit_log (
  id uuid primary key default uuid_generate_v4(),
  agent_id text not null,
  tool text,
  args jsonb,
  result_hash text,
  security_flags text[] default '{}',
  created_at timestamptz default now()
);

-- =========================================================
-- Seed default profiles
-- =========================================================
insert into profiles (user_id, name, role, watchlist, source_weights, severity_threshold) values
  ('steve', 'Steve Feuerstein', 'Founder / CEO',
    array['SportsBiz','Genius Sports','Kantar','Relo Metrics','TwelveLabs','Hookit','Wells Fargo','UnitedHealth','Prudential','HSBC','AAA','AWS'],
    '{"capital":1.0,"competitor":0.9,"client":0.85,"internal":0.85,"deals":0.7,"regulatory":0.7,"news":0.4,"athlete":0.6,"safety":0.7,"property":0.5}'::jsonb,
    'high'),
  ('dave', 'Dave Whorton', 'CMO / Founding Partner',
    array['Wells Fargo','Prudential','AAA','UnitedHealth','HSBC','AWS','PGA','NFL','NBA','WNBA'],
    '{"client":1.0,"safety":0.95,"internal":0.85,"deals":0.8,"property":0.75,"competitor":0.65,"capital":0.6,"news":0.5,"athlete":0.65,"regulatory":0.6}'::jsonb,
    'high'),
  ('sarah', 'Sarah Chen', 'Account Manager — Wells Fargo',
    array['Wells Fargo','PGA TOUR','PGA Championship','Wells Fargo Championship'],
    '{"client":1.0,"safety":1.0,"internal":1.0,"property":0.8,"deals":0.5,"news":0.5,"athlete":0.7,"competitor":0.4,"capital":0.3,"regulatory":0.5}'::jsonb,
    'medium'),
  ('jason', 'Jason Sroka', 'Chief AI Officer',
    array['Anthropic','OpenAI','Goose','Block','Relo Metrics','TwelveLabs','Genius Sports','GumGum','Kantar'],
    '{"competitor":1.0,"capital":0.85,"regulatory":0.9,"safety":0.85,"internal":0.8,"client":0.6,"news":0.5,"athlete":0.4,"deals":0.5,"property":0.4}'::jsonb,
    'medium')
on conflict (user_id) do nothing;
