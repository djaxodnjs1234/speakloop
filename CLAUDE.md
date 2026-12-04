# SpeakLoop — Claude Code 작업 메모

개인 영어 학습 플랫폼. 사용자는 한국인 성인 학습자이고, 필리핀 선생님과 20분 화상 수업을 녹음한다. 2027-01-04 시작하는 캐나다 UVic 어학연수를 준비 중이다. 답변과 UI 문구는 한국어로 쓴다.

## 구조
- `pipeline/`: Mac 처리(Python 3.12, `uv run`). `process.py`가 전체 처리를 맡는다.
  - 오디오 변환 → mlx-whisper 전사 → sherpa-onnx 화자 구분 → 목소리 프로필로 줄 재판정 → 지표 계산 → 발음 가설 검정 → `index.rebuild()`
  - 중간 결과는 `work/<날짜>/`에 캐시한다: whisper.json, diar.json, meta.json(나=화자 번호), speakers.npz
  - `--force`를 주면 다시 만든다.
- `docs/`: GitHub Pages로 나가는 정적 웹앱. 빌드·프레임워크가 없고 전역 `window.SL`을 쓴다.
  - 스크립트 순서: patterns.js → core → voice → recorder → practice → player → studio → app
- **내 PC 모드(스튜디오)**: `pipeline/studio.py`가 127.0.0.1:8765에서 `docs/`와 `/api/*`를 함께 연다.
  - 프런트는 호스트가 localhost/127.0.0.1일 때만 `api/ping`으로 확인해 `SL.local=true`로 켠다(`SL.localReady`).
  - 켜지면 `#/add` 업로드(끌어다 놓기 → process.py → 화자 확인 → `claude -p`로 analyze-lesson → validate → commit/push)와 연습 녹음 발음 채점(`pipeline/scoring.py`, `/api/score`)이 열린다.
  - 그 밖(GitHub Pages, 폰)에서는 같은 자리에 `SL.StudioUI.lock()` 안내를 보인다.
  - Host·Origin 검사로 localhost 밖 요청은 403으로 막는다. 시험할 때는 `--no-push --no-report`를 쓴다.
- 발음 패턴 id는 두 곳에 있고 서로 같아야 한다.
  - `pipeline/patterns.py`: 판정 규칙과 패턴별 기준값 `THRESH`
  - `docs/data/patterns.js`: 화면용 설명
- 리포트는 Claude Code 명령 `/analyze-lesson`이 `analysis.json`을 쓰고 `pipeline/validate.py`로 검사한다.

## 규칙
- 발음 판정 기준값을 바꾸면 `uv run pipeline/calibrate.py`로 원어민 오탐률을 확인한다. 목표는 후보 ≲2%, 확정 ≈0%.
- 웹 파일을 바꾸고 배포할 때는 `docs/sw.js`의 `VERSION`을 올린다.
- 원어민 음성은 사람 녹음만 쓰고 TTS는 쓰지 않는다(사용자 선호, sticktalk와 같음).
- 사용하는 모델을 바꾸면 사이트의 '사용한 모델' 페이지(`docs/app.js`의 `about()`, `#/about`), README 표, `pipeline/studio.py`의 `REPORT_MODEL`·단계 이름을 함께 고친다.
- 원본 녹음(`recordings/`), `work/`, `models/`, `pipeline/profile/`은 커밋하지 않는다.
- 미리 보기는 `uv run pipeline/serve.py`로 한다(Range 지원). `python -m http.server`로는 음성 구간 재생이 깨진다.
