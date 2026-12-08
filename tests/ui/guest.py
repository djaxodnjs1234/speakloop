"""로그인 전(공개 사이트) 화면 시험: 미리 보기 → 사용법 → 로그인 흐름, 콘솔 오류 없이 각 화면이 그려지는지, 예시 안내 · 약관.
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

    go("#/home")
    t = page.inner_text("#view")
    ok("SpeakLoop 둘러보기" in t and "예시" in t, "홈: 둘러보기 안내")
    ok("필리핀" not in page.content(), "홈: '필리핀' 문구 없음")
    ok("D-" not in page.inner_text(".hero"), "홈: D-day 없음 (공개 사이트)")
    ok(page.locator(".wl-guide").count() == 1, "홈: 사용법 보기 버튼")
    ok(page.is_visible(".wl-cta [data-login=kakao]") and not page.is_visible(".wl-cta [data-login=google]"),
       "홈: 켜진 로그인만 (카카오 O · Google 꺼짐 X)")
    page.screenshot(path=str(OUT / "guest_home.png"), full_page=True)
    page.click("[data-welcome-close]")
    page.wait_for_timeout(200)
    ok(page.locator(".demo-bar").count() == 1, "안내를 닫으면 미리 보기 막대")
    ok("미리 보기" in page.inner_text(".demo-bar") and page.locator(".demo-bar a[href='#/guide']").count() == 1
       and page.locator(".demo-bar a[href='#/login']").count() == 1, "미리 보기 막대: 사용법 · 로그인")

    go("#/guide")
    t = page.inner_text("#view")
    ok(page.locator(".guide-steps > li").count() == 6 and "예시 리포트 보기" in t and "자주 묻는 것" in t, "사용법: 6단계 · 예시 링크 · 자주 묻는 것")
    ok(page.locator(".cta-card [data-login=kakao]").count() == 1, "사용법 끝: 로그인으로 시작")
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
    ok("개인정보 처리방침" in t and "이용약관" in t, "기록: 약관 링크")
    ok("내 Mac과 연결하기" not in t and "내 Mac에 설치" not in t, "기록: Mac 연결 · 설치 링크 숨김")
    ok("내 계정" in t and page.locator(".acct [data-login=kakao]").count() == 1, "기록: 계정 카드 → 로그인 버튼")

    go("#/privacy")
    t = page.inner_text("#view")
    ok("Anthropic" in t and "국외 이전" in t and "만 14세" in t and "Google" in t and "2026-12-09" in t, "처리방침 내용 (Google 로그인 · 시행일)")
    page.screenshot(path=str(OUT / "privacy.png"), full_page=True)
    go("#/terms")
    ok("이용 한도" in page.inner_text("#view"), "이용약관 내용")

    go("#/about")
    t = page.inner_text("#view")
    ok("Claude API" in t and all(m in t for m in ("claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5")) and "처리 컴퓨터" in t,
       "어떻게 만드나요: 고를 수 있는 리포트 모델 셋")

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
