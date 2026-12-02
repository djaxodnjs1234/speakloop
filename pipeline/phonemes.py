"""발음 분석 (내 말만): 한국인 오류 패턴 가설 검정.

1. 기대 음소: espeak-ng (en-us) IPA
2. 음소 확률: facebook/wav2vec2-xlsr-53-espeak-cv-ft (CTC, 20ms 프레임)
3. 정답 음소열 vs 변형 음소열(예: right 의 ɹ→l)의 CTC 음의 로그우도를 비교.
   LPR = NLL(변형) - NLL(정답). 음수면 변형이 내 음성에 더 잘 맞음 = 오류 의심.
"""
from __future__ import annotations

import json
import subprocess
from collections import defaultdict

import numpy as np

from common import SR, WORK, clean_word, log, read_json, write_json
import patterns as P

REPO = "facebook/wav2vec2-xlsr-53-espeak-cv-ft"
G2P_CACHE = WORK / "g2p_cache.json"

# 판정 기준(nat)은 patterns.THRESH (패턴별). calibrate.py 로 원어민 녹음 오탐률을 보고 조정.
MIN_WORD_PROB = 0.5  # Whisper 가 자신 없는 단어는 판정하지 않음 (기대 음소부터 틀릴 수 있음)


# ---------------------------------------------------------------- G2P
class G2P:
    def __init__(self, vocab: dict[str, int]):
        self.vocab = vocab
        self.cache: dict[str, list[str]] = read_json(G2P_CACHE, {}) or {}

    def _espeak(self, words: list[str]) -> list[str]:
        out = subprocess.run(["espeak-ng", "-q", "-v", "en-us", "--ipa", "--sep=_"],
                             input="\n".join(words) + "\n", capture_output=True, text=True, check=True).stdout
        lines = [l.strip() for l in out.splitlines() if l.strip()]
        if len(lines) != len(words):  # 줄 수가 어긋나면 한 단어씩
            lines = [subprocess.run(["espeak-ng", "-q", "-v", "en-us", "--ipa", "--sep=_", w],
                                    capture_output=True, text=True, check=True).stdout.strip() for w in words]
        return lines

    def _to_tokens(self, ipa: str) -> list[str]:
        toks = []
        for chunk in ipa.replace(" ", "_").split("_"):
            ph = chunk.replace("ˈ", "").replace("ˌ", "").strip()
            if not ph:
                continue
            if ph in self.vocab:
                toks.append(ph)
            elif ph.replace("ː", "") in self.vocab:
                toks.append(ph.replace("ː", ""))
            else:  # 모르는 묶음은 글자 단위로
                toks.extend(c for c in ph if c in self.vocab)
        return toks

    def prepare(self, words: list[str]) -> None:
        todo = sorted({w for w in words if w and w not in self.cache})
        for i in range(0, len(todo), 200):
            batch = todo[i:i + 200]
            for w, ipa in zip(batch, self._espeak(batch)):
                self.cache[w] = self._to_tokens(ipa)
        if todo:
            write_json(G2P_CACHE, self.cache)

    def __call__(self, w: str) -> list[str]:
        if w not in self.cache:
            self.prepare([w])
        return self.cache[w]


# ---------------------------------------------------------------- 모델
class PhonemeModel:
    def __init__(self):
        import torch
        from huggingface_hub import hf_hub_download
        from transformers import Wav2Vec2FeatureExtractor, Wav2Vec2ForCTC

        self.torch = torch
        self.dev = "mps" if torch.backends.mps.is_available() else "cpu"
        log(f"음소 모델 불러오는 중 ({REPO}, {self.dev})")
        self.model = Wav2Vec2ForCTC.from_pretrained(REPO).to(self.dev).eval()
        self.fe = Wav2Vec2FeatureExtractor.from_pretrained(REPO)
        self.vocab: dict[str, int] = json.load(open(hf_hub_download(REPO, "vocab.json"), encoding="utf-8"))
        self.blank = self.vocab["<pad>"]
        self.id2tok = {v: k for k, v in self.vocab.items()}

    def logprobs(self, x: np.ndarray):
        torch = self.torch
        inp = self.fe(x, sampling_rate=SR, return_tensors="pt").input_values.to(self.dev)
        with torch.no_grad():
            logits = self.model(inp).logits[0].float()
        return torch.log_softmax(logits, dim=-1).cpu()

    def nll(self, lp, seqs: list[list[str]], batch: int = 96) -> list[float]:
        """음소열마다 CTC 음의 로그우도."""
        torch = self.torch
        F = torch.nn.functional
        T = lp.shape[0]
        out: list[float] = []
        for i in range(0, len(seqs), batch):
            b = seqs[i:i + batch]
            ids = [[self.vocab[t] for t in s] for s in b]
            lps = lp.unsqueeze(1).expand(-1, len(b), -1)
            tgt = torch.tensor([t for s in ids for t in s], dtype=torch.long)
            tl = torch.tensor([len(s) for s in ids], dtype=torch.long)
            il = torch.full((len(b),), T, dtype=torch.long)
            loss = F.ctc_loss(lps, tgt, il, tl, blank=self.blank, reduction="none", zero_infinity=True)
            out.extend(loss.tolist())
        return out

    def greedy(self, lp) -> list[str]:
        ids = lp.argmax(-1).tolist()
        toks, prev = [], None
        for t in ids:
            if t != prev and t != self.blank:
                toks.append(self.id2tok[t])
            prev = t
        return toks


# ---------------------------------------------------------------- 분석
def _chunks(words: list, max_len: float = 12.0):
    """한 줄이 너무 길면 단어 경계에서 나눔."""
    cur = []
    for wi, w in enumerate(words):
        if cur and w[2] - words[cur[0]][1] > max_len:
            yield cur
            cur = []
        cur.append(wi)
    if cur:
        yield cur


def score_lines(samples: np.ndarray, lines: list[dict], speaker: str = "me", model: PhonemeModel | None = None,
                collect: list | None = None, max_len: float = 12.0) -> dict:
    model = model or PhonemeModel()
    g2p = G2P(model.vocab)
    targets = [ln for ln in lines if ln["sp"] == speaker]
    g2p.prepare([clean_word(w[0]) for ln in targets for w in ln["w"]])

    flags = []
    opp: dict[str, int] = defaultdict(int)
    err: dict[str, dict[str, int]] = defaultdict(lambda: {"high": 0, "mid": 0})
    words_by_pat: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    ipa_of: dict[str, str] = {}
    n_words = 0

    for k, ln in enumerate(targets):
        if k % 25 == 0:
            log(f"  발음 분석 {k}/{len(targets)} 줄")
        for idxs in _chunks(ln["w"], max_len):
            ws = [ln["w"][i] for i in idxs]
            phones, word_of, wtexts, skip = [], [], [], set()
            for j, w in enumerate(ws):
                cw = clean_word(w[0])
                wtexts.append(cw)
                toks = g2p(cw) if cw else []
                if not toks or w[3] < MIN_WORD_PROB:
                    skip.add(j)
                phones.extend(toks)
                word_of.extend([j] * len(toks))
            if len(phones) < 2:
                continue
            n_words += sum(1 for j, t in enumerate(wtexts) if t and j not in skip)
            s0 = max(0.0, ws[0][1] - 0.08)
            s1 = ws[-1][2] + 0.08
            x = samples[int(s0 * SR):int(s1 * SR)]
            if len(x) < SR * 0.3:
                continue
            lp = model.logprobs(x)
            if lp.shape[0] < len(phones) + 2:
                continue
            vars_ = P.variants(phones, word_of, wtexts, skip)
            if not vars_:
                continue
            losses = model.nll(lp, [phones] + [v[4] for v in vars_])
            base = losses[0]
            # 같은 위치·패턴에서는 가장 의심스러운 변형 하나만
            best: dict[tuple, tuple] = {}
            for (pat, pos, exp, alt, _), loss in zip(vars_, losses[1:]):
                lpr = loss - base
                key = (pat, pos)
                if key not in best or lpr < best[key][0]:
                    best[key] = (lpr, exp, alt)
            for (pat, pos), (lpr, exp, alt) in best.items():
                opp[pat] += 1
                if collect is not None:
                    collect.append((pat, lpr))
                t_mid, t_high = P.THRESH.get(pat, P.DEFAULT_THRESH)
                if lpr >= -t_mid:
                    continue
                j = word_of[pos]
                wi = idxs[j]
                w = ln["w"][wi]
                conf = "high" if lpr < -t_high else "mid"
                err[pat][conf] += 1
                words_by_pat[pat][wtexts[j]] += 1
                ipa_of[wtexts[j]] = "".join(g2p(wtexts[j]))
                flags.append({"l": ln["i"], "wi": wi, "w": wtexts[j], "p": pat, "exp": exp, "got": alt,
                              "lpr": round(lpr, 2), "c": conf, "s": w[1], "e": w[2]})

    pats = {}
    for pat in P.ALL:
        if opp.get(pat):
            e = err.get(pat, {"high": 0, "mid": 0})
            top = sorted(words_by_pat.get(pat, {}).items(), key=lambda kv: -kv[1])[:12]
            pats[pat] = {"n": opp[pat], "high": e["high"], "mid": e["mid"],
                         "rate": round((e["high"] + e["mid"]) / opp[pat], 4),
                         "words": [[w, c] for w, c in top]}
    flags.sort(key=lambda f: (f["l"], f["wi"]))
    return {"model": REPO, "thresholds": {k: list(P.THRESH.get(k, P.DEFAULT_THRESH)) for k in P.ALL}, "words": n_words,
            "flags": flags, "patterns": pats, "ipa": ipa_of}
