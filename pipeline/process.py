"""SpeakLoop 처리 파이프라인: 수업 녹음 → 스크립트·화자·발음 분석 → docs/data

사용법
  uv run pipeline/process.py ~/Downloads/2026-11-02*.mp3 ...   # 새 수업 처리
  uv run pipeline/process.py --ids 2026-11-02                    # recordings/ 에 있는 수업 다시 처리
  uv run pipeline/process.py --set-me 2026-11-02 1               # "나"가 화자 1이라고 지정(프로필 저장)
  uv run pipeline/process.py --rebuild-profiles --ids 2026-11-02 ... # 목소리 프로필 새로 만들고 다시 처리
  옵션: --force (모든 단계 다시), --no-pron (발음 분석 생략), --redo-pron (발음 분석만 다시)
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import RECS, SR, lesson_dir, lesson_id_from, log, read_json, work_dir, write_json  # noqa: E402
import audio  # noqa: E402
import diarize as D  # noqa: E402
import index  # noqa: E402
import segment  # noqa: E402
import stats  # noqa: E402
import transcribe  # noqa: E402

_pmodel = None


def phoneme_model():
    global _pmodel
    if _pmodel is None:
        from phonemes import PhonemeModel
        _pmodel = PhonemeModel()
    return _pmodel


def decide_me(lid: str, samples, dsegs, words, override: int | None) -> tuple[int, str]:
    wd = work_dir(lid)
    embs = D.speaker_embeddings(samples, dsegs)
    np.savez(wd / "speakers.npz", **{str(k): v for k, v in embs.items()})
    def save(me):
        D.save_me_profile(embs[me])
        for k, v in embs.items():
            if k != me:
                D.save_teacher_profile(v)
    if override is not None:
        save(override)
        return override, "manual"
    me, margin = D.pick_me(embs)
    if me is not None:
        if margin > 0.1:
            save(me)
        return me, f"profile(margin={margin:.2f})"
    # 프로필이 없을 때 추정: Whisper 가 덜 자신 있게 받아 적은 쪽(비원어민)을 "나"로
    probs: dict[int, list[float]] = {}
    for w in words:
        probs.setdefault(w["spk"], []).append(w["p"])
    me = min(probs, key=lambda k: float(np.mean(probs[k])))
    return me, "guess(확인 필요)"


def confirm_me(lid: str) -> None:
    """자동으로 고른 '나'가 맞다고 확인(스튜디오): 다시 처리하지 않고 목소리 프로필만 저장하고 수동 확정으로 표시."""
    wd = work_dir(lid)
    meta = read_json(wd / "meta.json", {}) or {}
    if "me" not in meta or not (wd / "speakers.npz").exists():
        raise SystemExit(f"{lid}: 처리 기록이 없습니다")
    me = int(meta["me"])
    z = np.load(wd / "speakers.npz")
    D.save_me_profile(z[str(me)])
    for k in z.files:
        if int(k) != me:
            D.save_teacher_profile(z[k])
    meta["me_how"] = "manual"
    write_json(wd / "meta.json", meta, pretty=True)
    log(f"{lid}: 나 = 화자 {me} 확인, 목소리 프로필 저장")


def rebuild_profiles() -> None:
    """work/*/speakers.npz 와 meta.json 의 '나' 지정으로 내·선생님 목소리 프로필을 새로 만듦."""
    from common import PROFILE, WORK
    me, t = [], []
    for z in sorted(WORK.glob("*/speakers.npz")):
        meta = read_json(z.parent / "meta.json", {}) or {}
        how = meta.get("me_how", "")
        sure = how == "manual" or (how.startswith("profile(margin=") and float(how[15:-1]) >= 0.1)
        if "me" not in meta or not sure:
            continue
        d = np.load(z)
        for k in d.files:
            (me if int(k) == meta["me"] else t).append(d[k])
    PROFILE.mkdir(parents=True, exist_ok=True)
    for name, vs in (("me", me), ("teacher", t)):
        if vs:
            v = np.mean(vs, axis=0)
            np.save(PROFILE / f"{name}.npy", v / (np.linalg.norm(v) + 1e-9))
    log(f"프로필 다시 만듦: 나 {len(me)}개 · 선생님 {len(t)}개 수업")


def process(lid: str, src: Path | None, args) -> None:
    if src is not None:
        RECS.mkdir(parents=True, exist_ok=True)
        dst = RECS / f"{lid}{src.suffix.lower()}"
        if not dst.exists():
            shutil.copy2(src, dst)
        src = dst
    else:
        cands = sorted(RECS.glob(f"{lid}.*"))
        if not cands:
            raise SystemExit(f"recordings/ 에 {lid} 녹음이 없습니다")
        src = cands[0]

    wd = work_dir(lid)
    a = audio.prepare(src, lid, force=args.force)
    if audio.channels_differ(src):
        log(f"{lid}: ⚠️ 좌우 채널이 다릅니다. 채널로 화자를 나누면 더 정확할 수 있습니다.")
    tr = transcribe.transcribe(a["wav"], wd / "whisper.json", force=args.force)
    samples = audio.load_wav(a["wav"])
    dsegs = D.diarize(samples, wd / "diar.json", force=args.force)

    words = [w for s in tr["segments"] for w in s["words"]]
    words = segment.assign_speakers(words, dsegs)
    segment.smooth(words)

    meta = read_json(wd / "meta.json", {}) or {}
    override = args.set_me if args.set_me is not None else None
    if override is None and "me" in meta and not args.force:
        me, how = meta["me"], meta.get("me_how", "saved")
    else:
        me, how = decide_me(lid, samples, dsegs, words, override)
    meta.update({"me": me, "me_how": how})
    write_json(wd / "meta.json", meta, pretty=True)
    log(f"{lid}: 나 = 화자 {me} ({how})")

    lines = segment.build_lines(words, me)
    # 화자 재판정: '나' 군집이 저장된 프로필과 확실히 맞으면(수동 지정·margin ≥ 0.1) 프로필 기준,
    # 아니면(예: 선생님이 폰으로 연결해 음색이 달라진 수업) 이 수업의 두 군집 중심 기준으로 한다.
    n0 = len(lines)
    sure = how == "manual" or (how.startswith("profile(margin=") and float(how[15:-1]) >= 0.1)
    cm = ct = None
    if not sure and (wd / "speakers.npz").exists():
        z = np.load(wd / "speakers.npz")
        others = [z[k] for k in z.files if int(k) != me]
        if str(me) in z.files and others:
            cm, ct = z[str(me)], np.mean(others, axis=0)
            log(f"{lid}: 프로필 일치가 약해 이 수업의 목소리 중심으로 재판정")
    lines, n_fix = D.refine_speakers(samples, lines, cm, ct)
    if n_fix:
        log(f"{lid}: 단어 {n_fix}개의 화자를 바로잡음 (줄 {n0} → {len(lines)})")
    st = stats.lesson_stats(lines)
    st["level_ratio"] = D.level_ratio(samples, lines)
    warn = []
    # 내 마이크가 녹음되지 않으면 선생님 질문 뒤 내 답 자리가 거의 무음이 됨 (정상 수업은 무음 ≤ 10%)
    win = samples[: len(samples) // SR * SR].reshape(-1, SR)
    st["silent"] = round(float((np.sqrt((win ** 2).mean(1)) < 0.002).mean()), 3)
    if st["silent"] > 0.25 and st["me_ratio"] < 0.35:
        warn.append("me_quiet")
        log(f"{lid}: ⚠️ 내 마이크 소리가 거의 녹음되지 않음 (무음 {st['silent']:.0%}) — 듣기용으로 표시")
    elif st["level_ratio"] < 0.8:  # 정상 수업은 내 목소리가 선생님보다 2.5~8배 큼
        warn.append("me_soft")
        log(f"{lid}: ⚠️ 내 목소리가 작게 녹음됨 (음량 비 {st['level_ratio']}) — 내 말 전사가 부정확할 수 있음")
    out = lesson_dir(lid)
    write_json(out / "transcript.json", {
        "id": lid, "date": lid[:10], "kind": "audio", "duration": a["duration"], "audio": f"media/{lid}.m4a",
        "asr": tr["model"], "me_how": how, "warn": warn, "stats": st, "lines": lines,
    })
    log(f"{lid}: 줄 {len(lines)}개 (나 {st['me']['lines']}, 선생님 {st['t']['lines']}), "
        f"내 발화 비율 {st['me_ratio']:.0%}, 내 말 속도 {st['me']['wpm']} WPM")

    # 확인용 샘플 출력
    for sp in ("me", "t"):
        ex = [l["text"] for l in lines if l["sp"] == sp and len(l["w"]) >= 6][:3]
        log(f"  [{sp}] " + " | ".join(ex))

    if not args.no_pron and (args.redo_pron or args.force or override is not None
                             or not (out / "pron.json").exists()):
        from phonemes import score_lines
        log(f"{lid}: 발음 분석 시작")
        pr = score_lines(samples, lines, "me", phoneme_model())
        pr["id"] = lid
        write_json(out / "pron.json", pr)
        top = sorted(pr["patterns"].items(), key=lambda kv: -kv[1]["rate"])[:5]
        log(f"{lid}: 발음 표시 {len(pr['flags'])}개 · 상위 패턴 " +
            ", ".join(f"{k} {v['rate']:.0%}({v['high']}+{v['mid']}/{v['n']})" for k, v in top))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="*")
    ap.add_argument("--ids", nargs="*", default=[])
    ap.add_argument("--set-me", nargs=2, metavar=("LESSON", "SPEAKER"))
    ap.add_argument("--confirm-me", metavar="LESSON", help="자동으로 고른 '나'가 맞다고 확인 (프로필만 저장)")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--no-pron", action="store_true")
    ap.add_argument("--redo-pron", action="store_true")
    ap.add_argument("--rebuild-profiles", action="store_true", help="저장된 수업들로 목소리 프로필 다시 만들기")
    args = ap.parse_args()
    if args.rebuild_profiles:
        rebuild_profiles()
    if args.confirm_me:
        confirm_me(args.confirm_me)
        return

    jobs: list[tuple[str, Path | None]] = []
    if args.set_me:
        lid, spk = args.set_me
        args.set_me = int(spk)
        jobs.append((lid, None))
    else:
        args.set_me = None
    jobs += [(lesson_id_from(f), Path(f).expanduser()) for f in args.files]
    jobs += [(lid, None) for lid in args.ids]
    if not jobs:
        if not args.rebuild_profiles:
            ap.print_help()
        return
    for lid, src in jobs:
        process(lid, src, args)
    index.rebuild()


if __name__ == "__main__":
    main()
