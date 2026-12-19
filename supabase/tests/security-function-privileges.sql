-- Run after all E2M migrations and Storage policy SQL on disposable local Supabase/PostgreSQL only.
DO $$
DECLARE
  f text;
  secdef_count integer;
  unsafe_count integer;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.store_invite_code(uuid,text,uuid,integer)',
    'public.seed_job_titles(uuid)',
    'public.write_audit(uuid,uuid,uuid,text,jsonb)',
    'public.notify(uuid,uuid,text,text,text,text)',
    'public.log_task(uuid,text,jsonb)'
  ] LOOP
    IF has_function_privilege('authenticated', f::regprocedure, 'EXECUTE') THEN
      RAISE EXCEPTION 'SECURITY_REGRESSION: authenticated can execute %', f;
    END IF;
    IF has_function_privilege('anon', f::regprocedure, 'EXECUTE') THEN
      RAISE EXCEPTION 'SECURITY_REGRESSION: anon can execute %', f;
    END IF;
  END LOOP;

  IF has_function_privilege('anon', 'public.check_invite_code(text)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.check_invite_code(text)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'SECURITY_REGRESSION: invite validation is exposed to anon/authenticated';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.check_invite_code(text)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'SECURITY_REGRESSION: service_role cannot execute invite validation';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.rotate_invite_code(uuid)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.create_task(uuid,text,text,text,date,date,uuid,uuid[])'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.transition_assignment(uuid,uuid,text,jsonb)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'SECURITY_REGRESSION: an approved user-facing workflow RPC lost EXECUTE';
  END IF;

  SELECT count(*) INTO secdef_count FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind IN ('f', 'p');
  SELECT count(*) INTO unsafe_count FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind IN ('f', 'p')
     AND NOT EXISTS (
       SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg LIKE 'search_path=pg_catalog, public, extensions, pg_temp'
     );
  IF unsafe_count > 0 OR secdef_count = 0 THEN
    RAISE EXCEPTION 'SECURITY_REGRESSION: % SECURITY DEFINER functions lack the hardened search_path (of %)', unsafe_count, secdef_count;
  END IF;
END $$;

-- Printable catalog inventory used by the security report.
SELECT schema_name, function_name, identity_arguments, function_owner, security_definer,
       volatility, function_settings, anon_execute, authenticated_execute,
       service_role_execute, public_execute
  FROM e2m_private.security_function_inventory
 ORDER BY security_definer DESC, function_name, identity_arguments;
