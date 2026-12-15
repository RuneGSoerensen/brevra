begin;

alter table public.connected_accounts add column gmail_send boolean not null default false;
alter table public.gmail_connections add column request_send boolean not null default false;

alter table public.messages
  add column send_context text,
  add column send_attempt integer not null default 0 check (send_attempt >= 0),
  drop constraint messages_sent_at_check,
  add constraint messages_sent_at_check check (
    (status in ('received','sent') and sent_at is not null)
    or (status='sent' and send_request_id is not null and external_message_id is not null)
    or (status in ('pending','failed') and sent_at is null)
  );

commit;
