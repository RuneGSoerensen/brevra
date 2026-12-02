-- Hosted Supabase installs this helper independently of Brevra's schema.
-- Local databases without the helper have no corresponding grant to revoke.
do $migration$
begin
    if to_regprocedure('public.rls_auto_enable()') is not null then
        revoke execute on function public.rls_auto_enable()
            from public, anon, authenticated;
    end if;
end;
$migration$;
