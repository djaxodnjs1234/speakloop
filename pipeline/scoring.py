"""연습 녹음 발음 채점 (내 PC 전용, 무료 로컬 모델).

단어 카드·섀도잉에서 녹음한 내 목소리를 정답 문장과 음소 단위로 비교한다.
수업 분석(phonemes.score_lines)과 같은 방법·같은 기준값을 쓴다.
  1. 정답 음소열(espeak-ng) vs 한국인 오류 변형 음소열의 CTC 우도 비교 (patterns.variants)
  2. LPR = NLL(변형) - NLL(정답). 기준값(patterns.THRESH)보다 작으면 "의심/확실"
  3. 기계가 들은 음소(greedy)도 함께 돌려줘서 화면에 정답 소리와 나란히 보여 준다
"""
from __future__ import annotations

import subprocess
import tempfile
import threading

import numpy as np

import patterns as P
from common import SR, clean_word, log
from phonemes import G2P, PhonemeModel


def decode(blob: bytes, suffix: str = ".webm") -> np.ndarray:
    """브라우저 녹음(webm/mp4/ogg)을 16kHz 모노 float32로."""
    with tempfile.NamedTemporaryFile(suffix=suffix) as f:
        f.write(blob)
        f.flush()
        out = subprocess.run(["ffmpeg", "-v", "error", "-i", f.name, "-ac", "1", "-ar", str(SR), "-f", "f32le", "pipe:1"],
                             capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype=np.float32).copy()


def trim(x: np.ndarray, pad: float = 0.15) -> tuple[np.ndarray, float]:
    """앞뒤 무음을 잘라 말한 부분만. 반환: (잘린 소리, 최대 음량 RMS)."""
    hop = int(SR * 0.02)
    n = len(x) // hop
    if n == 0:
        return x, 0.0
    rms = np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1))
    peak = float(rms.max())
    on = np.where(rms > max(0.006, peak * 0.12))[0]
    if not len(on):
        return x, peak
    p = int(pad * SR)
    a, b = max(0, on[0] * hop - p), min(len(x), (on[-1] + 1) * hop + p)
    return x[a:b], peak


def _edit_ratio(a: list[str], b: list[str]) -> float:
    if not a and not b:
        return 0.0
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, d[0] = d[0], i
        for j, y in enumerate(b, 1):
            prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (x != y))
    return d[len(b)] / max(len(a), len(b))


class Scorer:
    """서버가 켜질 때 한 번 모델을 불러 두고 계속 쓴다."""

    def __init__(self):
        self.model: PhonemeModel | None = None
        self.g2p: G2P | None = None
        self.lock = threading.Lock()

    def load(self) -> None:
        with self.lock:
            if self.model is None:
                self.model = PhonemeModel()
                self.g2p = G2P(self.model.vocab)
                log("발음 채점 준비 완료")

    def score(self, blob: bytes, text: str, suffix: str = ".webm") -> dict:
        self.load()
        x = decode(blob, suffix)
        if len(x) < SR * 0.25:
            return {"ok": False, "reason": "short"}
        x, peak = trim(x)
        if peak < 0.01:
            return {"ok": False, "reason": "quiet"}
        words = [w for w in (clean_word(t) for t in text.split()) if w]
        if not words:
            return {"ok": False, "reason": "text"}
        with self.lock:
            m, g2p = self.model, self.g2p
            g2p.prepare(words)
            phones, word_of = [], []
            for j, w in enumerate(words):
                toks = g2p(w)
                phones.extend(toks)
                word_of.extend([j] * len(toks))
            if len(phones) < 1:
                return {"ok": False, "reason": "text"}
            lp = m.logprobs(x)
            heard = m.greedy(lp)
            if lp.shape[0] < len(phones) + 2:
                return {"ok": False, "reason": "short"}
            vars_ = P.variants(phones, word_of, words, set())
            losses = m.nll(lp, [phones] + [v[4] for v in vars_]) if vars_ else m.nll(lp, [phones])
        base = losses[0]
        best: dict[tuple, tuple] = {}
        for (pat, pos, exp, alt, _), loss in zip(vars_, losses[1:]):
            lpr = loss - base
            if (pat, pos) not in best or lpr < best[(pat, pos)][0]:
                best[(pat, pos)] = (lpr, exp, alt)
        checks = []
        for (pat, pos), (lpr, exp, alt) in sorted(best.items(), key=lambda kv: kv[0][1]):
            t_mid, t_high = P.THRESH.get(pat, P.DEFAULT_THRESH)
            c = "high" if lpr < -t_high else "mid" if lpr < -t_mid else "ok"
            checks.append({"p": pat, "w": words[word_of[pos]], "pos": pos, "exp": exp, "got": alt, "lpr": round(lpr, 2), "c": c})
        sim = 1.0 - _edit_ratio(phones, heard)
        return {
            "ok": True,
            "words": [{"w": w, "ipa": "".join(g2p(w))} for w in words],
            "expected": "".join(phones),
            "heard": "".join(heard),
            "sim": round(sim, 2),
            "dur": round(len(x) / SR, 2),
            "checks": checks,
        }
