"""SpeakLoop 서비스 SQL 시험: 임시 Postgres + Supabase 흉내 위에 마이그레이션을 적용하고 흐름을 돌린다."""
import json
import sys
import tempfile
import uuid
from pathlib import Path

import pgserver
import psycopg

HERE = Path(__file__).parent
ROOT = Path(__file__).resolve().parents[2]
MIGS = [Path(a) for a in sys.argv[1:]] or sorted((ROOT / "supabase/migrations").glob("*.sql"))
data = Path(tempfile.mkdtemp(prefix="speakloop-pg-"))
srv = pgserver.get_server(str(data), cleanup_mode="delete")
uri = srv.get_uri()
conn = psycopg.connect(uri, autocommit=True)
cur = conn.cursor()
cur.execute((HERE / "stubs.sql").read_text())
for m in MIGS:
    cur.execute(m.read_text())
print("✓ 마이그레이션 적용")

A, B = str(uuid.uuid4()), str(uuid.uuid4())
fails = 0


def ok(cond, msg):
    global fails
    print(("✓ " if cond else "✗ ") + msg)
    if not cond:
        fails += 1


def as_user(uid):
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claim.sub', %s, false)", (uid or "",))
    cur.execute("set role authenticated" if uid else "set role anon")


def as_admin():
    cur.execute("reset role")
    cur.execute("select set_config('request.jwt.claim.sub', '', false)")


def as_service():
    as_admin()
    cur.execute("set role service_role")


def err(sql, args=()):
    try:
        cur.execute(sql, args)
        return None
    except psycopg.Error as e:
        return str(e).splitlines()[0]


# 1. 가입 → 프로필
as_admin()
cur.execute("insert into auth.users (id, raw_user_meta_data) values (%s, %s), (%s, %s)",
            (A, json.dumps({"name": "에이"}), B, json.dumps({"nickname": "비"})))
cur.execute("select id::text, nickname from public.profiles order by nickname")
ok(len(cur.fetchall()) == 2, "가입하면 프로필이 생김")

# 2. 예시 원본
deck = [{"id": "w:right", "kind": "word", "word": "right", "mine": [{"lid": "2026-11-20-ex", "s": 1}], "teacher": []},
        {"id": "c:2026-11-20-ex:0", "kind": "sentence", "lid": "2026-11-20-ex"},
        {"id": "w:other", "kind": "word", "word": "other", "mine": [], "teacher": []}]
cur.execute("insert into public.app_sample (lesson_id, lesson_date, summary, transcript, pron, analysis, audio_path, deck) "
            "values ('2026-11-20-ex', '2026-11-20', '{\"id\":\"2026-11-20-ex\"}', '{\"lines\":[]}', '{}', '{\"title\":\"t\"}', 'site:media/2026-11-20.m4a', %s)",
            (json.dumps(deck),))

# 3. 동의 전에는 올리기 안 됨, 동의하면 예시 수업
as_user(A)
ok("need_agree" in (err("select public.request_upload(current_date, 'audio', 'a.mp3', 1000)") or ""), "동의 전 올리기 거절")
ok("terms_outdated" in (err("select public.start_account('old')") or ""), "옛 약관 버전 거절")
cur.execute("select public.start_account('2026-12-09')")
cur.execute("select id, is_sample, audio_path from public.lessons")
rows = cur.fetchall()
ok(rows == [("2026-11-20-ex", True, "site:media/2026-11-20.m4a")], f"예시 수업 들어감 {rows}")
cur.execute("select public.start_account('2026-12-09')")
cur.execute("select count(*) from public.lessons")
ok(cur.fetchone()[0] == 1, "두 번 동의해도 예시는 하나")
cur.execute("select jsonb_array_length(deck) from public.profiles")
ok(cur.fetchone()[0] == 3, "예시 덱 들어감")

# 4. 다른 사람 데이터는 안 보임 · 직접 쓰기 막힘
as_user(B)
cur.execute("select count(*) from public.lessons")
ok(cur.fetchone()[0] == 0, "B 는 A 의 수업을 못 봄")
cur.execute("select count(*) from public.profiles")
ok(cur.fetchone()[0] == 1, "B 는 자기 프로필만 봄")
ok(err("update public.profiles set deck = '[]'") is not None, "프로필 직접 수정 막힘")
ok(err("insert into public.lessons (user_id, id, date, transcript) values (%s, '2026-01-01-zz', '2026-01-01', '{}')", (B,)) is not None,
   "수업 직접 추가 막힘")
as_user(None)
ok(err("select * from public.lessons") is not None, "로그인 안 하면 수업 읽기 막힘")
cur.execute("select monthly_per_user from public.service_config")
ok(cur.fetchone()[0] == 4, "설정은 누구나 읽음")
ok(err("select public.my_status()") is not None, "로그인 안 하면 my_status 막힘")

# 5. 올리기 → 제출 → 워커가 가져감
as_user(A)
ok("bad_type" in (err("select public.request_upload(current_date, 'audio', 'a.exe', 1000)") or ""), "확장자 검사")
ok("too_big" in (err("select public.request_upload(current_date, 'audio', 'a.mp3', 60*1024*1024)") or ""), "크기 검사")
ok("bad_model" in (err("select public.request_upload(current_date, 'audio', 'a.mp3', 1000, 'gpt')") or ""), "모르는 리포트 모델 거절")
cur.execute("select public.request_upload(current_date, 'text', 'chat.txt', 100, 'haiku')")
rh = cur.fetchone()[0]
cur.execute("select model, status from public.jobs where id = %s", (rh["job"],))
ok(cur.fetchone() == ("haiku", "uploading"), "고른 리포트 모델 저장 (haiku)")
cur.execute("select public.cancel_job(%s)", (rh["job"],))
cur.execute("select public.request_upload(current_date, 'audio', '수업 녹음.m4a', 1000)")
r = cur.fetchone()[0]
cur.execute("select model from public.jobs where id = %s", (r["job"],))
ok(cur.fetchone()[0] == "sonnet", "모델을 안 고르면 sonnet")
ok(r["path"].startswith(A + "/") and r["path"].endswith("/source.m4a"), f"경로 {r['path']}")
ok(r["lesson_id"].startswith(str(__import__('datetime').date.today())), f"수업 id {r['lesson_id']}")
job = r["job"]
ok("no_file" in (err("select public.submit_job(%s)", (job,)) or ""), "파일 없이 제출 거절")
ok(err("insert into storage.objects (bucket_id, name) values ('uploads', %s)", (A + "/x/evil.m4a",)) is not None,
   "준비 안 된 경로로 올리기 막힘")
as_user(B)
ok(err("insert into storage.objects (bucket_id, name) values ('uploads', %s)", (r["path"],)) is not None, "남의 경로로 올리기 막힘")
as_user(A)
ok(err("insert into storage.objects (bucket_id, name) values ('uploads', %s)", (r["path"],)) is None, "준비된 경로로 올리기")
cur.execute("select public.submit_job(%s)", (job,))
cur.execute("select status from public.jobs where id = %s", (job,))
ok(cur.fetchone()[0] == "queued", "제출하면 대기")
ok(err("select * from public.claim_job('w')") is not None, "사용자는 claim_job 못 부름")
cur.execute("select public.my_status()")
st = cur.fetchone()[0]
ok(st["used"] == 1 and st["limit"] == 4 and st["worker"] is False, f"my_status {st}")

as_service()
cur.execute("select id::text, status, attempts from public.claim_job('mac')")
got = cur.fetchall()
ok(got == [(job, "running", 1)], f"워커가 가져감 {got}")
cur.execute("select * from public.claim_job('mac')")
ok(cur.fetchall() == [], "다음 일감 없음")
cur.execute("update public.jobs set status = 'need_speaker', speaker = '{\"kind\":\"audio\"}' where id = %s", (job,))

as_user(A)
cur.execute("select public.answer_speaker(%s, 'swap')", (job,))
cur.execute("select status, speaker_answer from public.jobs where id = %s", (job,))
ok(cur.fetchone() == ("queued", "swap"), "나/상대 답하면 다시 대기")
as_user(B)
ok("bad_state" in (err("select public.cancel_job(%s)", (job,)) or ""), "남의 작업 취소 막힘")

as_service()
cur.execute("select id::text from public.claim_job('mac')")
ok(cur.fetchone()[0] == job, "다시 가져감")
cur.execute("select public.release_jobs('mac')")
ok(cur.fetchone()[0] == 1, "워커 재시작 → 되돌림")
cur.execute("select public.my_status()")  # service 에서도 동작 (uid 없음)
cur.execute("select worker_seen is not null from public.service_config")
ok(cur.fetchone()[0], "워커 생존 신호")

# 5-2. 내 Claude API 키 (Vault) · 리포트만 쓰기
as_user(A)
cur.execute("select public.my_status()")
ok(cur.fetchone()[0]["key"] is None, "처음엔 키 없음")
cur.execute("select report from public.jobs where id = %s", (job,))
ok(cur.fetchone()[0] is False, "키 없이 올린 작업: 리포트 없이")
KEY1 = "sk-ant-api03-" + "x" * 40 + "abcd"
KEY2 = "sk-ant-api03-" + "y" * 40 + "wxyz"
ok("need_abroad" in (err("select public.save_api_key(%s, false)", (KEY1,)) or ""), "국외 이전 동의 없이 키 거절")
ok("bad_key" in (err("select public.save_api_key('hello', true)") or ""), "키 모양 검사")
ok("need_key" in (err("select public.request_report('2026-12-01-ab12', 'sonnet')") or ""), "키 없이 리포트만 쓰기 거절")
cur.execute("select public.save_api_key(%s, true)", (KEY1,))
ok(cur.fetchone()[0] == "sk-ant-…abcd", "키 저장 → 끝 4자리만 돌려줌")
cur.execute("select public.my_status()")
ok(cur.fetchone()[0]["key"] == "sk-ant-…abcd", "my_status 에 끝 4자리")
ok(err("select * from public.api_keys") is not None, "키 표는 직접 못 읽음")
ok(err("select * from vault.decrypted_secrets") is not None, "Vault 는 못 읽음")
ok(err("select public.job_api_key(%s)", (job,)) is not None, "사용자는 job_api_key 못 부름")
cur.execute("select public.save_api_key(%s, true)", (KEY2,))
as_admin()
cur.execute("select count(*), max(decrypted_secret) from vault.decrypted_secrets where name = %s", ("speakloop_key_" + A,))
ok(cur.fetchone() == (1, KEY2), "키 바꾸기: Vault 에 하나, 새 값")
cur.execute("insert into public.lessons (user_id, id, date, transcript) values (%s, '2026-12-01-ab12', '2026-12-01', '{}')", (A,))
as_user(A)
ok("not_found" in (err("select public.request_report('2026-12-02-zz99', 'sonnet')") or ""), "없는 수업 리포트 거절")
ok("bad_state" in (err("select public.request_report('2026-11-20-ex', 'sonnet')") or ""), "예시 수업 리포트 거절")
ok("bad_model" in (err("select public.request_report('2026-12-01-ab12', 'gpt')") or ""), "리포트 모델 검사")
cur.execute("select public.request_report('2026-12-01-ab12', 'haiku')")
rj = str(cur.fetchone()[0])
cur.execute("select kind, status, model, report, file_path from public.jobs where id = %s", (rj,))
ok(cur.fetchone() == ("report", "queued", "haiku", True, ""), "리포트만 쓰기 작업 (대기)")
ok("busy" in (err("select public.request_report('2026-12-01-ab12', 'haiku')") or ""), "같은 수업에 두 번 거절")
cur.execute("select public.my_status()")
ok(cur.fetchone()[0]["used"] == 1, "리포트만 쓰기는 올리기 횟수에 안 셈")
cur.execute("select public.request_upload(current_date, 'text', 'chat.txt', 100)")
rk = cur.fetchone()[0]
cur.execute("select report from public.jobs where id = %s", (rk["job"],))
ok(cur.fetchone()[0] is True, "키가 있으면 올린 작업은 리포트까지")
cur.execute("select public.cancel_job(%s)", (rk["job"],))
as_service()
cur.execute("select public.job_api_key(%s)", (rj,))
ok(cur.fetchone()[0] is None, "처리 중이 아니면 키를 안 줌")
cur.execute("select id::text from public.claim_job('mac')")
c1 = cur.fetchone()[0]
cur.execute("select public.job_api_key(%s)", (c1,))
ok(cur.fetchone()[0] == KEY2, "처리 중인 작업 → 그 사람 키")
cur.execute("select public.release_jobs('mac')")
as_user(A)
cur.execute("select public.cancel_job(%s)", (rj,))
ok(cur.fetchone()[0] == "", "리포트만 쓰기 취소 (지울 파일 없음)")
cur.execute("select public.delete_api_key()")
cur.execute("select public.my_status()")
ok(cur.fetchone()[0]["key"] is None, "키 지우기")
as_admin()
cur.execute("select count(*) from vault.secrets where name = %s", ("speakloop_key_" + A,))
ok(cur.fetchone()[0] == 0, "키를 지우면 Vault 에서도 지움")
as_user(A)
cur.execute("select public.save_api_key(%s, true)", (KEY1,))   # 탈퇴 시험용으로 다시

# 6. 상한
as_admin()
cur.execute("update public.service_config set monthly_per_user = 1")
as_user(A)
ok("quota" in (err("select public.request_upload(current_date, 'text', 'chat.txt', 100)") or ""), "한 달 상한")
as_admin()
cur.execute("update public.service_config set monthly_per_user = 4, monthly_total = 1")
as_user(A)
ok("service_full" in (err("select public.request_upload(current_date, 'text', 'chat.txt', 100)") or ""), "전체 상한")
as_admin()
cur.execute("update public.service_config set monthly_total = 300")

# 7. 진도 저장 (엇갈림)
as_user(A)
cur.execute("select public.save_progress(0, '{\"items\":{}}')")
ok(cur.fetchone()[0] == 1, "진도 저장 rev 1")
ok("conflict" in (err("select public.save_progress(0, '{\"items\":{}}')") or ""), "옛 rev 로 저장하면 conflict")
cur.execute("select public.save_settings('{\"goal_name\":\"어학연수\",\"goal_date\":\"2027-01-04\",\"level\":\"중급\",\"evil\":1}')")
ok(cur.fetchone()[0] == {"goal_name": "어학연수", "goal_date": "2027-01-04", "lesson_desc": "", "level": "중급"}, "설정은 정해진 칸만")
ok("bad_date" in (err("select public.save_settings('{\"goal_date\":\"내일\"}')") or ""), "날짜 형식 검사")

# 8. 수업 지우기 → 덱 정리
cur.execute("select public.delete_lesson('2026-11-20-ex')")
ok(cur.fetchone()[0] is None, "예시 수업은 지울 음성 파일 없음")
cur.execute("select deck from public.profiles")
d = cur.fetchone()[0]
ok([i["id"] for i in d] == ["w:other"], f"덱에서 그 수업 항목 빠짐 {[i['id'] for i in d]}")
ok("not_found" in (err("select public.delete_lesson('2026-11-20-ex')") or ""), "없는 수업 지우기")
cur.execute("select public.start_account('2026-12-09')")
cur.execute("select count(*) from public.lessons where is_sample")
ok(cur.fetchone()[0] == 0, "예시를 지운 뒤 다시 동의해도 다시 넣지 않음")

# 9. 남은 파일 찾기 · 탈퇴
as_admin()
cur.execute("update storage.objects set created_at = now() - interval '1 day'")
cur.execute("insert into storage.objects (bucket_id, name, created_at) values ('media', %s, now() - interval '1 day')", (A + "/2026-01-01-zz.m4a",))
as_user(A)
cur.execute("select public.cancel_job(%s)", (job,))
path = cur.fetchone()[0]
ok(path == r["path"], "취소하면 올린 파일 경로를 줌")
cur.execute("select public.delete_account()")
as_service()
cur.execute("select bucket, name from public.orphan_files() order by 1, 2")
orph = cur.fetchall()
ok(len(orph) >= 2 and all(n.startswith(A) for _, n in orph), f"탈퇴한 사람의 파일 찾음 {orph}")
as_admin()
cur.execute("select count(*) from public.jobs where user_id = %s", (A,))
ok(cur.fetchone()[0] == 0, "탈퇴하면 작업도 지워짐")
cur.execute("select count(*) from public.profiles")
ok(cur.fetchone()[0] == 1, "탈퇴하면 프로필 지워짐")
cur.execute("select (select count(*) from public.api_keys), (select count(*) from vault.secrets)")
ok(cur.fetchone() == (0, 0), "탈퇴하면 키도 Vault 에서 지워짐")

print(f"\n{'실패 ' + str(fails) + '개' if fails else '모두 통과'}")
conn.close()
sys.exit(1 if fails else 0)
