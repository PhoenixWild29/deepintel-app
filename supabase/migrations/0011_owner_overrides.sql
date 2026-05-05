-- 0011_owner_overrides.sql
-- PR-7: feedback-driven ownership tuning.
--
-- When a user clicks "wrong owner" on a card, we record:
--   1. An audit row in `feedback` with owner_correct = false +
--      corrected_user_id (intentional event-log redundancy with the
--      aggregated lookup table).
--   2. An aggregate row in `owner_overrides` keyed by
--      (account_id, corrected_user_id). Future items linked to that
--      account auto-route to corrected_user_id, bypassing the
--      heuristic scorer.
--
-- Semantics (locked in for PR-7):
--   * recommended_user_id  = "who the system recommended at vote time"
--                            (audit context, NOT the current winner).
--   * corrected_user_id    = "who the user said it should be" — this
--                            is what the recommender will route to.
--   * Tie-break across accounts on a single item: highest votes_count
--     wins; tied votes_count → deterministic persona order
--     (steve > dave > sarah > jason).
--
-- v0.1 stance: one vote = one override. If oscillation appears in
-- practice, a follow-up PR can add a min_votes threshold.

create table if not exists owner_overrides (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid not null references accounts(id) on delete cascade,
  -- Stores the LATEST system recommendation observed at correction
  -- time (it gets overwritten on every conflict, see record_owner_override
  -- function below). DO NOT use this column to find the current winner
  -- — read corrected_user_id instead. Set null on persona deletion to
  -- preserve historical context.
  recommended_user_id text references profiles(user_id) on delete set null,
  -- "Who did the user say it should be?" The recommender consults
  -- this to route future items linked to the same account.
  corrected_user_id text not null references profiles(user_id) on delete cascade,
  votes_count int not null default 1,
  first_voted_at timestamptz default now(),
  last_voted_at timestamptz default now(),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(account_id, corrected_user_id)
);

create index if not exists owner_overrides_account_idx on owner_overrides(account_id);
create index if not exists owner_overrides_corrected_idx on owner_overrides(corrected_user_id);

-- Extend the feedback audit trail with owner-correctness fields.
alter table feedback
  add column if not exists owner_correct boolean,
  add column if not exists corrected_user_id text references profiles(user_id) on delete set null;

-- Coherence at the DB layer: if owner_correct is FALSE, we require a
-- corrected_user_id; if TRUE, corrected_user_id must be NULL. The API
-- route also enforces this, but a CHECK constraint makes data
-- corruption from any future writer impossible.
--
-- IMPORTANT: use `is true` / `is false` (not `= true` / `= false`).
-- Postgres CHECK passes when the expression is TRUE *or NULL*, and
-- `owner_correct = false` evaluates to NULL when owner_correct is
-- NULL — which would let a row with owner_correct=NULL and
-- corrected_user_id='x' silently pass. `is true` / `is false` always
-- evaluate to a strict boolean, closing that gap.
alter table feedback
  drop constraint if exists feedback_owner_correct_coherence;
alter table feedback
  add constraint feedback_owner_correct_coherence check (
    (owner_correct is null and corrected_user_id is null)
    or (owner_correct is false and corrected_user_id is not null)
    or (owner_correct is true and corrected_user_id is null)
  );

-- B4a posture: RLS on, service-role-only.
alter table owner_overrides enable row level security;
drop policy if exists owner_overrides_service_role on owner_overrides;
create policy owner_overrides_service_role on owner_overrides
  for all to service_role using (true) with check (true);

-- Atomic vote-increment helper. Called by /api/feedback on a wrong-
-- owner vote. Inserts a new row or increments votes_count + bumps
-- last_voted_at on conflict — no app-side read-modify-write.
create or replace function record_owner_override(
  p_account_id uuid,
  p_recommended_user_id text,
  p_corrected_user_id text
)
returns owner_overrides
language plpgsql
security definer
set search_path = public
as $$
declare
  result owner_overrides;
begin
  insert into owner_overrides (account_id, recommended_user_id, corrected_user_id)
  values (p_account_id, p_recommended_user_id, p_corrected_user_id)
  on conflict (account_id, corrected_user_id) do update
    set votes_count = owner_overrides.votes_count + 1,
        last_voted_at = now(),
        updated_at = now(),
        recommended_user_id = excluded.recommended_user_id
  returning * into result;
  return result;
end;
$$;

-- Lock the function down to service-role / authenticated.
revoke all on function record_owner_override(uuid, text, text) from public;
grant execute on function record_owner_override(uuid, text, text) to service_role;
