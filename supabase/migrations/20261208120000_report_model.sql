-- =========================================================
-- 리포트 AI 를 올리는 사람이 고른다 (Claude Haiku 5.5 · Sonnet 5.5 · Opus 5.5) + 구글 로그인
--   · jobs.model : 이 작업의 리포트를 쓸 모델 (워커가 report.py --model 로 넘김)
--   · request_upload 에 p_model (기본 sonnet)
--   · 개인정보 처리방침에 구글 로그인 · 모델 고르기가 들어가서 약관 버전을 올린다 (다시 동의 받음)
-- =========================================================

alter table public.jobs add column model text not null default 'sonnet'
  check (model in ('haiku', 'sonnet', 'opus'));

drop function public.request_upload(date, text, text, bigint);

-- 올리기 준비: 검사(동의 · 상한 · 크기 · 확장자 · 모델) 후 작업을 만들고 올릴 경로를 준다
create function public.request_upload(p_date date, p_kind text, p_name text, p_size bigint, p_model text default 'sonnet') returns jsonb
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
  insert into public.jobs (id, user_id, lesson_id, date, kind, file_name, file_path, file_size, model)
  values (jid, uid, lid, p_date, p_kind, left(p_name, 120), path, p_size, p_model);
  return jsonb_build_object('job', jid, 'lesson_id', lid, 'path', path);
end $$;

revoke execute on function public.request_upload(date, text, text, bigint, text) from public, anon;
grant execute on function public.request_upload(date, text, text, bigint, text) to authenticated;

-- 약관 · 처리방침 2026-12-09 판 (구글 로그인 · 리포트 모델 고르기)
alter table public.service_config alter column terms_version set default '2026-12-09';
update public.service_config set terms_version = '2026-12-09', updated_at = now() where id = 1;
