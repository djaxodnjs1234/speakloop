"""교정 리포트 쓰기: 고른 AI 프로그램(Claude Code · ChatGPT Codex)에 수업 글을 주고 analysis.json 을 받는다.

  uv run pipeline/report.py 2026-12-04 [--engine claude|codex]   # 리포트 쓰기 (기본: 스튜디오 설정의 AI)
  uv run pipeline/report.py --prompt 2026-12-04                  # AI 에게 보낼 글만 출력 (/analyze-lesson 용)
  uv run pipeline/report.py --status                             # AI 프로그램별 설치·로그인 상태 (JSON)
  uv run pipeline/report.py --test codex                         # 짧은 질문으로 연결 확인

AI 가 파일을 직접 쓰지 않는다. 글을 넣고 JSON 을 받아 여기서 검사(validate.check)한 뒤 저장한다.
검사에 걸리면 오류 목록을 붙여 최대 2번 다시 묻는다. 실패하면 'ERROR: <한국어 안내>' 줄을 찍고 2로 끝난다.
AI 는 빈 임시 폴더에서 실행해 저장소 파일을 읽지 않는다.

엔진을 더하거나 바꾸면: settings.ENGINE_IDS, 사이트의 '사용한 모델'(#/about)·'내 Mac에 설치하기'(#/install)·
시작하기 화면, README 표를 함께 고친다.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LESSONS, ROOT, WORK, log, write_json  # noqa: E402
import dump  # noqa: E402
import index  # noqa: E402
import settings  # noqa: E402
import validate  # noqa: E402

TIMEOUT = 25 * 60
TRIES = 3
EXTRA_PATHS = ["~/.local/bin", "~/.claude/local", "/opt/homebrew/bin", "/usr/local/bin"]

ENGINES: dict[str, dict] = {
    "claude": {
        "label": "Claude", "model": "Claude Opus 5.5", "bin": "claude",
        "account": "Claude 유료 구독(Pro 이상)",
        "install": "curl -fsSL https://claude.ai/install.sh | bash",
        "login": "claude auth login",
    },
    "codex": {
        "label": "ChatGPT", "model": "Codex (ChatGPT 계정의 기본 모델)", "bin": "codex",
        "account": "ChatGPT 유료 요금제(Plus 이상)",
        "install": "brew install --cask codex",
        "login": "codex login",
    },
}
assert tuple(ENGINES) == settings.ENGINE_IDS


USAGE: list[dict] = []  # 이번 실행에서 AI 를 부른 기록 (Claude 만: 토큰·API 기준 금액)


class ReportError(Exception):
    def __init__(self, kind: str, msg: str):
        super().__init__(msg)
        self.kind = kind


def env() -> dict:
    e = os.environ.copy()
    e["PATH"] = os.pathsep.join([str(Path(p).expanduser()) for p in EXTRA_PATHS] + [e.get("PATH", "")])
    e.setdefault("NO_COLOR", "1")
    return e


def find_bin(eid: str) -> str | None:
    return shutil.which(ENGINES[eid]["bin"], path=env()["PATH"])


def command(eid: str, exe: str, outfile: Path) -> list[str]:
    if eid == "claude":
        # 도구 없이 글만 주고받는다. 모델은 사이트에 적은 것과 같게 고정.
        return [exe, "-p", "--model", "claude-opus-5-5", "--tools", "", "--no-session-persistence", "--output-format", "json"]
    if eid == "codex":
        # stdin 전체가 질문('-'), 읽기 전용, 기록 남기지 않음, 마지막 답만 파일로
        return [exe, "exec", "--skip-git-repo-check", "--sandbox", "read-only", "--ephemeral", "-o", str(outfile), "-"]
    raise KeyError(eid)


def classify(text: str) -> str:
    t = text.lower()
    if any(k in t for k in ("usage limit", "rate limit", "limit reached", "quota", "429", "credit balance", "too many requests")):
        return "limit"
    if any(k in t for k in ("not logged in", "log in", "login", "sign in", "signin", "unauthorized", "401",
                            "authenticat", "credentials", "expired")):
        return "login"
    return "failed"


def message(eid: str, kind: str, detail: str = "") -> str:
    name = ENGINES[eid]["label"]
    return {
        "not_installed": f"{name} 프로그램이 이 Mac에 없어요. 시작하기 화면에서 [설치]를 눌러 주세요.",
        "login": f"{name}에 로그인되어 있지 않거나 로그인이 만료됐어요. 시작하기 화면에서 [로그인]을 누른 뒤 '다시 시도'를 눌러 주세요.",
        "limit": f"{name} 사용량 한도에 걸렸어요. 잠시 뒤(보통 몇 시간 안) '다시 시도'를 눌러 주세요.",
        "timeout": f"{name}의 답이 {TIMEOUT // 60}분 안에 오지 않았어요. '다시 시도'를 눌러 주세요.",
    }.get(kind, f"{name}가 답하지 못했어요. {detail}".strip())


def ask(eid: str, prompt: str, timeout: int = TIMEOUT) -> str:
    exe = find_bin(eid)
    if not exe:
        raise ReportError("not_installed", message(eid, "not_installed"))
    with tempfile.TemporaryDirectory(prefix="speakloop-") as tmp:
        out = Path(tmp) / "answer.txt"
        try:
            p = subprocess.run(command(eid, exe, out), input=prompt, cwd=tmp, env=env(),
                               capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            raise ReportError("timeout", message(eid, "timeout")) from None
        text = out.read_text(encoding="utf-8") if out.exists() and out.stat().st_size else p.stdout
        failed = p.returncode != 0
        if eid == "claude":  # --output-format json: 답(result)과 토큰 사용량(usage)
            try:
                j = json.loads(p.stdout)
                u = j.get("usage") or {}
                USAGE.append({"input": u.get("input_tokens", 0), "cache_write": u.get("cache_creation_input_tokens", 0),
                              "cache_read": u.get("cache_read_input_tokens", 0), "output": u.get("output_tokens", 0),
                              "thinking": (u.get("output_tokens_details") or {}).get("thinking_tokens", 0),
                              "usd": j.get("total_cost_usd"), "sec": round((j.get("duration_ms") or 0) / 1000)})
                text = j.get("result") or ""
                failed = failed or bool(j.get("is_error"))
            except (json.JSONDecodeError, AttributeError):
                pass
        if failed or not text.strip():
            both = (p.stdout or "") + "\n" + (p.stderr or "")
            tail = " ".join(both.split())[-200:]
            log(f"{ENGINES[eid]['label']} 종료 코드 {p.returncode}: {tail}")
            kind = classify(both)
            raise ReportError(kind, message(eid, kind, tail))
        return text


def extract_json(text: str) -> dict:
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.M)
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b <= a:
        raise ValueError("답에서 JSON 을 찾지 못함 — `{` 로 시작하는 JSON 하나만 출력할 것")
    try:
        obj = json.loads(t[a:b + 1])
    except json.JSONDecodeError as e:
        raise ValueError(f"JSON 문법 오류: {e}") from None
    if not isinstance(obj, dict):
        raise ValueError("JSON 객체({…})가 아님")
    return obj


def build_prompt(lid: str, s: dict | None = None) -> str:
    tpl = (ROOT / "pipeline" / "report_prompt.md").read_text(encoding="utf-8")
    tpl = "\n".join(l for l in tpl.splitlines() if not l.startswith("(report.py"))
    rules = tpl.replace("{{LEARNER}}", settings.learner_text(s)).replace("{{ID}}", lid)
    rules = re.sub(r"\n{3,}", "\n\n", rules)
    return (rules.strip() + "\n\n## 출력\n"
            f"위 형식의 JSON 객체 하나만 출력한다. 설명·인사말·코드 블록 표시(```) 없이 `{{` 로 시작해 `}}` 로 끝낸다. "
            f"\"id\" 는 \"{lid}\".\n\n## 수업 스크립트\n" + dump.render(lid))


def usage_summary(lid: str) -> None:
    """Claude 를 부른 기록을 로그에 한 줄로 남기고 work/<id>/report_usage.json 에 저장한다(공개 안 됨)."""
    if not USAGE:
        return
    t = {k: sum(u.get(k) or 0 for u in USAGE) for k in ("input", "cache_write", "cache_read", "output", "thinking", "usd", "sec")}
    tin = t["input"] + t["cache_write"] + t["cache_read"]
    log(f"토큰 사용: 보낸 글 {tin:,} · 받은 글 {t['output']:,}(생각 {t['thinking']:,} 포함) · {len(USAGE)}번 호출 · {t['sec']}초"
        f" · API 요금으로 치면 약 ${t['usd']:.2f} (구독은 추가 요금 없이 사용량 한도에서 빠짐)")
    write_json(WORK / lid / "report_usage.json", {"calls": USAGE, "total": t}, pretty=True)


def write_report(lid: str, eid: str) -> dict:
    USAGE.clear()
    try:
        return _write_report(lid, eid)
    finally:
        try:
            usage_summary(lid)
        except Exception as e:  # noqa: BLE001 — 기록 실패로 리포트를 망치지 않게
            log(f"(토큰 기록 실패: {e})")


def _write_report(lid: str, eid: str) -> dict:
    if not (LESSONS / lid / "transcript.json").exists():
        raise ReportError("failed", f"수업 {lid} 의 받아 적기 결과가 없어요.")
    path = LESSONS / lid / "analysis.json"
    before = path.read_bytes() if path.exists() else None
    base = build_prompt(lid)
    prompt, name = base, ENGINES[eid]["label"]
    errs: list[str] = []
    for n in range(1, TRIES + 1):
        log(f"{name}에게 리포트를 부탁하는 중… ({n}/{TRIES}, 몇 분 걸려요)")
        text = ask(eid, prompt)
        obj = None
        try:
            obj = extract_json(text)
            obj["id"] = lid
            write_json(path, obj, pretty=True)
            errs = validate.check(lid)
        except ValueError as e:
            errs = [str(e)]
        if not errs:
            index.rebuild()
            log(f"✓ 리포트 완성: 교정 {len(obj['corrections'])} · 발음 {len(obj['pronunciation'])} · 표현 {len(obj['expressions'])}")
            return obj
        log(f"검사에서 문제 {len(errs)}개 → 고쳐 달라고 다시 부탁: {errs[0][:80]}")
        prev = json.dumps(obj, ensure_ascii=False) if obj is not None else text[:20000]
        prompt = (base + "\n\n## 이전 답의 문제 (검사 결과)\n" + "\n".join("- " + e for e in errs[:40]) +
                  "\n\n## 이전 답\n" + prev + "\n\n위 문제를 모두 고친 JSON 전체를 다시 출력한다.")
    # 끝내 통과 못 함 → 원래 상태로 되돌린다 (깨진 리포트로 수업 목록이 망가지지 않게)
    if before is None:
        path.unlink(missing_ok=True)
    else:
        path.write_bytes(before)
    raise ReportError("invalid", f"{name}가 쓴 리포트가 {TRIES}번 모두 검사를 통과하지 못했어요. '다시 시도'를 눌러 주세요. ({errs[0][:80]})")


def _run(cmd: list[str], timeout: int = 20) -> subprocess.CompletedProcess | None:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env(), cwd=tempfile.gettempdir())
    except (OSError, subprocess.TimeoutExpired):
        return None


def status() -> dict:
    """엔진별 {label, model, account, installed, logged_in(True/False/None=모름), expires}"""
    out = {}
    for eid, e in ENGINES.items():
        exe = find_bin(eid)
        st = {"label": e["label"], "model": e["model"], "account": e["account"], "installed": bool(exe),
              "logged_in": None, "expires": None}
        if exe and eid == "claude":
            p = _run([exe, "auth", "status"])
            if p and p.stdout.strip().startswith("{"):
                try:
                    j = json.loads(p.stdout)
                    st["logged_in"] = bool(j.get("loggedIn"))
                    st["expires"] = (j.get("loginExpiresAt") or "")[:10] or None
                except json.JSONDecodeError:
                    pass
        elif exe and eid == "codex":
            p = _run([exe, "login", "status"])
            if p is not None:
                st["logged_in"] = p.returncode == 0
        out[eid] = st
    return out


def test(eid: str) -> dict:
    try:
        text = ask(eid, "연결 확인이에요. 다른 말 없이 OK 라고만 답해 주세요.", timeout=120)
    except ReportError as e:
        return {"ok": False, "kind": e.kind, "message": str(e)}
    ok = "ok" in text.lower()
    return {"ok": ok, "kind": None if ok else "failed",
            "message": "연결됐어요" if ok else message(eid, "failed", text.strip()[:80])}


def main() -> None:
    ap = argparse.ArgumentParser(description="교정 리포트 쓰기")
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--engine", choices=list(ENGINES))
    ap.add_argument("--prompt", action="store_true", help="AI 에게 보낼 글만 출력")
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--test", choices=list(ENGINES))
    a = ap.parse_args()
    if a.status:
        print(json.dumps(status(), ensure_ascii=False))
        return
    if a.test:
        print(json.dumps(test(a.test), ensure_ascii=False))
        return
    if not a.ids:
        ap.error("수업 id 를 적어 주세요 (예: 2026-12-04)")
    if a.prompt:
        for lid in a.ids:
            print(f"# 리포트 파일: {LESSONS / lid / 'analysis.json'}\n")
            print(build_prompt(lid))
        return
    eid = a.engine or settings.load()["engine"]
    for lid in a.ids:
        try:
            write_report(lid, eid)
        except ReportError as e:
            print("ERROR: " + str(e), flush=True)
            sys.exit(2)


if __name__ == "__main__":
    main()
