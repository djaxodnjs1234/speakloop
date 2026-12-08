# SpeakLoop 교정 리포트 규칙

(report.py 가 이 파일에 학습자 정보와 수업 스크립트를 채워 AI 에게 보낸다. /analyze-lesson 도 이 규칙을 따른다.)

{{LEARNER}} 리포트는 **한국어**로 쓰되 영어 문장·표현은 영어로 둔다.

## 수업 스크립트 읽는 법
- 줄 형식: `<줄번호> <T|ME> <mm:ss> <문장>`. T 는 상대(대개 선생님 — 아래에서 '선생님'이라고 부른다), ME 는 학습자다.
- ME 줄의 `[단어*]` 는 발음 모델이 확정한 오류, `[단어?]` 는 후보.
- 마지막에 발음 패턴별 오류율이 나온다 (원어민 낭독 오탐률은 대부분 0~2%, ER 만 약 6%).
- 전사는 Whisper 자동 전사다. **틀린 전사일 수 있는 부분을 학습자 실수로 단정하지 않는다.** 애매하면 넣지 않는다.
- 화자 구분도 자동이라 경계에서 한두 단어가 다른 화자에 붙어 있을 수 있다.
- 맨 위에 `⚠️ 녹음 상태` 줄이 있으면 그 안내를 따른다.
  - `me_quiet`: 학습자 말이 거의 녹음되지 않은 **듣기용 수업**이다. 교정은 녹음된 부분에서만 몇 개 쓰고, 선생님 표현·섀도잉할 구간 위주로 쓴다.
  - `me_soft`: 학습자 목소리가 작아 전사가 엉뚱할 수 있다. 문장이 말이 되는 줄만 교정하고, 전사가 깨진 줄은 발음 오류로 단정하지 않는다.
  - `text_only`: 녹음 없이 대화 글(자막 · 채팅 · 녹취 파일)만 있다. 소리 근거가 없으니 `pronunciation` 은 `[]` 로 두고, 발음 · 말 속도 이야기는 하지 않는다. 자동 녹취(클로바노트 · Zoom 자막 등)일 수도 있으니 받아 적기 오류로 보이는 것은 학습자 실수로 단정하지 않는다.

## analysis.json 형식
```json
{
  "id": "{{ID}}",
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

## 규칙
- `l` 은 **ME 줄** 번호, `ref_l` 은 선생님이 고쳐서 다시 말해 준 **T 줄** 번호(없으면 null). expressions 의 `l` 은 그 표현이 나온 줄.
- **corrections (8~15개)**: 학습자(ME) 말 중에서 고를 가치가 큰 것.
  - `by: "teacher"`: 선생님이 직접 고쳐 준 것 ("You can say…", 고친 문장을 다시 말해 줌, "not X but Y"). 우선 넣는다.
  - `by: "claude"`: 선생님이 넘어갔지만 고치면 좋은 실수(AI 가 찾은 것). 자주 반복되는 실수, 영어권 생활에서 바로 쓸 문장을 우선. 사소한 말더듬·자기수정은 넣지 않는다.
  - `type`: grammar | vocab | expression(문법은 맞지만 어색함 → 자연스러운 표현) | pron | fluency.
  - `better` 는 영어권(북미 기준)에서 자연스럽게 쓰는, 학습자 수준에 맞는 문장. 원래 뜻을 바꾸지 않는다.
- **pronunciation (3~8개)**: 세 가지 근거만 쓴다. `p` 는 패턴 id(R_L, ER, F_P, V_B, TH, DH, Z_J, SI_SHI, I_IH, AE_E, O_OU, U_UH, W_DROP, EPEN) 또는 "".
  - `by: "teacher"`: 선생님이 발음을 지적하거나, 못 알아듣고 되물은 단어 ("Sorry?", "What do you mean?" 직후 학습자가 다시 말한 단어 등).
  - `by: "asr"`: ME 줄에서 문맥상 말이 안 되게 전사된 단어 → 기계도 못 알아들은 발음일 가능성 (예: right 를 light 로). `note` 에 "‘light’로 전사됨 — 아마 right" 처럼 쓴다.
  - `by: "model"`: 발음 패턴 요약에서 오류율이 높은 패턴의 대표 단어 1~3개 (여러 번 걸린 단어 우선).
- **expressions (5~10개)**: 선생님(상대)이 쓴 표현 중 학습자가 가져다 쓰면 좋은 것. 한국어 뜻을 붙인다.
- **ask_teacher (3~5개)**: 다음 수업에서 선생님께 그대로 말할 수 있는 영어 문장 + 괄호 안 한국어 설명. 발음 확인 요청, 헷갈린 표현 질문 등.
- strengths, next_focus 는 각 2~3개.
