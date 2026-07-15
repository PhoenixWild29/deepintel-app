-- 0033_ambush_review_gate.sql -- AR-2 human gate.
-- Confirm/dismiss a pending ambush signal. Mirrors admin_approve_review_row /
-- admin_reject_review_row (migration 0020): pending-state idempotency gate +
-- audit_log written inside the same transaction. Returns true if the row was
-- pending and flipped; false if it was not pending (caller surfaces 409).

create or replace function ambush_confirm_signal(
  p_signal_id uuid,
  p_reviewer_persona_id text
)
returns boolean
language plpgsql
as $$
declare
  v_slug text;
begin
  update ambush_signals
  set review_state = 'confirmed',
      reviewed_by_persona_id = p_reviewer_persona_id,
      reviewed_at = now()
  where id = p_signal_id
    and review_state = 'pending'
  returning slug into v_slug;

  if not found then
    return false;
  end if;

  insert into audit_log (agent_id, tool, args, security_flags)
  values (
    'ambush_radar', 'confirm_signal',
    jsonb_build_object(
      'signal_id', p_signal_id,
      'slug', v_slug,
      'reviewer_persona_id', p_reviewer_persona_id
    ),
    '{}'::text[]
  );

  return true;
end;
$$;

revoke all on function ambush_confirm_signal(uuid, text) from public;
grant execute on function ambush_confirm_signal(uuid, text)
  to service_role, postgres;

create or replace function ambush_dismiss_signal(
  p_signal_id uuid,
  p_reviewer_persona_id text
)
returns boolean
language plpgsql
as $$
declare
  v_slug text;
begin
  update ambush_signals
  set review_state = 'dismissed',
      reviewed_by_persona_id = p_reviewer_persona_id,
      reviewed_at = now()
  where id = p_signal_id
    and review_state = 'pending'
  returning slug into v_slug;

  if not found then
    return false;
  end if;

  insert into audit_log (agent_id, tool, args, security_flags)
  values (
    'ambush_radar', 'dismiss_signal',
    jsonb_build_object(
      'signal_id', p_signal_id,
      'slug', v_slug,
      'reviewer_persona_id', p_reviewer_persona_id
    ),
    '{}'::text[]
  );

  return true;
end;
$$;

revoke all on function ambush_dismiss_signal(uuid, text) from public;
grant execute on function ambush_dismiss_signal(uuid, text)
  to service_role, postgres;
