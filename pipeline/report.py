"""교정 리포트 쓰기: 고른 AI 프로그램(Claude Code · ChatGPT Codex)에 수업 글을 주고 analysis.json 을 받는다.

  uv run pipeline/report.py 2026-12-04 [--engine claude|codex]   # 리포트 쓰기 (기본: 스튜디오 설정의 AI)
  uv run pipeline/report.py --prompt 2026-12-04                  # AI 에게 보낼 글만 출력 (/analyze-lesson 용)
  uv run pipeline/report.py --status                             # AI 프로그램별 설치·로그인 상태 (JSON)
  uv run pipeline/report.py --test codex                         # 짧은 질문으로 연결 확인
  uv run pipeline/report.py 2026-12-04 --engine api              # Claude API(ANTHROPIC_API_KEY)로 쓰기 — 서비스(카카오 계정)용

AI 가 파일을 직접 쓰지 않는다. 글을 넣고 JSON 을 받아 여기서 검사(validate.check)한 뒤 저장한다.
검사에 걸리면 오류 목록을 붙여 최대 2번 다시 묻는다. 실패하면 'ERROR: <한국어 안내>' 줄을 찍고 2로 끝난다.
AI 는 빈 임시 폴더에서 실행해 저장소 파일을 읽지 않는다.

엔진을 더하거나 바꾸면: settings.ENGINE_IDS, 사이트의 '사용한 모델'(#/about)·'내 Mac에 설치하기'(#/install)·
시작하기 화면, README 표를 함께 고친다.
'api' 엔진(API)은 스튜디오에서 고르는 엔진이 아니라 서비스 워커(service.py) 전용이다. 구독 계정(claude -p)은 개인용이라
다른 사람의 수업을 처리하는 서비스에는 쓰지 않는다 (주인 본인 계정만 예외 — service.owner_account).
모델을 바꾸면 API 와 사이트의 '사용한 모델'을 함께 고친다.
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

# 서비스(로그인 계정) 리포트: Claude API (운영자 키). 올리는 사람이 모델을 고른다 (jobs.model → --model).
# 구조화 출력(JSON 스키마)으로 형식을 강제하고 validate.check 로 내용(줄 번호 등)을 검사한다.
# usd: 1M 토큰당 달러 (기록용 어림값): 입력 · 캐시 쓰기 · 캐시 읽기 · 출력.
# fallback: 안전 분류기가 거절하면 서버가 다른 모델로 다시 돌림 — Haiku 5.5 는 지원하지 않아 보내면 안 된다.
# 바꾸면 사이트 about() · 올리기 화면(account.js MODELS) · README · notes/launch.md 비용도 같이.
API_MODELS: dict[str, dict] = {
    "haiku": {"label": "Claude", "model": "Claude Haiku 5.5", "id": "claude-haiku-5-5", "effort": "medium", "fallback": False,
              "usd": {"input": 0.10, "cache_write": 0.125, "cache_read": 0.01, "output": 0.50}},
    "sonnet": {"label": "Claude", "model": "Claude Sonnet 5.5", "id": "claude-sonnet-5-5", "effort": "medium", "fallback": True,
               "usd": {"input": 2.0, "cache_write": 2.5, "cache_read": 0.10, "output": 10.0}},
    "opus": {"label": "Claude", "model": "Claude Opus 5.5", "id": "claude-opus-5-5", "effort": "medium", "fallback": True,
             "usd": {"input": 4.0, "cache_write": 5.0, "cache_read": 0.2, "output": 20.0}},
}
API_DEFAULT = "sonnet"
API: dict = dict(API_MODELS[API_DEFAULT])   # 이번 실행에서 쓸 모델 (main 의 --model 이 바꿈)
ALL_ENGINES = list(ENGINES) + ["api"]


def label(eid: str) -> str:
    return API["label"] if eid == "api" else ENGINES[eid]["label"]


USAGE: list[dict] = []  # 이번 실행에서 AI 를 부른 기록 (Claude 만: 토큰·API 기준 금액)


class ReportError(Exception):
    def __init__(self, kind: str, msg: str):
        super().__init__(msg)
        self.kind = kind


def env() -> dict:
    # PATH 를 먼저 보고, 메뉴 막대 앱처럼 PATH 가 짧을 때를 위해 흔한 설치 위치를 뒤에 붙인다
    # (앞에 두면 PATH 로 고른 프로그램 — 시험의 가짜 claude 등 — 보다 설치 위치가 먼저 잡힌다)
    e = os.environ.copy()
    e["PATH"] = os.pathsep.join([e.get("PATH", "")] + [str(Path(p).expanduser()) for p in EXTRA_PATHS])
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
    name = label(eid)
    if eid == "api":
        return {
            "login": "Claude API 키가 없거나 맞지 않아요.",
            "credit": "Claude API 크레딧(잔액)이 부족해요.",
            "limit": "Claude API 사용량 한도에 걸렸어요. 잠시 뒤 다시 시도해 주세요.",
            "timeout": "Claude API 의 답이 너무 오래 걸렸어요. 다시 시도해 주세요.",
        }.get(kind, f"Claude API 가 답하지 못했어요. {detail}".strip())
    return {
        "not_installed": f"{name} 프로그램이 이 Mac에 없어요. 시작하기 화면에서 [설치]를 눌러 주세요.",
        "login": f"{name}에 로그인되어 있지 않거나 로그인이 만료됐어요. 시작하기 화면에서 [로그인]을 누른 뒤 '다시 시도'를 눌러 주세요.",
        "limit": f"{name} 사용량 한도에 걸렸어요. 잠시 뒤(보통 몇 시간 안) '다시 시도'를 눌러 주세요.",
        "timeout": f"{name}의 답이 {TIMEOUT // 60}분 안에 오지 않았어요. '다시 시도'를 눌러 주세요.",
    }.get(kind, f"{name}가 답하지 못했어요. {detail}".strip())


def schema() -> dict:
    """analysis.json 형식 (report_prompt.md 와 같게). 줄 번호 범위 · 화자 같은 내용 검사는 validate.check 가 한다."""
    import patterns
    line = {"anyOf": [{"type": "integer"}, {"type": "null"}]}
    strs = {"type": "array", "items": {"type": "string"}}

    def obj(props: dict) -> dict:
        return {"type": "object", "additionalProperties": False, "required": list(props), "properties": props}
    return obj({
        "id": {"type": "string"}, "title": {"type": "string"}, "summary": {"type": "string"}, "topics": strs,
        "corrections": {"type": "array", "items": obj({
            "type": {"type": "string", "enum": ["grammar", "vocab", "expression", "pron", "fluency"]},
            "by": {"type": "string", "enum": ["teacher", "claude"]},
            "l": {"type": "integer"}, "ref_l": line,
            "said": {"type": "string"}, "better": {"type": "string"}, "why": {"type": "string"}})},
        "pronunciation": {"type": "array", "items": obj({
            "word": {"type": "string"}, "p": {"type": "string", "enum": list(patterns.ALL) + [""]},
            "by": {"type": "string", "enum": ["teacher", "asr", "model"]},
            "l": {"type": "integer"}, "note": {"type": "string"}})},
        "expressions": {"type": "array", "items": obj({"en": {"type": "string"}, "ko": {"type": "string"}, "l": line})},
        "strengths": strs, "next_focus": strs, "ask_teacher": strs,
    })


def ask_api(messages: list[dict], fmt: dict | None = None, max_tokens: int = 64000):
    """Claude API 한 번 부르기. 반환: (답 글, 답 content 블록 — 다시 물을 때 그대로 돌려줌)."""
    import time
    import anthropic
    t0 = time.time()
    if not os.environ.get("ANTHROPIC_API_KEY"):  # 따로 실행할 때: 루트의 .env 에서 (서비스 워커는 이미 읽어 둠)
        from service import load_env
        load_env()
    client = anthropic.Anthropic(max_retries=4)
    oc: dict = {"effort": API["effort"]}
    if fmt:
        oc["format"] = fmt
    # 안전 분류기가 거절하면 서버가 다른 모델로 다시 돌린다(fallbacks) — 지원하는 모델만
    extra: dict = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"} if API.get("fallback") else {}
    try:
        # 길게 생각하고 길게 쓰므로 스트리밍(시간 초과 방지)
        with client.beta.messages.stream(
            model=API["id"], max_tokens=max_tokens, messages=messages, output_config=oc,
            cache_control={"type": "ephemeral"},  # 검사에 걸려 다시 물을 때 앞부분(규칙 + 스크립트)을 캐시에서 읽음
            **extra,
        ) as stream:
            msg = stream.get_final_message()
    except anthropic.AuthenticationError:
        raise ReportError("login", message("api", "login")) from None
    except anthropic.PermissionDeniedError as e:
        raise ReportError("login", message("api", "login", e.message)) from None
    except anthropic.RateLimitError:
        raise ReportError("limit", message("api", "limit")) from None
    except anthropic.APITimeoutError:
        raise ReportError("timeout", message("api", "timeout")) from None
    except anthropic.APIStatusError as e:  # 400 · 5xx · 529(과부하 — SDK 가 이미 몇 번 다시 시도함)
        if "credit balance" in str(e.message).lower():
            raise ReportError("credit", message("api", "credit")) from None
        raise ReportError("failed", message("api", "failed", f"({e.status_code}) {e.message}"[:200])) from None
    except anthropic.APIConnectionError:
        raise ReportError("failed", message("api", "failed", "인터넷 연결을 확인해 주세요.")) from None
    u = msg.usage
    rec = {"input": u.input_tokens or 0, "cache_write": u.cache_creation_input_tokens or 0,
           "cache_read": u.cache_read_input_tokens or 0, "output": u.output_tokens or 0, "thinking": 0,
           "sec": round(time.time() - t0), "model": msg.model}
    rec["usd"] = round(sum(rec[k] * API["usd"][k] for k in API["usd"]) / 1e6, 4)
    USAGE.append(rec)
    if msg.stop_reason == "refusal":
        raise ReportError("failed", "AI 가 이 수업 글로 리포트 쓰기를 거절했어요. 다른 녹음으로 시도해 주세요.")
    if msg.stop_reason == "max_tokens":
        raise ReportError("failed", "리포트가 너무 길어 중간에 끊겼어요. '다시 시도'를 눌러 주세요.")
    text = "".join(b.text for b in msg.content if b.type == "text")
    if not text.strip():
        raise ReportError("failed", message("api", "failed", "빈 답"))
    return text, msg.content


def ask(eid: str, prompt: str, timeout: int = TIMEOUT) -> str:
    if eid == "api":
        return ask_api([{"role": "user", "content": prompt}], max_tokens=4000)[0]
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
        f" · API 요금으로 치면 약 ${t['usd']:.2f}")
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
    prompt, name = base, label(eid)
    errs: list[str] = []
    turns: list[dict] = []  # API: 이전 답과 검사 결과를 대화로 이어 붙여 다시 묻는다 (앞부분은 캐시에서 읽음)
    for n in range(1, TRIES + 1):
        log(f"{name}에게 리포트를 부탁하는 중… ({n}/{TRIES}, 몇 분 걸려요)")
        if eid == "api":
            text, content = ask_api([{"role": "user", "content": base}] + turns,
                                    fmt={"type": "json_schema", "schema": schema()})
        else:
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
        if eid == "api":
            turns += [{"role": "assistant", "content": content},
                      {"role": "user", "content": "## 이전 답의 문제 (검사 결과)\n" + "\n".join("- " + e for e in errs[:40]) +
                       "\n\n위 문제를 모두 고친 JSON 전체를 다시 출력한다."}]
            continue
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
    ap.add_argument("--engine", choices=ALL_ENGINES)
    ap.add_argument("--model", choices=list(API_MODELS), default=API_DEFAULT, help="--engine api 일 때 쓸 모델")
    ap.add_argument("--prompt", action="store_true", help="AI 에게 보낼 글만 출력")
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--test", choices=ALL_ENGINES)
    a = ap.parse_args()
    API.clear()
    API.update(API_MODELS[a.model])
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
            print("ERROR_KIND: " + e.kind, flush=True)
            print("ERROR: " + str(e), flush=True)
            sys.exit(2)


if __name__ == "__main__":
    main()
