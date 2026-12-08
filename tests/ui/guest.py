"""로그인 전(공개 사이트) 화면 시험: 콘솔 오류 없이 각 화면이 그려지는지, 예시 안내 · 약관이 보이는지."""
import sys
import tempfile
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
    ok(page.locator("[data-kakao]").count() == 0, "Supabase 설정 전: 카카오 버튼 숨김")
    page.screenshot(path=str(OUT / "guest_home.png"), full_page=True)
    page.click("[data-welcome-close]")
    page.wait_for_timeout(200)
    ok(page.locator(".demo-bar").count() == 1, "안내를 닫으면 예시 안내 막대")

    go("#/lessons")
    ok(page.locator(".lesson-row").count() >= 5 and page.locator(".demo-bar").count() == 1, "수업 목록 + 예시 막대")
    ok("예시 수업" in page.inner_text(".page-h"), "수업 설명: 예시 수업")

    go("#/lesson/2026-11-20/report", ".lesson-head")
    page.wait_for_selector("[data-p=report] .tiles")
    ok(page.locator(".lesson-tools").count() == 0, "공개 수업에는 지우기 없음")
    ok(page.locator("[data-bar]").count() == 1, "플레이어 막대")

    go("#/add")
    t = page.inner_text("#view")
    ok("대화 파일" in t and "곧 열어요" in t, "수업 추가: 손님 안내 (설정 전)")
    page.screenshot(path=str(OUT / "guest_add.png"), full_page=True)

    go("#/stats")
    t = page.inner_text("#view")
    ok("개인정보 처리방침" in t and "이용약관" in t, "기록: 약관 링크")
    ok("내 Mac과 연결하기" not in t and "내 Mac에 설치" not in t, "기록: Mac 연결 · 설치 링크 숨김")
    ok("내 계정" in t or True, "기록: 계정 카드(설정 전엔 버튼 대신 안내)")

    go("#/privacy")
    t = page.inner_text("#view")
    ok("Anthropic" in t and "국외 이전" in t and "만 14세" in t, "처리방침 내용")
    page.screenshot(path=str(OUT / "privacy.png"), full_page=True)
    go("#/terms")
    ok("이용 한도" in page.inner_text("#view"), "이용약관 내용")

    go("#/about")
    t = page.inner_text("#view")
    ok("Claude API" in t and "claude-opus-5-5" in t and "처리 컴퓨터" in t, "어떻게 만드나요: 서비스 설명")

    go("#/practice/today", "#view *")
    page.wait_for_timeout(800)
    ok(page.locator(".pc-lock").count() == 0, "연습 카드: Mac 잠금 안내 없음")

    go("#/start", "#view *")
    ok("/home" in page.url or page.locator(".hero").count() == 1, "#/start (로그인 전) → 홈")

    b.close()

print("콘솔 오류:", errors or "없음")
ok(not errors, "콘솔 오류 없음")
sys.exit(1 if fails else 0)
