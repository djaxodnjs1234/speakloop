<p align="center"><img src="docs/icons/icon-192.png" width="96" alt=""></p>

<h1 align="center">SpeakLoop</h1>
<p align="center"><b>영어 수업 녹음 · 대화 파일로 하는 듣기 · 말하기 · 발음 교정</b><br>
들어 보고 → 따라 말하고 → 비교하고 → 반복</p>

영어 수업(화상영어 · 전화영어 · 회화 수업 …) 녹음이나 대화 파일을 넣으면 다음을 만들어 줍니다.

- **수업 다시 듣기**: 선생님과 내 말이 채팅처럼 나뉜 스크립트예요. 문장을 누르면 그 부분부터 재생돼요.
- **고칠 점 리포트**: 선생님이 고쳐 준 것, 어색한 문법·표현, 발음 문제, 선생님이 쓴 유용한 표현을 정리해요.
- **내 발음 분석**: 내 말에서 한국어식으로 들린 소리(r/l, th, f/p, 모음 등)를 찾아 단어에 표시해요.
- **반복 연습**: 아래 연습을 간격 반복(1·3·7·14·30일)으로 돌려요.
  - 틀린 단어: 수업 속 내 발음과 원어민 발음을 비교해 듣고, 녹음해서 다시 비교해요.
  - 교정 문장: 고친 문장으로 말해 봐요.
  - 최소대립쌍 듣기 퀴즈: right/light처럼 헷갈리는 소리를 귀로 구분해요.
  - 문장 섀도잉: 선생님 문장을 듣고 따라 말해요.

폰과 PC 브라우저에서 모두 쓸 수 있어요. 홈 화면에 추가하면 앱처럼 열려요.

> **누구나 카카오 · Google 로그인으로 써요 (서비스).** 로그인 전에는 **미리 보기**예요: 첫 화면에서 **▶ 1분 둘러보기**를 누르면 예시 수업의 실제 화면을 옮겨 다니며 무엇을 해 주는지 보여 주고, 끝에 로그인해요. 글로 된 **사용법**(`#/guide`)도 있어요.
> 로그인하면 내 계정에 예시 수업 1개가 들어가요. 내 녹음(mp3 · m4a …)이나 대화 파일(vtt · srt · txt)을 올리면 내 수업이 돼요.
> **설정 탭 → 로그인 방법**에서 카카오와 Google을 한 계정에 연결하면 어느 쪽으로 로그인해도 같은 수업 · 진도가 보여요. 휴대폰과 PC에서 같은 계정으로 로그인하면 연습 진도가 자동으로 맞춰져요(설정에 동기화 상태 · 지금 동기화). 이미 다른 SpeakLoop 계정에서 쓰는 로그인은 연결되지 않아요 — 그 계정에서 탈퇴한 뒤 연결해요.
> 교정 리포트는 **내 Claude API 키**(설정 탭)로 써요 — 요금은 내 Anthropic 계정에, 키가 없으면 리포트 없이 받아 적기 · 발음 분석 · 연습까지.
> 구조 · 정한 것 · 출시 순서 · 운영은 [notes/launch.md](notes/launch.md)에 있어요.
>
> **설치판도 있어요.** Apple 칩 Mac에 명령 한 줄로 설치하면 내 수업 녹음으로 똑같이 써요.
> 리포트는 각자 가진 Claude 또는 ChatGPT 계정으로 쓰고, 수업은 그 Mac에만 저장돼요. → [아래 '다른 사람이 자기 Mac에서 쓰기'](#다른-사람이-자기-mac에서-쓰기)

---

## 1. 화면

| 탭 | 내용 |
|---|---|
| 🏠 홈 | 목표 D-day(계정 설정), 오늘의 연습(복습·새 항목), 연속 학습, **내 발음 약점 Top 3**와 수업별 추이, 최근 수업, 다음 수업에서 선생님께 확인할 것 |
| 🎧 수업 | 수업 목록 → **플레이어**에서 스크립트·리포트·발음 탭 |
| 🔁 연습 | 오늘의 연습(SRS), 최소대립쌍 듣기, 문장 섀도잉, 연습 항목 전체 |
| 👄 발음 | 한국인에게 흔한 발음 패턴 14가지. 입모양·혀 위치 설명, 최소대립쌍, **내 수업에서 걸린 단어**, 오류율 추이 |
| 📈 기록 | 수업별 발음 표시율·말 속도(WPM)·발화 비율·um/uh 빈도 차트, 연습 통계 |
| ⚙️ 설정 | 내 계정(로그인 방법 · 목표 · 수업 설명 · 수준 · 내 Claude API 키 · 내 데이터 내려받기 · 로그아웃 · 탈퇴), 연습 설정 · 마이크 확인, 내보내기/가져오기(zip 하나: 진도 · 내 녹음, 개인 모드는 수업까지), 사용법 · 사용한 모델 · 개인정보 처리방침 · 이용약관 |

### 수업 플레이어

- **문장 클릭 재생**: 재생 중인 문장과 단어를 강조하고 자동으로 스크롤해요.
- **재생 조절**: 0.75 / 0.9 / 1 / 1.25배속, 🔁 문장 반복, ⏸ 문장마다 멈춤(따라 말하기용), ⏮⏭ 문장 이동이 있어요.
- **🙈 가리기**: 선생님 말을 흐리게 가려요. 먼저 듣고, 더블클릭하거나 길게 눌러 확인해요.
- **보기 필터**: 전체, 선생님만, 나만, 문제 단어만 골라 볼 수 있어요.
- **문장별 기능**: 문장을 누르면 ✍️ 받아쓰기와 🎙 따라 말하기 버튼이 나와요. 녹음하면 음성인식 결과를 단어 단위로 비교해 줘요.
- **문제 단어 표시**: 내 말 속 문제 단어에 밑줄이 그어져요(빨강 물결 = 확정, 노랑 점선 = 후보). 누르면 단어 카드가 열려요.
- **단축키**: Space(재생/멈춤), ←/→(이전/다음 문장), R(문장 반복)

### 단어 카드 (연습의 기본 단위)

1. **수업 속 내 발음** ▶: 실제 수업에서 내가 말한 그 순간이에요. 어떤 소리가 무엇으로 들렸는지도 보여 줘요(예: ɹ → l).
2. **원어민 발음** ▶: 위키낱말사전·Lingua Libre의 **사람 녹음**이에요. 누를 때마다 다른 사람 목소리가 나오고, 기본은 캐나다 → 미국 순이에요. YouGlish 링크도 있어요.
3. **선생님이 말한 순간** ▶: 수업에서 선생님이 같은 단어를 말한 부분이에요. 듣기·맥락용이에요.
4. **👄 이렇게 내요**: 입모양과 혀 위치 팁이에요.
5. **🎙 따라 말하기**: 녹음하면 내 녹음을 바로 들려줘요.
   - **⇄ 정답 → 나**를 누르면 정답과 내 녹음을 이어서 들을 수 있어요.
   - 브라우저 음성인식으로 "기계가 알아들었나"를 확인해요.
   - **🔬 발음 정밀 분석 (💻 내 PC에서만)**: 스튜디오 창에서 녹음하면 소리 하나하나를 정답과 비교해요. "θ 대신 s처럼 들려요"처럼 어디가 틀렸는지와, 고치는 입 모양을 바로 아래에 보여 줘요. 폰·공개 주소에서는 잠겨 있어요.
   - 녹음은 기기에 쌓여서 **처음의 나와 지금의 나**를 비교할 수 있어요.
6. **평가**: 😣 다시 / 🤔 애매 / 😀 좋아요 → 다음 복습일이 정해져요.

---

## 2. 어떤 방법을 썼나 (실제 서비스·연구 참고)

| 출처 | 효과적인 방식 | SpeakLoop |
|---|---|---|
| ELSA Speak | 단어·음소 단위 피드백, 문제 소리 색 표시 | 문제 단어 색 밑줄, "ɹ → l로 들림" 같은 음소 표시, 입모양 팁 |
| BoldVoice | 소리별 레슨 | 발음 사전 (패턴별 설명·연습) |
| Speechling | 듣기 → 녹음 → 비교, 사람 코치 | 원어민 ↔ 내 녹음 번갈아 듣기. 사람 코치 역할은 실제 선생님에게 맡겨요 ("선생님께 확인할 것") |
| Language Reactor | 대화형 자막, 줄 단위 반복·자동 멈춤 | 문장 클릭 재생, 문장 반복, 문장마다 멈춤 |
| YouGlish | 영상 속 실제 발음 | 단어 카드의 YouGlish 링크 (캐나다 억양 우선) |
| HVPT 연구 (메타분석) | 여러 화자의 최소대립쌍 **듣기 구분 훈련**이 인식과 발음을 함께 개선 | 최소대립쌍 듣기 퀴즈 (여러 원어민 녹음 중 무작위) |
| 섀도잉 연구 | 알아듣기 쉬운 정도·운율 향상 | 문장 섀도잉, 플레이어의 문장마다 멈춤 |
| 간격 반복 | 잊을 때쯤 복습 | Leitner 1·3·7·14·30일 |

참고:
- [ELSA vs BoldVoice](https://www.talkdrill.com/blog/compare/elsa-speak-vs-bold-voice/) · [ELSA vs Speechling](https://www.talkdrill.com/blog/compare/elsa-speak-vs-speechling/)
- [HVPT 메타분석 (인식)](https://www.cambridge.org/core/product/6ABB8C1F32D88D53EA8D05A4565E76F6/core-reader) · [HVPT 메타분석 (발음)](https://www.cambridge.org/core/product/E38D8F5CE65DC708137B0E95F97C6BC7/core-reader)
- [섀도잉 리뷰](https://ora.ox.ac.uk/objects/uuid:3104cae1-3a6b-400a-b173-de44384238d2) · [음소 인식 기반 발음 평가](https://arxiv.org/pdf/2506.12067)

---

## 3. 처리 방식 (Mac에서, 무료 · 로컬)

### 사용한 모델 한눈에 (사이트의 설정 → 🛠 사용한 모델, `#/about`에도 있어요)

| 하는 일 | 모델 | 어디서 |
|---|---|---|
| 받아 적기 | Whisper large-v3-turbo (`mlx-community/whisper-large-v3-turbo`) | Mac (무료, 로컬) |
| 나/선생님 구분 | pyannote segmentation 3.0 + WeSpeaker ResNet34 (sherpa-onnx) | Mac (무료, 로컬) |
| 발음 판정 (수업 발음 표시 · 💻 정밀 분석) | wav2vec2 XLSR-53 음소 인식 (`facebook/wav2vec2-xlsr-53-espeak-cv-ft`) + eSpeak NG 발음 사전 | Mac (무료, 로컬) |
| 교정 리포트 (서비스 · 로그인 계정) | 올릴 때 고름: Claude Haiku 5.5 (`claude-haiku-5-5`, 빠르게) · Sonnet 5.5 (`claude-sonnet-5-5`, 균형 · 기본) · Opus 5.5 (`claude-opus-5-5`, 꼼꼼하게) — effort medium, JSON 스키마, 글만 읽고 소리는 듣지 않음 | Claude API (`report.py --engine api --model …`, **사용자 본인 키** — Supabase Vault) |
| 교정 리포트 (주인 Mac · 설치판) | Claude Opus 5.5 (`claude-opus-5-5`) | Claude Code (구독) |
| 교정 리포트 (설치한 사람이 고르면) | ChatGPT · Codex (`codex exec`, 그 계정의 기본 모델) | ChatGPT 계정 |
| "기계가 알아들었나" | 브라우저 내장 음성인식 (Web Speech API, 크롬은 Google 음성인식) | 폰·PC 브라우저 |
| 원어민 발음 | 모델 아님: Wikimedia Commons 사람 녹음 (TTS 안 씀) | — |

```
녹음 mp3 ─┬─ ffmpeg ─ 분석용 16kHz wav / 재생용 m4a (모노 48kbps, 20분 ≈ 7MB)
          ├─ 전사: mlx-whisper large-v3-turbo (Apple GPU, 단어 단위 시간)
          ├─ 화자 구분: sherpa-onnx (pyannote 분할 + WeSpeaker 임베딩) + 나·선생님 목소리 프로필로 줄마다 재확인
          ├─ 발음 분석 (내 말만): wav2vec2 음소 모델로 "한국인 오류 가설 검정"
          └─ 리포트: report.py → 고른 AI(claude -p / codex exec)에 글을 주고 JSON 을 받아 검사 → analysis.json
```

**발음 분석 방법**
- 각 단어의 정답 음소(espeak-ng)와 한국인에게 흔한 변형을 비교해요. 예를 들어 right는 정답 `ɹ aɪ t`와 변형 `l aɪ t`를 비교해요.
- 음소 인식 모델(`facebook/wav2vec2-xlsr-53-espeak-cv-ft`)로 둘 중 어느 쪽이 내 음성에 더 잘 맞는지 확률을 계산해요.
- 변형 쪽이 확실히 더 잘 맞으면 그 소리를 오류로 표시해요.
- **기준값은 원어민 낭독 73문장(LibriSpeech)에서 오탐률을 재서 정했어요.** 원어민은 대부분 패턴에서 0~2%만 걸리는 수준이에요(`uv run pipeline/calibrate.py`).
- 같은 검사를 선생님 말에도 돌려 비교했어요.
  - r/l: 나 21%, 선생님 3%, 원어민 0%로 확실한 약점이에요.
  - f/v/th: 선생님도 꽤 걸려요(선생님의 영어 억양). 그래서 **발음 기준은 원어민 사람 녹음**으로 잡고, 선생님 음성은 듣기·맥락용으로 써요.
- 자연스러운 대화의 자동 판정이라 틀릴 수 있어요. 한 단어보다 **여러 번 반복되는 패턴과 추이**를 보세요.

---

## 4. 새 수업 추가

### 서비스: 미리 보기 → 로그인(카카오 · Google) → ＋ 수업 추가 (누구나)

1. 사이트에서 예시 수업과 **사용법**을 둘러본 뒤 **로그인**(카카오 · Google) → 약관 동의 → 내 계정에 예시 수업이 들어가요.
2. (선택) **설정 탭 → 내 Claude API 키**를 넣으면 교정 리포트까지 만들어요 (요금은 내 Anthropic 계정, 리포트 1개 Haiku 약 15원 · Sonnet 약 300원 · Opus 약 600원). 키는 Supabase Vault 에 암호화해 두고 화면엔 끝 4자리만 보여요.
3. **＋ 수업 추가**에서 (키가 있으면) 리포트 AI(빠르게 Haiku · 균형 Sonnet · 꼼꼼하게 Opus)를 고르고, 녹음(mp3 · m4a · wav …, 50MB · 90분 이하)이나 대화 파일(줌 · 팀즈 · 구글 미트 자막 vtt · srt, 클로바노트 · 카카오톡 대화 내보내기 txt)을 끌어다 놓아요. 파일 이름의 날짜를 읽어요.
4. 운영자 Mac 의 서비스 워커(`pipeline/service.py`, 스튜디오가 켜 둠)가 처리해요: 받기 → 받아 적기 · 목소리 나누기 → **나 / 상대 확인**(화면에서 ▶로 듣고 답함) → 발음 분석 → (키가 있으면) 리포트(그 사람 키로 Claude API) → 저장. 원본 파일은 끝나면 바로 지워요. 리포트 없는 수업은 나중에 리포트 탭의 **'리포트 쓰기'**로 써요.
4. 대화 파일은 음성이 없어서 발음 분석 없이 리포트와 따라 말하기만 돼요 (`pipeline/textlesson.py`가 이름 붙은 줄을 읽음).
- 한도: 한 사람 한 달 4개, 서비스 전체 100개 (`service_config`). 새 수업 받기는 `service.py open` / `close`. 운영 명령은 [notes/launch.md](notes/launch.md#운영).

### 가장 쉬운 방법 (주인 Mac): SpeakLoop 메뉴 막대 앱 (💻 내 PC 모드)

1. 화면 오른쪽 위 **메뉴 막대의 SpeakLoop 아이콘**(파형 모양)이 스튜디오예요. Mac에 로그인하면 자동으로 켜져요.
   - 꺼져 있으면 바탕화면이나 `~/Applications`의 **SpeakLoop**를 더블클릭해요. 터미널 창은 필요 없어요.
   - 앱은 `mac/build.sh`로 만들어요(`mac/SpeakLoop.swift`). 뒤에서 `pipeline/studio.py --no-browser`를 켜 두고, 기록은 `~/Library/Logs/SpeakLoop/studio.log`에 남겨요.
   - 충전 중이면 스튜디오가 켜진 동안 Mac이 잠들지 않아요(`caffeinate -s`). 배터리일 때는 평소대로예요.
2. 메뉴에서 **＋ 수업 올리기** → 녹음 파일을 **끌어다 놓기**(또는 눌러서 고르기). 파일 이름에 날짜가 없으면 날짜를 물어봐요.
3. 자동으로 진행돼요: 받아 적기·화자 구분·발음 분석 → (누가 나인지 애매하면 ▶로 들어 보고 확인) → 교정 리포트(`report.py`, 고른 AI) → GitHub에 올리기.
   - 한 수업에 5~10분이에요. 메뉴 막대 아이콘 옆에 "처리 중"이 보여요. 끝나면 1~2분 뒤 폰에서도 보여요.
4. 처음 켰는데 리포트 AI가 준비 안 됐으면 **설정(`#/setup`)**이 저절로 열려요. 메뉴에도 ⚠️로 보이고, Claude 로그인이 7일 안에 끝나면 미리 알려 줘요.

- `SpeakLoop 스튜디오.command`(터미널 창)로 켜도 돼요. 메뉴 막대 앱은 이미 켜진 스튜디오에 그대로 붙어요.
- 비용은 0원이에요. Mac의 무료 모델과 이미 쓰고 있는 Claude Code만 써요.
- 시험용: `uv run pipeline/studio.py --no-push --no-report` (GitHub에 올리지 않고 리포트도 건너뜀)

### 📱 폰 · 공개 사이트에서도 올리기 · 정밀 분석 (내 Mac과 연결)

Mac이 켜져 있으면 **공개 사이트(폰 포함)에서도** 수업 녹음 올리기와 정밀 발음 분석이 돼요. 진도와 내 녹음도 Mac을 통해 폰 · Mac에서 똑같이 맞춰져요.

1. 처음 한 번: 메뉴 막대 SpeakLoop → **📱 폰 연결 설정하기**(`#/connect`)
   - ① Tailscale 설치(무료 개인 요금제, `brew install --cask tailscale-app`) → ② 로그인 → ③ 바깥 연결 켜기(`tailscale funnel --bg 8766`, 처음이면 Tailscale 웹에서 허용)
2. 메뉴 막대 SpeakLoop → **📱 폰 연결 (QR 코드)** → 폰 카메라로 찍으면 끝. 이 Mac 브라우저도 `#/connect`의 버튼으로 같은 연결을 쓸 수 있어요.

- 구조: 스튜디오가 문을 두 개 열어요. `127.0.0.1:8765`는 이 Mac 브라우저 전용, `127.0.0.1:8766`은 바깥 전용이에요.
  - Tailscale Funnel이 `https://<이 Mac>.ts.net`을 8766으로 넘겨요.
  - 8766은 **연결 열쇠**(`pipeline/profile/remote.json`, QR 안)가 맞고 Origin이 공개 사이트일 때만 받아요(`pipeline/remote.py`).
  - 받는 일: 핑, 올리기, 작업 보기, 화자 확인, 정밀 분석, 진도 맞추기, 화자 확인용 수업 음성. 설정 · 설치 · 로그인은 이 Mac에서만 해요.
- 열쇠를 잃어버렸으면 `#/connect`의 **새 열쇠**를 눌러요. 예전 연결이 모두 끊겨요.
- **진도 맞추기**(`docs/js/remote.js`의 `SL.Sync`, `pipeline/sync.py`): 연결된 기기는 진도와 내 녹음을 Mac(`pipeline/profile/sync/`)에 모아요.
  - 두 기기의 기록은 합쳐요. 단어 카드는 더 많이 연습한 쪽, 날짜별 횟수는 큰 쪽을 써요.
  - Mac이 꺼져 있을 때 한 연습은 그 기기에 두었다가 다음에 붙을 때 합쳐요. 기기별 설정(효과음 등)은 맞추지 않아요.
- Mac이 꺼져 있거나 잠들면 그 두 기능만 "💻 Mac 꺼져 있음"으로 잠기고, 수업 보기 · 연습은 그대로 돼요.
- 폰 연결은 사이트 주인 Mac(주인 모드)만 돼요.

### 🎤 마이크 허용 안내 (`docs/js/recorder.js`의 `SL.Mic`)

- 녹음 버튼을 누르고 허용 창을 기다리는 동안 화면에 "주소창 왼쪽(폰은 화면)에 뜬 창에서 [허용]" 안내가 떠요. **창이 안 보여요** 버튼도 있어요.
- 실패하면 원인별로 푸는 방법을 보여 줘요: 사이트에서 막힘 · Mac/폰 설정에서 막힘 · 창을 닫음 · 마이크 없음 · 다른 앱이 씀 · http 주소 · 카카오톡 안 브라우저(→ Chrome/Safari로 열기).
- 설정 탭의 **🎤 마이크 확인**으로 미리 확인할 수 있어요.

### 다른 사람이 자기 Mac에서 쓰기

사이트의 **💻 내 Mac에 설치하기**(`#/install`) 페이지와 같은 내용이에요.

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/djaxodnjs1234/speakloop/main/install.sh)"
```

- 필요한 것: **Apple 칩(M1 이상) Mac**, 빈 공간 약 6GB, 리포트용 AI 계정 하나(**Claude Pro 이상** 또는 **ChatGPT Plus 이상**).
- `install.sh`가 하는 일 (이미 된 단계는 건너뛰어서, 다시 실행하면 업데이트):
  1. Homebrew · ffmpeg · eSpeak NG · uv 설치 (없을 때만, Homebrew는 Mac 비밀번호를 한 번 물어요)
  2. `~/SpeakLoop`에 이 저장소를 받고(있으면 `git pull`), `uv sync --no-dev`
  3. 무료 모델 받기(`pipeline/setup_models.py`), **메뉴 막대 앱** 만들기(`mac/build.sh` → `~/Applications/SpeakLoop`, 바탕화면에도), 열기
- 처음 열면 **🚀 시작하기**(`#/setup`)에서 모델 상태를 보고, 리포트 AI를 골라 [설치]·[로그인]·[연결 확인]을 해요.
- **개인 모드**: 저장소 루트에 `.owner` 파일이 없으면 모든 데이터(수업·음성·목소리 프로필·설정)를 `mydata/`에만 쓰고, GitHub에 올리지 않아요.
  이 사이트 주인의 Mac에만 `.owner`가 있어요(git 제외). 그래서 다른 사람의 수업이 이 사이트에 섞일 일이 없어요.
- 교정 리포트를 쓸 때만 받아 적은 글이 그 사람이 고른 AI 회사로, 그 사람 계정으로 가요. 녹음 소리는 Mac 밖으로 나가지 않아요.
- Gemini는 아직 없어요. Gemini CLI가 2026년 6월부터 무료 개인 계정을 받지 않고, 뒤를 이은 Antigravity CLI는 프로그램이 대신 부르는 방식에서 멈춘다는 보고가 있어서예요. 안정되면 `pipeline/report.py`의 `ENGINES`에 더해요.

### Claude Code에서

아래 한 줄이면 처리 → 리포트 → 배포까지 끝나요.

```
/add-lesson ~/Downloads/2026-12-04*.mp3
```

직접 하려면:

```bash
cd ~/Github/speakloop
uv run pipeline/process.py ~/Downloads/2026-12-04*.mp3   # 수업당 약 3분
# Claude Code에서: /analyze-lesson 2026-12-04            # 교정 리포트
uv run pipeline/validate.py 2026-12-04                   # 형식 검사 + 목록 갱신
# docs/sw.js 의 VERSION 날짜 올리기
git add docs pipeline .claude && git commit -m "수업 추가: 2026-12-04" && git push
```

- 파일명에 날짜(YYYY-MM-DD)가 있어야 해요. 녹음 프로그램 기본 이름(`2026-11-02 21-20-21.mp3`)이면 그대로 돼요.
- "나"는 저장된 목소리 프로필로 자동으로 찾아요. 틀렸으면 `uv run pipeline/process.py --set-me <날짜> <화자번호>`로 고쳐요.
- **녹음 팁**: 11/23 수업은 내 마이크 소리가 거의 녹음되지 않아서 듣기용으로만 표시돼요. 녹음 프로그램이 **마이크와 상대 소리를 둘 다** 녹음하는지 확인하세요.

### 처음 설치 (이미 되어 있음 — 새 Mac이면 위의 `install.sh` 한 줄로도 돼요. 단, 주인 모드는 `.owner` 파일을 만들어야 해요)
```bash
brew install ffmpeg espeak-ng uv
uv sync                      # 파이썬 패키지
# 화자 구분 모델 (models/ 폴더, git 제외)
curl -L -o models/seg.tar.bz2 https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2 && tar xjf models/seg.tar.bz2 -C models
curl -L -o models/wespeaker_en_voxceleb_resnet34_LM.onnx https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx
```
Whisper·음소 모델(약 3GB)은 처음 실행할 때 자동으로 받아요.

---

## 5. 보기 · 배포

- **Mac에서 미리 보기**: `uv run pipeline/serve.py` → http://localhost:8000
  - 일반 `python -m http.server`는 음성 구간 재생(Range 요청)이 안 돼요.
- **공개 주소**: GitHub Pages(`main` 브랜치 `/docs` 폴더)로 배포해요.
  - 폰 Safari·Chrome에서 열고 **홈 화면에 추가**하세요. https라서 마이크 녹음이 돼요.
  - 사이트의 수업(`docs/data`, `docs/media`)은 **누구에게나 보이는 예시**예요. 검색에도 나와요.
  - 로그인한 계정의 수업은 Supabase(서울)에 비공개로 저장되고 본인만 봐요 (RLS, 음성은 서명 주소).
  - 로그인은 `docs/js/core.js`의 `ACCOUNTS_OPEN`으로 열고 닫아요. 버튼은 Supabase 에서 켜진 로그인 방법(카카오 · Google)만 보여요.
- **진도**: 로그인하면 계정에 저장돼 어느 기기에서나 이어져요. 로그인하지 않으면 기기마다 따로예요.
- **진도 · 내 녹음 (로그인 없이)**: 기기(브라우저)마다 따로 저장돼요(localStorage · IndexedDB). 설정 탭의 **내보내기**가 둘을 zip 하나로 만들고, 다른 기기에서 **가져오기**하면 그대로 옮겨져요. 수업 · 리포트는 사이트에 있어서 옮길 필요가 없어요.
- **개인 모드(다른 사람이 설치한 Mac)**: 내보내기 zip에 그 Mac의 수업(받아 적기 · 발음 분석 · 리포트 · 음성)과 내 정보 설정까지 들어가요. 다른 Mac의 스튜디오에서 가져오면 수업까지 옮겨져요(`pipeline/backup.py`, `/api/restore`). 이미 있는 수업 · 녹음은 건너뛰어요.

---

## 6. 폴더 구조

```
pipeline/   process.py(전체 처리) audio · transcribe · diarize · segment · phonemes · patterns · stats · index
            dump.py(리포트용 스크립트 출력) validate.py(리포트 검사) calibrate.py(오탐률 점검) serve.py(미리 보기)
            studio.py(내 PC 모드 서버: 업로드·작업 대기열·발음 채점·시작하기 API) scoring.py(연습 녹음 음소 채점)
            remote.py(폰 연결: 바깥 문 8766 · 연결 열쇠 · Tailscale Funnel) sync.py(진도 · 내 녹음 맞추기) backup.py(가져오기의 수업 풀기)
            report.py(리포트 AI 엔진: Claude·ChatGPT · 서비스용 Claude API) report_prompt.md(리포트 규칙) settings.py(스튜디오 설정) setup_models.py(모델 받기)
            service.py(서비스 워커: Supabase 작업 처리 · 운영 명령) textlesson.py(대화 파일 → 스크립트)
supabase/   migrations/(표 · RLS · RPC · 저장소 규칙) config.jsonc(로그인 설정 — 꼭 필요한 것만)
tests/      sql(마이그레이션) · worker(서비스 워커) · ui(화면, Chrome) — tests/README.md
notes/      launch.md(서비스 출시: 정한 것 · 순서 · 운영) service-plan.md(지난 계획)
.env        (git 제외) Supabase 주소 · 비밀 키 · DB 비밀번호 · 카카오 · Google 로그인 열쇠 — .env.example 참고
mac/        SpeakLoop.swift(메뉴 막대 앱) · build.sh(→ ~/Applications/SpeakLoop.app)
SpeakLoop 스튜디오.command   터미널 창으로 스튜디오 켜기 (메뉴 막대 앱 대신 쓸 때)
install.sh  다른 사람의 Mac에 한 줄 설치 (개인 모드: 데이터는 mydata/)
.claude/commands/   analyze-lesson.md · add-lesson.md
docs/       웹앱 (빌드 없음) index.html · style.css · app.js · js/(core·voice·recorder·practice·player·studio·backup·remote·legal·account) · sw.js
            vendor/supabase-2.120.0.js (로그인한 사람만 불러옴)
            data/lessons.json(목록) · data/deck.json(연습 항목) · data/patterns.js(발음 패턴 설명)
            data/lessons/<날짜>/ transcript.json · pron.json · analysis.json
            media/<날짜>.m4a
recordings/ work/ models/ pipeline/profile/   (git 제외: 원본·중간 파일·모델·목소리 프로필)
.owner      (git 제외) 주인 모드 표시 — 없으면 개인 모드(mydata/)
```

## 7. 업그레이드 후보

- **Azure 발음 평가**: 연습 녹음을 즉시 음소·운율 단위로 채점해요. 무료 엔진이 아쉬울 때 붙여요.
- **Mac 로컬 채점 서버**: 같은 wav2vec2 모델로 연습 녹음도 음소 단위로 채점해요(Mac에서만).

## 만든 사람

엄태원 · 김건우 · 박준석

## 출처 · 라이선스

- 원어민 단어 녹음: Wikimedia Commons(Wiktionary 녹음, Lingua Libre), CC BY-SA. 녹음자 정보는 각 파일 페이지에 있어요.
- 모델:
  - Whisper large-v3-turbo (MIT)
  - wav2vec2-xlsr-53-espeak-cv-ft (Apache-2.0)
  - pyannote segmentation-3.0 (MIT)
  - WeSpeaker ResNet34 (Apache-2.0)
- 개인정보 처리방침 · 이용약관: 사이트의 `#/privacy` · `#/terms` (`docs/js/legal.js`).
- supabase-js (MIT) — `docs/vendor/`.
