"""한국어 화자에게 흔한 영어 발음 오류 패턴 (가설 검정용 규칙).

각 패턴은 "정답 음소 → 한국인이 흔히 내는 대체 음소" 목록이다.
phonemes.py 가 정답 음소열과 변형 음소열의 CTC 확률을 비교해,
변형 쪽이 내 음성에 더 잘 맞으면 그 패턴의 오류로 판정한다.
(설명·팁·최소대립쌍 같은 화면용 정보는 docs/data/patterns.js 에 있음)
"""
from __future__ import annotations

# 단순 대치: {패턴: {정답 음소: [대체 음소, ...]}}
SUBS: dict[str, dict[str, list[str]]] = {
    "R_L": {"ɹ": ["l", "ɾ"], "l": ["ɹ", "ɾ"]},
    "ER": {"ɚ": ["ə"], "ɜː": ["ʌ", "ə"], "ɑːɹ": ["ɑː"], "ɔːɹ": ["ɔː"], "ɛɹ": ["ɛ"],
           "ɪɹ": ["ɪ"], "ʊɹ": ["ʊ"], "aɪɚ": ["aɪə"]},
    "F_P": {"f": ["p"]},
    "V_B": {"v": ["b"]},
    "TH": {"θ": ["s", "t"]},
    "DH": {"ð": ["d"]},
    "Z_J": {"z": ["dʒ"]},
    "I_IH": {"ɪ": ["iː"]},
    "AE_E": {"æ": ["ɛ"]},
    "O_OU": {"ɔː": ["oʊ", "o"], "ɔ": ["oʊ", "o"], "ɑː": ["o"]},
    "U_UH": {"ʊ": ["uː"]},
}

# 문맥 규칙
HIGH_FRONT = {"iː", "ɪ", "i", "iə"}           # s + 이 모음 → ʃ (see → she)
W_BACK = {"ʊ", "uː", "u"}                      # w + 이 모음 → w 탈락 (woman → uman)
EPEN_FINAL = {"k", "ɡ", "t", "d", "p", "b", "tʃ", "dʒ", "s", "z", "ʃ", "f", "v", "θ", "dʒ"}
EPEN_VOWELS = ["ɯ", "ɨ", "ə", "ɪ"]             # 끝자음 뒤에 끼어드는 '으'
VOWEL_START = set("aeiouæɑɐɔəɛɜɪʊʌɚ")

# 패턴별 판정 기준 (LPR 이 -mid 보다 작으면 후보, -high 보다 작으면 확정).
# 원어민 낭독(LibriSpeech 73문장) 오탐률이 후보 ≤ 약 2%, 확정 ≈ 0% 가 되도록 calibrate.py 로 정함.
THRESH: dict[str, tuple[float, float]] = {
    "ER": (3.0, 4.5),     # 원어민도 r 색깔이 약하게 들리는 경우가 많아 기준을 높임
    "O_OU": (2.0, 3.5),
    "AE_E": (1.5, 2.5),
    "I_IH": (1.5, 2.5),
    "U_UH": (1.5, 2.5),
}
DEFAULT_THRESH = (1.0, 3.0)

ALL = ["R_L", "ER", "F_P", "V_B", "TH", "DH", "Z_J", "SI_SHI", "I_IH", "AE_E", "O_OU", "U_UH", "W_DROP", "EPEN"]

# 기능어: 약하게 발음되는 게 정상이라 모음 패턴은 검사하지 않음 (자음 패턴은 검사)
FUNCTION_WORDS = set("""a an the to of and or but in on at for with from by as is am are was were be been
it its it's i i'm you your he his she her we our they their them me my us this that these those
do does did not no so if than then there here what who how when where which can could would should will
just like um uh oh yeah okay ok mm hmm""".split())
VOWEL_PATTERNS = {"I_IH", "AE_E", "O_OU", "U_UH", "ER"}


def variants(phones: list[str], word_of: list[int], words: list[str], skip_words: set[int]):
    """정답 음소열에서 검사할 변형을 만든다.
    반환: [(패턴, 위치, 정답 음소, 대체 음소, 변형 음소열)]"""
    out = []
    n = len(phones)
    for i, ph in enumerate(phones):
        wi = word_of[i]
        if wi in skip_words:
            continue
        fw = words[wi] in FUNCTION_WORDS
        for pat, table in SUBS.items():
            if fw and pat in VOWEL_PATTERNS:
                continue
            for alt in table.get(ph, []):
                out.append((pat, i, ph, alt, phones[:i] + [alt] + phones[i + 1:]))
        nxt = phones[i + 1] if i + 1 < n and word_of[i + 1] == wi else None
        if ph == "s" and nxt in HIGH_FRONT:
            out.append(("SI_SHI", i, ph, "ʃ", phones[:i] + ["ʃ"] + phones[i + 1:]))
        if ph == "w" and nxt in W_BACK:
            out.append(("W_DROP", i, ph, "∅", phones[:i] + phones[i + 1:]))
        # 단어 끝 자음 뒤 '으' 삽입: 다음 단어가 자음으로 시작하거나 줄 끝일 때만
        last_of_word = i + 1 >= n or word_of[i + 1] != wi
        if last_of_word and ph in EPEN_FINAL and not fw:
            nxt_ph = phones[i + 1] if i + 1 < n else None
            if nxt_ph is None or nxt_ph[0] not in VOWEL_START:
                for v in EPEN_VOWELS:
                    out.append(("EPEN", i, ph, ph + v, phones[:i + 1] + [v] + phones[i + 1:]))
    return out
