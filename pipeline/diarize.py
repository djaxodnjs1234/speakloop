"""화자 구분 (sherpa-onnx, 계정·토큰 불필요).

- 분할: pyannote segmentation-3.0 (ONNX)
- 화자 임베딩: WeSpeaker ResNet34 (VoxCeleb, 영어)
- 2명으로 군집. 어느 쪽이 "나"인지는 profile/me.npy (내 목소리 임베딩)와 비교해서 정함.
"""
from __future__ import annotations

import numpy as np

from common import MODELS, PROFILE, SR, log, read_json, write_json

SEG_MODEL = MODELS / "sherpa-onnx-pyannote-segmentation-3-0" / "model.onnx"
EMB_MODEL = MODELS / "wespeaker_en_voxceleb_resnet34_LM.onnx"
ME_PROFILE = PROFILE / "me.npy"
TEACHER_PROFILE = PROFILE / "teacher.npy"


def _sherpa():
    import sherpa_onnx
    return sherpa_onnx


def diarize(samples: np.ndarray, out, force: bool = False) -> list[dict]:
    if out.exists() and not force:
        return read_json(out)
    so = _sherpa()
    cfg = so.OfflineSpeakerDiarizationConfig(
        segmentation=so.OfflineSpeakerSegmentationModelConfig(
            pyannote=so.OfflineSpeakerSegmentationPyannoteModelConfig(model=str(SEG_MODEL)), num_threads=4),
        embedding=so.SpeakerEmbeddingExtractorConfig(model=str(EMB_MODEL), num_threads=4),
        clustering=so.FastClusteringConfig(num_clusters=2),
        min_duration_on=0.2,
        min_duration_off=0.3,
    )
    sd = so.OfflineSpeakerDiarization(cfg)
    assert sd.sample_rate == SR
    log("화자 구분 중 (sherpa-onnx)")
    res = sd.process(samples).sort_by_start_time()
    segs = [{"s": round(r.start, 3), "e": round(r.end, 3), "spk": int(r.speaker)} for r in res]
    write_json(out, segs)
    log(f"화자 구분 완료: 구간 {len(segs)}개")
    return segs


class Embedder:
    def __init__(self):
        so = _sherpa()
        self.ext = so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(model=str(EMB_MODEL), num_threads=4))

    def embed(self, x: np.ndarray) -> np.ndarray:
        st = self.ext.create_stream()
        st.accept_waveform(sample_rate=SR, waveform=x)
        st.input_finished()
        v = np.array(self.ext.compute(st), dtype=np.float32)
        return v / (np.linalg.norm(v) + 1e-9)


def speaker_embeddings(samples: np.ndarray, segs: list[dict], max_total: float = 90.0) -> dict[int, np.ndarray]:
    """화자별로 긴 구간부터 최대 90초를 골라 임베딩 평균."""
    emb = Embedder()
    out = {}
    for spk in sorted({s["spk"] for s in segs}):
        cand = sorted([s for s in segs if s["spk"] == spk and s["e"] - s["s"] >= 1.5],
                      key=lambda s: s["e"] - s["s"], reverse=True)
        vecs, total = [], 0.0
        for s in cand:
            x = samples[int(s["s"] * SR):int(s["e"] * SR)]
            vecs.append(emb.embed(x))
            total += s["e"] - s["s"]
            if total >= max_total:
                break
        if vecs:
            v = np.mean(vecs, axis=0)
            out[spk] = v / (np.linalg.norm(v) + 1e-9)
    return out


def _load(path) -> np.ndarray | None:
    return np.load(path) if path.exists() else None


def _save(path, vec: np.ndarray) -> None:
    PROFILE.mkdir(parents=True, exist_ok=True)
    old = _load(path)
    if old is not None:  # 수업이 늘어날수록 평균을 갱신
        vec = old * 0.7 + vec * 0.3
    np.save(path, vec / (np.linalg.norm(vec) + 1e-9))


def load_me_profile() -> np.ndarray | None:
    return _load(ME_PROFILE)


def save_me_profile(vec: np.ndarray) -> None:
    _save(ME_PROFILE, vec)


def save_teacher_profile(vec: np.ndarray) -> None:
    _save(TEACHER_PROFILE, vec)


def relabel_lines(samples: np.ndarray, lines: list[dict]) -> int:
    """수업마다 하는 2명 군집이 틀린 경우를 줄 단위로 바로잡음.
    각 줄의 목소리 임베딩이 '나' 프로필과 '선생님' 프로필 중 어느 쪽에 확실히 더 가까운지 본다.
    (짧은 줄은 임베딩이 불안정해 기준을 높게). 반환: 바꾼 줄 수"""
    me, t = _load(ME_PROFILE), _load(TEACHER_PROFILE)
    if me is None or t is None:
        return 0
    emb = Embedder()
    changed = 0
    for ln in lines:
        dur = ln["e"] - ln["s"]
        if dur < 1.0:
            continue
        v = emb.embed(samples[int(ln["s"] * SR):int(ln["e"] * SR)])
        diff = float(v @ me - v @ t)
        thr = 0.1 if dur >= 2.5 else 0.2
        new = "me" if diff > thr else "t" if diff < -thr else ln["sp"]
        if new != ln["sp"]:
            ln["sp"] = new
            ln["relabeled"] = True
            changed += 1
    return changed


def _chunks(words: list, size: float = 1.5) -> list[list]:
    """줄의 단어를 약 1.5초 묶음으로 나눔. 끝에 남은 0.8초 미만 조각은 앞 묶음에 붙임."""
    out, cur = [], []
    for w in words:
        cur.append(w)
        if cur[-1][2] - cur[0][1] >= size:
            out.append(cur)
            cur = []
    if cur:
        if out and cur[-1][2] - cur[0][1] < 0.8:
            out[-1] = out[-1] + cur
        else:
            out.append(cur)
    return out


def refine_speakers(samples: np.ndarray, lines: list[dict], me: np.ndarray | None = None,
                    t: np.ndarray | None = None) -> tuple[list[dict], int]:
    """수업 단위 2명 군집이 틀린 곳을 1.5초 묶음 단위로 바로잡음.
    - 묶음마다 목소리 임베딩이 '나' 프로필과 '선생님' 프로필 중 어디에 가까운지(diff = 나 유사도 − 선생님 유사도)를 잰다.
    - 수업마다 녹음 상태가 달라 diff 분포가 이동하므로, 그 수업의 diff를 두 무리로 나눠 기준점(mid)과 여유(margin)를 정한다.
    - 확실한 묶음만 화자를 정하고, 애매한 묶음은 이웃을 따른다. 한 줄 안에서 화자가 바뀌면 줄을 나눈다.
    me·t 를 주면 그 목소리 중심을 쓰고(프로필과 잘 안 맞는 수업은 그 수업의 군집 중심), 없으면 저장된 프로필.
    반환: (새 줄 목록, 화자가 바뀐 단어 수)"""
    if me is None or t is None:
        me, t = _load(ME_PROFILE), _load(TEACHER_PROFILE)
    if me is None or t is None or not lines:
        return lines, 0
    emb = Embedder()
    axis = me - t
    ch = []  # [줄 번호, 단어들, diff 또는 None]
    for li, ln in enumerate(lines):
        for c in _chunks(ln["w"]):
            s, e = c[0][1], c[-1][2]
            d = float(emb.embed(samples[int(s * SR):int(e * SR)]) @ axis) if e - s >= 0.8 else None
            ch.append([li, c, d])
    ds = np.array([c[2] for c in ch if c[2] is not None])
    if len(ds) < 20:
        return lines, 0
    lo, hi = np.percentile(ds, 10), np.percentile(ds, 90)
    for _ in range(30):
        m = (lo + hi) / 2
        a, b = ds[ds < m], ds[ds >= m]
        if not len(a) or not len(b):
            break
        lo, hi = float(a.mean()), float(b.mean())
    if hi - lo < 0.2:  # 두 목소리가 잘 갈리지 않으면 손대지 않음
        return lines, 0
    mid, margin = (lo + hi) / 2, 0.25 * (hi - lo)
    log(f"화자 재판정 기준: 나 ≈ {hi:+.2f}, 선생님 ≈ {lo:+.2f}, 경계 {mid:+.2f}±{margin:.2f}")

    out, moved = [], 0
    for li, ln in enumerate(lines):
        cs = [c for c in ch if c[0] == li]
        lab = ["me" if c[2] is not None and c[2] > mid + margin else
               "t" if c[2] is not None and c[2] < mid - margin else None for c in cs]
        if not any(lab):
            out.append(ln)
            continue
        # 애매한 묶음은 앞(없으면 뒤)의 확실한 묶음을 따름
        for k in range(len(lab)):
            if lab[k] is None:
                prev = next((lab[j] for j in range(k - 1, -1, -1) if lab[j]), None)
                lab[k] = prev or next(x for x in lab[k + 1:] if x)
        # 1.2초 미만의 짧은 섬은 앞 화자에 붙임
        runs = []
        for c, l in zip(cs, lab):
            if runs and runs[-1][0] == l:
                runs[-1][1].extend(c[1])
            else:
                runs.append([l, list(c[1])])
        merged = []
        for l, ws in runs:
            if merged and (ws[-1][2] - ws[0][1] < 1.2):
                merged[-1][1].extend(ws)
            else:
                merged.append([l, ws])
        if len(merged) > 1 and merged[0][1][-1][2] - merged[0][1][0][1] < 1.2:
            merged[1][1][:0] = merged[0][1]
            merged.pop(0)
        for l, ws in merged:
            if l != ln["sp"]:
                moved += len(ws)
            nl = {"sp": l, "s": ws[0][1], "e": ws[-1][2], "text": " ".join(w[0] for w in ws), "w": ws}
            if len(merged) == 1:
                nl["text"] = ln["text"]
            if l != ln["sp"]:
                nl["relabeled"] = True
            out.append(nl)
    for i, ln in enumerate(out):
        ln["i"] = i
    return out, moved


def level_ratio(samples: np.ndarray, lines: list[dict]) -> float:
    """내 줄 음량 / 선생님 줄 음량 (중앙값). 많이 작으면 내 마이크가 제대로 녹음되지 않은 수업."""
    def rms(ln):
        x = samples[int(ln["s"] * SR):int(ln["e"] * SR)]
        return float(np.sqrt(np.mean(x ** 2))) if len(x) else 0.0
    a = [rms(l) for l in lines if l["sp"] == "me" and l["e"] - l["s"] >= 1.0]
    b = [rms(l) for l in lines if l["sp"] == "t" and l["e"] - l["s"] >= 1.0]
    if not a or not b:
        return 0.0
    return round(float(np.median(a) / (np.median(b) + 1e-9)), 3)


def pick_me(embs: dict[int, np.ndarray]) -> tuple[int | None, float]:
    """프로필과 가장 비슷한 화자 번호와 유사도 차이. 프로필이 없으면 (None, 0)."""
    prof = load_me_profile()
    if prof is None or not embs:
        return None, 0.0
    sims = {k: float(np.dot(v, prof)) for k, v in embs.items()}
    best = max(sims, key=sims.get)
    others = [s for k, s in sims.items() if k != best]
    return best, sims[best] - (max(others) if others else 0.0)
