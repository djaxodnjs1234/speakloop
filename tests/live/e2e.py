"""실제 Supabase 에서 처음부터 끝까지 (Claude API 는 가짜라 돈이 들지 않음).

카카오 대신 익명 로그인을 잠깐 켜고:
  화면에서 로그인 → 동의 → 예시 수업(사이트 음성) → 내 Claude API 키(가짜) 넣기(Vault) → 대화 파일 · 녹음 올리기(실제 저장소)
  → 워커(service.py once, 가짜 Claude API — 사용자 키로 부르는지) → 나/상대 확인 → 완료 수업(서명 주소로 재생)
  → 키 지우고 올림 → 리포트 없이 완료 → 키 다시 넣고 '리포트 쓰기' → 탈퇴
  → 표 · 저장소 · Vault · 로그인 계정에 남은 것이 없는지 → 익명 로그인 끔 (실패해도 끄고 시험 계정을 지움)

먼저: uv run pipeline/serve.py 8791
실행: uv run --with playwright python tests/live/e2e.py [--no-audio]
  --no-audio: 녹음 올리기를 건너뜀 (녹음은 실제 Whisper · 화자 구분 · 발음 분석을 돌려 몇 분 걸림)
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
import service  # noqa: E402

BASE = "http://127.0.0.1:8791/"
OUT = Path(tempfile.mkdtemp(prefix="speakloop-live-"))
AUDIO = "--no-audio" not in sys.argv
service.load_env()
sb = service.Supabase()
core = (ROOT / "docs/js/core.js").read_text()
URL = re.search(r"SUPABASE_URL: '([^']+)'", core).group(1)
KEY = re.search(r"SUPABASE_KEY: '([^']+)'", core).group(1)
SAMPLE = sb.select("app_sample", {"select": "lesson_id"})[0]["lesson_id"]
fails = 0
errors: list[str] = []


def ok(c, m):
    global fails
    print(("✓ " if c else "✗ ") + m, flush=True)
    fails += 0 if c else 1


def anon(on: bool) -> None:
    """저장소의 supabase/config.jsonc + 익명 로그인 켜기/끄기만 바꿔 올린다."""
    w = Path(tempfile.mkdtemp(prefix="speakloop-cfg-"))
    (w / "supabase").mkdir()
    shutil.copytree(ROOT / "supabase/.temp", w / "supabase/.temp")
    src = "\n".join(x for x in (ROOT / "supabase/config.jsonc").read_text().splitlines() if not x.strip().startswith("//"))
    cfg = json.loads(src)
    cfg["auth"]["enable_anonymous_sign_ins"] = on
    (w / "supabase/config.jsonc").write_text(json.dumps(cfg, ensure_ascii=False))
    r = subprocess.run(["supabase", "config", "push", "--workdir", str(w), "--yes"], capture_output=True, text=True)
    shutil.rmtree(w, ignore_errors=True)
    if r.returncode:
        raise SystemExit("익명 로그인 설정을 못 바꿨어요:\n" + (r.stderr or r.stdout)[-800:])
    print(f"· 익명 로그인 {'켬' if on else '끔'}", flush=True)


def files(bucket: str, uid: str) -> list[str]:
    out, stack = [], [uid]
    while stack:
        pre = stack.pop()
        for o in sb._req("POST", f"/storage/v1/object/list/{bucket}", {"prefix": pre + "/", "limit": 100}) or []:
            (out.append if o.get("id") else stack.append)(f"{pre}/{o['name']}")
    return out


def user_exists(uid: str) -> bool:
    try:
        sb._req("GET", f"/auth/v1/admin/users/{uid}")
        return True
    except service.SupabaseError as e:
        if e.status == 404:
            return False
        raise


def cleanup(uid: str) -> None:
    for b in ("media", "uploads"):
        f = files(b, uid)
        if f:
            sb.remove(b, f)
    if user_exists(uid):
        sb._req("DELETE", f"/auth/v1/admin/users/{uid}")
    print("· 남은 시험 계정 정리", flush=True)


# 가짜 Claude API (리포트) — 진짜 API 를 부르지 않는다
PORT = 8798
fake = subprocess.Popen([sys.executable, str(ROOT / "tests/worker/fake_anthropic.py"), str(PORT), str(OUT / "anthropic.log")])
WENV = {k: v for k, v in os.environ.items() if k != "ANTHROPIC_API_KEY"}   # 운영자 키 없이 — 사용자 키(Vault)로만
WENV["ANTHROPIC_BASE_URL"] = f"http://127.0.0.1:{PORT}"
UKEY = "sk-ant-api03-livetest-" + "Zz9_" * 8 + "q7r8"   # 가짜 키 (가짜 API 로만 감)


def vault_count(uid: str) -> int:
    """이 사람의 키가 Vault 에 몇 개 (읽기 전용 질의)"""
    r = subprocess.run(["supabase", "db", "query", "--remote", "--read-only", "-o", "json",
                        f"select count(*)::int as n from vault.secrets where name = 'speakloop_key_{uid}'"],
                       cwd=ROOT, capture_output=True, text=True, timeout=120)
    try:
        return int(json.loads(r.stdout[r.stdout.index("{"):])["rows"][0]["n"])
    except (ValueError, KeyError, IndexError):
        print("· Vault 질의 실패:", (r.stdout + r.stderr)[-300:], flush=True)
        return -1


def sent_keys() -> list[str]:
    out = []
    for l in (OUT / "anthropic.log").read_text().splitlines() if (OUT / "anthropic.log").exists() else []:
        h = {k.lower(): v for k, v in json.loads(l)["headers"].items()}
        out.append(h.get("x-api-key") or h.get("authorization", "").removeprefix("Bearer "))
    return out


def save_key_ui(page) -> None:
    page.goto(BASE + "#/stats")
    page.wait_for_selector("[data-keybox] [data-key-in]")
    page.fill("[data-key-in]", UKEY)
    page.check("[data-key-agree]")
    page.click("[data-key-save]")
    page.wait_for_selector("[data-keybox] code", timeout=15000)


def worker_once(expect: str) -> dict:
    r = subprocess.run(["uv", "run", "pipeline/service.py", "once"], cwd=ROOT, env=WENV, capture_output=True, text=True, timeout=1800)
    (OUT / "worker.log").open("a").write(r.stdout + r.stderr)
    j = sb.select("jobs", {"select": "*", "user_id": f"eq.{uid}", "order": "created_at.desc", "limit": "1"})[0]
    ok(j["status"] == expect, f"워커 → {expect} (지금 {j['status']}{' · ' + str(j.get('error')) if j.get('error') else ''})")
    return j


uid = None
anon(True)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", headless=True)
        ctx = b.new_context(viewport={"width": 420, "height": 900}, locale="ko-KR")
        ctx.route("**/js/core.js", lambda r: r.fulfill(response=(x := r.fetch()), body=x.text().replace("ACCOUNTS_OPEN: false,", "ACCOUNTS_OPEN: true,")))
        page = ctx.new_page()
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
        net: list[tuple[int, str]] = []
        page.on("response", lambda r: net.append((r.status, r.url)))
        page.on("dialog", lambda d: d.accept("탈퇴") if d.type == "prompt" else d.accept())
        ev = page.evaluate

        # ---------- 1. 로그인 (익명) → 동의 → 예시 수업
        page.goto(BASE + "#/home")
        page.wait_for_selector(".hero")
        page.add_script_tag(url="vendor/supabase-2.120.0.js")
        for _ in range(8):  # 설정이 퍼지는 데 몇 초 걸림
            uid = ev("""async ([u, k]) => {
                const c = supabase.createClient(u, k, { auth: { storageKey: 'speakloop.auth', flowType: 'pkce' } });
                const r = await c.auth.signInAnonymously();
                return r.error ? null : r.data.user.id; }""", [URL, KEY])
            if uid:
                break
            time.sleep(5)
        ok(bool(uid), "실제 Supabase 로그인 (익명)")
        errors.clear()  # 설정이 퍼지기 전 익명 로그인 시도의 422 는 시험 준비 단계
        net.clear()
        if not uid:
            raise SystemExit(1)
        page.goto(BASE + "#/home")
        page.reload()
        page.wait_for_selector(".consent", timeout=15000)
        ok(ev("SL.mode") == "account", "계정 모드 · 동의 화면")
        page.check("[data-all]")
        page.click("[data-agree]")
        page.wait_for_selector(".hero", timeout=15000)
        prof = sb.select("profiles", {"select": "*", "id": f"eq.{uid}"})
        ok(prof and prof[0]["agreed_version"], "동의 기록 (실제 DB)")
        les = sb.select("lessons", {"select": "id,is_sample,audio_path", "user_id": f"eq.{uid}"})
        ok(len(les) == 1 and les[0]["is_sample"] and les[0]["id"] == SAMPLE, f"예시 수업 들어감 ({les and les[0]['id']})")
        page.goto(BASE + "#/lesson/" + SAMPLE)
        page.wait_for_selector(".ln.t")
        page.click(".ln.t >> nth=1")
        page.wait_for_timeout(2000)
        ok(ev("document.querySelector('[data-play]').textContent.trim() === '❚❚'"), "예시 수업 재생 (사이트 음성)")
        page.goto(BASE + "#/lesson/" + SAMPLE + "/report")
        page.wait_for_selector("[data-p=report] .corr")
        ok(True, "예시 리포트")

        # ---------- 2. 내 Claude API 키 (Vault) → 대화 파일 올리기 → 워커 → 나 고르기 → 완료
        save_key_ui(page)
        ok(page.inner_text("[data-keybox] code") == "sk-ant-…q7r8" and UKEY not in page.content(), "키 저장 → 화면엔 끝 4자리만")
        kr = sb.select("api_keys", {"select": "hint,agreed_abroad_at", "user_id": f"eq.{uid}"})
        ok(kr and kr[0]["hint"] == "sk-ant-…q7r8" and kr[0]["agreed_abroad_at"], "키 줄 · 국외 이전 동의 시각 (실제 DB)")
        ok(vault_count(uid) == 1, "키는 Vault 에 하나")
        page.goto(BASE + "#/add")
        page.wait_for_selector("[data-quota] b")
        chat = OUT / "수업_2026-12-05.txt"
        chat.write_text("Teacher: Hi! How was your weekend?\nMe: It was good. I go to the park with my friend yesterday.\n"
                        "Teacher: Oh nice. You went to the park. What did you do there?\nMe: We are walking and eat sandwich together.\n", encoding="utf-8")
        page.set_input_files("[data-file]", str(chat))
        page.wait_for_selector(".pending [data-go]")
        page.click("[data-go]")
        page.wait_for_selector(".job.st-queued", timeout=20000)
        j = sb.select("jobs", {"select": "*", "user_id": f"eq.{uid}"})[0]
        ok(j["status"] == "queued" and j["kind"] == "text", "작업 줄에 섬 (실제 DB)")
        ok(files("uploads", uid) == [j["file_path"]], "파일이 실제 저장소(uploads)에 올라감")
        worker_once("need_speaker")
        page.wait_for_selector(".spk .spk-name", timeout=40000)
        ok(page.is_checked("input[value=Me]"), "화면: 나 고르기 (추정 Me)")
        page.click("[data-pick]")
        page.wait_for_timeout(1500)
        j = worker_once("done")
        ok(j["report"] is True and (j["result"] or {}).get("report") is True, "키가 있어 리포트까지")
        ok(sent_keys() and all(k == UKEY for k in sent_keys()), f"리포트는 사용자 키로 부름 ({len(sent_keys())}번)")
        ok(not files("uploads", uid), "끝나면 원본 지움")
        page.wait_for_selector(".job.st-done", timeout=40000)
        page.click(".job.st-done a.primary")
        page.wait_for_selector("[data-p=report] .corr", timeout=15000)
        ok("시험 리포트" in page.inner_text("#view"), "대화 수업 리포트 (화면)")

        # ---------- 2-2. 키 지우고 올림 → 리포트 없이 → 키 다시 넣고 '리포트 쓰기'
        page.goto(BASE + "#/stats")
        page.wait_for_selector("[data-key-del]")
        page.click("[data-key-del]")
        page.wait_for_selector("[data-keybox] [data-key-in]:visible", timeout=15000)
        ok(not sb.select("api_keys", {"select": "user_id", "user_id": f"eq.{uid}"}) and vault_count(uid) == 0, "키 지우기 → 키 줄 · Vault 둘 다 지움")
        page.goto(BASE + "#/add")
        page.wait_for_selector("[data-report-opt] .key-note", timeout=15000)
        chat2 = OUT / "수업_2026-12-07.txt"
        chat2.write_text(chat.read_text(encoding="utf-8"), encoding="utf-8")
        page.set_input_files("[data-file]", str(chat2))
        page.wait_for_selector(".pending [data-go]")
        page.click("[data-go]")
        page.wait_for_selector(".job.st-queued", timeout=20000)
        n_calls = len(sent_keys())
        worker_once("need_speaker")
        page.wait_for_selector(".spk .spk-name", timeout=40000)
        page.click("[data-pick]")
        page.wait_for_timeout(1500)
        j = worker_once("done")
        nr = j["lesson_id"]
        ok(j["report"] is False and (j["result"] or {}).get("report") is False and len(sent_keys()) == n_calls, "키 없이 → AI 안 부르고 리포트 없이 완료")
        le = sb.select("lessons", {"select": "analysis,transcript", "user_id": f"eq.{uid}", "id": f"eq.{nr}"})
        ok(le and le[0]["analysis"] is None and le[0]["transcript"], "리포트 없는 수업 저장 (실제 DB)")
        save_key_ui(page)
        page.goto(BASE + "#/lesson/" + nr + "/report")
        page.wait_for_selector(".no-report [data-write]", timeout=15000)
        page.click(".no-report .rm-opt:has(input[value=haiku])")
        page.click(".no-report [data-write]")
        page.wait_for_selector(".no-report >> text=쓰는 중", timeout=15000)
        j = worker_once("done")
        ok(j["kind"] == "report" and j["model"] == "haiku" and sent_keys()[-1] == UKEY, "리포트만 쓰기 (Haiku, 사용자 키)")
        page.wait_for_selector("[data-p=report] .corr", timeout=30000)
        ok("Claude Haiku 5.5" in page.inner_text("[data-p=report]"), "끝나면 그 자리에서 리포트 (화면)")


        # ---------- 3. 녹음 올리기 → 처리 → 나/상대 확인(서명 주소 ▶) → 완료 → 재생
        if AUDIO:
            clip = OUT / "수업_2026-12-06.m4a"
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", "60", "-t", "100", "-i", str(ROOT / "docs/media/2026-11-20.m4a"),
                            "-c", "copy", str(clip)], check=True)
            page.goto(BASE + "#/add")
            page.wait_for_selector("[data-quota] b")
            page.set_input_files("[data-file]", str(clip))
            page.wait_for_selector(".pending [data-go]")
            page.click("[data-go]")
            page.wait_for_selector(".job.st-queued", timeout=30000)
            print("· 녹음 처리 중 (몇 분)…", flush=True)
            j = worker_once("need_speaker")
            ok(any(f.endswith(".m4a") for f in files("media", uid)), "재생용 음성이 실제 저장소(media)에")
            page.wait_for_selector(".spk [data-clip]", timeout=40000)
            n0 = len(net)
            page.click(".spk [data-clip] >> nth=0")
            page.wait_for_timeout(2500)
            ok(any(st in (200, 206) and "/storage/v1/object/sign/media/" in u for st, u in net[n0:]), "나/상대 확인: ▶ 서명 주소로 재생")
            page.click("[data-keep]")
            page.wait_for_timeout(1500)
            j = worker_once("done")
            lid = j["lesson_id"]
            page.wait_for_selector(f".job.st-done", timeout=40000)
            page.goto(BASE + "#/lesson/" + lid)
            page.wait_for_selector(".ln", timeout=15000)
            page.click(".ln >> nth=2")
            page.wait_for_timeout(2500)
            ok(ev("document.querySelector('[data-play]').textContent.trim() === '❚❚'"), "내 녹음 수업 재생 (서명 주소)")
            page.click(".seg[data-pane=pron]")
            ok(page.locator("[data-p=pron]").inner_text().strip() != "", "발음 탭")

        # ---------- 4. 진도 저장 확인 → 탈퇴
        page.wait_for_timeout(1500)
        ev("SL.Account.sync.run()")
        page.wait_for_timeout(2500)
        prof = sb.select("profiles", {"select": "progress_rev,deck", "id": f"eq.{uid}"})[0]
        ok(prof["progress_rev"] >= 1 and len(prof["deck"]) > 0, f"진도 저장 (rev {prof['progress_rev']}) · 연습 덱 {len(prof['deck'])}개")
        page.goto(BASE + "#/stats")
        page.wait_for_selector("[data-bye]")
        page.click("[data-bye]")
        try:
            page.wait_for_selector(".hero", timeout=30000)
        except Exception:
            page.screenshot(path=str(OUT / "bye.png"), full_page=True)
            print("· 탈퇴 화면:", page.inner_text("#toast") if page.locator("#toast").count() else "", "| 주소", page.url, flush=True)
            for st, u in net[-15:]:
                print("  ", st, u[:150], flush=True)
            raise
        page.wait_for_timeout(1500)
        ok(ev("SL.mode") == "public", "탈퇴 뒤 손님 화면")
        ok(not user_exists(uid), "로그인 계정 지움")
        left = {t: sb.select(t, {"select": "*", ("id" if t == "profiles" else "user_id"): f"eq.{uid}"}) for t in ("profiles", "lessons", "jobs")}
        ok(not any(left.values()), "표에 남은 것 없음 (profiles · lessons · jobs)")
        ok(not sb.select("api_keys", {"select": "user_id", "user_id": f"eq.{uid}"}) and vault_count(uid) == 0, "탈퇴 → 키 줄 · Vault 에 남은 것 없음")
        ok(not files("media", uid) and not files("uploads", uid), "저장소에 남은 것 없음")
        b.close()
finally:
    fake.kill()
    try:
        anon(False)
    finally:
        if uid:
            cleanup(uid)

print("콘솔 오류:", errors or "없음")
for st, u in [x for x in globals().get("net", []) if x[0] >= 400]:
    print("  응답", st, u[:160])
ok(not errors, "콘솔 오류 없음")
print(f"\n{'실패 ' + str(fails) + '개' if fails else '모두 통과'}  (기록: {OUT})")
sys.exit(1 if fails else 0)
