begin;

-- Keep provider access separate from the outcome of an individual history import.
alter table public.connected_accounts
    drop constraint connected_accounts_status_check,
    add constraint connected_accounts_status_check check
        (status in ('active','reauth_required','disconnected','paused','unavailable'));

create table public.gmail_connections (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces(id),
    user_id uuid not null references auth.users(id),
    provider text not null default 'google' check (provider='google'),
    kind text not null check (kind in ('new','reconnect')),
    account_id uuid,
    state_hash bytea unique not null check (octet_length(state_hash)=32),
    created_at timestamptz not null default now(),
    expires_at timestamptz not null default now() + interval '10 minutes',
    status text not null default 'pending' check (status in ('pending','verifying','connected','failed')),
    unique (workspace_id,id),
    foreign key (workspace_id,account_id) references public.connected_accounts(workspace_id,id),
    check (expires_at > created_at),
    check ((account_id is not null) = (kind='reconnect' or status='connected'))
);
create index gmail_connections_rate on public.gmail_connections(user_id,created_at);
alter table public.gmail_connections enable row level security;
revoke all on public.gmail_connections from public,anon,authenticated;
grant select,insert,update on public.gmail_connections to service_role;

-- Only verification may precede the creation of a connected account.
alter table public.gmail_webhook_events
    drop constraint gmail_webhook_events_event_type_check,
    alter column email_id drop not null,
    alter column connected_account_id drop not null,
    add column connection_id uuid,
    add foreign key (workspace_id,connection_id) references public.gmail_connections(workspace_id,id),
    add constraint gmail_job_shape check (
        (email_id is not null) = (event_type='email.new')
        and (connection_id is not null) = (event_type in ('verify','initial'))
        and (connected_account_id is null) = (event_type='verify')
        and event_type in ('email.new','verify','initial','refresh','remove')
    );
create unique index gmail_connection_job on public.gmail_webhook_events(connection_id,event_type)
    where connection_id is not null;
create index gmail_latest_import on public.gmail_webhook_events(connected_account_id,received_at desc)
    where event_type='initial';
commit;
