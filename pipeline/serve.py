"""Mac에서 웹앱 미리 보기: uv run pipeline/serve.py [포트]  → http://localhost:8000

python -m http.server 와 달리 Range 요청을 지원해서 수업 음성의 구간 재생·탐색이 된다.
"""
from __future__ import annotations

import os
import re
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Accept-Ranges", "bytes")
        super().end_headers()

    def log_message(self, fmt, *args):  # 조용히
        pass

    def do_GET(self):
        # 일반 미리 보기: 웹앱의 '내 PC 모드' 확인에 아니라고 답한다 (콘솔 404 방지). 스튜디오는 studio.py
        if self.path.split("?")[0] == "/api/ping":
            body = b'{"ok": true, "app": "speakloop-preview"}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        return super().do_GET()

    def send_head(self):
        rng = self.headers.get("Range")
        path = self.translate_path(self.path)
        if not rng or not os.path.isfile(path):
            return super().send_head()
        m = re.match(r"bytes=(\d*)-(\d*)", rng)
        size = os.path.getsize(path)
        start = int(m.group(1)) if m and m.group(1) else 0
        end = int(m.group(2)) if m and m.group(2) else size - 1
        if start >= size:
            self.send_error(416)
            return None
        end = min(end, size - 1)
        f = open(path, "rb")
        f.seek(start)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        self._remaining = end - start + 1
        return f

    def copyfile(self, source, outputfile):
        rem = getattr(self, "_remaining", None)
        if rem is None:
            return super().copyfile(source, outputfile)
        try:
            while rem > 0:
                buf = source.read(min(65536, rem))
                if not buf:
                    break
                outputfile.write(buf)
                rem -= len(buf)
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            self._remaining = None


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    ThreadingHTTPServer.daemon_threads = True
    ThreadingHTTPServer.request_queue_size = 128  # 기본 5: 브라우저 · 시험이 한꺼번에 여러 파일을 받으면 연결이 끊김(ERR_CONNECTION_RESET)
    srv = ThreadingHTTPServer(("0.0.0.0", port), partial(Handler, directory=str(DOCS)))
    print(f"SpeakLoop: http://localhost:{port}  (끝내려면 Ctrl+C)")
    srv.serve_forever()
