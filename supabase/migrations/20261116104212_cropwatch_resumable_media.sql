begin;

create table if not exists cropwatch_private.resumable_media (
  owner_id uuid not null references public.profiles(id),
  file_id uuid not null,
  scope_key uuid not null,
  original_name text not null check(char_length(original_name) between 1 and 120),
  content_type text not null check(content_type in ('image/jpeg','image/png','image/webp','video/mp4','video/webm')),
  size_bytes integer not null check(size_bytes between 1 and 20971520),
  next_part integer not null default 0 check(next_part between 0 and 20),
  checksums jsonb not null default '[]' check(jsonb_typeof(checksums)='array' and jsonb_array_length(checksums)<=20),
  media_id uuid,
  updated_at timestamptz not null default now(),
  expiring boolean not null default false,
  primary key(owner_id,file_id)
);
create index if not exists cw_resumable_expiry on cropwatch_private.resumable_media(updated_at);
alter table cropwatch_private.resumable_media enable row level security;
revoke all on cropwatch_private.resumable_media from public,anon,authenticated;
grant select,insert,update,delete on cropwatch_private.resumable_media to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('cropwatch-upload-quarantine','cropwatch-upload-quarantine',false,1048576,array['application/octet-stream'])
on conflict(id) do nothing;
drop policy if exists cw_deny_quarantine_client_access on storage.objects;
create policy cw_deny_quarantine_client_access on storage.objects as restrictive for all to anon,authenticated
  using(bucket_id<>'cropwatch-upload-quarantine') with check(bucket_id<>'cropwatch-upload-quarantine');

create or replace function public.cw_resumable_media(p_actor uuid,p_id uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare item cropwatch_private.resumable_media; draft cropwatch_private.mobile_report_drafts;
  scope uuid; mime text; bytes integer; part integer; digest text; media uuid; count_parts integer;
begin
  if not exists(select 1 from public.profiles p where p.id=p_actor and p.active and p.role='farmer') then
    raise exception using errcode='42501',message='Only active Farmers can resume a draft upload.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,419));
  select * into item from cropwatch_private.resumable_media where owner_id=p_actor and file_id=p_id for update;
  if item.expiring then raise exception using errcode='CW409',message='Upload cleanup is in progress. Retry shortly.'; end if;
  if p_action='open' then
    scope:=(p_data->>'scope')::uuid; mime:=p_data->>'type'; bytes:=(p_data->>'size')::integer;
  elsif not found then raise exception using errcode='P0002',message='This draft upload is unavailable.';
  else scope:=item.scope_key; mime:=item.content_type; bytes:=item.size_bytes;
  end if;
  select * into draft from cropwatch_private.mobile_report_drafts where farmer_id=p_actor and submission_key=scope;
  if not found or not exists(select 1 from jsonb_array_elements(draft.snapshot->'files') as f
    where f->>'id'=p_id::text and f->>'type'=mime and f->>'size'=bytes::text) then
    raise exception using errcode='CW409',message='The draft changed. Check the current version before resuming.';
  end if;
  if p_action='open' and item.file_id is null then
    if (select count(*) from cropwatch_private.resumable_media where owner_id=p_actor and media_id is null)>=12
      or (select coalesce(sum(size_bytes),0) from cropwatch_private.resumable_media
        where owner_id=p_actor and media_id is null)+bytes>104857600 then
      raise exception using errcode='CW429',message='Finish pending uploads before starting new ones.';
    end if;
    insert into cropwatch_private.resumable_media(owner_id,file_id,scope_key,original_name,content_type,size_bytes)
      values(p_actor,p_id,scope,p_data->>'name',mime,bytes) returning * into item;
  elsif p_action='open' and (item.scope_key,item.content_type,item.size_bytes,item.original_name)
    is distinct from (scope,mime,bytes,p_data->>'name') then
    raise exception using errcode='CW409',message='Choose the original file or replace the attachment.';
  end if;
  count_parts:=(item.size_bytes+1048575)/1048576;
  if p_action in ('reserve','commit') then
    part:=(p_data->>'part')::integer; digest:=p_data->>'digest';
    if item.media_id is not null or part is null or part<0 or part>=count_parts or part>item.next_part
      or digest is null or digest !~ '^[a-f0-9]{64}$'
      or (p_data->>'size')::integer is distinct from least(1048576,item.size_bytes-part*1048576)
      or (item.checksums->>part is not null and item.checksums->>part<>digest) then
      raise exception using errcode='CW409',message='This upload part does not match the pending attachment.';
    end if;
    if p_action='reserve' and part=item.next_part and item.checksums->>part is null then
      update cropwatch_private.resumable_media set checksums=checksums||to_jsonb(digest)
        where owner_id=p_actor and file_id=p_id returning * into item;
    elsif p_action='commit' and part=item.next_part then
      if item.checksums->>part is distinct from digest then
        raise exception using errcode='CW409',message='Reserve the upload part first.';
      end if;
      update cropwatch_private.resumable_media set next_part=next_part+1 where owner_id=p_actor and file_id=p_id returning * into item;
    end if;
  elsif p_action in ('prepare','finished') then
    if item.next_part<>count_parts then raise exception using errcode='CW409',message='Upload the remaining parts first.'; end if;
    if p_action='finished' then
      media:=(p_data->>'media_id')::uuid;
      if not exists(select 1 from cropwatch_private.staged_media m where m.id=media and m.owner_id=p_actor and m.scope_key=scope)
        or item.media_id is not null and item.media_id<>media then
        raise exception using errcode='CW409',message='The validated attachment could not be confirmed.';
      end if;
      update cropwatch_private.resumable_media set media_id=media where owner_id=p_actor and file_id=p_id returning * into item;
    end if;
  elsif p_action<>'open' then
    raise exception using errcode='22023',message='Choose an upload operation.';
  end if;
  update cropwatch_private.resumable_media set updated_at=now() where owner_id=p_actor and file_id=p_id;
  return to_jsonb(item);
end;
$$;

create or replace function public.cw_resume_cleanup(p_limit integer)
returns jsonb language sql security invoker set search_path='' as $$
  with due as (
    select owner_id,file_id from cropwatch_private.resumable_media where updated_at<now()-interval '48 hours'
    order by updated_at limit least(greatest(coalesce(p_limit,1),1),25) for update skip locked
  ), expired as (
    update cropwatch_private.resumable_media m set expiring=true
    from due where (m.owner_id,m.file_id)=(due.owner_id,due.file_id)
    returning m.owner_id,m.file_id,jsonb_array_length(m.checksums) as parts
  ) select coalesce(jsonb_agg(to_jsonb(expired)),'[]'::jsonb) from expired;
$$;
create or replace function public.cw_resume_cleaned(p_owner uuid,p_file uuid)
returns void language sql security invoker set search_path='' as $$
  delete from cropwatch_private.resumable_media where owner_id=p_owner and file_id=p_file and expiring;
$$;

revoke all on function public.cw_resumable_media(uuid,uuid,text,jsonb),public.cw_resume_cleanup(integer),public.cw_resume_cleaned(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.cw_resumable_media(uuid,uuid,text,jsonb),public.cw_resume_cleanup(integer),public.cw_resume_cleaned(uuid,uuid)
  to service_role;

notify pgrst,'reload schema';
commit;
