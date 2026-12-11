begin;
create table public.gmail_webhook_events (
 event_id text primary key,
 external_account_id text not null,
 event_type text not null check(event_type='email.new'),
 email_id text not null,
 workspace_id uuid not null,
 connected_account_id uuid not null,
 foreign key(workspace_id,connected_account_id) references public.connected_accounts(workspace_id,id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','processed','failed')),
 attempts integer not null default 0 check(attempts>=0),
 next_attempt_at timestamptz not null default now(),
 received_at timestamptz not null default now(),
 last_attempt_at timestamptz,
 processed_at timestamptz,
 error_class text
);
create index gmail_webhook_pending on public.gmail_webhook_events(next_attempt_at,received_at) where status='pending';
alter table public.gmail_webhook_events enable row level security;
revoke all on public.gmail_webhook_events from public,anon,authenticated;
grant select,insert,update on public.gmail_webhook_events to service_role;
commit;
