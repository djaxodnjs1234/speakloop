-- =========================================================
-- SpeakLoop 서비스 (카카오 로그인 계정)
--   · profiles   : 계정마다 동의 · 내 정보(목표 · 수업 설명 · 수준) · 진도 · 연습 덱
--   · lessons    : 내 수업 (받아 적기 · 발음 분석 · 리포트를 jsonb 로) — 처음 동의하면 예시 수업 1개를 넣어 줌
--   · jobs       : 올린 녹음/대화 파일의 처리 작업 (처리 워커 = pipeline/service.py)
--   · app_sample : 새 계정에 넣어 줄 예시 수업 (service.py seed-sample 이 채움)
--   · service_config : 사용량 상한 · 약관 버전 · 워커 생존 신호
-- 화면(브라우저)은 읽기와 RPC 만 쓴다. 쓰기는 모두 아래 함수가 검사한 뒤 한다.
-- 워커는 secret key(service_role)로 RLS 를 건너뛰고 claim_job · REST · Storage 를 쓴다.
-- 적용: supabase db push  (자세한 순서는 notes/launch.md)
-- =========================================================

-- ---------------------------------------------------------------- 설정 (한 줄)
create table public.service_config (
  id int primary key default 1 check (id = 1),
  open boolean not null default true,              -- false 면 새로 올리기를 받지 않음 (점검 · 예산 소진)
  monthly_per_user int not null default 4,         -- 한 사람이 한 달에 올릴 수 있는 수 (예시 수업 제외)
  monthly_total int not null default 100,          -- 서비스 전체 한 달 상한 (리포트 AI 비용 상한: Opus 5.5 로 수업 1개 약 $0.4)
  max_file_mb int not null default 50,             -- Supabase 무료 요금제의 파일 하나 상한과 같게
  terms_version text not null default '2026-12-08',-- 이용약관 · 개인정보처리방침 버전 (바꾸면 다시 동의 받음)
  worker_seen timestamptz,                         -- 처리 워커가 마지막으로 일감을 찾은 때
  updated_at timestamptz not null default now()
);
insert into public.service_config (id) values (1);

-- ---------------------------------------------------------------- 계정
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null default '',
  agreed_at timestamptz,
  agreed_version text,
  settings jsonb not null default '{}'::jsonb,     -- goal_name · goal_date · lesson_desc · level
  progress jsonb,                                  -- 화면의 진도(SL.state 중 items · days · mp · hidden · streak · welcomed)
  progress_rev int not null default 0,             -- 두 기기가 동시에 저장할 때 엇갈림 막기
  deck jsonb not null default '[]'::jsonb,         -- 연습 덱 (워커가 수업마다 다시 만듦)
  sample_added boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- 수업
create table public.lessons (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (id ~ '^\d{4}-\d{2}-\d{2}-[a-z0-9]{2,8}$'),   -- 2026-12-08-3fa1 (예시는 2026-11-20-ex)
  date date not null,
  kind text not null default 'audio' check (kind in ('audio', 'text')),
  is_sample boolean not null default false,
  summary jsonb not null default '{}'::jsonb,      -- 수업 목록 한 줄 (index._lesson_entry)
  transcript jsonb not null,
  pron jsonb,
  analysis jsonb,
  audio_path text,                                 -- media 버킷 경로(<uid>/<id>.m4a) · 예시는 'site:media/<날짜>.m4a'
  job_id uuid,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index lessons_user_date on public.lessons (user_id, date desc);

-- ---------------------------------------------------------------- 처리 작업
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  lesson_id text not null,
  date date not null,
  kind text not null check (kind in ('audio', 'text')),
  file_name text not null,
  file_path text not null,                         -- uploads 버킷: <uid>/<job id>/source.<확장자>
  file_size bigint not null,
  status text not null default 'uploading'
    check (status in ('uploading', 'queued', 'running', 'need_speaker', 'done', 'error', 'canceled')),
  step text,
  steps_done text[] not null default '{}',
  speaker jsonb,                                   -- 나/상대 확인용 보기 { kind, me:[…], t:[…] } 또는 { kind:'text', names:[…] }
  speaker_answer text,                             -- 'keep' | 'swap' | (대화 파일) 내 이름
  error text,
  log text[] not null default '{}',
  result jsonb,                                    -- 끝난 뒤 요약 · 토큰 사용량
  attempts int not null default 0,
  claimed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_user on public.jobs (user_id, created_at desc);
create index jobs_queue on public.jobs (updated_at) where status = 'queued';
create index jobs_month on public.jobs (created_at);

-- ---------------------------------------------------------------- 예시 수업 원본 (한 줄)
create table public.app_sample (
  id int primary key default 1 check (id = 1),
  lesson_id text not null,
  lesson_date date not null,
  summary jsonb not null,
  transcript jsonb not null,
  pron jsonb,
  analysis jsonb,
  audio_path text not null,
  deck jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- 권한: 읽기만 열고 쓰기는 함수로
alter table public.service_config enable row level security;
alter table public.profiles enable row level security;
alter table public.lessons enable row level security;
alter table public.jobs enable row level security;
alter table public.app_sample enable row level security;

revoke all on public.service_config, public.profiles, public.lessons, public.jobs, public.app_sample from anon, authenticated;
grant select on public.service_config to anon, authenticated;
grant select on public.profiles, public.lessons, public.jobs to authenticated;
grant delete on public.lessons to authenticated;

create policy "설정은 누구나 읽기" on public.service_config for select to anon, authenticated using (true);
create policy "내 프로필 읽기" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "내 수업 읽기" on public.lessons for select to authenticated using (user_id = (select auth.uid()));
create policy "내 수업 지우기" on public.lessons for delete to authenticated using (user_id = (select auth.uid()));
create policy "내 작업 읽기" on public.jobs for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- 새 사용자 → 프로필
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, nickname)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'nickname',
                                new.raw_user_meta_data ->> 'preferred_username', ''), 40))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- 화면용 함수
-- 처음 로그인: 약관 동의를 기록하고, 예시 수업을 (처음 한 번만) 넣는다
create function public.start_account(p_terms text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cfg public.service_config;
  s public.app_sample;
  added boolean;
begin
  if uid is null then raise exception 'login_required'; end if;
  select * into cfg from public.service_config where id = 1;
  if p_terms is distinct from cfg.terms_version then raise exception 'terms_outdated'; end if;
  insert into public.profiles (id) values (uid) on conflict (id) do nothing;
  update public.profiles set agreed_at = now(), agreed_version = p_terms where id = uid
    returning sample_added into added;
  if not added then
    select * into s from public.app_sample where id = 1;
    if found then
      insert into public.lessons (user_id, id, date, kind, is_sample, summary, transcript, pron, analysis, audio_path)
      values (uid, s.lesson_id, s.lesson_date, 'audio', true, s.summary, s.transcript, s.pron, s.analysis, s.audio_path)
      on conflict do nothing;
      update public.profiles set sample_added = true, deck = s.deck where id = uid;
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 내 정보(목표 · 수업 설명 · 수준) 저장 — 정해진 칸만, 길이 제한
create function public.save_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  out jsonb := '{}'::jsonb;
  k text;
  v text;
begin
  if uid is null then raise exception 'login_required'; end if;
  foreach k in array array['goal_name', 'goal_date', 'lesson_desc', 'level'] loop
    v := left(btrim(coalesce(p ->> k, '')), 40);
    if k = 'goal_date' and v <> '' and v !~ '^20\d{2}-\d{2}-\d{2}$' then raise exception 'bad_date'; end if;
    if k = 'level' and v not in ('', '초급', '초중급', '중급', '중상급', '고급') then raise exception 'bad_level'; end if;
    out := out || jsonb_build_object(k, v);
  end loop;
  update public.profiles set settings = out where id = uid;
  return out;
end $$;

-- 진도 저장: 읽어 간 rev 가 그대로일 때만 (아니면 conflict → 화면이 다시 받아 합침)
create function public.save_progress(p_rev int, p_state jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r int;
begin
  if uid is null then raise exception 'login_required'; end if;
  if jsonb_typeof(p_state) <> 'object' or pg_column_size(p_state) > 2000000 then raise exception 'bad_state'; end if;
  update public.profiles set progress = p_state, progress_rev = progress_rev + 1
    where id = uid and progress_rev = p_rev returning progress_rev into r;
  if r is null then raise exception 'conflict' using errcode = '40001'; end if;
  return r;
end $$;

-- 수업 지우기: 행을 지우고 연습 덱에서 그 수업의 항목 · 클립을 뺀다. 반환: 지울 음성 파일 경로
create function public.delete_lesson(p_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  path text;
  item jsonb;
  mine jsonb;
  had boolean;
  newdeck jsonb := '[]'::jsonb;
begin
  if uid is null then raise exception 'login_required'; end if;
  delete from public.lessons where user_id = uid and id = p_id returning audio_path into path;
  if not found then raise exception 'not_found'; end if;
  for item in select value from jsonb_array_elements((select deck from public.profiles where id = uid)) loop
    if item ->> 'kind' = 'word' then
      had := exists (select 1 from jsonb_array_elements(coalesce(item -> 'mine', '[]')) m where m ->> 'lid' = p_id);
      mine := coalesce((select jsonb_agg(m) from jsonb_array_elements(coalesce(item -> 'mine', '[]')) m where m ->> 'lid' is distinct from p_id), '[]');
      if had and jsonb_array_length(mine) = 0 then continue; end if;
      item := jsonb_set(item, '{mine}', mine);
      item := jsonb_set(item, '{teacher}', coalesce((select jsonb_agg(t) from jsonb_array_elements(coalesce(item -> 'teacher', '[]')) t where t ->> 'lid' is distinct from p_id), '[]'));
    elsif item ->> 'lid' = p_id then
      continue;
    end if;
    newdeck := newdeck || jsonb_build_array(item);
  end loop;
  update public.profiles set deck = newdeck where id = uid;
  return case when path like 'site:%' then null else path end;
end $$;

-- 이번 달 사용량 · 처리 워커 상태
create function public.my_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cfg public.service_config;
  used int;
  total int;
  waiting int;
begin
  select * into cfg from public.service_config where id = 1;
  select count(*) into used from public.jobs
    where user_id = uid and created_at >= date_trunc('month', now())
      and (status in ('queued', 'running', 'need_speaker', 'done') or (status = 'uploading' and created_at > now() - interval '2 hours'));
  select count(*) into total from public.jobs
    where created_at >= date_trunc('month', now()) and status in ('queued', 'running', 'need_speaker', 'done');
  select count(*) into waiting from public.jobs where status in ('queued', 'running');
  return jsonb_build_object(
    'open', cfg.open, 'limit', cfg.monthly_per_user, 'used', used, 'max_mb', cfg.max_file_mb,
    'full', total >= cfg.monthly_total, 'terms', cfg.terms_version, 'waiting', waiting,
    'worker', cfg.worker_seen is not null and cfg.worker_seen > now() - interval '3 minutes');
end $$;

-- 올리기 준비: 검사(동의 · 상한 · 크기 · 확장자) 후 작업을 만들고 올릴 경로를 준다
create function public.request_upload(p_date date, p_kind text, p_name text, p_size bigint) returns jsonb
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
  insert into public.jobs (id, user_id, lesson_id, date, kind, file_name, file_path, file_size)
  values (jid, uid, lid, p_date, p_kind, left(p_name, 120), path, p_size);
  return jsonb_build_object('job', jid, 'lesson_id', lid, 'path', path);
end $$;

-- 파일을 다 올렸음 → 처리 줄에 세우기
create function public.submit_job(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  j public.jobs;
begin
  select * into j from public.jobs where id = p_job and user_id = auth.uid() for update;
  if not found or j.status <> 'uploading' then raise exception 'bad_state'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'uploads' and name = j.file_path) then raise exception 'no_file'; end if;
  update public.jobs set status = 'queued', updated_at = now() where id = p_job;
end $$;

-- 나/상대 확인 답
create function public.answer_speaker(p_job uuid, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_answer is null or length(p_answer) = 0 or length(p_answer) > 80 then raise exception 'bad_answer'; end if;
  update public.jobs set speaker_answer = p_answer, status = 'queued', updated_at = now()
    where id = p_job and user_id = auth.uid() and status = 'need_speaker';
  if not found then raise exception 'bad_state'; end if;
end $$;

create function public.retry_job(p_job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.jobs set status = 'queued', error = null, updated_at = now()
    where id = p_job and user_id = auth.uid() and status = 'error';
  if not found then raise exception 'bad_state'; end if;
end $$;

-- 취소 (처리 중이 아닐 때). 반환: 지울 올린 파일 경로
create function public.cancel_job(p_job uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  path text;
begin
  update public.jobs set status = 'canceled', updated_at = now()
    where id = p_job and user_id = auth.uid() and status in ('uploading', 'queued', 'need_speaker', 'error')
    returning file_path into path;
  if not found then raise exception 'bad_state'; end if;
  return path;
end $$;

-- 탈퇴: 계정을 지우면 profiles · lessons · jobs 는 함께 지워진다.
-- 저장소 파일은 화면이 먼저 지우고, 남은 것은 워커가 orphan_files() 로 찾아 지운다.
create function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login_required'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ---------------------------------------------------------------- 워커용 함수 (service_role 만)
-- 다음 일감 하나를 가져간다 (여러 워커가 있어도 겹치지 않게). 부를 때마다 워커 생존 신호를 남긴다.
create function public.claim_job(p_worker text) returns setof public.jobs
language plpgsql security definer set search_path = '' as $$
begin
  update public.service_config set worker_seen = now() where id = 1;
  return query
  update public.jobs set status = 'running', claimed_by = p_worker, attempts = attempts + 1, updated_at = now()
  where id = (select id from public.jobs where status = 'queued' order by updated_at limit 1 for update skip locked)
  returning *;
end $$;

-- 워커가 꺼졌다 켜지면: 그 워커가 쥐고 있던 일감을 다시 줄에 세운다
create function public.release_jobs(p_worker text) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  update public.jobs set status = 'queued', updated_at = now() where status = 'running' and claimed_by = p_worker;
  get diagnostics n = row_count;
  return n;
end $$;

-- 지워야 할 저장소 파일: 탈퇴한 사람 것 · 지운 수업의 음성 · 끝났거나 버려진 작업의 올린 파일
create function public.orphan_files() returns table (bucket text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id::text, o.name from storage.objects o
  where o.bucket_id in ('uploads', 'media')
    and o.created_at < now() - interval '10 minutes'
    and not exists (select 1 from public.profiles p where p.id::text = (storage.foldername(o.name))[1])
  union
  select o.bucket_id::text, o.name from storage.objects o
  where o.bucket_id = 'media' and o.created_at < now() - interval '1 hour'
    and not exists (select 1 from public.lessons l where l.audio_path = o.name)
    and not exists (select 1 from public.jobs j where j.status in ('queued', 'running', 'need_speaker', 'error')
                    and o.name = j.user_id::text || '/' || j.lesson_id || '.m4a')
  union
  select o.bucket_id::text, o.name from storage.objects o
  where o.bucket_id = 'uploads' and o.created_at < now() - interval '1 hour'
    and not exists (select 1 from public.jobs j where j.file_path = o.name
                    and (j.status in ('queued', 'running', 'need_speaker')
                         or (j.status = 'error' and j.updated_at > now() - interval '14 days')
                         or (j.status = 'uploading' and j.created_at > now() - interval '2 hours')));
$$;

-- ---------------------------------------------------------------- 함수 실행 권한
revoke execute on function public.handle_new_user(), public.claim_job(text), public.release_jobs(text), public.orphan_files()
  from public, anon, authenticated;
revoke execute on function public.start_account(text), public.save_settings(jsonb), public.save_progress(int, jsonb),
  public.delete_lesson(text), public.my_status(), public.request_upload(date, text, text, bigint), public.submit_job(uuid),
  public.answer_speaker(uuid, text), public.retry_job(uuid), public.cancel_job(uuid), public.delete_account()
  from public, anon;
grant execute on function public.start_account(text), public.save_settings(jsonb), public.save_progress(int, jsonb),
  public.delete_lesson(text), public.my_status(), public.request_upload(date, text, text, bigint), public.submit_job(uuid),
  public.answer_speaker(uuid, text), public.retry_job(uuid), public.cancel_job(uuid), public.delete_account()
  to authenticated;
grant execute on function public.claim_job(text), public.release_jobs(text), public.orphan_files() to service_role;

-- ---------------------------------------------------------------- 저장소 (모두 비공개)
--   uploads : 올린 원본 (처리 뒤 워커가 지움)          <uid>/<job id>/source.<확장자>
--   media   : 재생용 음성 m4a (서명 URL 로만 재생)      <uid>/<수업 id>.m4a
insert into storage.buckets (id, name, public, file_size_limit)
values ('uploads', 'uploads', false, 52428800), ('media', 'media', false, 52428800)
on conflict (id) do nothing;

-- 올리기는 request_upload 가 만든 '올리는 중' 작업의 경로에만
create policy "올리기: 준비된 내 경로에만" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'uploads'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and exists (select 1 from public.jobs j where j.file_path = name and j.user_id = (select auth.uid()) and j.status = 'uploading')
  );
create policy "올리기: 내 파일 지우기" on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy "음성: 내 파일 읽기" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy "음성: 내 파일 지우기" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid()::text));
