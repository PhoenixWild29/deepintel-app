-- 0050_ambush_rights_review.sql
-- Close the Ambush rights-assessment human gate and make the production
-- privilege correction reproducible. Supabase grants service_role ALL on new
-- public tables by default, so the role must be revoked explicitly before the
-- exact classifier and review privileges are granted.

revoke all on table ambush_rights_assessments
  from public, anon, authenticated, service_role;
grant select, insert on table ambush_rights_assessments to service_role;
grant update (review_status, reviewed_by_persona_id, reviewed_at, is_deleted)
  on table ambush_rights_assessments to service_role;

-- Review is pending-only and rejects superseded proposals. The lifecycle
-- fields change in one UPDATE; the audit row is written in the same transaction.
create or replace function admin_review_ambush_rights_assessment(
  p_assessment_id uuid,
  p_review_status text,
  p_reviewer_persona_id text
)
returns boolean
language plpgsql
as $$
declare
  v_signal_id uuid;
begin
  if p_review_status not in ('confirmed', 'rejected') then
    raise exception 'review status must be confirmed or rejected'
      using errcode = '22023';
  end if;

  update ambush_rights_assessments assessment
  set review_status = p_review_status,
      reviewed_by_persona_id = p_reviewer_persona_id,
      reviewed_at = now()
  where assessment.id = p_assessment_id
    and assessment.review_status = 'review_pending'
    and assessment.is_deleted = false
    and not exists (
      select 1
      from ambush_rights_assessments successor
      where successor.supersedes_assessment_id = assessment.id
        and successor.is_deleted = false
    )
  returning ambush_signal_id into v_signal_id;

  if not found then
    return false;
  end if;

  insert into audit_log (agent_id, tool, args, security_flags)
  values (
    'rights_admin',
    'review_ambush_rights_assessment',
    jsonb_build_object(
      'assessment_id', p_assessment_id,
      'signal_id', v_signal_id,
      'review_status', p_review_status,
      'reviewer_persona_id', p_reviewer_persona_id
    ),
    '{}'::text[]
  );

  return true;
end;
$$;

revoke all on function admin_review_ambush_rights_assessment(uuid, text, text)
  from public, anon, authenticated;
grant execute on function admin_review_ambush_rights_assessment(uuid, text, text)
  to service_role, postgres;
