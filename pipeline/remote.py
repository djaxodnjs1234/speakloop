"""폰 · 공개 사이트에서 내 Mac 스튜디오 쓰기 (원격 연결) — 주인 모드 전용.

구조
  · 스튜디오는 문을 두 개 연다.
      127.0.0.1:8765  이 Mac 브라우저 전용 (열쇠 없음, Host·Origin 이 localhost 여야 함)
      127.0.0.1:8766  바깥 전용. Tailscale Funnel 이 https://<이 Mac>.ts.net → 8766 으로 넘겨 준다.
  · 8766 으로 온 요청은 모두 바깥 요청으로 보고 연결 열쇠(key)가 맞아야 받는다.
    Funnel 이 어떤 헤더를 붙이는지(문서에 없음)에 기대지 않으려고 문을 나눴다.
  · 열쇠는 PROFILE/remote.json (git 제외). 폰은 메뉴 막대 앱의 QR(공개 사이트 #/pair?u=…&k=…)로 받아 브라우저에 둔다.
  · 받는 Origin 은 공개 사이트(GitHub Pages) 하나 — git remote 에서 계산한다.
비용: Tailscale 개인 요금제(무료) + Funnel(모든 요금제).
"""
from __future__ import annotations

import functools
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import quote

from common import PROFILE, ROOT, log, read_json, write_json

REMOTE_PORT = 8766
KEYFILE = PROFILE / "remote.json"
_lock = threading.Lock()


# ---------------------------------------------------------------- 공개 사이트 주소
@functools.cache
def site_url() -> str | None:
    """https://<user>.github.io/<repo>/ (git remote origin 에서). 시험용: SPEAKLOOP_SITE_URL"""
    env = os.environ.get("SPEAKLOOP_SITE_URL")
    if env:
        return env.rstrip("/") + "/"
    try:
        url = subprocess.run(["git", "remote", "get-url", "origin"], cwd=ROOT, capture_output=True,
                             text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None
    m = re.search(r"github\.com[:/]([^/]+)/([^/]+?)(?:\.git)?/?$", url)
    if not m:
        return None
    user, repo = m.group(1).lower(), m.group(2)
    return f"https://{user}.github.io/" + ("" if repo.lower() == f"{user}.github.io" else f"{repo}/")


def site_origin() -> str | None:
    u = site_url()
    m = re.match(r"^https?://[^/]+", u or "")
    return m.group(0) if m else None


# ---------------------------------------------------------------- 연결 열쇠
def key(create: bool = True) -> str | None:
    k = (read_json(KEYFILE, {}) or {}).get("key")
    if k or not create:
        return k
    return new_key()


def new_key() -> str:
    """새 열쇠 — 전에 연결한 기기는 모두 끊긴다."""
    with _lock:
        k = secrets.token_urlsafe(24)
        write_json(KEYFILE, {"key": k, "created": time.strftime("%Y-%m-%d %H:%M")}, pretty=True)
        os.chmod(KEYFILE, 0o600)
        return k


def check(given: str | None) -> bool:
    k = key(create=False)
    return bool(k and given) and hmac.compare_digest(k.encode(), str(given).encode())


# ---------------------------------------------------------------- Tailscale
def ts_bin() -> str | None:
    for c in ("/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale"):
        if os.path.exists(c):
            return c
    return shutil.which("tailscale")


def _ts(args: list[str], timeout: int = 10) -> subprocess.CompletedProcess | None:
    b = ts_bin()
    if not b:
        return None
    try:  # TAILSCALE_BE_CLI: 앱 안의 실행 파일을 명령줄 도구로 쓰기
        return subprocess.run([b, *args], capture_output=True, text=True, timeout=timeout,
                              env=dict(os.environ, TAILSCALE_BE_CLI="1"))
    except (OSError, subprocess.SubprocessError):
        return None


def ts_status() -> dict:
    """{installed, state: Running|NeedsLogin|Stopped|…, dns}"""
    if not ts_bin():
        return {"installed": False, "state": None, "dns": None}
    p = _ts(["status", "--json"])
    try:
        j = json.loads(p.stdout) if p and p.stdout.strip().startswith("{") else {}
    except json.JSONDecodeError:
        j = {}
    dns = ((j.get("Self") or {}).get("DNSName") or "").rstrip(".") or None
    return {"installed": True, "state": j.get("BackendState") or "Stopped", "dns": dns}


def funnel_on_config(dns: str) -> bool:
    """Funnel 이 이 Mac 의 443 → 127.0.0.1:8766 으로 켜져 있나 (설정 기준)"""
    p = _ts(["funnel", "status", "--json"])
    try:
        j = json.loads(p.stdout) if p and p.stdout.strip().startswith("{") else {}
    except json.JSONDecodeError:
        return False
    allow = any(v for k, v in (j.get("AllowFunnel") or {}).items() if k.startswith(dns))
    return allow and f"127.0.0.1:{REMOTE_PORT}" in json.dumps(j.get("Web") or {})


_on = {"proc": None, "lines": []}


def funnel_on() -> dict:
    """tailscale funnel --bg 8766. 처음이면 Tailscale 이 '허용하기' 주소를 준다 → 화면이 그 주소를 연다."""
    b = ts_bin()
    if not b:
        return {"ok": False, "error": "Tailscale 이 설치되어 있지 않아요"}
    old = _on["proc"]
    if old and old.poll() is None:
        old.kill()
    lines: list[str] = []
    p = subprocess.Popen([b, "funnel", "--bg", str(REMOTE_PORT)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                         text=True, env=dict(os.environ, TAILSCALE_BE_CLI="1"))
    _on.update(proc=p, lines=lines)

    def read():
        assert p.stdout is not None
        for line in p.stdout:
            lines.append(line.rstrip())
    threading.Thread(target=read, daemon=True).start()
    t0 = time.time()
    url = None
    while time.time() - t0 < 15:
        url = next((m.group(0) for l in lines for m in [re.search(r"https://login\.tailscale\.com/\S+", l)] if m), None)
        if url or p.poll() is not None:
            break
        time.sleep(0.3)
    if p.poll() is None and not url:
        time.sleep(1)
    log("tailscale funnel: " + " | ".join(lines[-6:]))
    return {"ok": p.poll() == 0, "approve_url": url, "output": lines[-6:]}


def funnel_off() -> dict:
    p = _ts(["funnel", "reset"])
    return {"ok": bool(p and p.returncode == 0), "output": (p.stdout + p.stderr).strip()[-300:] if p else ""}


def probe(base: str) -> bool:
    """바깥 주소로 실제로 들어와지나 (열쇠 없이 → 401 + 우리 앱 표시면 성공)"""
    try:
        urllib.request.urlopen(base + "api/ping", timeout=8)
        return False
    except urllib.error.HTTPError as e:
        try:
            return e.code == 401 and json.loads(e.read() or b"{}").get("app") == "speakloop-studio"
        except (ValueError, OSError):
            return False
    except (OSError, ValueError):
        return False


# ---------------------------------------------------------------- 화면 · 메뉴 막대 앱용 상태
def pair_url(base: str) -> str | None:
    site = site_url()
    return f"{site}#/pair?u={quote(base, safe='')}&k={key()}" if site else None


def status(check_net: bool = False) -> dict:
    """{site, tailscale{installed,state,dns}, url, funnel, reachable, pair}
    시험용: SPEAKLOOP_REMOTE_URL 을 주면 Tailscale 없이 그 주소를 바깥 주소로 본다."""
    out = {"site": site_url(), "port": REMOTE_PORT, "tailscale": ts_status(), "url": None, "funnel": False,
           "reachable": None, "pair": None}
    test = os.environ.get("SPEAKLOOP_REMOTE_URL")
    ts = out["tailscale"]
    if test:
        out["url"], out["funnel"] = test.rstrip("/") + "/", True
    elif ts["state"] == "Running" and ts["dns"]:
        out["url"] = f"https://{ts['dns']}/"
        out["funnel"] = funnel_on_config(ts["dns"])
    if out["funnel"]:
        out["pair"] = pair_url(out["url"])
        if check_net:
            out["reachable"] = probe(out["url"])
    return out
