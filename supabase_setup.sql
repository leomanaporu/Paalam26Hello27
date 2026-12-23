-- Run once in Supabase SQL Editor. CHANGE the admin key below first.
create table if not exists public.notes(
 id uuid primary key default gen_random_uuid(),
 username text not null check(char_length(username) between 1 and 25),
 recipient text check(char_length(recipient)<=25),
 message text check(message is null or char_length(message) between 1 and 280),
 audio_path text,
 category text not null check(category in('paalam','hello','unsent','pasko','burn')),
 color int not null default 0 check(color between 0 and 5),
 song text check(char_length(song)<=60),
 unlock_at timestamptz, expires_at timestamptz,
 heart int not null default 0, fire int not null default 0,
 teary int not null default 0, laugh int not null default 0,
 reports int not null default 0, is_hidden boolean not null default false,
 created_at timestamptz not null default now());
alter table public.notes alter column message drop not null;
alter table public.notes add column if not exists audio_path text;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='notes_message_or_audio_check') then
  alter table public.notes add constraint notes_message_or_audio_check check(message is not null or audio_path is not null);
 end if;
end $$;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values('voice-messages', 'voice-messages', true, 5242880, array['audio/webm', 'audio/mp4'])
on conflict(id) do update set public=true, file_size_limit=5242880, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "Public can upload voice messages" on storage.objects;
create policy "Public can upload voice messages" on storage.objects
 for insert to anon with check(bucket_id='voice-messages');

create table if not exists public.reports(note_id uuid references public.notes on delete cascade, client text, primary key(note_id,client));
create schema if not exists private;
create table if not exists private.admin(key text);
insert into private.admin(key)
select 'CHANGE-ME-to-a-long-random-secret'
where not exists(select 1 from private.admin where key='CHANGE-ME-to-a-long-random-secret');

-- No direct table access: everything goes through the functions below.
alter table public.notes enable row level security;
alter table public.reports enable row level security;
revoke all on public.notes, public.reports from anon, authenticated;

create function public.get_notes(p_id uuid default null) returns setof jsonb
language sql security definer set search_path=public as $$
 select (to_jsonb(n)-'is_hidden'-'reports'-'audio_path') || jsonb_build_object('server_now',now(),
   'message', case when n.unlock_at>now() then null else n.message end,
   'audio_path', case when n.unlock_at>now() then null else n.audio_path end)
 from notes n where not is_hidden and (expires_at is null or expires_at>now())
   and (p_id is null or id=p_id)
 order by created_at desc limit 500 $$;

create function public.note_count() returns bigint language sql security definer
set search_path=public as $$ select count(*) from notes where not is_hidden $$;

create function public.post_note(p jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare new_id uuid; t text; cat text := p->>'category';
begin
 t := concat_ws(' ',p->>'username',p->>'recipient',p->>'message',p->>'song');
 if t ~* '(https?:|www\.|\.(com|ph|net|org|me|ly|gl|io|co|xyz)\M)' then raise exception 'Links are not allowed'; end if;
 if regexp_replace(t,'[\s().-]','','g') ~ '(\+?63|0)9\d{9}' then raise exception 'Phone numbers are not allowed'; end if;
 if (select count(*) from notes where created_at>now()-interval '1 minute')>=40 then raise exception 'The wall is busy. Try again in a minute.'; end if;
 if nullif(btrim(p->>'message'),'') is null and nullif(btrim(p->>'audio_path'),'') is null then raise exception 'Add a message or record a voice message'; end if;
 insert into notes(username,recipient,message,audio_path,category,color,song,unlock_at,expires_at) values(
  btrim(p->>'username'), nullif(btrim(p->>'recipient'),''),
  nullif(regexp_replace(btrim(coalesce(p->>'message','')),E'\n{3,}',E'\n\n','g'),''),
  nullif(btrim(p->>'audio_path'),''), cat,
  coalesce((p->>'color')::int,0), nullif(btrim(p->>'song'),''),
  case when (p->>'capsule')::boolean and cat<>'burn' and now()<'2027-01-01T00:00+08' then '2027-01-01T00:00+08'::timestamptz end,
  case when (p->>'burn')::boolean and cat='burn' then now()+interval '60 seconds' end)
 returning id into new_id;
 return new_id;
end $$;

create function public.increment_reaction(row_id uuid, reaction_key text) returns void
language sql security definer set search_path=public as $$
 update notes set heart=heart+(reaction_key='heart')::int, fire=fire+(reaction_key='fire')::int,
  teary=teary+(reaction_key='teary')::int, laugh=laugh+(reaction_key='laugh')::int
 where id=row_id and not is_hidden $$;

create function public.report_note(row_id uuid, client_id text) returns void
language plpgsql security definer set search_path=public as $$
begin
 insert into reports values(row_id,left(client_id,40)) on conflict do nothing;
 if found then update notes set reports=reports+1, is_hidden=(is_hidden or reports+1>=5) where id=row_id; end if;
end $$;

create function public.admin_hide(row_id uuid, secret text) returns boolean
language plpgsql security definer set search_path=public as $$
begin
 if not exists(select 1 from private.admin where key=secret) then return false; end if;
 update notes set is_hidden=true where id=row_id; return true;
end $$;

grant execute on function public.get_notes, public.note_count, public.post_note,
 public.increment_reaction, public.report_note, public.admin_hide to anon;
