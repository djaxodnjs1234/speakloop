"""SpeakLoop 스튜디오 — 내 PC(Mac) 전용 모드.

    uv run pipeline/studio.py          (또는 'SpeakLoop 스튜디오.command' 더블클릭)
    → http://localhost:8765 이 열린다. 이 창에서만 되는 것:
      · 수업 녹음 올리기(끌어다 놓기) → 받아 적기·화자 구분·발음 분석 → AI 리포트(report.py) → (주인만) GitHub에 올리기
      · 연습 녹음 발음 정밀 분석 (음소 단위, 입 모양 안내)
      · 시작하기(#/setup): 모델 준비 상태, 리포트 AI(Claude·ChatGPT) 설치·로그인, 내 정보
    공개 사이트(GitHub Pages)와 폰에서는 같은 화면이 '내 PC에서만'으로 잠겨 보인다.

모드(common.MODE): 주인(.owner 있음)은 docs/ 데이터를 쓰고 올린다. 개인(다른 사람 설치)은 mydata/ 만 쓰고 올리지 않는다.
보안: 127.0.0.1 에만 열고, Host·Origin 이 localhost 가 아니면 거절한다(다른 사이트가 몰래 부르지 못하게).
      주인 모드는 바깥 문(127.0.0.1:8766)도 연다 — Tailscale Funnel 이 폰 · 공개 사이트 요청을 여기로 넘기고,
      연결 열쇠가 맞아야 받는다(remote.py). 받는 일은 REMOTE_GET · REMOTE_POST · 진도 맞추기(sync.py)뿐.
비용: 0원 — 로컬 모델 + 각자 이미 가진 AI 계정(claude -p / codex exec).
서비스(카카오 계정): .env 에 Supabase 설정이 있으면 서비스 워커(service.py)도 같이 돌려, 계정 사용자가 올린 수업을 처리한다.
"""
from __future__ import annotations

import argparse
import json
import posixpath
import re
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import uuid
import webbrowser
from collections import deque
from datetime import date
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from common import DATA, DOCS, LESSONS, MEDIA, MODE, OWNER, RECS, ROOT, USER, WORK, log, read_json
from serve import Handler as StaticHandler
import backup
import remote
import service
import sync
import report
import settings
import setup_models

PORT = 8765
AUDIO_EXT = {".mp3", ".m4a", ".wav", ".aac", ".ogg", ".opus", ".flac", ".webm", ".mp4", ".mov", ".3gp", ".amr"}
MAX_UPLOAD = 600 * 1024 * 1024
MAX_RESTORE = 4 * 1024 * 1024 * 1024 - 1  # zip 한계(4GB)
# 바깥 문(8766)에서 받는 일: 폰 · 공개 사이트에서 올리기 · 정밀 분석 · 진도 맞추기. 설정 · 설치는 이 Mac 에서만.
REMOTE_GET = {"/api/ping", "/api/check", "/api/jobs", "/api/sync"}
REMOTE_POST = {"/api/score", "/api/upload"}
# 이 Mac 의 문(8765)은 프록시를 거친 요청을 받지 않는다 (Funnel 은 바깥 문으로만 넘긴다)
FWD_HEADERS = ("X-Forwarded-For", "X-Forwarded-Host", "Forwarded", "Tailscale-Funnel-Request")


def steps() -> list[tuple[str, str]]:
    """작업 단계. 리포트 이름은 고른 AI 를 따르고, '사이트에 올리기'는 주인 모드에만 있다."""
    eng = report.ENGINES[settings.load()["engine"]]
    st = [("process", "받아 적기(Whisper) · 화자 구분 · 발음 분석(wav2vec2)"), ("speaker", "나 / 선생님 확인"),
          ("report", f"교정 리포트 쓰기 ({eng['label']} · {eng['model'].split(' (')[0]})")]
    if OWNER:
        st.append(("deploy", "사이트에 올리기"))
    return st


OPTS = argparse.Namespace(push=True, report=True)
SCORER = None  # scoring.Scorer (배경에서 불러옴)
SCORER_DONE = threading.Event()


# ---------------------------------------------------------------- 작업(수업 추가)
class Job:
    def __init__(self, lid: str, path: Path, name: str, force: bool):
        self.id = uuid.uuid4().hex[:10]
        self.lid, self.path, self.name, self.force = lid, path, name, force
        self.status = "queued"          # queued | running | need_speaker | done | error
        self.step = None
        self.done_steps: list[str] = []
        self.log: deque[str] = deque(maxlen=60)
        self.error = None
        self.speaker = None             # 확인용 샘플
        self.answer = None              # 'keep' | 'swap'
        self.answered = threading.Event()
        self.result = None
        self.created = time.time()

    def view(self) -> dict:
        return {"id": self.id, "lid": self.lid, "name": self.name, "status": self.status, "step": self.step,
                "done": self.done_steps, "steps": [{"id": k, "label": v} for k, v in steps()],
                "log": list(self.log)[-8:], "error": self.error, "speaker": self.speaker, "result": self.result}


JOBS: dict[str, Job] = {}
QUEUE: deque[Job] = deque()
QLOCK = threading.Condition()


def run_logged(job: Job, cmd: list[str], timeout: int | None = None) -> int:
    """하위 프로세스를 돌리며 출력 줄을 작업 로그로 모은다."""
    job.log.append("$ " + " ".join(cmd[:4]) + (" …" if len(cmd) > 4 else ""))
    p = subprocess.Popen(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    t0 = time.time()
    assert p.stdout is not None
    for line in p.stdout:
        line = line.rstrip()
        if line and not line.startswith(("Loading weights", "Warning: You are sending")):
            job.log.append(re.sub(r"^\[\s*[\d.]+s\]\s*", "", line)[:200])
        if timeout and time.time() - t0 > timeout:
            p.kill()
            job.log.append("시간 초과로 멈춤")
            return -1
    return p.wait()


def speaker_samples(lid: str) -> dict | None:
    """화자 판정이 불확실하면 확인용 샘플(나/선생님 문장 3개씩)을 만든다. 확실하면 None."""
    meta = read_json(WORK / lid / "meta.json", {}) or {}
    how = str(meta.get("me_how", ""))
    sure = how == "manual" or (how.startswith("profile(margin=") and float(how[15:-1]) >= 0.1)
    if sure:
        return None
    tr = read_json(LESSONS / lid / "transcript.json")
    if not tr:
        return None
    def pick(sp):
        ls = [l for l in tr["lines"] if l["sp"] == sp and len(l["w"]) >= 6]
        return [{"text": l["text"], "s": l["s"], "e": l["e"]} for l in ls[:3]]
    return {"how": how, "me": pick("me"), "t": pick("t")}


def other_speaker(lid: str, me: int) -> int | None:
    npz = WORK / lid / "speakers.npz"
    if not npz.exists():
        return None
    import numpy as np
    z = np.load(npz)
    ks = [int(k) for k in z.files if int(k) != me]
    return ks[0] if ks else None


def bump_version() -> None:
    sw = DOCS / "sw.js"
    s = sw.read_text(encoding="utf-8")
    today = date.today().strftime("%Y%m%d")
    m = re.search(r"var VERSION = 'speakloop-v([\d.]+)-(\d{8})(?:-(\d+))?';", s)
    if not m:
        return
    n = int(m.group(3) or 1) + 1 if m.group(2) == today else None
    new = f"var VERSION = 'speakloop-v{m.group(1)}-{today}{'-' + str(n) if n else ''}';"
    sw.write_text(s.replace(m.group(0), new), encoding="utf-8")


def lesson_summary(lid: str) -> dict | None:
    for l in read_json(DATA / "lessons.json", []) or []:
        if l.get("id") == lid:
            return l
    return None


def run_job(job: Job) -> None:
    job.status = "running"
    lid = job.lid
    # 1. 처리
    if "process" not in job.done_steps:
        job.step = "process"
        cmd = ["uv", "run", "pipeline/process.py", "--ids", lid] + (["--force"] if job.force else [])
        with service.HEAVY:  # 서비스 워커와 번갈아
            rc = run_logged(job, cmd)
        if rc != 0 or not (LESSONS / lid / "transcript.json").exists():
            raise RuntimeError("녹음 처리에 실패했어요. 아래 기록을 확인해 주세요.")
        job.done_steps.append("process")
    # 2. 화자 확인 (불확실할 때만 묻는다)
    if "speaker" not in job.done_steps:
        job.step = "speaker"
        sm = speaker_samples(lid)
        if sm:
            job.speaker = sm
            job.status = "need_speaker"
            job.answered.clear()
            job.answered.wait()
            job.status = "running"
            if job.answer == "swap":
                me = (read_json(WORK / lid / "meta.json", {}) or {}).get("me")
                other = other_speaker(lid, int(me)) if me is not None else None
                if other is None:
                    raise RuntimeError("다른 화자를 찾지 못했어요.")
                if run_logged(job, ["uv", "run", "pipeline/process.py", "--set-me", lid, str(other)]) != 0:
                    raise RuntimeError("화자를 바꿔 다시 처리하지 못했어요.")
            elif run_logged(job, ["uv", "run", "pipeline/process.py", "--confirm-me", lid]) != 0:
                raise RuntimeError("화자 확정 저장에 실패했어요.")  # 맞다고 확인 → 프로필만 저장
            job.speaker = None
        job.done_steps.append("speaker")
    # 3. 리포트 (각자 가진 AI 계정 — 추가 비용 없음). 검사·목록 갱신까지 report.py 가 한다.
    if "report" not in job.done_steps:
        job.step = "report"
        if OPTS.report:
            eid = settings.load()["engine"]
            rc = run_logged(job, ["uv", "run", "pipeline/report.py", lid, "--engine", eid], timeout=report.TIMEOUT * report.TRIES + 60)
            if rc != 0:
                msg = next((l[7:] for l in reversed(job.log) if l.startswith("ERROR: ")), None)
                raise RuntimeError(msg or "리포트를 쓰지 못했어요. '다시 시도'를 누르면 리포트부터 다시 써요.")
        else:
            job.log.append("(리포트 단계 건너뜀)")
        job.done_steps.append("report")
    # 4. 배포 (주인 모드만 — 개인 모드에는 이 단계가 없다)
    if OWNER and "deploy" not in job.done_steps:
        job.step = "deploy"
        if OPTS.push:
            bump_version()
            run_logged(job, ["git", "add", "docs/data", "docs/media", "docs/sw.js"])
            if subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=ROOT).returncode != 0:
                msg = f"수업 추가: {lid}\n\nSpeakLoop 스튜디오에서 올림"
                if run_logged(job, ["git", "commit", "-q", "-m", msg]) != 0:
                    raise RuntimeError("커밋에 실패했어요.")
                if run_logged(job, ["git", "push", "-q", "origin", "HEAD"]) != 0:
                    raise RuntimeError("GitHub에 올리지 못했어요(인터넷 확인). 내 PC에는 추가돼 있어요. '다시 시도'를 눌러 주세요.")
            job.log.append("GitHub Pages 반영까지 1~2분 걸려요")
        else:
            job.log.append("(올리기 단계 건너뜀)")
        job.done_steps.append("deploy")
    job.step = None
    job.status = "done"
    job.result = lesson_summary(lid)


def worker() -> None:
    while True:
        with QLOCK:
            while not QUEUE:
                QLOCK.wait()
            job = QUEUE.popleft()
        try:
            run_job(job)
        except Exception as e:  # noqa: BLE001
            job.status = "error"
            job.error = str(e) if isinstance(e, RuntimeError) else f"예상치 못한 오류: {e}"
            job.log.append(traceback.format_exc().splitlines()[-1][:200])


def enqueue(job: Job) -> None:
    JOBS[job.id] = job
    with QLOCK:
        QUEUE.append(job)
        QLOCK.notify()


# ---------------------------------------------------------------- HTTP
def open_terminal(title: str, cmd: str) -> None:
    """설치·로그인처럼 사용자가 직접 보고 답해야 하는 명령을 터미널 창으로 연다 (명령은 고정된 표에서만 온다)."""
    d = Path(tempfile.mkdtemp(prefix="speakloop-"))
    f = d / "run.command"
    f.write_text("#!/bin/zsh\n"
                 'export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"\n'
                 f"cd {json.dumps(str(ROOT))}\n"
                 f"echo {json.dumps('== SpeakLoop: ' + title + ' ==')}\necho\n"
                 f"{cmd}\n"
                 "echo\necho '끝났어요. 이 창을 닫고 SpeakLoop 스튜디오 화면에서 [확인]을 눌러 주세요.'\n", encoding="utf-8")
    f.chmod(0o755)
    subprocess.Popen(["open", "-a", "Terminal", str(f)])


def setup_state() -> dict:
    s = settings.load()
    eng = report.status()
    st = setup_models.status()
    n = len(read_json(DATA / "lessons.json", []) or [])
    ready_models = all(st.values())
    e = eng.get(s["engine"], {})
    ready_ai = bool(e.get("installed")) and e.get("logged_in") is not False
    return {"mode": MODE, "settings": s, "models": st, "engines": eng, "lessons": n,
            "ready": {"models": ready_models, "ai": ready_ai, "lesson": n > 0}}


class Handler(StaticHandler):
    def translate_path(self, path):
        real = super().translate_path(path)  # docs/ 기준 (.. 는 여기서 이미 걸러진다)
        if OWNER:
            return real
        try:
            parts = Path(real).relative_to(DOCS).parts
        except ValueError:
            return real
        # 개인 모드: 수업 데이터·음성은 mydata 에서 (앱 파일과 data/patterns.js 는 docs 에서)
        if parts[:1] == ("media",):
            return str(MEDIA.joinpath(*parts[1:]))
        if parts[:1] == ("data",) and len(parts) > 1 and parts[1] in ("lessons.json", "deck.json", "lessons"):
            return str(DATA.joinpath(*parts[1:]))
        return real

    REMOTE = False  # 바깥 문(8766, RemoteHandler)이면 True

    def _forwarded(self) -> bool:
        return any(self.headers.get(h) for h in FWD_HEADERS)

    def _local_only(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0]
        origin = self.headers.get("Origin")
        ok_host = host in ("localhost", "127.0.0.1")
        ok_origin = origin is None or re.match(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$", origin)
        if self.REMOTE or self._forwarded() or not (ok_host and ok_origin):
            self.send_error(403)
            return False
        return True

    def _allowed(self) -> bool:
        """이 Mac 의 문(8765)은 localhost 만, 바깥 문(8766)은 공개 사이트 Origin + 연결 열쇠."""
        if not self.REMOTE:
            return self._local_only()
        origin = self.headers.get("Origin")
        if origin and origin != remote.site_origin():
            self.send_error(403)
            return False
        auth = self.headers.get("Authorization") or ""
        k = auth[7:] if auth.startswith("Bearer ") else (parse_qs(urlparse(self.path).query).get("k") or [None])[0]
        if not remote.check(k):
            self._json({"error": "연결 열쇠가 맞지 않아요. Mac에서 QR 코드로 다시 연결해 주세요.",
                        "app": "speakloop-studio", "need": "key"}, 401)
            return False
        return True

    def end_headers(self):
        if self.REMOTE:  # 공개 사이트(GitHub Pages)에서 부를 수 있게
            origin = self.headers.get("Origin")
            if origin and origin == remote.site_origin():
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
                self.send_header("Access-Control-Max-Age", "600")
        super().end_headers()

    def do_OPTIONS(self):
        origin = self.headers.get("Origin")
        if not self.REMOTE or not origin or origin != remote.site_origin():
            return self.send_error(403)
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _json(self, obj, code: int = 200) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self, limit: int) -> bytes | None:
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > limit:
            self._json({"error": "파일이 없거나 너무 커요"}, 413)
            return None
        chunks, left = [], n
        while left > 0:
            c = self.rfile.read(min(1 << 20, left))
            if not c:
                break
            chunks.append(c)
            left -= len(c)
        return b"".join(chunks)

    def do_GET(self):
        u = urlparse(self.path)
        if self.REMOTE:
            if not self._allowed():
                return
            # 화자 확인용 수업 음성만 (?k=열쇠, Range 지원). '..' 를 펴 본 뒤에도 media/<날짜>.m4a 여야 한다.
            if re.match(r"^/media/\d{4}-\d{2}-\d{2}\.m4a$", posixpath.normpath(unquote(u.path))):
                return StaticHandler.do_GET(self)
            if u.path not in REMOTE_GET and not u.path.startswith("/api/takes/"):
                return self._json({"error": "없는 주소"}, 404)
        elif not u.path.startswith("/api/"):
            if self._forwarded():
                return self.send_error(403)
            return super().do_GET()
        elif not self._local_only():
            return
        if u.path == "/api/ping":
            s = settings.load()
            eng = report.ENGINES[s["engine"]]
            return self._json({"ok": True, "app": "speakloop-studio", "scorer": bool(SCORER and SCORER.model),
                               "mode": MODE, "settings": s, "engine": {"id": s["engine"], "label": eng["label"], "model": eng["model"]},
                               "site": remote.site_url() if OWNER else None, "remote": self.REMOTE,
                               "service": {k: service.STATE[k] for k in ("configured", "running", "job", "done", "error", "seen")}})
        if u.path == "/api/settings":
            return self._json(settings.load())
        if u.path == "/api/setup":
            return self._json(setup_state())
        if u.path == "/api/check":
            return self._check({k: v[0] for k, v in parse_qs(u.query).items()})
        if u.path == "/api/jobs":
            js = sorted(JOBS.values(), key=lambda j: j.created, reverse=True)[:20]
            return self._json({"jobs": [j.view() for j in js]})
        if u.path == "/api/sync":
            return self._json(sync.get())
        if u.path.startswith("/api/takes/"):
            f = sync.take_file(u.path[len("/api/takes/"):])
            if not f:
                return self._json({"error": "없는 녹음"}, 404)
            data = f[0].read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", f[1])
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            return self.wfile.write(data)
        if u.path == "/api/remote":  # 폰 연결 상태 (이 Mac 에서만)
            if not OWNER:
                return self._json({"error": "사이트 주인 Mac에서만 돼요", "owner": False}, 409)
            return self._json(remote.status(check_net=parse_qs(u.query).get("net") == ["1"]))
        self._json({"error": "없는 주소"}, 404)

    def do_PUT(self):
        if not self._allowed():
            return
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/api/sync":
                body = self._body(sync.MAX_STATE)
                if body is None:
                    return
                o = json.loads(body)
                try:
                    return self._json({"ok": True, "rev": sync.put_state(int(o.get("rev") or 0), o.get("state"))})
                except sync.Conflict:
                    return self._json({"error": "conflict"}, 409)
            if u.path == "/api/takes":
                blob = self._body(sync.MAX_TAKE)
                if blob is None:
                    return
                rec = sync.put_take(q.get("item", ""), int(q.get("t") or 0), q.get("day", ""), float(q.get("dur") or 0),
                                    self.headers.get("Content-Type", ""), blob)
                return self._json({"ok": True, "take": rec})
            self._json({"error": "없는 주소"}, 404)
        except (ValueError, json.JSONDecodeError) as e:
            self._json({"error": str(e)}, 400)

    def do_POST(self):
        if not self._allowed():
            return
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if self.REMOTE and u.path not in REMOTE_POST and not re.match(r"^/api/jobs/\w+/(speaker|retry)$", u.path):
            return self._json({"error": "이 일은 Mac에서만 해요"}, 403)
        try:
            if u.path == "/api/score":
                return self._score(q)
            if u.path == "/api/upload":
                return self._upload(q)
            if u.path in ("/api/remote/on", "/api/remote/off", "/api/remote/newkey", "/api/remote/app"):
                if not OWNER:
                    return self._json({"error": "사이트 주인 Mac에서만 돼요"}, 409)
                if u.path.endswith("/on"):
                    remote.key()
                    return self._json(remote.funnel_on())
                if u.path.endswith("/off"):
                    return self._json(remote.funnel_off())
                if u.path.endswith("/app"):  # Tailscale 설치(터미널) · 열기(로그인)
                    if q.get("do") == "install":
                        open_terminal("Tailscale 설치", "brew install --cask tailscale-app && open -a Tailscale")
                    else:
                        subprocess.Popen(["open", "-a", "Tailscale"])
                    return self._json({"ok": True})
                remote.new_key()
                return self._json({"ok": True})
            if u.path == "/api/restore":
                return self._restore()
            if u.path == "/api/settings":
                return self._settings()
            if u.path == "/api/setup/models":
                open_terminal("모델 받기", "uv run pipeline/setup_models.py")
                return self._json({"ok": True})
            m = re.match(r"^/api/engines/(\w+)/(install|login|test)$", u.path)
            if m and m.group(1) in report.ENGINES:
                eid, act = m.groups()
                if act == "test":
                    return self._json(report.test(eid))
                e = report.ENGINES[eid]
                open_terminal(f"{e['label']} {'설치' if act == 'install' else '로그인'}", e[act])
                return self._json({"ok": True})
            m = re.match(r"^/api/jobs/(\w+)/(speaker|retry)$", u.path)
            if m and m.group(1) in JOBS:
                return self._job_action(JOBS[m.group(1)], m.group(2))
            self._json({"error": "없는 주소"}, 404)
        except Exception as e:  # noqa: BLE001
            log(traceback.format_exc())
            self._json({"error": f"서버 오류: {e}"}, 500)

    def _settings(self):
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n) or b"{}") if 0 < n < 10000 else {}
            return self._json({"ok": True, "settings": settings.save(body)})
        except (ValueError, json.JSONDecodeError) as e:
            return self._json({"ok": False, "error": str(e)}, 400)

    def _score(self, q):
        blob = self._body(20 * 1024 * 1024)
        if blob is None:
            return
        text = (q.get("text") or "").strip()
        mime = q.get("type", "")
        suffix = ".mp4" if "mp4" in mime else ".ogg" if "ogg" in mime else ".webm"
        SCORER_DONE.wait(120)  # 켜자마자 부르면 모델을 다 불러올 때까지 기다림
        if SCORER is None:
            return self._json({"ok": False, "reason": "model"})
        self._json(SCORER.score(blob, text, suffix))

    @staticmethod
    def _resolve(q) -> tuple[str | None, str | None, dict]:
        """파일 이름·날짜로 수업 id 결정. 반환: (lid, 오류코드, 추가정보)"""
        name = Path(unquote(q.get("name") or "")).name
        ext = Path(name).suffix.lower()
        if ext not in AUDIO_EXT:
            return None, "not_audio", {"ext": ext}
        if OPTS.report and not report.find_bin(settings.load()["engine"]):
            return None, "need_setup", {}
        lid = q.get("date") or ""
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", lid):
            m = re.search(r"(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})", name)
            if not m:
                return None, "need_date", {}
            lid = f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
        if any(j.lid == lid and j.status in ("queued", "running", "need_speaker") for j in JOBS.values()):
            return lid, "busy", {}
        exists = (LESSONS / lid / "transcript.json").exists() or any(RECS.glob(f"{lid}.*"))
        if exists and q.get("overwrite") != "1":
            return lid, "exists", {}
        return lid, None, {}

    def _check(self, q):
        lid, err, extra = self._resolve(q)
        self._json({"lid": lid, "error": err, **extra})

    def _upload(self, q):
        lid, err, extra = self._resolve(q)
        if err:
            self._drain(int(self.headers.get("Content-Length") or 0))
            return self._json({"lid": lid, "error": err, **extra}, 409)
        name = Path(unquote(q.get("name") or "")).name
        ext = Path(name).suffix.lower()
        force = q.get("overwrite") == "1"
        blob = self._body(MAX_UPLOAD)
        if blob is None:
            return
        RECS.mkdir(parents=True, exist_ok=True)
        if force:
            for old in RECS.glob(f"{lid}.*"):
                old.unlink()
        dst = RECS / f"{lid}{ext}"
        dst.write_bytes(blob)
        job = Job(lid, dst, name, force=force)
        enqueue(job)
        self._json({"job": job.id, "lid": lid})

    def _restore(self):
        """기록 탭 '가져오기'의 수업 부분 (개인 모드만). 몸통 = 내보내기 zip 파일."""
        n = int(self.headers.get("Content-Length") or 0)
        if OWNER:
            self._drain(n)
            return self._json({"error": "이 Mac은 사이트 주인 Mac이라 수업은 '수업 추가'로 올려요"}, 409)
        if n <= 0 or n > MAX_RESTORE:
            self._drain(n)
            return self._json({"error": "파일이 없거나 너무 커요"}, 413)
        busy = {j.lid for j in JOBS.values() if j.status in ("queued", "running", "need_speaker")}
        with tempfile.TemporaryFile() as tmp:  # 큰 파일도 메모리에 다 올리지 않게
            left = n
            while left > 0:
                c = self.rfile.read(min(1 << 20, left))
                if not c:
                    break
                tmp.write(c)
                left -= len(c)
            tmp.seek(0)
            try:
                res = backup.restore_lessons(tmp, busy)
            except ValueError as e:
                return self._json({"error": str(e)}, 400)
        self._json({"ok": True, **res})

    def _drain(self, n: int) -> None:
        """보낸 몸통은 읽어서 버림 (연결이 끊기지 않게)"""
        while n > 0:
            c = self.rfile.read(min(1 << 20, n))
            if not c:
                break
            n -= len(c)

    def _job_action(self, job: Job, action: str):
        if action == "speaker":
            if job.status != "need_speaker":
                return self._json({"error": "지금은 확인할 게 없어요"}, 409)
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n) or b"{}") if n else {}
            job.answer = "swap" if body.get("swap") else "keep"
            job.answered.set()
            return self._json({"ok": True})
        if action == "retry":
            if job.status != "error":
                return self._json({"error": "다시 할 게 없어요"}, 409)
            job.status, job.error = "queued", None
            with QLOCK:
                QUEUE.append(job)
                QLOCK.notify()
            return self._json({"ok": True})


class RemoteHandler(Handler):
    """바깥 문(127.0.0.1:8766). Tailscale Funnel 이 넘겨 준 요청만 여기로 온다."""
    REMOTE = True


def load_scorer() -> None:
    global SCORER
    try:
        from scoring import Scorer
        s = Scorer()
        s.load()
        SCORER = s
    except Exception:  # noqa: BLE001
        log("발음 채점 모델을 불러오지 못했어요:\n" + traceback.format_exc())
    finally:
        SCORER_DONE.set()


def main() -> None:
    ap = argparse.ArgumentParser(description="SpeakLoop 스튜디오 (내 PC 모드)")
    ap.add_argument("--port", type=int, default=PORT)
    ap.add_argument("--no-push", dest="push", action="store_false", help="GitHub에 올리지 않음 (시험용)")
    ap.add_argument("--no-report", dest="report", action="store_false", help="Claude 리포트를 건너뜀 (시험용)")
    ap.add_argument("--no-browser", dest="browser", action="store_false")
    ap.add_argument("--remote-port", type=int, default=remote.REMOTE_PORT, help="바깥 문 (주인 모드, Tailscale Funnel 이 여기로)")
    a = ap.parse_args()
    OPTS.push, OPTS.report = a.push, a.report
    if not OWNER:
        USER.mkdir(parents=True, exist_ok=True)
        if not (DATA / "lessons.json").exists():
            import index
            index.rebuild()  # 빈 수업 목록
    eng = settings.load()["engine"]
    if a.report and not report.find_bin(eng):
        log(f"⚠️ {report.ENGINES[eng]['label']} 프로그램을 찾지 못했어요. 화면의 '시작하기'에서 설치해 주세요.")
    threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=load_scorer, daemon=True).start()
    if OWNER and service.start_background():  # 카카오 계정 사용자가 올린 수업 처리 (.env 에 Supabase 설정이 있을 때)
        log("서비스 워커를 켰어요 (카카오 계정 수업 처리)")
    ThreadingHTTPServer.daemon_threads = True
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), partial(Handler, directory=str(DOCS)))
    if OWNER:  # 바깥 문: 연결 열쇠가 있어야만 받는다
        try:
            rsrv = ThreadingHTTPServer(("127.0.0.1", a.remote_port), partial(RemoteHandler, directory=str(DOCS)))
            threading.Thread(target=rsrv.serve_forever, daemon=True).start()
        except OSError as e:
            log(f"바깥 문({a.remote_port})을 열지 못했어요: {e}")
    url = f"http://localhost:{a.port}/"
    print(f"\n  SpeakLoop 스튜디오 ({'주인' if OWNER else '개인'} 모드): {url}\n  (끝내려면 이 창을 닫거나 Ctrl+C)\n", flush=True)
    if a.browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    sys.exit(main())
