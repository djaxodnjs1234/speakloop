"""SpeakLoop 서비스(로그인 계정: 카카오 · Google)의 처리 워커 — Supabase 에 올라온 녹음 · 대화 파일을 처리한다.

  uv run pipeline/service.py worker                  # 계속 돌며 처리 (스튜디오 · 메뉴 막대 앱이 켜져 있으면 저절로 같이 돈다)
  uv run pipeline/service.py once                    # 줄에 선 일감 하나만 처리하고 끝 (시험용)
  uv run pipeline/service.py status                  # 연결 · 대기 · 이번 달 사용량 · 최근 가입
  uv run pipeline/service.py seed-sample 2026-11-20  # 새 계정에 넣어 줄 예시 수업 (공개 사이트의 수업 하나)
  uv run pipeline/service.py copy-lesson 2026-12-04 --to <사용자 id>   # 이 Mac 의 수업을 계정으로 옮기기
  uv run pipeline/service.py sweep                   # 탈퇴 · 지운 수업 · 끝난 작업의 남은 파일 지우기
  uv run pipeline/service.py open | close            # 새 수업 받기 열기 · 닫기

설정(루트의 .env, git 제외): SUPABASE_URL · SUPABASE_SECRET_KEY(서버 전용 비밀 키)
리포트는 운영자 키가 아니라 그 사용자의 Claude API 키(Supabase Vault, job_api_key)로 쓴다. 키가 없으면 리포트 없이 저장.
예외: 주인 본인 계정(.env 의 SPEAKLOOP_OWNER_ACCOUNTS, 이 Mac 이 주인 모드일 때)은 주인 구독(스튜디오 설정의 리포트 AI)으로 쓴다.
처리 순서
  녹음   : 받기 → 받아 적기 · 화자 구분(process.py --no-pron) → 재생용 음성 올리기 → 나/상대 확인(화면에서 답)
           → 발음 분석(process.py --redo-pron) → (키가 있으면) 리포트(report.py --engine api --model …) → 수업 저장 · 덱 다시 만들기 → 원본 지우기
  대화 파일: 받기 → 읽기(textlesson) → 나/상대 확인 → (키가 있으면) 리포트 → 수업 저장
  리포트만 : 이미 있는 수업(lessons 표)을 작업 폴더에 풀고 → 리포트 → analysis · 목록 요약 · 덱만 고침
작업마다 work/svc/<작업 id> 를 SPEAKLOOP_HOME 으로 따로 쓴다(common.py) — 목소리 프로필 · 결과가 다른 사람과 섞이지 않는다.
목소리 프로필(생체 정보에 가까움)은 저장하지 않는다. 그래서 수업마다 나/상대를 한 번 묻는다.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
from collections import deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote, urlencode

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LESSONS, OWNER, ROOT, WORK, log, read_json, write_json  # noqa: E402
import index  # noqa: E402
import settings  # noqa: E402
from report import API_DEFAULT, API_MODELS, ENGINES  # noqa: E402
import textlesson  # noqa: E402

SVC = WORK / "svc"              # 작업 폴더들 (git 제외)
POLL = 5                        # 일감이 없을 때 다시 볼 간격(초)
MAX_MIN = 90                    # 이보다 긴 녹음은 처리하지 않음(분)
PY = [sys.executable]
HEAVY = threading.Lock()        # 스튜디오의 내 수업 처리와 번갈아 (GPU · 메모리)
STATE: dict = {"configured": False, "running": False, "job": None, "done": 0, "error": None, "seen": None}

STEPS = {  # 화면(js/account.js)의 단계 이름과 같게
    "audio": ["fetch", "process", "speaker", "pron", "report", "save"],
    "text": ["fetch", "read", "speaker", "report", "save"],
}
# 리포트는 사용자 본인의 Claude API 키로 쓴다 → 키 문제는 사용자가 고칠 수 있게 알려 준다
KEY_FIX = "설정 탭 → 내 Claude API 키에서 확인한 뒤, 수업 화면의 '리포트 쓰기'를 눌러 주세요."
USER_MSG = {
    "login": "내 Claude API 키가 맞지 않거나 쓸 수 없는 키예요. " + KEY_FIX,
    "credit": "내 Claude API 키의 크레딧(잔액)이 부족해요. platform.claude.com 결제에서 채운 뒤 수업 화면의 '리포트 쓰기'를 눌러 주세요.",
    "limit": "내 Claude API 키의 사용량 한도에 걸렸어요. 잠시 뒤 수업 화면의 '리포트 쓰기'를 다시 눌러 주세요.",
}


# ---------------------------------------------------------------- 설정 · Supabase
def load_env() -> None:
    f = ROOT / ".env"
    if not f.exists():
        return
    for line in f.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$", line)
        if m and not line.lstrip().startswith("#"):
            os.environ.setdefault(m.group(1), m.group(2).strip("'\""))


def configured() -> bool:
    load_env()
    return bool(os.environ.get("SUPABASE_URL") and (os.environ.get("SUPABASE_SECRET_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY")))


def can_work() -> bool:
    """일감을 받아도 되나: Supabase 설정만 있으면 된다. 리포트는 작업마다 그 사용자의 키(Vault)로 쓴다 — 운영자 키는 쓰지 않음."""
    return configured()


def owner_account(uid: str) -> bool:
    """주인 본인의 로그인 계정인가 (.env 의 SPEAKLOOP_OWNER_ACCOUNTS, 쉼표로 여러 개).
    주인 본인 수업이라 리포트를 이 Mac 의 주인 구독(스튜디오 설정의 리포트 AI)으로 쓴다 — 키 · jobs.report 를 보지 않음.
    이 Mac 이 주인 모드(.owner)일 때만. 다른 사람의 수업에는 구독을 쓰지 않는다 (Anthropic 약관: 구독은 본인 사용용)."""
    load_env()
    ids = {x.strip() for x in os.environ.get("SPEAKLOOP_OWNER_ACCOUNTS", "").split(",") if x.strip()}
    return OWNER and uid in ids


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


class SupabaseError(Exception):
    def __init__(self, status: int, body: str):
        super().__init__(f"Supabase {status}: {body[:300]}")
        self.status = status


class Supabase:
    """PostgREST · Storage 를 secret key 로 부르는 얇은 클라이언트 (추가 패키지 없이 urllib)."""

    def __init__(self, url: str | None = None, key: str | None = None):
        load_env()
        self.url = (url or os.environ.get("SUPABASE_URL", "")).rstrip("/")
        self.key = key or os.environ.get("SUPABASE_SECRET_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
        if not (self.url and self.key):
            raise SystemExit("SUPABASE_URL · SUPABASE_SECRET_KEY 가 없어요. 루트의 .env 에 적어 주세요 (notes/launch.md).")

    def _req(self, method: str, path: str, body=None, headers: dict | None = None, raw: bool = False, timeout: int = 120):
        h = {"apikey": self.key}
        if self.key.startswith("eyJ"):  # 예전 service_role JWT. 새 secret key(sb_secret_…)는 apikey 머리말만
            h["Authorization"] = "Bearer " + self.key
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
            h["Content-Type"] = "application/json"
        h.update(headers or {})
        req = urllib.request.Request(self.url + path, data=body, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = r.read()
        except urllib.error.HTTPError as e:
            raise SupabaseError(e.code, e.read().decode("utf-8", "replace")) from None
        if raw:
            return data
        return json.loads(data) if data.strip() else None

    # PostgREST
    def rpc(self, fn: str, args: dict | None = None):
        return self._req("POST", f"/rest/v1/rpc/{fn}", args or {})

    def select(self, table: str, query: dict) -> list:
        return self._req("GET", f"/rest/v1/{table}?{urlencode(query)}") or []

    def update(self, table: str, match: dict, values: dict) -> None:
        q = urlencode({k: f"eq.{v}" for k, v in match.items()})
        self._req("PATCH", f"/rest/v1/{table}?{q}", values, {"Prefer": "return=minimal"})

    def update_where(self, table: str, query: dict, values: dict) -> None:
        self._req("PATCH", f"/rest/v1/{table}?{urlencode(query)}", values, {"Prefer": "return=minimal"})

    def upsert(self, table: str, row: dict, on_conflict: str) -> None:
        self._req("POST", f"/rest/v1/{table}?on_conflict={on_conflict}", row,
                  {"Prefer": "resolution=merge-duplicates,return=minimal"})

    # Storage
    def download(self, bucket: str, path: str, dest: Path) -> None:
        dest.parent.mkdir(parents=True, exist_ok=True)
        data = self._req("GET", f"/storage/v1/object/{bucket}/{quote(path)}", raw=True, timeout=600)
        dest.write_bytes(data)

    def upload(self, bucket: str, path: str, src: Path, ctype: str) -> None:
        self._req("POST", f"/storage/v1/object/{bucket}/{quote(path)}", src.read_bytes(),
                  {"Content-Type": ctype, "x-upsert": "true"}, timeout=600)

    def remove(self, bucket: str, paths: list[str]) -> None:
        for i in range(0, len(paths), 100):
            self._req("DELETE", f"/storage/v1/object/{bucket}", {"prefixes": paths[i:i + 100]})


# ---------------------------------------------------------------- 작업 하나
class Fail(Exception):
    """사용자에게 보여 줄 한국어 오류"""


class Runner:
    def __init__(self, sb: Supabase, job: dict, worker: str):
        self.sb, self.job, self.worker = sb, job, worker
        self.id, self.uid, self.lid, self.kind = job["id"], job["user_id"], job["lesson_id"], job["kind"]
        self.model = job.get("model") if job.get("model") in API_MODELS else API_DEFAULT
        self.own = owner_account(self.uid)   # 주인 본인 계정 → 리포트는 주인 구독으로
        self.engine = settings.load()["engine"] if self.own else "api"
        if self.own and self.engine == "claude":
            self.model = "opus"   # 구독(claude -p)은 Opus 5.5 로 고정 (report.command) — 작업 카드 · 리포트의 모델 이름
        self.home = SVC / self.id
        self.env = {**os.environ, "SPEAKLOOP_HOME": str(self.home)}
        self.done: list[str] = list(job.get("steps_done") or [])
        self.logs: deque[str] = deque(job.get("log") or [], maxlen=40)
        self.media_path = f"{self.uid}/{self.lid}.m4a"

    # 기록
    def set(self, **v) -> None:
        v["updated_at"] = now()
        self.sb.update("jobs", {"id": self.id}, v)

    def note(self, msg: str) -> None:
        self.logs.append(msg[:200])
        log(f"[{self.lid}] {msg}")

    def step(self, sid: str) -> None:
        self.set(step=sid, log=list(self.logs))

    def finish(self, sid: str) -> None:
        if sid not in self.done:
            self.done.append(sid)
        self.set(steps_done=self.done, log=list(self.logs))

    def run_py(self, args: list[str], timeout: int = 3600, env: dict | None = None) -> tuple[int, list[str]]:
        out: list[str] = []
        p = subprocess.Popen(PY + args, cwd=ROOT, env=env or self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True, bufsize=1)
        t0 = time.time()
        assert p.stdout is not None
        for line in p.stdout:
            line = re.sub(r"^\[\s*[\d.]+s\]\s*", "", line.rstrip())
            if line and not line.startswith(("Loading weights", "Warning: You are sending")):
                out.append(line)
                self.logs.append(line[:200])
            if time.time() - t0 > timeout:
                p.kill()
                return -1, out
        return p.wait(), out

    # 흐름
    def run(self) -> None:
        if not self.home.exists() and self.done:  # 다른 Mac 이 하던 일 · 작업 폴더가 지워짐 → 처음부터
            self.note("작업 폴더가 없어 처음부터 다시 해요")
            self.done = []
        (self.home / "recordings").mkdir(parents=True, exist_ok=True)
        if self.kind == "audio":
            self.run_audio()
        elif self.kind == "report":
            self.run_report_only()
        else:
            self.run_text()

    def fetch(self) -> Path:
        ext = Path(self.job["file_path"]).suffix.lower()
        dst = self.home / "recordings" / f"{self.lid}{ext}"
        if "fetch" not in self.done or not dst.exists():
            self.step("fetch")
            try:
                self.sb.download("uploads", self.job["file_path"], dst)
            except SupabaseError as e:
                raise Fail("올린 파일을 찾지 못했어요. 다시 올려 주세요.") from e
            self.note(f"파일 받음 ({dst.stat().st_size / 1e6:.1f}MB)")
            self.finish("fetch")
        return dst

    def run_audio(self) -> None:
        src = self.fetch()
        if "process" not in self.done:
            self.step("process")
            dur = probe_minutes(src)
            if dur is None:
                raise Fail("녹음 파일을 읽지 못했어요. 파일이 깨졌거나 지원하지 않는 형식이에요 (mp3 · m4a · wav 등).")
            if dur > MAX_MIN:
                raise Fail(f"{MAX_MIN}분 이하 녹음만 처리해요 (이 파일은 {dur:.0f}분). 나눠서 올려 주세요.")
            rc, _ = self.run_py(["pipeline/process.py", "--ids", self.lid, "--no-pron"])
            if rc != 0 or not self.tr_path().exists():
                raise Fail("녹음을 받아 적지 못했어요. 말소리가 거의 없거나 파일이 깨졌을 수 있어요.")
            self.sb.upload("media", self.media_path, self.home / "media" / f"{self.lid}.m4a", "audio/mp4")
            self.finish("process")
        if "speaker" not in self.done:
            ans = self.job.get("speaker_answer")
            if not ans:
                return self.ask_audio_speaker()
            self.step("speaker")
            if ans == "swap":
                meta = read_json(self.home / "work" / self.lid / "meta.json", {}) or {}
                other = other_speaker(self.home / "work" / self.lid / "speakers.npz", int(meta.get("me", 0)))
                if other is None:
                    raise Fail("다른 목소리를 찾지 못했어요.")
                rc, _ = self.run_py(["pipeline/process.py", "--set-me", self.lid, str(other), "--no-pron"])
                if rc != 0:
                    raise Fail("나/상대를 바꿔 다시 처리하지 못했어요.")
            self.finish("speaker")
        if "pron" not in self.done:
            self.step("pron")
            rc, _ = self.run_py(["pipeline/process.py", "--ids", self.lid, "--redo-pron"])
            if rc != 0:
                raise Fail("발음 분석에 실패했어요.")
            self.finish("pron")
        self.report_and_save(audio=True)

    def run_text(self) -> None:
        src = self.fetch()
        turns_f = self.home / "work" / "turns.json"
        if "read" not in self.done or not turns_f.exists():
            self.step("read")
            try:
                turns = textlesson.parse(textlesson.read_file(src))
            except ValueError as e:
                raise Fail(str(e)) from None
            write_json(turns_f, turns)
            self.note(f"대화 {len(turns)}마디 · {len({t['who'] for t in turns})}명")
            self.finish("read")
        turns = read_json(turns_f)
        sp = textlesson.speakers(turns)
        if "speaker" not in self.done:
            ans = self.job.get("speaker_answer")
            if not ans or ans not in {o["name"] for o in sp}:
                self.set(status="need_speaker", step="speaker", speaker_answer=None, log=list(self.logs),
                         speaker={"kind": "text", "names": sp[:8], "guess": textlesson.guess_me(sp)})
                self.note("나/상대 확인을 기다려요")
                return
            self.step("speaker")
            tr = textlesson.build(self.lid, str(self.job["date"]), turns, ans)
            write_json(self.home / "data" / "lessons" / self.lid / "transcript.json", tr)
            self.finish("speaker")
        self.report_and_save(audio=False)

    def ask_audio_speaker(self) -> None:
        tr = read_json(self.tr_path())
        def pick(sp):
            ls = [l for l in tr["lines"] if l["sp"] == sp and len(l["w"]) >= 6] or [l for l in tr["lines"] if l["sp"] == sp]
            if len(ls) > 3:  # 인사말만 고르지 않게 수업 전체에서 고르게
                ls = [ls[int(i * (len(ls) - 1) / 2)] for i in range(3)]
            return [{"text": l["text"][:160], "s": l["s"], "e": l["e"]} for l in ls[:3]]
        me, t = pick("me"), pick("t")
        if not me or not t:  # 한 사람 목소리만 들림 → 물어볼 게 없음
            self.note("목소리가 하나만 들려요 — 확인 없이 진행")
            self.job["speaker_answer"] = "keep"
            self.finish("speaker")
            return self.run_audio()
        self.set(status="need_speaker", step="speaker", log=list(self.logs),
                 speaker={"kind": "audio", "media": self.media_path, "me": me, "t": t})
        self.note("나/상대 확인을 기다려요")

    # 리포트: 그 사용자의 키(Vault)로. 키가 없으면 건너뛰고, 키 문제로 못 쓰면 리포트 없이 저장한다(나중에 '리포트 쓰기').
    def api_key(self) -> str | None:
        try:
            k = self.sb.rpc("job_api_key", {"p_job": self.id})
        except SupabaseError as e:
            self.note(f"키를 꺼내지 못했어요: {e}")
            return None
        return k if isinstance(k, str) and k else None

    def model_name(self) -> str:
        """리포트 끝 '… 가 썼어요' 에 적을 모델 이름"""
        if self.own and self.engine != "claude":
            return ENGINES[self.engine]["model"]
        return API_MODELS[self.model]["model"]

    def write_settings(self, audio: bool) -> None:
        """그 사람의 설정(수업 설명 · 수준)을 리포트 프롬프트의 학습자 소개로.
        주인 계정은 이 Mac 스튜디오 설정(주인 수업과 같은 소개)을 바탕으로 계정에 적은 값을 덮어쓴다."""
        prof = (self.sb.select("profiles", {"id": f"eq.{self.uid}", "select": "settings"}) or [{}])[0]
        s = dict(settings.DEFAULTS)
        if self.own:
            s.update(settings.load())
        s.update({k: v for k, v in (prof.get("settings") or {}).items() if k in s and v})
        if not audio and not (prof.get("settings") or {}).get("lesson_desc"):
            s["lesson_desc"] = "영어 대화(글로 받아 적은 것)"
        write_json(self.home / "profile" / "settings.json", s, pretty=True)

    def write_report(self, key: str | None, audio: bool) -> str | None:
        """report.py 를 그 사람의 키로 (주인 계정은 key=None → 주인 구독). 반환: 실패하면 사용자에게 보여 줄 문장, 성공하면 None"""
        self.write_settings(audio)
        if self.own:
            env = {k: v for k, v in self.env.items() if k != "ANTHROPIC_API_KEY"}   # 구독으로 (키가 있으면 claude 가 API 로 청구함)
            args = ["pipeline/report.py", self.lid, "--engine", self.engine]
        else:
            env = {**self.env, "ANTHROPIC_API_KEY": key or ""}
            args = ["pipeline/report.py", self.lid, "--engine", "api", "--model", self.model]
        rc, out = self.run_py(args, timeout=40 * 60, env=env)
        if rc == 0:
            return None
        kind = next((l[12:] for l in reversed(out) if l.startswith("ERROR_KIND: ")), "failed")
        msg = next((l[7:] for l in reversed(out) if l.startswith("ERROR: ")), "")
        return (None if self.own else USER_MSG.get(kind)) or msg or "리포트를 쓰지 못했어요."

    def report_and_save(self, audio: bool) -> None:
        report_error = None
        if (self.own or self.job.get("report")) and "report" not in self.done:
            key = None if self.own else self.api_key()
            if not key and not self.own:
                self.note("내 Claude API 키가 없어 리포트 없이 저장해요")
            else:
                self.step("report")
                report_error = self.write_report(key, audio)
                if report_error:
                    self.note("리포트를 못 써서 리포트 없이 저장해요: " + report_error)
                else:
                    self.finish("report")
        self.step("save")
        d = self.home / "data" / "lessons" / self.lid
        tr, pr, an = read_json(d / "transcript.json"), read_json(d / "pron.json"), read_json(d / "analysis.json")
        tr["audio"] = None  # 화면이 media 버킷의 서명 URL 로 바꿔 쓴다
        if an:
            an["model"] = self.model_name()  # 리포트 끝에 '… 가 썼어요'
        entry = index.lesson_entry(tr, pr, an)
        self.sb.upsert("lessons", {
            "user_id": self.uid, "id": self.lid, "date": str(self.job["date"]), "kind": self.kind,
            "summary": entry, "transcript": tr, "pron": pr, "analysis": an,
            "audio_path": self.media_path if audio else None, "job_id": self.id}, "user_id,id")
        rebuild_deck(self.sb, self.uid)
        try:
            self.sb.remove("uploads", [self.job["file_path"]])  # 원본은 처리 뒤 바로 지운다
        except SupabaseError as e:
            self.note(f"원본 지우기 실패(나중에 sweep): {e}")
        self.done_with(entry, an, report_error)

    def run_report_only(self) -> None:
        """이미 있는 내 수업에 리포트만 (request_report). 실패하면 수업은 그대로 두고 작업만 '멈춤'."""
        rows = self.sb.select("lessons", {"user_id": f"eq.{self.uid}", "id": f"eq.{self.lid}", "select": "kind,transcript,pron"})
        if not rows:
            raise Fail("수업을 찾지 못했어요. 지워졌을 수 있어요.")
        les = rows[0]
        audio = les.get("kind") == "audio"
        d = self.home / "data" / "lessons" / self.lid
        write_json(d / "transcript.json", les["transcript"])
        if les.get("pron"):
            write_json(d / "pron.json", les["pron"])
        key = None if self.own else self.api_key()
        if not key and not self.own:
            raise Fail("내 Claude API 키가 없어요. 설정 탭 → 내 Claude API 키를 넣은 뒤 다시 해 주세요.")
        self.step("report")
        err = self.write_report(key, audio)
        if err:
            raise Fail(err)
        self.finish("report")
        self.step("save")
        tr, pr, an = les["transcript"], les.get("pron"), read_json(d / "analysis.json")
        an["model"] = self.model_name()
        entry = index.lesson_entry(tr, pr, an)
        self.sb.update_where("lessons", {"user_id": f"eq.{self.uid}", "id": f"eq.{self.lid}"}, {"analysis": an, "summary": entry})
        rebuild_deck(self.sb, self.uid)
        self.done_with(entry, an, None)

    def done_with(self, entry: dict, an: dict | None, report_error: str | None) -> None:
        usage = read_json(self.home / "work" / self.lid / "report_usage.json", {}) or {}
        self.finish("save")
        self.set(status="done", step=None, error=None,
                 result={"title": entry["title"], "corrections": entry["corrections"], "me_ratio": entry["me_ratio"],
                         "report": bool(an), "report_error": report_error, "model": self.model if an else None,
                         "usage": usage.get("total")})
        usd = format((usage.get('total') or {}).get('usd') or 0, '.2f')
        rep = ('리포트 (주인 구독 — 따로 내는 요금 없음)' if self.own else f'리포트 ${usd} (내 키)') if an else '리포트 없음'
        self.note(f"✓ 끝 · {rep}")
        shutil.rmtree(self.home, ignore_errors=True)

    def tr_path(self) -> Path:
        return self.home / "data" / "lessons" / self.lid / "transcript.json"


def probe_minutes(src: Path) -> float | None:
    try:
        p = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(src)],
                           capture_output=True, text=True, timeout=60)
        return float(p.stdout.strip()) / 60
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None


def other_speaker(npz: Path, me: int) -> int | None:
    if not npz.exists():
        return None
    import numpy as np
    z = np.load(npz)
    ks = [int(k) for k in z.files if int(k) != me]
    return ks[0] if ks else None


def rebuild_deck(sb: Supabase, uid: str) -> int:
    rows = sb.select("lessons", {"user_id": f"eq.{uid}", "select": "id,transcript,pron,analysis", "order": "date.asc"})
    deck = index.deck_items([(r["transcript"], r.get("pron") or {}, r.get("analysis") or {}) for r in rows])
    sb.update("profiles", {"id": uid}, {"deck": deck})
    return len(deck)


def run_job(sb: Supabase, job: dict, worker: str) -> None:
    r = Runner(sb, job, worker)
    STATE["job"] = job["lesson_id"]
    try:
        with HEAVY:
            r.run()
        STATE["done"] += 1
    except Exception as e:  # noqa: BLE001
        msg = str(e) if isinstance(e, Fail) else "처리 중 예상치 못한 문제가 생겼어요. '다시 시도'를 눌러 주세요."
        if not isinstance(e, Fail):
            r.note(traceback.format_exc().strip().splitlines()[-1][:200])
            log(traceback.format_exc())
        STATE["error"] = f"{job['lesson_id']}: {e}"
        try:
            r.set(status="error", error=msg, log=list(r.logs))
        except Exception:  # noqa: BLE001
            log("작업 상태를 저장하지 못했어요:\n" + traceback.format_exc())
    finally:
        STATE["job"] = None


# ---------------------------------------------------------------- 워커
def worker_id() -> str:
    return re.sub(r"[^A-Za-z0-9._-]", "-", socket.gethostname())[:40] or "worker"


def sweep(sb: Supabase) -> dict:
    """탈퇴한 사람 · 지운 수업 · 끝난 작업의 파일, 오래된 작업 폴더를 지운다."""
    rows = sb.rpc("orphan_files") or []
    by: dict[str, list[str]] = {}
    for r in rows:
        by.setdefault(r["bucket"], []).append(r["name"])
    for b, names in by.items():
        sb.remove(b, names)
    old = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    sb.update_where("jobs", {"status": "eq.uploading", "created_at": f"lt.{old}"}, {"status": "canceled", "updated_at": now()})
    gone = 0
    if SVC.exists():
        for d in SVC.iterdir():
            if d.is_dir() and time.time() - d.stat().st_mtime > 14 * 86400:
                shutil.rmtree(d, ignore_errors=True)
                gone += 1
    out = {"files": sum(len(v) for v in by.values()), "dirs": gone}
    if out["files"] or gone:
        log(f"정리: 저장소 파일 {out['files']}개 · 작업 폴더 {gone}개")
    return out


def worker_loop(stop: threading.Event | None = None, once: bool = False) -> None:
    stop = stop or threading.Event()
    STATE["configured"] = can_work()
    if not STATE["configured"]:
        return
    sb, wid = Supabase(), worker_id()
    STATE["running"] = True
    log(f"서비스 워커 시작 ({wid})")
    try:
        n = sb.rpc("release_jobs", {"p_worker": wid})
        if n:
            log(f"하다 만 일감 {n}개를 다시 줄에 세움")
    except Exception as e:  # noqa: BLE001
        log(f"서비스 연결 실패: {e}")
    last_sweep, backoff = 0.0, POLL
    while not stop.is_set():
        try:
            rows = sb.rpc("claim_job", {"p_worker": wid}) or []
            STATE["seen"], backoff = now(), POLL
            if str(STATE["error"] or "").startswith("연결 문제"):
                STATE["error"] = None
            if rows:
                run_job(sb, rows[0], wid)
                if once:
                    return
                continue
            if once:
                log("줄에 선 일감이 없어요")
                return
            if time.time() - last_sweep > 3600:
                last_sweep = time.time()
                sweep(sb)
        except (urllib.error.URLError, TimeoutError, OSError, SupabaseError) as e:
            STATE["error"] = f"연결 문제: {e}"
            log(f"서비스 연결 문제(잠시 뒤 다시): {e}")
            backoff = min(backoff * 2, 120)
        stop.wait(backoff)
    STATE["running"] = False


def start_background() -> threading.Thread | None:
    """스튜디오가 켜질 때 부른다. Supabase 설정이 없으면 아무것도 하지 않는다."""
    if not can_work():
        return None
    t = threading.Thread(target=worker_loop, daemon=True, name="speakloop-service")
    t.start()
    return t


# ---------------------------------------------------------------- 운영 명령
def local_lesson(lid: str) -> tuple[dict, dict, dict]:
    d = LESSONS / lid
    tr = read_json(d / "transcript.json")
    if not tr:
        raise SystemExit(f"{d} 에 수업이 없어요")
    return tr, read_json(d / "pron.json") or {}, read_json(d / "analysis.json") or {}


def renamed(tr: dict, pr: dict, an: dict, new: str) -> tuple[dict, dict, dict]:
    tr, pr, an = json.loads(json.dumps(tr)), json.loads(json.dumps(pr)), json.loads(json.dumps(an))
    tr["id"] = new
    tr["audio"] = None
    if pr:
        pr["id"] = new
    if an:
        an["id"] = new
    return tr, pr, an


def seed_sample(lid: str) -> None:
    """공개 사이트의 수업 하나를 새 계정용 예시로 올린다. 음성은 사이트의 media/<id>.m4a 를 그대로 쓴다."""
    sb = Supabase()
    new = f"{lid[:10]}-ex"
    tr, pr, an = renamed(*local_lesson(lid), new)
    if not an:
        raise SystemExit("리포트가 있는 수업을 골라 주세요")
    sb.upsert("app_sample", {"id": 1, "lesson_id": new, "lesson_date": tr["date"], "summary": index.lesson_entry(tr, pr, an),
                             "transcript": tr, "pron": pr or None, "analysis": an,
                             "audio_path": f"site:media/{lid}.m4a", "deck": index.deck_items([(tr, pr, an)]),
                             "updated_at": now()}, "id")
    print(f"✓ 예시 수업: {lid} → 새 계정에 '{new}' 로 들어가요 (이미 있는 계정은 그대로)")


def copy_lesson(lids: list[str], uid: str) -> None:
    sb = Supabase()
    if not sb.select("profiles", {"id": f"eq.{uid}", "select": "id"}):
        raise SystemExit("그 사용자 id 가 없어요. `service.py status` 로 확인해 주세요.")
    from common import MEDIA
    for lid in lids:
        new = f"{lid[:10]}-{lid[11:15] or 'mac'}" if len(lid) > 10 else f"{lid}-mac"
        tr, pr, an = renamed(*local_lesson(lid), new)
        audio = MEDIA / f"{lid}.m4a"
        path = f"{uid}/{new}.m4a" if audio.exists() else None
        if path:
            sb.upload("media", path, audio, "audio/mp4")
        sb.upsert("lessons", {"user_id": uid, "id": new, "date": tr["date"], "kind": tr.get("kind", "audio"),
                              "summary": index.lesson_entry(tr, pr, an), "transcript": tr, "pron": pr or None,
                              "analysis": an or None, "audio_path": path}, "user_id,id")
        print(f"✓ {lid} → {new}")
    print(f"덱 다시 만듦: 항목 {rebuild_deck(sb, uid)}개")


def status() -> None:
    sb = Supabase()
    cfg = sb.select("service_config", {"select": "*"})[0]
    month = datetime.now(timezone.utc).strftime("%Y-%m-01")
    jobs = sb.select("jobs", {"select": "status,model,result", "created_at": f"gte.{month}"})
    cnt: dict[str, int] = {}
    by_model: dict[str, int] = {}
    usd = 0.0
    for j in jobs:
        cnt[j["status"]] = cnt.get(j["status"], 0) + 1
        by_model[j.get("model") or "?"] = by_model.get(j.get("model") or "?", 0) + 1
        usd += float(((j.get("result") or {}).get("usage") or {}).get("usd") or 0)
    users = sb.select("profiles", {"select": "id,nickname,created_at,agreed_at", "order": "created_at.desc", "limit": "10"})
    print(f"받기 {'열림' if cfg['open'] else '닫힘'} · 한 사람 한 달 {cfg['monthly_per_user']}개 · 전체 한 달 {cfg['monthly_total']}개 · "
          f"워커 마지막 신호 {cfg['worker_seen']}")
    print(f"이번 달 작업: {cnt or '없음'} · 고른 모델 {by_model or '없음'} · 리포트 비용 어림 ${usd:.2f}")
    print("최근 가입:")
    for u in users:
        print(f"  {u['id']}  {u['nickname'] or '(이름 없음)'}  {u['created_at'][:16]}  {'동의함' if u['agreed_at'] else '동의 전'}")


def set_open(on: bool) -> None:
    """새 수업 받기를 열고 닫는다 (service_config.open). 닫으면 올리기 화면에 '곧 열어요'가 보이고 request_upload 가 거절한다."""
    sb = Supabase()
    sb.update("service_config", {"id": 1}, {"open": on, "updated_at": now()})
    cfg = sb.select("service_config", {"select": "open"})[0]
    print(f"새 수업 받기: {'열림' if cfg['open'] else '닫힘'}")


def main() -> None:
    ap = argparse.ArgumentParser(description="SpeakLoop 서비스 워커 · 운영")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("worker")
    sub.add_parser("once")
    sub.add_parser("status")
    sub.add_parser("sweep")
    sub.add_parser("open", help="새 수업 받기 열기")
    sub.add_parser("close", help="새 수업 받기 닫기 ('곧 열어요')")
    s = sub.add_parser("seed-sample")
    s.add_argument("lesson")
    c = sub.add_parser("copy-lesson")
    c.add_argument("lessons", nargs="+")
    c.add_argument("--to", required=True, help="사용자 id (status 에 나옴)")
    a = ap.parse_args()
    if a.cmd in ("worker", "once"):
        if not can_work():
            raise SystemExit("SUPABASE_URL · SUPABASE_SECRET_KEY 가 있어야 해요. 루트의 .env 에 적어 주세요 (notes/launch.md).")
        try:
            worker_loop(once=a.cmd == "once")
        except KeyboardInterrupt:
            pass
    elif a.cmd == "status":
        status()
    elif a.cmd == "sweep":
        print(sweep(Supabase()))
    elif a.cmd in ("open", "close"):
        set_open(a.cmd == "open")
    elif a.cmd == "seed-sample":
        seed_sample(a.lesson)
    elif a.cmd == "copy-lesson":
        copy_lesson(a.lessons, a.to)


if __name__ == "__main__":
    main()
