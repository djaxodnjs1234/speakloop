"""가짜 Claude API: 받은 요청을 기록하고, 스크립트의 ME 줄 번호로 형식에 맞는 리포트 JSON 을 스트리밍한다."""
import json
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

LOG = Path(sys.argv[2])


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n))
        with LOG.open("a") as f:
            f.write(json.dumps({"path": self.path, "headers": dict(self.headers), "body": body}, ensure_ascii=False) + "\n")
        sent = self.headers.get("x-api-key") or (self.headers.get("authorization") or "").removeprefix("Bearer ")
        if sent == "sk-ant-bad":  # 틀린 키 → 401 (사용자 키 문제 처리 시험)
            msg = json.dumps({"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}}).encode()
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(msg)))
            self.end_headers()
            self.wfile.write(msg)
            return
        prompt = body["messages"][0]["content"]
        if isinstance(prompt, list):
            prompt = " ".join(b.get("text", "") for b in prompt)
        me = [int(m.group(1)) for m in re.finditer(r"^\s*(\d+) ME ", prompt, re.M)]
        t = [int(m.group(1)) for m in re.finditer(r"^\s*(\d+) T  ", prompt, re.M)]
        lid = re.search(r'"id" 는 "([^"]+)"', prompt).group(1)
        retry = len(body["messages"]) > 1
        corr_l = me[0] if retry else (t[0] if t else 99999)  # 처음엔 일부러 틀린 줄 번호 → 검사에 걸려 다시 묻는지 본다
        an = {"id": lid, "title": "시험 리포트", "summary": "시험 요약입니다.", "topics": ["시험"],
              "corrections": [{"type": "grammar", "by": "claude", "l": corr_l, "ref_l": None, "said": "a", "better": "b", "why": "c"}],
              "pronunciation": [], "expressions": [{"en": "x", "ko": "엑스", "l": None}],
              "strengths": ["s"], "next_focus": ["n"], "ask_teacher": ["q"]}
        text = json.dumps(an, ensure_ascii=False)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()

        def ev(name, data):
            self.wfile.write(f"event: {name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode())
        ev("message_start", {"type": "message_start", "message": {"id": "msg_1", "type": "message", "role": "assistant",
            "model": body["model"], "content": [], "stop_reason": None, "stop_sequence": None,
            "usage": {"input_tokens": 1000, "output_tokens": 1, "cache_creation_input_tokens": 9000 if not retry else 0,
                      "cache_read_input_tokens": 9000 if retry else 0}}})
        ev("content_block_start", {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}})
        for i in range(0, len(text), 50):
            ev("content_block_delta", {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text[i:i + 50]}})
        ev("content_block_stop", {"type": "content_block_stop", "index": 0})
        ev("message_delta", {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence": None},
                             "usage": {"output_tokens": 800}})
        ev("message_stop", {"type": "message_stop"})


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
