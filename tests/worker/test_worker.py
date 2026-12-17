"""서비스 워커 시험: 메모리 속 가짜 Supabase + 가짜 Claude API 로 녹음 · 대화 파일 작업을 끝까지 돌린다.
리포트는 그 사용자의 키(가짜 Vault: FakeSB.keys)로 쓰는지, 키가 없거나 틀리면 리포트 없이 저장하는지, '리포트만 쓰기'까지."""
import copy
import json
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
import service  # noqa: E402

HERE = Path(tempfile.mkdtemp(prefix="speakloop-worker-"))
# 가짜 Claude API 를 띄우고 report.py 가 그쪽을 보게 한다 (진짜 API 를 부르지 않음)
PORT = 8799
fake = subprocess.Popen([sys.executable, str(Path(__file__).parent / "fake_anthropic.py"), str(PORT), str(HERE / "anthropic.log")])
import atexit, os  # noqa: E401,E402
atexit.register(fake.kill)
os.environ["ANTHROPIC_BASE_URL"] = f"http://127.0.0.1:{PORT}"
os.environ.pop("ANTHROPIC_API_KEY", None)   # 운영자 키 없이 — 사용자 키만으로 써야 한다
time.sleep(1)
fails = 0


def ok(c, m):
    global fails
    print(("✓ " if c else "✗ ") + m, flush=True)
    fails += 0 if c else 1


class FakeSB(service.Supabase):
    def __init__(self):
        self.t = {"jobs": [], "lessons": [], "profiles": []}
        self.files: dict[tuple[str, str], bytes] = {}
        self.keys: dict[str, str] = {}   # 가짜 Vault: 사용자 id → Claude API 키

    def rpc(self, fn, args=None):
        if fn == "claim_job":
            for j in sorted(self.t["jobs"], key=lambda j: j["updated_at"]):
                if j["status"] == "queued":
                    j.update(status="running", claimed_by=args["p_worker"], attempts=j["attempts"] + 1)
                    return [copy.deepcopy(j)]
            return []
        if fn == "release_jobs":
            return 0
        if fn == "job_api_key":
            j = next((j for j in self.t["jobs"] if j["id"] == args["p_job"] and j["status"] == "running"), None)
            return self.keys.get(j["user_id"]) if j else None
        if fn == "orphan_files":
            return []
        raise KeyError(fn)

    def _match(self, row, q):
        for k, v in q.items():
            if k in ("select", "order", "limit"):
                continue
            op, val = v.split(".", 1)
            if op == "eq" and str(row.get(k)) != val:
                return False
        return True

    def select(self, table, query):
        rows = [r for r in self.t[table] if self._match(r, query)]
        if query.get("select") and query["select"] != "*":
            rows = [{k: r.get(k) for k in query["select"].split(",")} for r in rows]
        return copy.deepcopy(rows)

    def update(self, table, match, values):
        for r in self.t[table]:
            if all(str(r.get(k)) == str(v) for k, v in match.items()):
                r.update(copy.deepcopy(values))

    def update_where(self, table, query, values):
        for r in self.t[table]:
            if self._match(r, query):
                r.update(copy.deepcopy(values))

    def upsert(self, table, row, on_conflict):
        keys = on_conflict.split(",")
        for r in self.t[table]:
            if all(r.get(k) == row.get(k) for k in keys):
                r.update(copy.deepcopy(row))
                return
        self.t[table].append(copy.deepcopy(row))

    def download(self, bucket, path, dest):
        if (bucket, path) not in self.files:
            raise service.SupabaseError(404, "not found")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(self.files[(bucket, path)])

    def upload(self, bucket, path, src, ctype):
        self.files[(bucket, path)] = src.read_bytes()

    def remove(self, bucket, paths):
        for p in paths:
            self.files.pop((bucket, p), None)


service.SVC = HERE / "svc"
sb = FakeSB()
uid = str(uuid.uuid4())
sb.t["profiles"].append({"id": uid, "settings": {"level": "중급", "lesson_desc": "전화영어 수업"}, "deck": []})
USER_KEY = "sk-ant-api03-user-key-for-test-0001"
sb.keys[uid] = USER_KEY


def add_job(kind, src: Path, lid, model=None, report=True, user=None):
    user = user or uid
    jid = str(uuid.uuid4())
    path = f"{user}/{jid}/source{src.suffix}"
    sb.files[("uploads", path)] = src.read_bytes()
    j = {"id": jid, "user_id": user, "lesson_id": lid, "date": lid[:10], "kind": kind, "file_name": src.name,
         "file_path": path, "file_size": src.stat().st_size, "status": "queued", "step": None, "steps_done": [],
         "speaker": None, "speaker_answer": None, "error": None, "log": [], "result": None, "attempts": 0,
         "report": report, "updated_at": service.now()}
    if model:
        j["model"] = model
    sb.t["jobs"].append(j)
    return j


def sent_key(r):
    """요청에 실린 키 (SDK 판에 따라 x-api-key 또는 Authorization: Bearer)"""
    h = {k.lower(): v for k, v in r["headers"].items()}
    return h.get("x-api-key") or h.get("authorization", "").removeprefix("Bearer ")


def job(jid):
    return next(j for j in sb.t["jobs"] if j["id"] == jid)


def once():
    rows = sb.rpc("claim_job", {"p_worker": "test"})
    assert rows, "no job"
    service.run_job(sb, rows[0], "test")


# ---------------- 1. 대화 파일 ----------------
txt = HERE / "chat.txt"
txt.write_text("Teacher: Hi! How was your weekend?\nMe: It was good. I go to the park with my friend yesterday.\n"
               "Teacher: Oh nice. You went to the park. What did you do there?\nMe: We are walking and eat sandwich together.\n"
               "Teacher: Sounds fun! Did you take any pictures?\nMe: Yes, I take many picture of the flowers.\n", encoding="utf-8")
j = add_job("text", txt, "2026-12-08-t1a")
once()
ok(job(j["id"])["status"] == "need_speaker", f"대화 파일: 나/상대 확인 대기 ({job(j['id'])['status']} {job(j['id'])['error']})")
sp = job(j["id"])["speaker"]
ok(sp["kind"] == "text" and sp["guess"] == "Me" and {n["name"] for n in sp["names"]} == {"Me", "Teacher"}, f"이름 후보 {sp['guess']}")
job(j["id"]).update(status="queued", speaker_answer="Me")
once()
jj = job(j["id"])
ok(jj["status"] == "done", f"대화 파일 완료 ({jj['status']} {jj['error']} {jj['log'][-3:]})")
les = [l for l in sb.t["lessons"] if l["id"] == "2026-12-08-t1a"]
ok(len(les) == 1 and les[0]["kind"] == "text" and les[0]["audio_path"] is None and les[0]["pron"] is None, "대화 수업 저장")
if les:
    an = les[0]["analysis"]
    ok(an and an["corrections"][0]["l"] in [l["i"] for l in les[0]["transcript"]["lines"] if l["sp"] == "me"],
       "검사에 걸린 첫 답 → 다시 물어 고친 리포트 저장")
    ok(les[0]["summary"]["kind"] == "text" and les[0]["summary"]["analyzed"], "목록 요약")
ok(("uploads", jj["file_path"]) not in sb.files, "원본 파일 지움")
ok(any(i["id"].startswith("c:2026-12-08-t1a:") and i["mine"] is None for i in sb.t["profiles"][0]["deck"]), "덱에 교정 문장 (음성 클립 없음)")
ok(jj["result"]["usage"] and jj["result"]["usage"]["cache_read"] == 9000, f"토큰 사용 기록 {jj['result']['usage']}")
ok(not (service.SVC / j["id"]).exists(), "작업 폴더 지움")

reqs = [json.loads(l) for l in (HERE / "anthropic.log").read_text().splitlines()]
b0 = reqs[0]["body"]
ok(b0["model"] == "claude-sonnet-5-5" and b0["output_config"]["effort"] == "medium" and b0["output_config"]["format"]["type"] == "json_schema",
   "API 요청: 모델(고르지 않으면 Sonnet 5.5) · effort · JSON 스키마")
ok(jj["result"].get("model") == "sonnet" and les and les[0]["analysis"].get("model") == "Claude Sonnet 5.5", "결과 · 리포트에 모델 이름")
ok(b0.get("fallbacks") == "default" and "server-side-fallback-2026-07-01" in reqs[0]["headers"].get("anthropic-beta", ""), "API 요청: 거절 시 폴백")
ok(b0.get("cache_control") == {"type": "ephemeral"} and b0.get("stream") is True, "API 요청: 캐시 · 스트리밍")
ok(sent_key(reqs[0]) == USER_KEY, "API 요청: 그 사용자의 키로 (운영자 키 아님)")
ok(len(reqs[1]["body"]["messages"]) == 3 and reqs[1]["body"]["messages"][1]["role"] == "assistant", "다시 물을 때 이전 답을 대화로 이어 붙임")
ok("전화영어 수업" in b0["messages"][0]["content"] and "중급" in b0["messages"][0]["content"], "그 사람의 설정이 학습자 소개에 들어감")
ok("text_only" in b0["messages"][0]["content"], "대화 파일 안내가 프롬프트에 들어감")

# ---------------- 1-2. 리포트 모델 고르기: Haiku (폴백 없음) ----------------
n0 = len(reqs)
jh = add_job("text", txt, "2026-12-08-h1h", model="haiku")
once()
job(jh["id"]).update(status="queued", speaker_answer="Me")
once()
jj = job(jh["id"])
ok(jj["status"] == "done" and jj["result"].get("model") == "haiku", f"Haiku 로 고른 작업 완료 ({jj['status']} {jj['error']})")
reqs = [json.loads(l) for l in (HERE / "anthropic.log").read_text().splitlines()]
bh = reqs[n0]["body"]
ok(bh["model"] == "claude-haiku-5-5" and "fallbacks" not in bh and "server-side-fallback" not in reqs[n0]["headers"].get("anthropic-beta", ""),
   "Haiku 요청: 모델 id · 폴백을 보내지 않음")
lh = [l for l in sb.t["lessons"] if l["id"] == "2026-12-08-h1h"]
ok(lh and lh[0]["analysis"].get("model") == "Claude Haiku 5.5", "리포트에 'Claude Haiku 5.5'")
ok(abs(jj["result"]["usage"]["usd"] - round((1000 * 0.10 + 9000 * 0.125 + 800 * 0.50) / 1e6 + (1000 * 0.10 + 9000 * 0.01 + 800 * 0.50) / 1e6, 4)) < 1e-4,
   f"Haiku 요금으로 어림 ({jj['result']['usage']['usd']})")

# ---------------- 1-3. 키 없이 올린 작업 (report=False) → 리포트 없이 ----------------
n0 = len(reqs)
jn = add_job("text", txt, "2026-12-08-n1n", report=False)
once()
job(jn["id"]).update(status="queued", speaker_answer="Me")
once()
jj = job(jn["id"])
reqs = [json.loads(l) for l in (HERE / "anthropic.log").read_text().splitlines()]
ln = [l for l in sb.t["lessons"] if l["id"] == "2026-12-08-n1n"]
ok(jj["status"] == "done" and jj["result"]["report"] is False and len(reqs) == n0, "키 없이 올림 → AI 부르지 않고 완료")
ok(ln and ln[0]["analysis"] is None and ln[0]["transcript"]["lines"] and not ln[0]["summary"]["analyzed"], "리포트 없는 수업 저장 (스크립트는 있음)")
ok("report" not in jj["steps_done"], "단계에 리포트 없음")

# ---------------- 1-4. 키가 틀림 → 리포트 없이 저장 + 고칠 방법 ----------------
sb.keys[uid] = "sk-ant-bad"
jb = add_job("text", txt, "2026-12-08-k1k")
once()
job(jb["id"]).update(status="queued", speaker_answer="Me")
once()
jj = job(jb["id"])
lb = [l for l in sb.t["lessons"] if l["id"] == "2026-12-08-k1k"]
ok(jj["status"] == "done" and jj["result"]["report"] is False and "키가 맞지 않" in (jj["result"]["report_error"] or ""),
   f"틀린 키 → 리포트 없이 완료 + 안내 ({jj['result'].get('report_error')})")
ok(lb and lb[0]["analysis"] is None, "틀린 키: 수업은 저장 (리포트만 없음)")

# ---------------- 1-5. 리포트만 쓰기 (이미 있는 수업, 키를 고친 뒤) ----------------
sb.keys[uid] = USER_KEY
jr = {"id": str(uuid.uuid4()), "user_id": uid, "lesson_id": "2026-12-08-n1n", "date": "2026-12-08", "kind": "report",
      "file_name": "리포트 쓰기", "file_path": "", "file_size": 0, "status": "queued", "step": None, "steps_done": [],
      "speaker": None, "speaker_answer": None, "error": None, "log": [], "result": None, "attempts": 0, "report": True,
      "model": "opus", "updated_at": service.now()}
sb.t["jobs"].append(jr)
once()
jj = job(jr["id"])
ln = [l for l in sb.t["lessons"] if l["id"] == "2026-12-08-n1n"][0]
ok(jj["status"] == "done" and jj["result"]["report"] is True and jj["result"]["model"] == "opus", f"리포트만 쓰기 완료 ({jj['status']} {jj['error']})")
ok(ln["analysis"] and ln["analysis"]["model"] == "Claude Opus 5.5" and ln["summary"]["analyzed"], "수업에 리포트 · 목록 요약 고침")
ok(any(i["id"].startswith("c:2026-12-08-n1n:") for i in sb.t["profiles"][0]["deck"]), "덱에 새 교정 문장")
reqs = [json.loads(l) for l in (HERE / "anthropic.log").read_text().splitlines()]
ok(reqs[-1]["body"]["model"] == "claude-opus-5-5" and sent_key(reqs[-1]) == USER_KEY, "리포트만 쓰기: 고른 모델 · 사용자 키")
sb.keys.pop(uid)
jr2 = dict(jr, id=str(uuid.uuid4()), status="queued", steps_done=[], log=[], result=None, updated_at=service.now())
sb.t["jobs"].append(jr2)
once()
ok(job(jr2["id"])["status"] == "error" and "키가 없어요" in job(jr2["id"])["error"], "리포트만 쓰기인데 키가 없음 → 안내")
sb.keys[uid] = USER_KEY

# ---------------- 1b. 주인 본인 계정: 키 없이 주인 구독(claude -p)으로 리포트 ----------------
# 가짜 claude 프로그램: 받은 인자 · API 키 환경 변수가 있었는지 적고, ME 줄 번호로 형식에 맞는 리포트를 --output-format json 처럼 돌려준다
fakebin = HERE / "fakebin"
fakebin.mkdir(exist_ok=True)
(fakebin / "claude").write_text("""#!/usr/bin/env python3
import json, os, re, sys
prompt = sys.stdin.read()
with open(%r, "a") as f:
    f.write(json.dumps({"args": sys.argv[1:], "api_key": "ANTHROPIC_API_KEY" in os.environ, "prompt": prompt}, ensure_ascii=False) + "\\n")
me = [int(m.group(1)) for m in re.finditer(r"^\\s*(\\d+) ME ", prompt, re.M)]
lid = re.search(r'"id" 는 "([^"]+)"', prompt).group(1)
an = {"id": lid, "title": "주인 구독 리포트", "summary": "시험 요약입니다.", "topics": ["시험"],
      "corrections": [{"type": "grammar", "by": "claude", "l": me[0], "ref_l": None, "said": "a", "better": "b", "why": "c"}],
      "pronunciation": [], "expressions": [{"en": "x", "ko": "엑스", "l": None}],
      "strengths": ["s"], "next_focus": ["n"], "ask_teacher": ["q"]}
print(json.dumps({"result": json.dumps(an, ensure_ascii=False), "is_error": False, "total_cost_usd": 0.7, "duration_ms": 1000,
                  "usage": {"input_tokens": 100, "output_tokens": 900}}, ensure_ascii=False))
""" % str(HERE / "claude.log"), encoding="utf-8")
(fakebin / "claude").chmod(0o755)
os.environ["PATH"] = str(fakebin) + os.pathsep + os.environ["PATH"]
import report  # noqa: E402
import shutil  # noqa: E402
# 진짜 claude(주인 로그인)가 잡히면 여기서 멈춘다 — 진짜 구독을 부르거나 로그인 정보가 가짜 서버 기록에 남지 않게
assert shutil.which("claude", path=report.env()["PATH"]) == str(fakebin / "claude"), "가짜 claude 가 먼저 잡히지 않아요"
own = str(uuid.uuid4())
sb.t["profiles"].append({"id": own, "settings": {"level": "중급"}, "deck": []})
os.environ["SPEAKLOOP_OWNER_ACCOUNTS"] = "someone-else, " + own
owner_was, service.OWNER = service.OWNER, True
n_api = len((HERE / "anthropic.log").read_text().splitlines())
jo = add_job("text", txt, "2026-12-08-o1o", report=False, user=own)   # 키 없음 · 올릴 때 '리포트 없이'
once()
ok(job(jo["id"])["status"] == "need_speaker", "주인 계정: 나/상대 확인 대기")
job(jo["id"]).update(status="queued", speaker_answer="Me")
once()
jo = job(jo["id"])
lo = next((l for l in sb.t["lessons"] if l["id"] == "2026-12-08-o1o"), None)
calls = [json.loads(l) for l in (HERE / "claude.log").read_text().splitlines()] if (HERE / "claude.log").exists() else []
ok(jo["status"] == "done" and lo and lo["analysis"] and lo["analysis"]["title"] == "주인 구독 리포트",
   f"주인 계정: 키 없이도 리포트까지 ({jo['status']} {jo['error']} {jo['log'][-3:]})")
ok(len(calls) == 1 and "claude-opus-5-5" in calls[0]["args"] and not calls[0]["api_key"], "주인 구독(claude -p, Opus 5.5)으로 · API 키 환경 변수 없이")
ok(len((HERE / "anthropic.log").read_text().splitlines()) == n_api, "주인 계정: Claude API 는 부르지 않음")
ok(calls and "중급" in calls[0]["prompt"], "주인 계정: 계정에 적은 수준을 리포트 소개에")
ok(lo and lo["analysis"].get("model") == "Claude Opus 5.5" and jo["result"]["model"] == "opus" and jo["result"]["report"], "리포트 · 작업 카드에 Opus 5.5")
service.OWNER = False   # 이 Mac 이 주인 모드가 아니면 (다른 사람 설치판) 같은 id 라도 구독을 쓰지 않는다
jn = add_job("text", txt, "2026-12-08-o2o", report=False, user=own)
once(); job(jn["id"]).update(status="queued", speaker_answer="Me"); once()
ln = next((l for l in sb.t["lessons"] if l["id"] == "2026-12-08-o2o"), None)
ok(job(jn["id"])["status"] == "done" and ln and not ln["analysis"] and len((HERE / "claude.log").read_text().splitlines()) == 1,
   "주인 모드가 아닌 Mac: 키 없으면 리포트 없이 (구독 안 씀)")
service.OWNER = owner_was
os.environ.pop("SPEAKLOOP_OWNER_ACCOUNTS")

# ---------------- 2. 잘못된 대화 파일 ----------------
bad = HERE / "bad.txt"
bad.write_text("no speakers here\njust text\n", encoding="utf-8")
j2 = add_job("text", bad, "2026-12-08-b2b")
once()
ok(job(j2["id"])["status"] == "error" and "2명" in job(j2["id"])["error"], f"이름 없는 대화 → 안내 ({job(j2['id'])['error']})")

# ---------------- 3. 녹음 ----------------
if "--no-audio" not in sys.argv:
    clip = HERE / "clip.mp3"  # 예시 수업 음성의 2분 30초
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", "60", "-t", "150", "-i", str(ROOT / "docs/media/2026-11-20.m4a"),
                    "-ac", "1", "-b:a", "96k", str(clip)], check=True)
    j3 = add_job("audio", clip, "2026-12-08-a3c")
    once()
    jj = job(j3["id"])
    ok(jj["status"] == "need_speaker" and jj["speaker"]["kind"] == "audio", f"녹음: 나/상대 확인 대기 ({jj['status']} {jj['error']} {jj['log'][-4:]})")
    if jj["status"] == "need_speaker":
        s = jj["speaker"]
        ok(len(s["me"]) >= 1 and len(s["t"]) >= 1 and ("media", s["media"]) in sb.files, f"확인용 문장 · 재생용 음성 올림 {s['media']}")
        print("   나:", [x["text"][:50] for x in s["me"]])
        print("   상대:", [x["text"][:50] for x in s["t"]])
        me_before = [l["text"] for l in json.loads((service.SVC / j3["id"] / "data/lessons/2026-12-08-a3c/transcript.json").read_text())["lines"] if l["sp"] == "me"][:2]
        jj.update(status="queued", speaker_answer="swap")
        once()
        jj = job(j3["id"])
        ok(jj["status"] == "done", f"녹음 완료 ({jj['status']} {jj['error']} {jj['log'][-4:]})")
        les = [l for l in sb.t["lessons"] if l["id"] == "2026-12-08-a3c"]
        if les:
            L = les[0]
            me_after = [l["text"] for l in L["transcript"]["lines"] if l["sp"] == "t"][:2]
            ok(me_before[:1] == me_after[:1] or bool(set(me_before) & set(me_after)), "'반대예요' → 나/상대가 바뀜")
            ok(L["audio_path"] == f"{uid}/2026-12-08-a3c.m4a" and L["pron"] and "flags" in L["pron"], "녹음 수업 저장 (음성 경로 · 발음 분석)")
            ok(L["transcript"]["date"] == "2026-12-08" and L["transcript"]["audio"] is None, "날짜 · 음성 주소는 화면이 정함")
        ok(not (service.SVC / j3["id"]).exists(), "작업 폴더 지움")
        ok(not (ROOT / "pipeline/profile/me.npy").stat().st_mtime > __import__("time").time() - 600, "주인 목소리 프로필은 건드리지 않음")

print(f"\n{'실패 ' + str(fails) + '개' if fails else '모두 통과'}")
sys.exit(1 if fails else 0)
