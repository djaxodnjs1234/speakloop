-- =========================================================
-- 리포트는 사용자 본인의 Claude API 키로 (운영자 비용 0)
--   · api_keys : 사람마다 키 하나. 키 자체는 Supabase Vault(vault.secrets)에 암호화해 두고, 여기에는 끝 4자리와 동의 시각만.
--                화면은 이 표를 못 읽고 my_status 의 'key'(끝 4자리)만 본다. 키를 지우면(탈퇴 포함) Vault 의 것도 지운다.
--   · 키를 넣을 때 '국외 이전(Anthropic)' 동의를 받는다 — 리포트를 쓸 때만 보내니까 (처음 동의 화면에서는 뺌)
--   · jobs.report : 올릴 때 키가 있었나 → 있으면 리포트까지, 없으면 받아 적기 · 발음 분석 · 연습까지
--   · jobs.kind 'report' : 이미 있는 수업에 리포트만 쓰기 (request_report) — 올리기 횟수에 세지 않음
--   · job_api_key : 워커가 처리 중인 작업의 키를 꺼냄 (service_role 만)
-- =========================================================

-- ---------------------------------------------------------------- 키
create table public.api_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  secret_id uuid not null,                         -- vault.secrets.id
  hint text not null,                              -- 'sk-ant-…abcd' (화면 표시용)
  agreed_abroad_at timestamptz not null,           -- 국외 이전(Anthropic) 동의
  updated_at timestamptz not null default now()
);
alter table public.api_keys enable row level security;
revoke all on public.api_keys from anon, authenticated;   -- 화면은 직접 못 읽음 (my_status 로 끝 4자리만)

-- 키 줄이 지워지면(직접 지움 · 탈퇴로 함께 지워짐) Vault 의 키도 지운다
create function public.api_keys_forget() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
create trigger api_keys_forget after delete on public.api_keys
  for each row execute function public.api_keys_forget();

-- 키 넣기 · 바꾸기. 반환: 화면에 보일 끝 4자리
create function public.save_api_key(p_key text, p_agree boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  k text := btrim(coalesce(p_key, ''));
  nm text;
  sid uuid;
  h text;
begin
  if uid is null then raise exception 'login_required'; end if;
  if not exists (select 1 from public.profiles where id = uid and agreed_at is not null) then raise exception 'need_agree'; end if;
  if not coalesce(p_agree, false) then raise exception 'need_abroad'; end if;
  if k !~ '^sk-ant-[A-Za-z0-9_-]{20,250}$' then raise exception 'bad_key'; end if;
  nm := 'speakloop_key_' || uid::text;
  h := 'sk-ant-…' || right(k, 4);
  select secret_id into sid from public.api_keys where user_id = uid;
  if sid is null then
    delete from vault.secrets where name = nm;   -- 혹시 남은 것
    sid := vault.create_secret(k, nm, 'SpeakLoop 사용자 Claude API 키');
    insert into public.api_keys (user_id, secret_id, hint, agreed_abroad_at) values (uid, sid, h, now());
  else
    perform vault.update_secret(sid, k);
    update public.api_keys set hint = h, agreed_abroad_at = now(), updated_at = now() where user_id = uid;
  end if;
  return h;
end $$;

create function public.delete_api_key() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_required'; end if;
  delete from public.api_keys where user_id = auth.uid();
end $$;

-- 워커: 처리 중인 작업의 주인 키 (없으면 null)
create function public.job_api_key(p_job uuid) returns text
language sql stable security definer set search_path = '' as $$
  select d.decrypted_secret from public.jobs j
  join public.api_keys k on k.user_id = j.user_id
  join vault.decrypted_secrets d on d.id = k.secret_id
  where j.id = p_job and j.status = 'running';
$$;

-- ---------------------------------------------------------------- 작업
alter table public.jobs add column report boolean not null default false;
alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check check (kind in ('audio', 'text', 'report'));

-- 상태: 올리기 횟수 · 전체 상한은 올린 파일만 센다 (리포트만 쓰기는 빼고). 'key' = 내 키 끝 4자리
create or replace function public.my_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cfg public.service_config;
  used int;
  total int;
  waiting int;
  hint text;
begin
  select * into cfg from public.service_config where id = 1;
  select count(*) into used from public.jobs
    where user_id = uid and kind <> 'report' and created_at >= date_trunc('month', now())
      and (status in ('queued', 'running', 'need_speaker', 'done') or (status = 'uploading' and created_at > now() - interval '2 hours'));
  select count(*) into total from public.jobs
    where kind <> 'report' and created_at >= date_trunc('month', now()) and status in ('queued', 'running', 'need_speaker', 'done');
  select count(*) into waiting from public.jobs where status in ('queued', 'running');
  select k.hint into hint from public.api_keys k where k.user_id = uid;
  return jsonb_build_object(
    'open', cfg.open, 'limit', cfg.monthly_per_user, 'used', used, 'max_mb', cfg.max_file_mb,
    'full', total >= cfg.monthly_total, 'terms', cfg.terms_version, 'waiting', waiting,
    'worker', cfg.worker_seen is not null and cfg.worker_seen > now() - interval '3 minutes',
    'key', hint);
end $$;

-- 올리기 준비: 키가 있으면 리포트까지 (jobs.report)
create or replace function public.request_upload(p_date date, p_kind text, p_name text, p_size bigint, p_model text default 'sonnet') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cfg public.service_config;
  st jsonb;
  ext text := lower(substring(p_name from '\.([A-Za-z0-9]{1,5})$'));
  lid text;
  jid uuid := gen_random_uuid();
  path text;
begin
  if uid is null then raise exception 'login_required'; end if;
  if not exists (select 1 from public.profiles where id = uid and agreed_at is not null) then raise exception 'need_agree'; end if;
  select * into cfg from public.service_config where id = 1;
  if not cfg.open then raise exception 'closed'; end if;
  st := public.my_status();
  if (st ->> 'full')::boolean then raise exception 'service_full'; end if;
  if (st ->> 'used')::int >= cfg.monthly_per_user then raise exception 'quota'; end if;
  if p_size is null or p_size <= 0 or p_size > cfg.max_file_mb::bigint * 1024 * 1024 then raise exception 'too_big'; end if;
  if p_date is null or p_date < date '2000-01-01' or p_date > current_date + 1 then raise exception 'bad_date'; end if;
  if p_model is null or p_model not in ('haiku', 'sonnet', 'opus') then raise exception 'bad_model'; end if;
  if p_kind = 'audio' and (ext is null or ext not in ('mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus', 'flac', 'webm', 'mp4', 'mov', '3gp', 'amr')) then
    raise exception 'bad_type';
  elsif p_kind = 'text' and (ext is null or ext not in ('txt', 'vtt', 'srt')) then
    raise exception 'bad_type';
  elsif p_kind not in ('audio', 'text') then
    raise exception 'bad_type';
  end if;
  loop
    lid := to_char(p_date, 'YYYY-MM-DD') || '-' || substr(md5(gen_random_uuid()::text), 1, 4);
    exit when not exists (select 1 from public.lessons where user_id = uid and id = lid)
          and not exists (select 1 from public.jobs where user_id = uid and lesson_id = lid);
  end loop;
  path := uid::text || '/' || jid::text || '/source.' || ext;
  insert into public.jobs (id, user_id, lesson_id, date, kind, file_name, file_path, file_size, model, report)
  values (jid, uid, lid, p_date, p_kind, left(p_name, 120), path, p_size, p_model,
          exists (select 1 from public.api_keys where user_id = uid));
  return jsonb_build_object('job', jid, 'lesson_id', lid, 'path', path);
end $$;

-- 이미 있는 내 수업에 리포트만 쓰기 (내 키로). 반환: 작업 id
create function public.request_report(p_lesson text, p_model text default 'sonnet') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  l public.lessons;
  jid uuid := gen_random_uuid();
begin
  if uid is null then raise exception 'login_required'; end if;
  if not exists (select 1 from public.profiles where id = uid and agreed_at is not null) then raise exception 'need_agree'; end if;
  if not exists (select 1 from public.api_keys where user_id = uid) then raise exception 'need_key'; end if;
  if p_model is null or p_model not in ('haiku', 'sonnet', 'opus') then raise exception 'bad_model'; end if;
  select * into l from public.lessons where user_id = uid and id = p_lesson;
  if not found then raise exception 'not_found'; end if;
  if l.is_sample then raise exception 'bad_state'; end if;
  if not (select open from public.service_config where id = 1) then raise exception 'closed'; end if;
  if exists (select 1 from public.jobs where user_id = uid and lesson_id = p_lesson
             and status in ('uploading', 'queued', 'running', 'need_speaker')) then raise exception 'busy'; end if;
  if (select count(*) from public.jobs where user_id = uid and kind = 'report'
      and created_at >= date_trunc('month', now())) >= 30 then raise exception 'quota'; end if;
  insert into public.jobs (id, user_id, lesson_id, date, kind, file_name, file_path, file_size, status, model, report)
  values (jid, uid, p_lesson, l.date, 'report', '리포트 쓰기', '', 0, 'queued', p_model, true);
  return jid;
end $$;

-- ---------------------------------------------------------------- 함수 실행 권한
revoke execute on function public.save_api_key(text, boolean), public.delete_api_key(), public.request_report(text, text)
  from public, anon;
grant execute on function public.save_api_key(text, boolean), public.delete_api_key(), public.request_report(text, text)
  to authenticated;
revoke execute on function public.job_api_key(uuid), public.api_keys_forget() from public, anon, authenticated;
grant execute on function public.job_api_key(uuid) to service_role;
