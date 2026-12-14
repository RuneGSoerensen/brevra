begin;

-- A partial index cannot consult messages. Retire a draft when dispatch claims it.
alter table public.ai_drafts
  add column context_hash text,
  add column is_current boolean not null default true;

-- Preserve legacy approvals and history. Treat missing fingerprints as stale.
with ranked as (
  select d.id, row_number() over (
    partition by d.workspace_id, d.conversation_id
    order by (d.status='available') desc, d.updated_at desc, d.id desc
  ) as priority
  from public.ai_drafts d
  where d.status <> 'ignored'
    and not exists (select 1 from public.messages m where m.ai_draft_id=d.id)
)
update public.ai_drafts set is_current=false
where id not in (select id from ranked where priority=1);

alter table public.ai_drafts add constraint current_draft_status
  check (not is_current or status in ('available','approved'));
drop index public.ai_drafts_one_available_idx;
create unique index ai_drafts_one_current_idx on public.ai_drafts(workspace_id,conversation_id)
  where is_current;

create function public.retire_associated_draft() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  update public.ai_drafts set is_current=false
    where workspace_id=new.workspace_id and conversation_id=new.conversation_id
      and id=new.ai_draft_id and is_current;
  return new;
end;
$$;
revoke all on function public.retire_associated_draft() from public, anon, authenticated;
grant execute on function public.retire_associated_draft() to service_role;
create trigger retire_associated_draft after insert or update of ai_draft_id on public.messages
  for each row when (new.ai_draft_id is not null)
  execute function public.retire_associated_draft();

commit;
