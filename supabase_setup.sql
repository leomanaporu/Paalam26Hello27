-- Run in Supabase SQL Editor. Replace the admin key value with a long random secret before running.
-- Existing public.notes/public.reports tables are upgraded in place.
create extension if not exists pgcrypto;
create schema if not exists private;

create table if not exists public.notes(
 id uuid primary key default gen_random_uuid(),
 username text not null,
 recipient text,
 recipient_name text,
 message text,
 audio_path text,
 category text not null default 'paalam',
 color int not null default 0,
 song text,
 unlock_at timestamptz,
 expires_at timestamptz,
 heart int not null default 0,
 fire int not null default 0,
 teary int not null default 0,
 laugh int not null default 0,
 reports int not null default 0,
 is_hidden boolean not null default false,
 created_at timestamptz not null default now()
);

alter table public.notes add column if not exists recipient_name text;
update public.notes set recipient_name=recipient where recipient_name is null;
alter table public.notes alter column message drop not null;
alter table public.notes add column if not exists audio_path text;
alter table public.notes add column if not exists is_hidden boolean not null default false;
alter table public.notes add column if not exists reports int not null default 0;
alter table public.notes drop constraint if exists notes_message_check;
alter table public.notes drop constraint if exists notes_message_or_audio_check;

-- Keep legacy rows intact while enforcing valid new and edited values.
do $$ begin
 if not exists(select 1 from pg_constraint where conname='notes_content_check') then
  alter table public.notes add constraint notes_content_check
   check ((message is not null and char_length(trim(message)) between 1 and 500) or audio_path is not null) not valid;
 end if;
 if not exists(select 1 from pg_constraint where conname='notes_category_check') then
  alter table public.notes add constraint notes_category_check
   check (category in('paalam','hello','unsent','pasko','burn')) not valid;
 end if;
 if not exists(select 1 from pg_constraint where conname='notes_username_check') then
  alter table public.notes add constraint notes_username_check
   check (char_length(trim(username)) between 1 and 25) not valid;
 end if;
end $$;

create index if not exists notes_created_at_desc_idx on public.notes(created_at desc, id desc);
create index if not exists notes_recipient_name_idx on public.notes(recipient_name);
create index if not exists notes_recipient_name_lower_idx on public.notes(lower(recipient_name));
create index if not exists notes_active_created_at_idx on public.notes(created_at desc, id desc) where not is_hidden;

create table if not exists public.reports(
 note_id uuid references public.notes on delete cascade,
 client text,
 primary key(note_id,client)
);
create table if not exists private.admin(key text);
create schema if not exists private;
create table if not exists private.post_limits(
 client_id text primary key,
 last_post_at timestamptz not null
);
insert into private.admin(key)
select 'CHANGE-ME-to-a-long-random-secret'
where not exists(select 1 from private.admin);

alter table public.notes enable row level security;
alter table public.reports enable row level security;
alter table private.admin enable row level security;
alter table private.post_limits enable row level security;
revoke all on public.notes, public.reports, private.admin, private.post_limits from anon, authenticated;

-- No direct table reads or writes are granted. All public access uses the RPCs below.
drop policy if exists notes_public_read on public.notes;
drop policy if exists notes_public_update on public.notes;
drop policy if exists notes_public_delete on public.notes;
drop policy if exists reports_public_read on public.reports;
drop policy if exists reports_public_write on public.reports;
create policy notes_public_read on public.notes for select to anon using(false);
create policy notes_public_update on public.notes for update to anon using(false) with check(false);
create policy notes_public_delete on public.notes for delete to anon using(false);
create policy reports_public_read on public.reports for select to anon using(false);
create policy reports_public_write on public.reports for all to anon using(false) with check(false);

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values('voice-messages', 'voice-messages', true, 5242880, array['audio/webm', 'audio/mp4'])
on conflict(id) do update set public=true, file_size_limit=5242880, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "Public can upload voice messages" on storage.objects;
create policy "Public can upload voice messages" on storage.objects
 for insert to anon with check(bucket_id='voice-messages' and (storage.foldername(name))[1]='voice');

drop function if exists public.get_notes(uuid);
drop function if exists public.get_notes(uuid,timestamptz,int);
drop function if exists public.get_notes(uuid,timestamptz,uuid,int,text,text);
drop function if exists public.get_notes(uuid,timestamptz,uuid,int,text,text,text);
create function public.get_notes(p_id uuid default null, p_before timestamptz default null, p_before_id uuid default null, p_limit int default 30, p_search text default null, p_recipient text default null, p_category text default null)
returns setof jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select (to_jsonb(n)-'is_hidden'-'reports'-'audio_path'-'message') || jsonb_build_object(
   'server_now',now(),
   'message',case when n.unlock_at is not null and n.unlock_at>now() then null else n.message end,
   'audio_path',case when n.unlock_at is not null and n.unlock_at>now() then null else n.audio_path end,
   'recipient',coalesce(n.recipient_name,n.recipient),
   'has_more',false)
 from public.notes n
 where not n.is_hidden and (n.expires_at is null or n.expires_at>now())
   and (p_id is null or n.id=p_id)
  and (p_before is null or (n.created_at,n.id)<(p_before,p_before_id))
  and (p_search is null or position(lower(p_search) in lower(concat_ws(' ',n.username,n.recipient_name,n.recipient,case when n.unlock_at is not null and n.unlock_at>now() then null else n.message end)))>0)
  and (p_recipient is null or position(lower(p_recipient) in lower(coalesce(n.recipient_name,n.recipient,'')))>0)
  and (p_category is null or n.category=p_category)
 order by n.created_at desc,n.id desc
 limit least(greatest(coalesce(p_limit,30),1),51) $$;

create or replace function public.note_count() returns bigint language sql stable security definer set search_path=public,pg_temp as $$
 select count(*) from public.notes where not is_hidden and (expires_at is null or expires_at>now()) $$;

create or replace function public.post_note(p jsonb) returns uuid language plpgsql security definer set search_path=public,private,pg_temp as $$
declare new_id uuid; cat text:=coalesce(p->>'category','paalam'); user_name text:=left(btrim(coalesce(p->>'username','')),25); recipient_value text:=left(btrim(coalesce(p->>'recipient','')),25); body text:=nullif(btrim(coalesce(p->>'message','')),''); audio_value text:=nullif(btrim(coalesce(p->>'audio_path','')),''); t text; client_value text:=left(coalesce(p->>'client_id',''),80); last_at timestamptz;
begin
 if user_name='' then raise exception 'Add a name or alias'; end if;
 if body is null and audio_value is null then raise exception 'Add a message or voice recording'; end if;
 if body is not null and char_length(body)>500 then raise exception 'Messages must be 500 characters or fewer'; end if;
 if cat not in('paalam','hello','unsent','pasko','burn') then raise exception 'Invalid category'; end if;
 if coalesce((p->>'color')::int,0) not between 0 and 5 then raise exception 'Invalid card color'; end if;
 if audio_value is not null and audio_value !~ '^voice/[a-f0-9-]+\.(webm|m4a)$' then raise exception 'Invalid voice recording'; end if;
 if audio_value is not null and not exists(select 1 from storage.objects where bucket_id='voice-messages' and name=audio_value) then raise exception 'Voice recording was not uploaded'; end if;
 t:=concat_ws(' ',user_name,recipient_value,body,p->>'song');
 if t ~* '(https?:|www\.|\.(com|ph|net|org|me|ly|gl|io|co|xyz)\M)' then raise exception 'Links are not allowed'; end if;
 if regexp_replace(t,'[\s().-]','','g') ~ '(\+?63|0)9\d{9}' then raise exception 'Phone numbers are not allowed'; end if;
 perform pg_advisory_xact_lock(hashtextextended('public-note-post-global',0));
 if (select count(*) from public.notes where created_at>clock_timestamp()-interval '1 minute')>=40 then raise exception 'The wall is busy. Try again in a minute.'; end if;
 if client_value<>'' then
  perform pg_advisory_xact_lock(hashtextextended(client_value,0));
  select last_post_at into last_at from private.post_limits where client_id=client_value for update;
  if last_at is not null and last_at>clock_timestamp()-interval '30 seconds' then raise exception 'Please wait 30 seconds before posting again'; end if;
  insert into private.post_limits(client_id,last_post_at) values(client_value,clock_timestamp()) on conflict(client_id) do update set last_post_at=excluded.last_post_at;
 end if;
 insert into public.notes(username,recipient,recipient_name,message,audio_path,category,color,song,unlock_at,expires_at,created_at)
 values(user_name,nullif(recipient_value,''),nullif(recipient_value,''),
   case when body is null then null else regexp_replace(body,E'\n{3,}',E'\n\n','g') end,
   audio_value,cat,coalesce((p->>'color')::int,0),left(nullif(btrim(p->>'song'),''),60),
   case when coalesce((p->>'capsule')::boolean,false) and cat<>'burn' and now()<'2027-01-01T00:00+08' then '2027-01-01T00:00+08'::timestamptz end,
  case when coalesce((p->>'burn')::boolean,false) and cat='burn' then now()+interval '60 seconds' end,
  clock_timestamp())
 returning id into new_id;
 begin
  perform realtime.send(jsonb_build_object('client',client_value), 'changed', 'wall', false);
 exception when others then
  null;
 end;
 return new_id;
end $$;

create or replace function public.increment_reaction(row_id uuid, reaction_key text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if reaction_key not in('heart','fire','teary','laugh') then raise exception 'Invalid reaction'; end if;
 update public.notes set heart=heart+(reaction_key='heart')::int,fire=fire+(reaction_key='fire')::int,
  teary=teary+(reaction_key='teary')::int,laugh=laugh+(reaction_key='laugh')::int
 where id=row_id and not is_hidden;
end $$;

create or replace function public.report_note(row_id uuid, client_id text) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.reports(note_id,client) values(row_id,left(client_id,80)) on conflict do nothing;
 if found then update public.notes set reports=reports+1,is_hidden=(is_hidden or reports+1>=5) where id=row_id; end if;
end $$;

create or replace function public.admin_hide(row_id uuid, secret text) returns boolean language plpgsql security definer set search_path=public,private,pg_temp as $$
begin
 if not exists(select 1 from private.admin where key=secret) then return false; end if;
 update public.notes set is_hidden=true where id=row_id; return true;
end $$;

create or replace function public.admin_list(p_secret text) returns jsonb language plpgsql stable security definer set search_path=public,private,pg_temp as $$
declare note_rows jsonb;
begin
 if not exists(select 1 from private.admin where key=p_secret) then
  return jsonb_build_object('authorized',false,'notes','[]'::jsonb);
 end if;
 select coalesce(jsonb_agg(to_jsonb(n) order by n.reports desc,n.created_at desc),'[]'::jsonb) into note_rows
 from (
  select id,username,recipient_name,recipient,message,audio_path,category,reports,is_hidden,created_at
  from public.notes
  where expires_at is null or expires_at>now()
  order by reports desc,created_at desc
  limit 300
 ) n;
 return jsonb_build_object('authorized',true,'notes',note_rows);
end $$;

revoke all on function public.get_notes(uuid,timestamptz,uuid,int,text,text,text),public.note_count(),public.post_note(jsonb),public.increment_reaction(uuid,text),public.report_note(uuid,text),public.admin_hide(uuid,text),public.admin_list(text) from public,anon,authenticated;
grant execute on function public.get_notes(uuid,timestamptz,uuid,int,text,text,text),public.note_count(),public.post_note(jsonb),public.increment_reaction(uuid,text),public.report_note(uuid,text) to anon;
grant execute on function public.admin_hide(uuid,text),public.admin_list(text) to anon;
