-- Read-only check for a single-Page deployment. Keep this interval shorter
-- than the seven-day retention of incoming event keys.
with bounds as (select now() - interval '1 hour' as since),
  incoming as (
    select i.at, i.message_id
    from cropwatch_private.messenger_inbound i, bounds
    where i.at >= since
  ), activity as (
    select 'Messenger' as channel, case when exists (
      select 1 from cropwatch_private.conversation_messages m where m.id=i.message_id
    ) then 'chat' else 'event without chat row' end as category, i.at as stamp
    from incoming i
    union all
    select 'Conversation', case
      when m.page_event is not null then 'native Page reply'
      when m.sender_role='bantay' then 'Bantay'
      when exists (select 1 from cropwatch_private.messenger_inbound i where i.message_id=m.id)
        then 'from Messenger'
      else 'from CropWatch' end, m.sent_at
    from cropwatch_private.conversation_messages m, bounds
    where m.sent_at >= since
    union all
    select 'Outbox', case
      when o.event_key like 'mirror:%' or o.event_key like 'mirror-photo:%' then 'sender copy'
      when o.event_key like 'admin:%' then 'staff reply'
      when o.event_key like 'event:%' then 'event response'
      else 'other' end || ' / ' || o.state, o.created_at
    from cropwatch_private.messenger_outbound o, bounds
    where o.created_at >= since or o.state in ('pending','sending')
  )
select channel, category, count(*) as records, max(stamp) as latest
from activity group by channel,category order by channel,category;
