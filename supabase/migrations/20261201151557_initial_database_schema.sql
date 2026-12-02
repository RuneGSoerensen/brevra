-- Brevra bachelor MVP: approved six-table schema.
-- Requires Supabase Auth (auth.users) and its anon/authenticated/service_role roles.
begin;

-- One owner per workspace; a user may own several workspaces.
create table public.workspaces (
    id uuid primary key default gen_random_uuid(),
    owner_user_id uuid not null references auth.users (id) on delete restrict,
    name text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index workspaces_owner_user_id_idx on public.workspaces (owner_user_id);

create table public.connected_accounts (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id) on delete restrict,
    channel text not null,
    provider text not null,
    external_account_id text not null,
    display_name text not null,
    status text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint connected_accounts_channel_check check (channel in ('email', 'linkedin')),
    constraint connected_accounts_status_check
        check (status in ('active', 'reauth_required', 'disconnected')),
    constraint connected_accounts_external_key unique (provider, external_account_id),
    constraint connected_accounts_workspace_id_key unique (workspace_id, id)
);

create index connected_accounts_workspace_id_idx on public.connected_accounts (workspace_id);

-- Contacts are account-scoped identities; cross-platform merging is outside the MVP.
create table public.contacts (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id) on delete restrict,
    connected_account_id uuid not null,
    external_contact_id text not null,
    display_name text,
    email_address text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint contacts_account_fk foreign key (workspace_id, connected_account_id)
        references public.connected_accounts (workspace_id, id) on delete restrict,
    constraint contacts_external_key unique (connected_account_id, external_contact_id),
    constraint contacts_workspace_account_id_key unique (workspace_id, connected_account_id, id)
);

create index contacts_workspace_id_idx on public.contacts (workspace_id);

create table public.conversations (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id) on delete restrict,
    connected_account_id uuid not null,
    contact_id uuid not null,
    external_conversation_id text not null,
    subject text,
    status text not null default 'open',
    is_unread boolean not null default true,
    is_priority boolean not null default false,
    needs_reply boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint conversations_status_check check (status in ('open', 'resolved')),
    constraint conversations_account_fk foreign key (workspace_id, connected_account_id)
        references public.connected_accounts (workspace_id, id) on delete restrict,
    constraint conversations_contact_fk foreign key (workspace_id, connected_account_id, contact_id)
        references public.contacts (workspace_id, connected_account_id, id) on delete restrict,
    constraint conversations_external_key unique (connected_account_id, external_conversation_id),
    constraint conversations_workspace_account_id_key unique (workspace_id, connected_account_id, id),
    constraint conversations_workspace_id_key unique (workspace_id, id)
);

create index conversations_workspace_id_idx on public.conversations (workspace_id);
create index conversations_workspace_contact_idx on public.conversations (workspace_id, contact_id);

-- Create messages before drafts: each draft must reference an existing context message.
-- Add the optional reverse message -> draft FK after ai_drafts exists.
create table public.messages (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id) on delete restrict,
    conversation_id uuid not null,
    connected_account_id uuid not null,
    external_message_id text,
    direction text not null,
    body text not null,
    status text not null,
    sent_at timestamptz,
    ai_draft_id uuid,
    send_request_id uuid,
    approved_at timestamptz,
    recipient_address text,
    send_started_at timestamptz,
    error_code text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint messages_direction_check check (direction in ('incoming', 'outgoing')),
    constraint messages_status_check check (status in ('received', 'pending', 'sent', 'failed')),
    constraint messages_direction_status_check check (
        (direction = 'incoming' and status = 'received')
        or (direction = 'outgoing' and status in ('pending', 'sent', 'failed'))
    ),
    constraint messages_incoming_external_id_check
        check (direction <> 'incoming' or external_message_id is not null),
    -- Never fabricate a sent timestamp for an unconfirmed/definitively failed send.
    constraint messages_sent_at_check check (
        (status in ('received', 'sent') and sent_at is not null)
        or (status in ('pending', 'failed') and sent_at is null)
    ),
    constraint messages_local_authorization_check check (
        send_request_id is null
        or (direction = 'outgoing' and approved_at is not null and recipient_address is not null)
    ),
    constraint messages_pending_failed_authorization_check
        check (status not in ('pending', 'failed') or send_request_id is not null),
    constraint messages_ai_authorization_check
        check (ai_draft_id is null or (direction = 'outgoing' and send_request_id is not null)),
    constraint messages_dispatch_authorization_check
        check (send_started_at is null or send_request_id is not null),
    constraint messages_conversation_fk foreign key (workspace_id, connected_account_id, conversation_id)
        references public.conversations (workspace_id, connected_account_id, id) on delete restrict,
    -- Standard UNIQUE allows multiple NULLs for messages awaiting external IDs,
    -- imported messages without local request IDs, and messages without AI sources.
    constraint messages_external_key unique (connected_account_id, external_message_id),
    constraint messages_send_request_key unique (workspace_id, send_request_id),
    constraint messages_ai_draft_key unique (ai_draft_id),
    constraint messages_workspace_conversation_id_key unique (workspace_id, conversation_id, id)
);

-- History must use original platform chronology, not webhook/backfill insertion order.
-- created_at is an ordering fallback only; it is not evidence that a message was sent.
create index messages_history_idx
    on public.messages (workspace_id, conversation_id, (coalesce(sent_at, created_at)), id);

create table public.ai_drafts (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id) on delete restrict,
    conversation_id uuid not null,
    based_on_message_id uuid not null,
    text text not null,
    status text not null default 'available',
    tone text not null,
    length text not null,
    version integer not null default 1,
    edited_at timestamptz,
    approved_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint ai_drafts_status_check check (status in ('available', 'approved', 'ignored')),
    constraint ai_drafts_tone_check check (tone in ('casual', 'professional', 'friendly')),
    constraint ai_drafts_length_check check (length in ('short', 'normal', 'detailed')),
    constraint ai_drafts_version_check check (version > 0),
    constraint ai_drafts_approval_check check ((status = 'approved') = (approved_at is not null)),
    constraint ai_drafts_conversation_fk foreign key (workspace_id, conversation_id)
        references public.conversations (workspace_id, id) on delete restrict,
    constraint ai_drafts_source_message_fk foreign key (workspace_id, conversation_id, based_on_message_id)
        references public.messages (workspace_id, conversation_id, id) on delete restrict,
    constraint ai_drafts_workspace_conversation_id_key unique (workspace_id, conversation_id, id)
);

create index ai_drafts_history_idx on public.ai_drafts (workspace_id, conversation_id, created_at);
create unique index ai_drafts_one_available_idx
    on public.ai_drafts (workspace_id, conversation_id) where status = 'available';

alter table public.messages add constraint messages_ai_draft_fk
    foreign key (workspace_id, conversation_id, ai_draft_id)
    references public.ai_drafts (workspace_id, conversation_id, id) on delete restrict;

-- Shared timestamp maintenance only; workflow transitions/version checks belong
-- in Express transactions. SECURITY INVOKER does not elevate caller privileges.
create function public.brevra_set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
    new.updated_at := pg_catalog.clock_timestamp();
    return new;
end;
$$;

create trigger workspaces_set_updated_at before update on public.workspaces
    for each row execute function public.brevra_set_updated_at();
create trigger connected_accounts_set_updated_at before update on public.connected_accounts
    for each row execute function public.brevra_set_updated_at();
create trigger contacts_set_updated_at before update on public.contacts
    for each row execute function public.brevra_set_updated_at();
create trigger conversations_set_updated_at before update on public.conversations
    for each row execute function public.brevra_set_updated_at();
create trigger messages_set_updated_at before update on public.messages
    for each row execute function public.brevra_set_updated_at();
create trigger ai_drafts_set_updated_at before update on public.ai_drafts
    for each row execute function public.brevra_set_updated_at();

-- Backend-only access. No permissive client policies are created (RLS default deny).
alter table public.workspaces enable row level security;
alter table public.connected_accounts enable row level security;
alter table public.contacts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.ai_drafts enable row level security;

-- Revoke PUBLIC as well to avoid inherited access through a grant to everyone.
revoke all privileges on table
    public.workspaces, public.connected_accounts, public.contacts,
    public.conversations, public.messages, public.ai_drafts
    from public, anon, authenticated;

grant select, insert, update, delete on table
    public.workspaces, public.connected_accounts, public.contacts,
    public.conversations, public.messages, public.ai_drafts
    to service_role;

revoke all privileges on function public.brevra_set_updated_at() from public, anon, authenticated;
grant execute on function public.brevra_set_updated_at() to service_role;

-- IMPORTANT: service_role bypasses RLS. Express must verify workspace ownership
-- and scope every operation, including dispatch/retry, to the authorized workspace.
-- Immutable approved content, draft version increments, atomic dispatch claims,
-- and reconciliation of uncertain provider outcomes remain backend responsibilities.
commit;
