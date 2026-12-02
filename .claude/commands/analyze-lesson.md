---
description: 수업 하나의 교정 리포트(analysis.json) 작성 — 선생님이 고쳐 준 것, 어색한 표현, 발음 문제, 유용한 표현
argument-hint: <수업 id 예: 2026-11-02> [...]
---

SpeakLoop 수업 $ARGUMENTS 의 교정 리포트를 만든다. 수업 id 가 여러 개면 하나씩 차례로 한다.

학습자는 한국인 성인(영어 초중급)이고 필리핀 선생님과 20분 화상 수업을 한다. 2027년 1월 캐나다(UVic) 어학연수를 앞두고 있다. 리포트는 **한국어**로 쓰되 영어 문장·표현은 영어로 둔다.

## 1. 읽기
```
uv run pipeline/dump.py <id>
```
- 줄 형식: `<줄번호> <T|ME> <mm:ss> <문장>`. ME 줄의 `[단어*]` 는 발음 모델 확정, `[단어?]` 는 후보.
- 마지막에 발음 패턴별 오류율이 나온다 (원어민 낭독 오탐률은 대부분 0~2%, ER 만 약 6%).
- 전사는 Whisper 자동 전사다. **틀린 전사일 수 있는 부분을 학습자 실수로 단정하지 않는다.** 애매하면 넣지 않는다.
- 화자 구분도 자동이라 경계에서 한두 단어가 다른 화자에 붙어 있을 수 있다.

## 2. `docs/data/lessons/<id>/analysis.json` 쓰기
```json
{
  "id": "2026-11-02",
  "title": "짧은 한국어 제목 (수업 주제)",
  "summary": "한국어 2~3문장: 무슨 이야기를 했고, 이번 수업에서 두드러진 점",
  "topics": ["자기소개", "여행"],
  "corrections": [
    {"type": "grammar", "by": "teacher", "l": 109, "ref_l": 108,
     "said": "Plane makes me heart race.", "better": "The plane makes my heart race.",
     "why": "한국어 설명 한두 문장 (규칙 + 기억 팁)"}
  ],
  "pronunciation": [
    {"word": "heart", "p": "ER", "by": "teacher", "l": 103, "note": "한국어 설명"}
  ],
  "expressions": [
    {"en": "makes my heart race", "ko": "가슴을 두근거리게 하다", "l": 100}
  ],
  "strengths": ["한국어 한 문장"],
  "next_focus": ["한국어 한 문장"],
  "ask_teacher": ["Could you check my pronunciation of 'world'? (world 발음 확인 부탁)"]
}
```
규칙
- `l` 은 **ME 줄** 번호, `ref_l` 은 선생님이 고쳐서 다시 말해 준 **T 줄** 번호(없으면 null). expressions 의 `l` 은 그 표현이 나온 줄.
- **corrections (8~15개)**: 학습자(ME) 말 중에서 고를 가치가 큰 것.
  - `by: "teacher"`: 선생님이 직접 고쳐 준 것 ("You can say…", 고친 문장을 다시 말해 줌, "not X but Y"). 우선 넣는다.
  - `by: "claude"`: 선생님이 넘어갔지만 고치면 좋은 실수. 자주 반복되는 실수, 연수 생활에서 바로 쓸 문장을 우선. 사소한 말더듬·자기수정은 넣지 않는다.
  - `type`: grammar | vocab | expression(문법은 맞지만 어색함 → 자연스러운 표현) | pron | fluency.
  - `better` 는 캐나다·미국에서 자연스럽게 쓰는, 학습자 수준에 맞는 문장. 원래 뜻을 바꾸지 않는다.
- **pronunciation (3~8개)**: 세 가지 근거만 쓴다. `p` 는 패턴 id(R_L, ER, F_P, V_B, TH, DH, Z_J, SI_SHI, I_IH, AE_E, O_OU, U_UH, W_DROP, EPEN) 또는 "".
  - `by: "teacher"`: 선생님이 발음을 지적하거나, 못 알아듣고 되물은 단어 ("Sorry?", "What do you mean?" 직후 학습자가 다시 말한 단어 등).
  - `by: "asr"`: ME 줄에서 문맥상 말이 안 되게 전사된 단어 → 기계도 못 알아들은 발음일 가능성 (예: right 를 light 로). `note` 에 "‘light’로 전사됨 — 아마 right" 처럼 쓴다.
  - `by: "model"`: 발음 패턴 요약에서 오류율이 높은 패턴의 대표 단어 1~3개 (여러 번 걸린 단어 우선).
- **expressions (5~10개)**: 선생님이 쓴 표현 중 학습자가 가져다 쓰면 좋은 것. 한국어 뜻을 붙인다.
- **ask_teacher (3~5개)**: 다음 수업에서 선생님께 그대로 말할 수 있는 영어 문장 + 괄호 안 한국어 설명. 발음 확인 요청, 헷갈린 표현 질문 등.
- strengths, next_focus 는 각 2~3개.

## 3. 검사
```
uv run pipeline/validate.py <id>
```
오류가 나오면 고치고 다시 실행한다. 통과하면 lessons.json·deck.json 이 다시 만들어진다.
마지막에 한국어로 한두 줄 요약: 고칠 점 몇 개, 가장 눈에 띈 실수, 발음 1순위 패턴.

## 녹음 상태에 따라
- `transcript.json`의 `warn`에 `me_quiet`가 있으면 내 말이 거의 없는 **듣기용 수업**이다. 교정은 녹음된 부분에서만 몇 개 쓰고, 선생님 표현·섀도잉할 구간 위주로 쓴다.
- `me_soft`면 내 목소리가 작아 내 말 전사가 엉뚱할 수 있다. 문장이 말이 되는 줄만 교정하고, 전사가 깨진 줄은 발음 오류로 단정하지 않는다.
