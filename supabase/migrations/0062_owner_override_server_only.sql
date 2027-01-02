-- 0062_owner_override_server_only.sql
-- Make record_owner_override callable by the server only, as 0011 intended.
-- 0011 revoked EXECUTE from PUBLIC, but Supabase default privileges also grant
-- EXECUTE on new public functions to anon and authenticated by name, so those
-- two grants stayed. The only caller, /api/feedback, uses the service-role
-- client and is not affected.
--
-- Safe to run before or after merge, and safe to run more than once.
--
-- Verify (expected: anon false, authenticated false, service_role true):
--   select r as role, has_function_privilege(
--     r, 'public.record_owner_override(uuid, text, text)', 'execute')
--   from unnest(array['anon', 'authenticated', 'service_role']) as r;
--
-- Undo (restores the earlier, wider access):
--   grant execute on function public.record_owner_override(uuid, text, text)
--     to anon, authenticated;

revoke all on function public.record_owner_override(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.record_owner_override(uuid, text, text)
  to service_role;
