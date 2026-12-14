begin;

-- Keep the existing service-only tables, grants, pending index and in-flight Gmail jobs.
alter table public.gmail_connections
    drop constraint gmail_connections_provider_check,
    add constraint gmail_connections_provider_check check (provider in ('google','linkedin'));

alter table public.gmail_webhook_events
    drop constraint gmail_job_shape,
    add column provider text not null default 'google' check (provider in ('google','linkedin')),
    add column chat_id text,
    add column message_id text,
    add constraint gmail_job_shape check (
        (email_id is not null) = (event_type='email.new')
        and (chat_id is not null) = (event_type='message.new')
        and (message_id is not null) = (event_type='message.new')
        and (connection_id is not null) = (event_type in ('verify','initial'))
        and (connected_account_id is null) = (event_type='verify')
        and (event_type in ('verify','initial','refresh','remove')
             or (provider='google' and event_type='email.new')
             or (provider='linkedin' and event_type='message.new'))
    );
commit;
