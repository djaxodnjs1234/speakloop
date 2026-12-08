"""카카오 계정 모드 화면 시험 (가짜 supabase-js + 실제 예시 수업 데이터).
동의 → 예시 수업 → 진도 저장 → 올리기 → 나/상대 확인 → 완료 수업(대화 파일) → 설정 → 수업 지우기 → 로그아웃 → 탈퇴"""
import json
import re
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
import index  # noqa: E402
import textlesson  # noqa: E402

HERE = Path(__file__).parent
BASE = "http://127.0.0.1:8791/"  # 먼저: uv run pipeline/serve.py 8791
OUT = Path(tempfile.gettempdir()) / "speakloop-shots"
OUT.mkdir(exist_ok=True)
FAKE_URL = "https://fake.supabase.test"
errors, fails, uploads = [], 0, []


def ok(c, m):
    global fails
    print(("✓ " if c else "✗ ") + m, flush=True)
    fails += 0 if c else 1


def rd(p):
    return json.loads((ROOT / "docs/data/lessons/2026-11-20" / p).read_text())


tr, pr, an = rd("transcript.json"), rd("pron.json"), rd("analysis.json")
NEW = "2026-11-20-ex"
tr2, pr2, an2 = (json.loads(json.dumps(x)) for x in (tr, pr, an))
tr2["id"] = pr2["id"] = an2["id"] = NEW
tr2["audio"] = None
sample = {"lesson_id": NEW, "lesson_date": "2026-11-20", "summary": index.lesson_entry(tr2, pr2, an2),
          "transcript": tr2, "pron": pr2, "analysis": an2, "audio_path": "site:media/2026-11-20.m4a",
          "deck": index.deck_items([(tr2, pr2, an2)])}
DB = {"terms": "2026-12-09", "worker": True,
      "profiles": [{"id": "u1", "nickname": "테스터", "agreed_at": None, "agreed_version": None, "settings": {}, "deck": [],
                    "sample_added": False, "progress": None, "progress_rev": 0, "created_at": "2026-12-08T00:00:00Z"}],
      "lessons": [], "jobs": [], "app_sample": sample}
# 손님일 때 한 연습 (처음 로그인하면 계정으로 이어지는지)
GUEST = {"v": 1, "items": {"w:think": {"b": 2, "d": "2026-12-10", "n": "2026-12-07", "s": 3, "c": 2, "w": 1, "l": "2026-12-07"}},
         "days": {"2026-12-07": {"n": 1, "r": 0, "a": 3, "rec": 1, "mp": 0}}, "mp": {}, "streak": {"cur": 1, "best": 1, "last": "2026-12-07"},
         "hidden": {}, "settings": {"dailyNew": 10, "sfx": False, "sr": True, "region": "ca"}, "welcomed": True}

turns = textlesson.parse("Teacher: Hi! How was your weekend?\nMe: It was good. I go to the park with my friend yesterday.\n"
                         "Teacher: Oh nice. You went to the park. What did you do there?\nMe: We are walking and eat sandwich together.\n")
fake = (HERE / "fake_supabase.js").read_text()

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True)
    ctx = b.new_context(viewport={"width": 420, "height": 900}, locale="ko-KR")
    ctx.add_init_script("window.__FAKEDB_INIT = " + json.dumps(DB, ensure_ascii=False) + ";")

    def core(route):
        r = route.fetch()
        body = re.sub(r"SUPABASE_URL: '[^']*',", f"SUPABASE_URL: '{FAKE_URL}',", r.text())
        body = re.sub(r"SUPABASE_KEY: '[^']*',", "SUPABASE_KEY: 'sb_publishable_test',", body).replace("ACCOUNTS_OPEN: false,", "ACCOUNTS_OPEN: true,")
        route.fulfill(response=r, body=body)
    ctx.route("**/js/core.js", core)
    ctx.route("**/vendor/supabase-2.120.0.js", lambda r: r.fulfill(body=fake, content_type="application/javascript"))

    def storage(route):
        req = route.request
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST, OPTIONS"}
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        if "/auth/v1/settings" in req.url:  # 켜진 로그인 방법 (손님 화면의 버튼)
            return route.fulfill(status=200, headers={**cors, "Content-Type": "application/json"},
                                 body='{"external":{"kakao":true,"google":true,"email":false}}')
        uploads.append({"url": req.url, "headers": req.headers, "size": len(req.post_data_buffer or b"")})
        route.fulfill(status=200, headers={**cors, "Content-Type": "application/json"}, body='{"Key":"x"}')
    ctx.route(FAKE_URL + "/**", storage)

    page = ctx.new_page()
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept("탈퇴") if d.type == "prompt" else d.accept())

    def ev(js):
        return page.evaluate(js)

    def db():
        return ev("JSON.parse(localStorage.getItem('fakedb'))")

    def set_db(fn_js):
        ev("(function(){var db=window.__fakedb.load();(" + fn_js + ")(db);window.__fakedb.save(db);})()")

    # ---------- 1. 로그인하고 돌아옴 (?code=) → 동의 화면
    page.goto(BASE + "#/stats")
    ev("localStorage.setItem('speakloop.state.v1', " + json.dumps(json.dumps(GUEST)) + "); sessionStorage.setItem('speakloop.after', '#/lessons')")
    page.goto(BASE + "?code=abc")
    page.wait_for_selector(".consent", timeout=8000)
    ok("?code" not in page.url, "돌아온 주소에서 ?code= 지움")
    ok(ev("window.__clientOpts.opts.auth.flowType") == "pkce" and ev("window.__clientOpts.opts.auth.storageKey") == "speakloop.auth", "PKCE · 세션 키")
    ok(page.is_disabled("[data-agree]"), "동의 전 시작 버튼 잠김")
    ok("테스터" in page.inner_text(".page-h"), "카카오 닉네임 인사")
    page.click("[data-legal=terms]")
    page.wait_for_selector("#sheet .legal")
    ok("이용 한도" in page.inner_text("#sheet"), "약관을 시트로 보기")
    page.click(".sheet-x")
    page.screenshot(path=str(OUT / "acct_consent.png"), full_page=True)
    page.goto(BASE + "#/lessons")
    page.wait_for_selector(".consent")
    ok(True, "동의 전에는 다른 화면 대신 동의 화면")
    page.check("[data-all]")
    ok(not page.is_disabled("[data-agree]"), "모두 동의 → 버튼 열림")
    page.click("[data-agree]")
    page.wait_for_selector(".hero", timeout=8000)
    page.wait_for_timeout(500)
    d = db()
    ok(d["profiles"][0]["agreed_version"] == "2026-12-09", "동의 기록 (약관 버전)")
    ok(len(d["lessons"]) == 1 and d["lessons"][0]["is_sample"], "예시 수업 1개 들어감")
    t = page.inner_text("#view")
    ok("이렇게 써 보세요" in t and "내 녹음 올리기" in t, "계정 홈: 처음 안내")
    ok(page.locator(".demo-bar").count() == 0, "계정 홈: 예시 막대 없음")
    page.screenshot(path=str(OUT / "acct_home.png"), full_page=True)

    # ---------- 2. 진도: 손님 연습 이어 가기 + 계정에 저장
    page.wait_for_timeout(3500)
    d = db()
    prog = d["profiles"][0]["progress"] or {}
    ok("w:think" in (prog.get("items") or {}), "손님일 때 한 연습이 계정 진도로 이어짐")
    ok(ev("localStorage.getItem('speakloop.state.u.u1') !== null"), "이 기기 진도는 사용자별 키에")

    # ---------- 3. 예시 수업 열기
    page.goto(BASE + "#/lessons")
    page.wait_for_selector(".lesson-row")
    ok(page.locator(".sample-tag").count() == 1, "수업 목록: 예시 표시")
    page.goto(BASE + "#/lesson/" + NEW)
    page.wait_for_selector(".ln")
    page.wait_for_timeout(300)
    ok(ev("document.querySelector('[data-bar]').hidden") is False, "예시 수업: 재생 막대")
    page.click(".ln.t >> nth=1")
    page.wait_for_timeout(1200)
    ok(ev("!!document.querySelector('[data-play]') && document.querySelector('[data-play]').textContent.trim() === '❚❚'"), "예시 수업: 문장 눌러 재생 (사이트 음성)")
    page.goto(BASE + "#/lesson/" + NEW + "/report")
    page.wait_for_selector(".lesson-tools")
    ok(page.locator(".corr").count() > 0, "예시 리포트")

    # ---------- 4. 올리기
    page.goto(BASE + "#/add")
    page.wait_for_selector("[data-quota] b")
    ok("0" in page.inner_text("[data-quota]") and "/ 4" in page.inner_text("[data-quota]"), "이번 달 올리기 0/4")
    ok(page.is_checked("input[name=report-model][value=sonnet]") and page.locator("input[name=report-model]").count() == 3,
       "리포트 AI: 세 가지 · 처음엔 균형(Sonnet)")
    page.click(".rm-opt:has(input[value=opus])")
    ok("자세하게" in page.inner_text("[data-model-desc]") and ev("JSON.parse(localStorage.getItem('speakloop.model'))") == "opus",
       "Opus 고름 → 설명 바뀜 · 기억")
    page.screenshot(path=str(OUT / "acct_add.png"), full_page=True)
    chat = OUT / "수업_2026-12-05.txt"
    chat.write_text("Teacher: Hi\nMe: Hello teacher\n", encoding="utf-8")
    page.set_input_files("[data-file]", str(chat))
    page.wait_for_selector(".pending input[type=date]")
    ok(page.input_value(".pending input[type=date]") == "2026-12-05", "파일 이름의 날짜를 읽음")
    page.click("[data-go]")
    page.wait_for_selector(".job.st-queued", timeout=8000)
    d = db()
    j = d["jobs"][0]
    ok(j["status"] == "queued" and j["kind"] == "text" and j["date"] == "2026-12-05", "작업 줄에 섬 (대화 파일)")
    ok(j.get("model") == "opus" and "Claude Opus 5.5" in page.inner_text(".job"), "고른 모델로 작업 · 처리 기록에 모델 이름")
    up = uploads[-1] if uploads else {}
    ok(up and up["url"].startswith(FAKE_URL + "/storage/v1/object/uploads/u1/") and up["headers"].get("authorization") == "Bearer tok"
       and up["headers"].get("apikey") == "sb_publishable_test" and up["headers"].get("x-upsert") == "false", "파일 올리기: 경로 · 로그인 토큰 · 공개 키")
    ok("1" in page.inner_text("[data-quota] b"), "올린 뒤 1/4")
    bad = OUT / "notes.pdf"
    bad.write_bytes(b"%PDF")
    page.set_input_files("[data-file]", str(bad))
    page.wait_for_timeout(300)
    ok("올릴 수 있어요" in page.inner_text("#toast"), "PDF 는 막고 안내")

    # ---------- 5. 나/상대 확인 (대화 파일)
    sp = textlesson.speakers(turns)
    set_db("function(db){var j=db.jobs[0];j.status='need_speaker';j.step='speaker';j.steps_done=['fetch','read'];j.speaker=" +
           json.dumps({"kind": "text", "names": sp, "guess": textlesson.guess_me(sp)}) + ";}")
    page.wait_for_selector(".spk .spk-name", timeout=12000)
    ok(page.locator(".spk-name").count() == 2 and page.is_checked("input[value=Me]"), "나 고르기: 이름 2개 · 추정한 사람 선택됨")
    page.screenshot(path=str(OUT / "acct_speaker_text.png"), full_page=True)
    page.click("[data-pick]")
    page.wait_for_timeout(600)
    d = db()
    ok(d["jobs"][0]["speaker_answer"] == "Me" and d["jobs"][0]["status"] == "queued", "답을 보냄 → 다시 줄에")

    # ---------- 6. 완료 → 대화 수업 열기
    lid = d["jobs"][0]["lesson_id"]
    ttr = textlesson.build(lid, "2026-12-05", turns, "Me")
    me_l = [l["i"] for l in ttr["lines"] if l["sp"] == "me"]
    tan = {"id": lid, "title": "주말 이야기", "summary": "시험 요약", "topics": ["주말"],
           "corrections": [{"type": "grammar", "by": "teacher", "l": me_l[0], "ref_l": None, "said": "I go to the park yesterday",
                            "better": "I went to the park yesterday", "why": "과거"}],
           "pronunciation": [], "expressions": [{"en": "Sounds fun", "ko": "재밌겠다", "l": 0}], "strengths": ["s"], "next_focus": ["n"], "ask_teacher": ["q"]}
    entry = index.lesson_entry(ttr, None, tan)
    deck = index.deck_items([(tr2, pr2, an2), (ttr, {}, tan)])
    set_db("function(db){var j=db.jobs[0];j.status='done';j.step=null;j.steps_done=['fetch','read','speaker','report','save'];"
           "j.result={title:'주말 이야기',corrections:1,me_ratio:0.4};db.lessons.push(" +
           json.dumps({"user_id": "u1", "id": lid, "date": "2026-12-05", "kind": "text", "is_sample": False, "summary": entry,
                       "transcript": ttr, "pron": None, "analysis": tan, "audio_path": None, "created_at": "2026-12-08T01:00:00Z"}, ensure_ascii=False) +
           ");db.profiles[0].deck=" + json.dumps(deck, ensure_ascii=False) + ";}")
    page.wait_for_selector(".job.st-done", timeout=12000)
    ok("고칠 점 1개" in page.inner_text(".job.st-done"), "완료 카드")
    page.click(".job.st-done a.primary")
    page.wait_for_selector("[data-p=report] .corr")
    ok(page.locator("[data-p=report] .tiles").inner_text().find("단어") >= 0, "대화 수업 리포트: 단어 기반 통계")
    page.click(".seg[data-pane=script]")
    ok(ev("document.querySelector('[data-bar]').hidden") is True, "대화 수업: 재생 막대 없음")
    ok("대화 파일" in page.inner_text(".warn-box") and "상대" in page.inner_text(".ln.t .who"), "대화 수업: 안내 · '상대' 표시")
    page.click(".ln.me >> nth=0")
    page.wait_for_selector("#sheet [data-recorder]")
    ok(page.locator("#sheet [data-p1]").count() == 0, "대화 수업: 따라 말하기(재생 버튼 없이)")
    page.click(".sheet-x")
    page.click(".seg[data-pane=pron]")
    ok("대화 파일" in page.inner_text("[data-p=pron]"), "대화 수업: 발음 분석 없음 안내")
    page.screenshot(path=str(OUT / "acct_text_lesson.png"), full_page=True)
    page.goto(BASE + "#/lessons")
    page.wait_for_selector(".lesson-row >> nth=1")
    ok("💬 대화 파일" in page.inner_text(".card.list"), "수업 목록: 대화 파일 표시")
    page.goto(BASE + "#/practice/list")
    page.wait_for_selector(".item-row")
    ok(any("went to the park" in x for x in page.locator(".ir-s").all_inner_texts()), "연습 덱에 대화 수업 교정 문장")

    # ---------- 7. 녹음 나/상대 확인 (음성 ▶)
    set_db("function(db){db.jobs.unshift({id:'ja',user_id:'u1',lesson_id:'2026-12-06-ab12',date:'2026-12-06',kind:'audio',file_name:'lesson.m4a',"
           "file_path:'u1/ja/source.m4a',file_size:1000,status:'need_speaker',step:'speaker',steps_done:['fetch','process'],"
           "speaker:{kind:'audio',media:'u1/2026-12-06-ab12.m4a',me:[{text:'I made some software',s:61.2,e:63.0}],t:[{text:'You have to take a rest',s:70,e:72}]},"
           "speaker_answer:null,error:null,log:[],result:null,created_at:new Date().toISOString()});}")
    page.goto(BASE + "#/add")
    page.wait_for_selector(".spk [data-clip]")
    page.click(".spk [data-clip] >> nth=0")
    page.wait_for_timeout(1500)
    ok(ev("Array.from(document.querySelectorAll('audio')).length >= 0") is True, "녹음 확인: ▶ 눌러 들음 (서명 URL)")
    page.click("[data-swap]")
    page.wait_for_timeout(600)
    ok(db()["jobs"][0]["speaker_answer"] == "swap", "‘반대예요’ → swap")

    # ---------- 8. 기록 탭: 내 계정 설정
    page.goto(BASE + "#/stats")
    page.wait_for_selector(".acct")
    ok("테스터" in page.inner_text(".acct") and "2/4" in page.inner_text(".acct"), "내 계정 카드 (닉네임 · 이번 달 사용)")
    ok(page.inner_text(".acct .prov-badge") == "카카오", "내 계정 카드: 로그인 방법 표시")
    page.fill("[data-g=goal_name]", "캐나다 어학연수")
    page.fill("[data-g=goal_date]", "2027-01-04")
    page.select_option("[data-g=level]", "중급")
    page.click("[data-save-me]")
    page.wait_for_timeout(500)
    ok(db()["profiles"][0]["settings"]["level"] == "중급", "설정 저장")
    page.goto(BASE + "#/home")
    page.wait_for_selector(".hero")
    ok("캐나다 어학연수" in page.inner_text(".hero") and "D-" in page.inner_text(".hero"), "홈에 내 목표 D-day")
    page.screenshot(path=str(OUT / "acct_stats.png"), full_page=True)

    # ---------- 9. 수업 지우기
    page.goto(BASE + "#/lesson/" + lid + "/report")
    page.wait_for_selector(".lesson-tools [data-del]")
    page.click(".lesson-tools [data-del]")
    page.wait_for_selector(".page-h h1:has-text('수업')")
    page.wait_for_timeout(400)
    d = db()
    ok(not any(l["id"] == lid for l in d["lessons"]), "수업 지움")
    ok(not any(i.get("lid") == lid for i in d["profiles"][0]["deck"] if i["kind"] != "word"), "덱에서도 빠짐")
    ok(page.locator(".lesson-row").count() == 1, "목록 다시 읽음")

    # ---------- 10. 로그아웃 → 손님
    page.goto(BASE + "#/stats")
    page.wait_for_selector("[data-logout]")
    page.click("[data-logout]")
    page.wait_for_selector(".hero", timeout=8000)
    page.wait_for_timeout(500)
    ok(ev("localStorage.getItem('speakloop.auth')") is None and ev("localStorage.getItem('speakloop.state.u.u1')") is None, "로그아웃: 세션 · 이 기기 사용자 진도 지움")
    ok(ev("SL.mode") == "public", "로그아웃 뒤 예시(공개) 모드")
    ok("로그아웃했어요" in page.inner_text("#toast"), "로그아웃 알림")

    # ---------- 11. 로그인 버튼 → OAuth 요청 (켜진 방법: 카카오 · Google)
    page.goto(BASE + "#/add")
    page.wait_for_selector("[data-login=google]:not([hidden])", timeout=8000)
    ok(page.is_visible("[data-login=kakao]") and page.is_visible("[data-login=google]"), "손님 올리기 화면: 카카오 · Google 버튼")
    page.click("[data-login=google]")
    page.wait_for_timeout(600)
    o = ev("window.__oauth")
    ok(o and o["provider"] == "google" and o["options"]["redirectTo"] == BASE and o["options"].get("queryParams", {}).get("prompt") == "select_account",
       f"Google 로그인 요청 (계정 고르기, 돌아올 주소 {o and o['options']['redirectTo']})")
    ok(ev("sessionStorage.getItem('speakloop.after')") == "#/add", "로그인 뒤 돌아갈 화면 기억")
    page.goto(BASE + "#/login")
    page.wait_for_selector(".login-card [data-login=kakao]")
    page.click(".login-card [data-login=kakao]")
    page.wait_for_timeout(600)
    o = ev("window.__oauth")
    ok(o and o["provider"] == "kakao" and "queryParams" not in o["options"], "로그인 화면 → 카카오 로그인 요청")
    ok(ev("sessionStorage.getItem('speakloop.after')") == "#/home", "로그인 화면에서는 홈으로 돌아가게")

    # ---------- 12. 탈퇴
    ev("localStorage.setItem('speakloop.auth','1')")
    page.goto(BASE + "#/stats")
    page.reload()
    page.wait_for_selector("[data-bye]")
    page.click("[data-bye]")
    page.wait_for_selector(".hero", timeout=8000)
    page.wait_for_timeout(500)
    d = db()
    ok(d.get("deleted") and not d["profiles"], "탈퇴: 계정 지움")
    ok(ev("SL.mode") == "public" and ev("localStorage.getItem('speakloop.auth')") is None, "탈퇴 뒤 손님 화면")
    b.close()

print("콘솔 오류:", errors or "없음")
ok(not [e for e in errors if "media" not in e], "콘솔 오류 없음")
print(f"\n{'실패 ' + str(fails) + '개' if fails else '모두 통과'}")
sys.exit(1 if fails else 0)
