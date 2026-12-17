"""로그인 전(공개 사이트) 화면 시험: 첫 화면(#/intro) → 1분 둘러보기(실제 화면을 옮겨 다님) → 미리 보기 → 사용법 → 로그인 흐름,
콘솔 오류 없이 각 화면이 그려지는지, 예시 안내 · 약관.
켜진 로그인 방법(/auth/v1/settings)과 로그인 이동(/auth/v1/authorize)은 가로채서 실제 Supabase · 카카오 · Google 로 가지 않는다."""
import json
import sys
import tempfile
from urllib.parse import parse_qs, urlparse
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8791/"  # 먼저: uv run pipeline/serve.py 8791
OUT = Path(tempfile.gettempdir()) / "speakloop-shots"
OUT.mkdir(exist_ok=True)
errors, fails = [], 0


def ok(c, m):
    global fails
    print(("✓ " if c else "✗ ") + m, flush=True)
    fails += 0 if c else 1


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True)
    ctx = b.new_context(viewport={"width": 420, "height": 900}, locale="ko-KR")
    PROV = {"google": False}   # 시험 중에 Google 을 켰다 껐다
    authorize = []

    def supa(route):
        u = route.request.url
        if "/auth/v1/settings" in u:
            return route.fulfill(status=200, content_type="application/json",
                                 headers={"Access-Control-Allow-Origin": "*"},
                                 body=json.dumps({"external": {"kakao": True, "google": PROV["google"], "email": False}}))
        if "/auth/v1/authorize" in u:
            authorize.append(u)
            return route.fulfill(status=200, content_type="text/html", body="<p>login</p>")
        route.abort()
    ctx.route("https://*.supabase.co/**", supa)
    page = ctx.new_page()
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))

    def go(h, wait=".page-h, .hero, .lesson-head"):
        page.goto(BASE + h)
        page.wait_for_selector(wait, timeout=8000)
        page.wait_for_timeout(400)

    # ---------- 첫 화면: 주소 없이 열면 홈이 아니라 #/intro
    page.goto(BASE)
    page.wait_for_selector(".intro", timeout=8000)
    page.wait_for_timeout(400)
    t = page.inner_text("#view")
    ok("올리기만 하면 복습이 돼요" in t and page.locator(".intro-flow li").count() == 3, "첫 화면: 한 줄 소개 · 하는 일 3가지")
    ok(not page.is_visible(".tabbar"), "첫 화면: 아래 메뉴 숨김")
    ok(page.is_visible(".intro [data-tour]") and "1분 둘러보기" in page.inner_text(".intro [data-tour]"), "첫 화면: 1분 둘러보기 버튼")
    ok(page.is_visible(".intro [data-login=kakao]") and not page.is_visible(".intro [data-login=google]"),
       "첫 화면: 켜진 로그인만 (카카오 O · Google 꺼짐 X)")
    ok(page.locator(".intro-skip[href='#/home']").count() == 1 and page.locator(".intro-foot a[href='#/privacy']").count() == 1
       and page.locator(".intro-foot a[href='#/terms']").count() == 1, "첫 화면: 그냥 둘러보기 · 처리방침 · 약관")
    ok(all(n in page.inner_text(".intro-credit") for n in ("엄태원", "김건우", "박준석")), "첫 화면: 만든 사람")
    ok("필리핀" not in page.content(), "'필리핀' 문구 없음")
    page.screenshot(path=str(OUT / "guest_intro.png"))

    # ---------- 1분 둘러보기: 실제 화면을 옮겨 다니며 한 곳씩 밝힘
    n = page.evaluate("SL.Tour.steps().length")
    ok(5 <= n and n * page.evaluate("SL.Tour.STEP_MS") <= 60000, f"둘러보기: {n}단계 · 1분 안")
    page.click(".intro [data-tour]")
    want = page.evaluate("SL.Tour.steps().map(function (s) { return s.go; })")
    page.wait_for_function("SL.Tour.index() === 0")
    page.wait_for_selector(".tour-spot:not([hidden])", timeout=9000)
    ok(page.evaluate("location.hash") == want[0] and page.is_visible(".tabbar"), "1단계: 수업 목록으로 옮겨 감 (메뉴 다시 보임)")
    page.wait_for_function("SL.Tour.index() === 1", timeout=10000)
    ok(True, "시간이 지나면 저절로 다음 단계")
    seen = []
    for i in range(1, n):
        page.wait_for_function(f"SL.Tour.index() === {i}")
        page.wait_for_selector(".tour-spot:not([hidden])", timeout=9000)
        page.wait_for_timeout(500)
        g = page.evaluate("""() => { const s = document.querySelector('.tour-spot').getBoundingClientRect(), b = document.querySelector('.tour-bub').getBoundingClientRect();
          return { hash: location.hash, w: s.width, h: s.height, cover: !(b.bottom <= s.top || b.top >= s.bottom || b.right <= s.left || b.left >= s.right) }; }""")
        seen.append(g["hash"] == want[i] and g["w"] > 40 and g["h"] > 30 and not g["cover"])
        if i == 1:
            ok(page.locator(".tour-bub [data-tour-act]").count() == 1, "2단계: '이 문장 듣기' 버튼")
            page.click("[data-tour-act]")
            page.wait_for_timeout(300)
            ok(page.get_attribute("[data-tour-pause]", "aria-label") == "계속", "듣기를 누르면 둘러보기가 멈춤")
            page.screenshot(path=str(OUT / "guest_tour_script.png"))
        page.click("[data-tour-next]")
    ok(all(seen), f"단계마다 그 화면으로 옮겨 가고 밝힌 곳을 설명 상자가 가리지 않음 {seen}")
    page.wait_for_selector(".tour-end", timeout=5000)
    ok(page.is_visible(".tour-end [data-login=kakao]") and page.locator(".tour-end [data-tour-again]").count() == 1, "마지막: 로그인 · 다시 보기 · 직접 둘러보기")
    page.screenshot(path=str(OUT / "guest_tour_end.png"))
    page.click("[data-tour-again]")
    page.wait_for_function("SL.Tour.index() === 0")
    ok(page.evaluate("location.hash") == want[0], "다시 보기 → 처음부터")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    ok(page.locator(".tour").count() == 0 and not page.evaluate("SL.Tour.active()"), "Esc → 끝냄")
    page.click(".demo-bar [data-tour]")
    page.wait_for_function("SL.Tour.index() === 0")
    page.go_back()
    page.wait_for_timeout(500)
    ok(page.locator(".tour").count() == 0, "둘러보는 중 뒤로 가기 → 조용히 끝냄")

    go("#/home")
    ok(page.locator("[data-welcome]").count() == 0 and page.locator(".demo-bar").count() == 1, "홈: 환영 카드 대신 미리 보기 막대")
    ok("D-" not in page.inner_text(".hero"), "홈: D-day 없음 (공개 사이트)")
    ok("미리 보기" in page.inner_text(".demo-bar") and page.locator(".demo-bar [data-tour]").count() == 1
       and page.locator(".demo-bar a[href='#/login']").count() == 1, "미리 보기 막대: 1분 둘러보기 · 로그인")
    page.screenshot(path=str(OUT / "guest_home.png"), full_page=True)

    go("#/guide")
    t = page.inner_text("#view")
    ok(page.locator(".guide-steps > li").count() == 6 and "예시 리포트 보기" in t and "자주 묻는 것" in t, "사용법: 6단계 · 예시 링크 · 자주 묻는 것")
    ok(page.locator(".cta-card [data-login=kakao]").count() == 1, "사용법 끝: 로그인으로 시작")
    ok(page.locator(".guide-tour[data-tour]").count() == 1, "사용법 맨 위: 1분 둘러보기")
    page.screenshot(path=str(OUT / "guest_guide.png"), full_page=True)
    page.click("a[href='#/lesson/2026-11-20/report']")
    page.wait_for_selector("[data-p=report] .corr", timeout=8000)
    ok(True, "사용법 → 예시 리포트로 이동")

    go("#/lessons")
    ok(page.locator(".lesson-row").count() >= 5 and page.locator(".demo-bar").count() == 1, "수업 목록 + 예시 막대")
    ok("예시 수업" in page.inner_text(".page-h"), "수업 설명: 예시 수업")

    go("#/lesson/2026-11-20/report", ".lesson-head")
    page.wait_for_selector("[data-p=report] .tiles")
    ok(page.locator(".lesson-tools").count() == 0, "공개 수업에는 지우기 없음")
    ok(page.locator("[data-p=report] .cta-card [data-login]").count() >= 1, "예시 리포트 끝: 내 수업으로 해 보기 (로그인)")
    ok(page.locator("[data-bar]").count() == 1, "플레이어 막대")

    go("#/add")
    t = page.inner_text("#view")
    ok("대화 파일" in t and "로그인하면 바로 올릴 수 있어요" in t and page.is_visible("[data-login=kakao]"), "수업 추가: 손님 → 로그인 안내")
    page.screenshot(path=str(OUT / "guest_add.png"), full_page=True)

    go("#/stats")
    t = page.inner_text("#view")
    ok("내 계정" not in t and "내보내기" not in t and "개인정보 처리방침" not in t, "기록: 통계만 (설정은 따로)")
    ok(page.locator(".tab.is-active[data-tab=stats]").count() == 1, "기록 탭 켜짐")
    page.click(".tab[data-tab=settings]")
    page.wait_for_selector("[data-export]", timeout=8000)
    t = page.inner_text("#view")
    ok("#/settings" in page.url and page.locator(".tab.is-active[data-tab=settings]").count() == 1
       and page.locator(".tab.is-active").count() == 1, "설정: 아래 메뉴의 따로 된 탭")
    ok("연습한 날" not in t and page.locator(".page-h .icon-btn").count() == 0, "설정: 기록 숫자 없음 · 뒤로 버튼 없는 첫 화면")
    ok("개인정보 처리방침" in t and "이용약관" in t, "설정: 약관 링크")
    ok("내 Mac과 연결하기" not in t and "내 Mac에 설치" not in t, "설정: Mac 연결 · 설치 링크 숨김")
    ok("내 계정" in t and page.locator(".acct [data-login=kakao]").count() == 1, "설정: 계정 카드 → 로그인 버튼")
    ok(page.locator("[data-set=dailyNew]").count() == 1 and page.locator("[data-mic]").count() == 1, "설정: 연습 설정 · 마이크 확인")

    go("#/privacy")
    t = page.inner_text("#view")
    ok("Anthropic" in t and "국외 이전" in t and "만 14세" in t and "Google" in t and "2026-12-09" in t, "처리방침 내용 (Google 로그인 · 시행일)")
    page.screenshot(path=str(OUT / "privacy.png"), full_page=True)
    go("#/terms")
    ok("이용 한도" in page.inner_text("#view"), "이용약관 내용")
    go("#/delete-account")
    t = page.inner_text("#view")
    ok("회원 탈퇴" in t and "지워지는 것" in t and "로그인할 수 없을 때" in t and page.locator("#view a[href='#/login']").count() >= 1,
       "계정 삭제 방법 (Play 스토어 계정 삭제 URL)")

    go("#/about")
    t = page.inner_text("#view")
    ok("Claude API" in t and all(m in t for m in ("claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5")) and "처리 컴퓨터" in t,
       "어떻게 만드나요: 고를 수 있는 리포트 모델 셋")
    ok("만든 사람" in t and all(n in t for n in ("엄태원", "김건우", "박준석")), "어떻게 만드나요: 만든 사람")

    go("#/practice/today", "#view *")
    page.wait_for_timeout(800)
    ok(page.locator(".pc-lock").count() == 0, "연습 카드: Mac 잠금 안내 없음")

    go("#/start", "#view *")
    ok("/home" in page.url or page.locator(".hero").count() == 1, "#/start (로그인 전) → 홈")

    # 로그인 화면: Google 을 켜면 버튼이 생기고, 누르면 그 방법으로 이동
    PROV["google"] = True
    page.evaluate("sessionStorage.removeItem('speakloop.prov')")
    page.goto(BASE + "#/login")
    page.reload()   # 같은 문서라 기억해 둔 로그인 방법을 지우려면 새로 불러야 함
    page.wait_for_selector(".login-card", timeout=8000)
    page.wait_for_selector(".login-card [data-login=google]:not([hidden])", timeout=8000)
    ok(page.is_visible(".login-card [data-login=kakao]") and page.is_visible(".login-card [data-login=google]"), "로그인 화면: 카카오 · Google")
    ok("예시 수업 1개" in page.inner_text(".login-card") and page.locator(".login-card [data-legal=terms]").count() == 1, "로그인 화면: 받는 것 · 약관")
    page.screenshot(path=str(OUT / "guest_login.png"), full_page=True)
    page.click(".login-card [data-login=google]")
    page.wait_for_timeout(2500)
    qa = parse_qs(urlparse(authorize[-1]).query) if authorize else {}
    ok(qa.get("provider") == ["google"] and qa.get("prompt") == ["select_account"] and qa.get("redirect_to") == [BASE]
       and qa.get("code_challenge_method") == ["s256"], f"Google 로그인으로 이동 (PKCE · 계정 고르기) {list(qa)}")

    b.close()

print("콘솔 오류:", errors or "없음")
ok(not errors, "콘솔 오류 없음")
sys.exit(1 if fails else 0)
