# SpeakLoop — Claude Code 작업 메모

영어 수업 녹음 · 대화 파일을 올리면 받아 적기 · 발음 분석 · 교정 리포트 · 연습을 만들어 주는 서비스 (카카오 · Google 로그인). 사용자는 한국인 성인 학습자.
로그인 전 = 미리 보기(예시 수업 · 사용법 `#/guide`) → 로그인(`#/login`) → 내 계정.
주인(이 Mac)은 원어민 선생님과 20분 화상 수업을 녹음하고, 2027-01-04 시작하는 캐나다 어학연수를 준비 중이다 — 주인의 수업(`docs/data`)이 공개 사이트의 예시다.
UI 문구에 특정 나라 선생님 · 주인의 개인 정보를 넣지 않는다. 답변과 UI 문구는 한국어로 쓴다.

## 구조
- `pipeline/`: Mac 처리(Python 3.12, `uv run`). `process.py`가 전체 처리를 맡는다.
  - 오디오 변환 → mlx-whisper 전사 → sherpa-onnx 화자 구분 → 목소리 프로필로 줄 재판정 → 지표 계산 → 발음 가설 검정 → `index.rebuild()`
  - 중간 결과는 `work/<날짜>/`에 캐시한다: whisper.json, diar.json, meta.json(나=화자 번호), speakers.npz
  - `--force`를 주면 다시 만든다.
- `docs/`: GitHub Pages로 나가는 정적 웹앱. 빌드·프레임워크가 없고 전역 `window.SL`을 쓴다.
  - 스크립트 순서: patterns.js → core → voice → recorder → practice → player → studio → backup → remote → legal → account → tour → app
  - 첫 화면은 `SL.Account.ready`(내 PC 확인 → 카카오 세션 확인) 뒤에 그린다.
  - 설정 탭(`#/settings`) 내보내기/가져오기(`js/backup.js`): zip 하나에 진도 + 내 녹음(IndexedDB). 개인 모드 스튜디오에서만 수업(`lessons/<id>/*.json`, `media/<id>.m4a`)과 설정까지 담고, 가져올 때 수업은 `/api/restore` → `pipeline/backup.py`가 풀어 `index.rebuild()`. 예전 진도 `.json`도 가져올 수 있다.
- **내 PC 모드(스튜디오)**: `pipeline/studio.py`가 127.0.0.1:8765에서 `docs/`와 `/api/*`를 함께 연다.
  - 프런트는 호스트가 localhost/127.0.0.1일 때만 `api/ping`으로 확인해 `SL.local=true`로 켠다(`SL.localReady`).
  - 켜지면 `#/add` 업로드(끌어다 놓기 → process.py → 화자 확인 → `claude -p`로 analyze-lesson → validate → commit/push)와 연습 녹음 발음 채점(`pipeline/scoring.py`, `/api/score`)이 열린다.
  - 그 밖(GitHub Pages, 폰)에서는 같은 자리에 `SL.StudioUI.lock()` 안내를 보인다.
  - Host·Origin 검사로 localhost 밖 요청은 403으로 막는다. 시험할 때는 `--no-push --no-report`를 쓴다.
- **메뉴 막대 앱** (`mac/SpeakLoop.swift`, `mac/build.sh` → `~/Applications/SpeakLoop.app`): 스튜디오를 터미널 없이 뒤에서 켜 두고(`studio.py --no-browser`, 기록은 `~/Library/Logs/SpeakLoop/studio.log`), 상태 · 폰 연결 QR(CoreImage) · 리포트 AI 상태를 보여 준다. 로그인 항목으로 자동 시작. Swift 를 고치면 `./mac/build.sh`로 다시 설치한다.
- **폰 연결 (주인 모드만)** (`pipeline/remote.py`, `docs/js/remote.js`): 스튜디오가 바깥 문 127.0.0.1:8766 을 따로 연다. Tailscale Funnel 이 `https://<Mac>.ts.net` → 8766. 8766 은 연결 열쇠(`PROFILE/remote.json`) + 공개 사이트 Origin 만 받고, `REMOTE_GET`·`REMOTE_POST`·진도 맞추기·화자 확인 음성만 연다. 8765 는 프록시 헤더가 있으면 거절한다.
  - 프런트: `SL.Remote`(core.js: 주소 · 열쇠 · `url()` · `headers()`), `SL.local`=스튜디오 기능 있음, `SL.remote`=원격으로 붙음, `SL.remoteDown`=Mac 응답 없음. 스튜디오 API 는 꼭 `SL.Remote.url('api/…')` + `SL.Remote.headers()`로 부른다.
  - 진도 맞추기 `SL.Sync`(remote.js) ↔ `pipeline/sync.py`(`PROFILE/sync/`): 합치기는 화면이 하고 서버는 rev 로 엇갈림만 막는다(409).
  - 시험: `SPEAKLOOP_SITE_URL`(받을 Origin) · `SPEAKLOOP_REMOTE_URL`(Tailscale 없이 바깥 주소로 볼 곳) · `--remote-port`. 진짜 `pipeline/profile`을 건드리지 않게 `.owner`를 둔 임시 복사본에서 시험한다.
- **마이크 권한 안내** `SL.Mic`(recorder.js): 녹음은 `SL.Rec.start` 대신 `SL.Mic.start`로 시작한다(허용 창 안내 · 원인별 푸는 방법).
- **주인 모드 / 개인 모드** (`pipeline/common.py`의 `OWNER`·`MODE`): 루트에 `.owner`(git 제외)가 있으면 주인 — 이 Mac. `docs/data`·`docs/media`에 쓰고 스튜디오가 GitHub에 올린다.
  - 없으면 개인 모드: 다른 사람이 `install.sh`로 설치한 경우. 모든 데이터를 `mydata/`(git 제외)에 쓰고, 스튜디오가 `data/lessons*`·`media/` 요청을 거기서 준다. 올리기 단계 없음.
  - 경로는 `common.py`의 `DATA`·`LESSONS`·`MEDIA`·`WORK`·`RECS`·`PROFILE`·`SETTINGS`만 쓴다. `docs/data`를 코드에 직접 적지 않는다.
  - 환경 변수 `SPEAKLOOP_HOME`이 있으면 `MODE='service'`: 모든 경로가 그 폴더 안 (서비스 워커가 작업마다 따로 씀).
  - 프런트는 `SL.mode`('public'|'owner'|'personal')와 `SL.studio.settings`(D-day·수업 설명·리포트 AI)를 쓴다.
- **서비스 (로그인 계정: 카카오 · Google)** — 정한 것 · 출시 순서 · 운영은 `notes/launch.md`.
  - Supabase(서울, ref `szprsepdkieqcwhjopxe`): `supabase/migrations/*.sql`(표 · RLS · RPC · 저장소 규칙), `supabase/config.jsonc`(로그인 설정, 꼭 필요한 것만 — 올리기 전에 `set -a; source .env; set +a; supabase config diff`). 로그인 열쇠는 `.env` 에서 `env()` 로 읽는다.
  - 로그인 전: 주소 없이 열면 첫 화면 `#/intro`(app.js `intro()`) → **1분 둘러보기** `docs/js/tour.js`(`SL.Tour`, `[data-tour]` · `#/tour`): 예시 수업의 실제 화면을 단계마다 옮겨 다니며 한 곳을 밝혀 설명(단계 `T.steps()` — 화면 구조를 바꾸면 여기 선택자도). 홈의 환영 카드는 로그인 전에는 안 나옴.
  - 화면: `docs/js/account.js`(`SL.Account` 로그인 · 켜진 로그인 방법 `providers()` · 세션 · 계정 데이터로 `SL.data` 바꿔 끼우기 · 진도 저장, `SL.AccountUI` 로그인 #/login · 동의 #/start · 올리기 #/add(리포트 모델 `MODELS`) · 내 계정 카드(설정 #/settings: 동기화 상태 · 지금 동기화 · 로그인 방법(카카오 · Google 연결/끊기 `A.link`·`A.unlink`, Supabase 수동 연결 `enable_manual_linking`) · 목표 · 키 · 계정 관리) · 수업 지우기 · 미리 보기 막대), `docs/js/legal.js`(#/privacy · #/terms), 사용법 `guide()`(app.js #/guide).
    - `SL.mode='account'`. 화면은 표를 읽기만 하고 쓰기는 모두 RPC. 수업 음성은 `SL.data.media(lid)`(약속)로 받는다 — `'media/'+lid`를 직접 적지 않는다.
    - 설정: `docs/js/core.js`의 `SUPABASE_URL` · `SUPABASE_KEY`(공개 키) · `ACCOUNTS_OPEN`(로그인 열기) · `OPERATOR` · `CONTACT` · `KAKAO_CHANNEL`(문의용 카카오톡 채널) · `DEVELOPERS`(만든 사람 — index.html 정적 소개 · meta author 에도 같이). secret key 는 절대 화면에 넣지 않는다.
  - 워커: `pipeline/service.py` — 스튜디오가 켜질 때 `.env`(git 제외)에 설정이 있으면 같이 돈다. 작업마다 `work/svc/<작업>`을 `SPEAKLOOP_HOME`으로. 목소리 프로필은 저장하지 않고 수업마다 나/상대를 묻는다. 대화 파일은 `textlesson.py`.
  - 리포트는 `report.py --engine api --model haiku|sonnet|opus`(Claude API, `API_MODELS`, 기본 sonnet, effort medium, JSON 스키마). 올리는 사람이 고르고 `jobs.model` → 워커가 넘긴다. 'api'는 스튜디오에서 고르는 엔진(`ENGINES`)이 아니다.
    - 서비스 리포트는 **사용자 본인의 Claude API 키**로 쓴다: 키는 Supabase Vault(`api_keys` 표엔 끝 4자리 · 국외 이전 동의 시각), 화면은 `save_api_key`·`delete_api_key`·`my_status.key`(끝 4자리)만. 워커는 `job_api_key`(처리 중인 작업만, service_role)로 꺼내 report.py 에 `ANTHROPIC_API_KEY` 환경 변수로 넘긴다. 운영자 키는 쓰지 않는다.
    - 키가 없거나 틀리면 리포트 없이 저장(`jobs.report`, `result.report_error`), 나중에 리포트 탭 '리포트 쓰기'(`request_report`, kind `report`, 올리기 횟수에 안 셈).
    - 서비스 리포트에 운영자의 구독(`claude -p`)을 쓰지 않는다 (Anthropic 약관: 다른 사용자를 위한 요청은 API 키로). 주인 수업은 구독 그대로.
      - 예외는 주인 본인 로그인 계정뿐: `.env` 의 `SPEAKLOOP_OWNER_ACCOUNTS`(사용자 id) 작업은 이 Mac 이 주인 모드일 때 키 · `jobs.report` 와 상관없이 스튜디오 설정의 리포트 AI(구독, Opus 5.5)로 쓴다(`service.owner_account`). 다른 계정에는 어떤 방법으로도 구독을 쓰지 않는다.
    - 모델을 바꾸면 `API_MODELS` · account.js `MODELS` · `jobs.model` check · about() · README · launch.md 비용을 같이.
  - 약관을 바꾸면 `legal.js`의 `EFFECTIVE`와 `service_config.terms_version`을 같이 올린다(다시 동의 받음).
  - 새 수업 받기 스위치: `service.py open` / `close` (`service_config.open`).
  - 시험: `tests/README.md` (sql · worker · ui · live). 돈이 드는 호출을 하지 않는다. DB 구조를 바꾸면 `tests/sql`을 돌린다.
- **Android 앱 (Play 스토어)** — `android/`: 웹앱을 감싼 TWA(Bubblewrap, 패키지 `app.maesil.speakloop`). 웹을 고치면 앱도 바뀌어서 다시 빌드할 일은 이름 · 아이콘 · 색 · 버전뿐. 빌드 · 등록 · 데이터 보안 답변은 `notes/play-store.md`. 업로드 키는 저장소 밖 `~/.speakloop-android/upload.jks`, 비밀번호는 `.env` 의 `ANDROID_KEYSTORE_PASSWORD` — 키 · 비밀번호 · `*.aab`/`*.apk` 를 커밋하지 않는다. 사이트 연결 `assetlinks.json` 은 블로그 저장소 맨 위 `/.well-known/`. Play 스토어 '계정 삭제 URL'은 `#/delete-account`(legal.js `deletePage`).
- **리포트 AI** (`pipeline/report.py`): 고른 엔진(`claude -p` / `codex exec`)에 `report_prompt.md` 규칙 + `dump.render()`를 stdin으로 주고 JSON을 받아 `validate.check()` → 틀리면 2번 다시 묻는다. 빈 임시 폴더에서 실행.
  - 엔진을 더하거나 바꾸면 `settings.ENGINE_IDS`, 사이트의 `about()`·`install()`(#/about, #/install), 시작하기 화면 문구, README 표를 함께 고친다.
- 발음 패턴 id는 두 곳에 있고 서로 같아야 한다.
  - `pipeline/patterns.py`: 판정 규칙과 패턴별 기준값 `THRESH`
  - `docs/data/patterns.js`: 화면용 설명
- 리포트 규칙은 `pipeline/report_prompt.md` 한 곳에 둔다. 스튜디오는 `report.py`로, Claude Code는 `/analyze-lesson`(→ `report.py --prompt`)으로 쓰고 `validate.py`로 검사한다.

## 규칙
- 발음 판정 기준값을 바꾸면 `uv run pipeline/calibrate.py`로 원어민 오탐률을 확인한다. 목표는 후보 ≲2%, 확정 ≈0%.
- 웹 파일을 바꾸고 배포할 때는 `docs/sw.js`의 `VERSION`을 올린다.
- 원어민 음성은 사람 녹음만 쓰고 TTS는 쓰지 않는다(사용자 선호, sticktalk와 같음).
- 사용하는 모델을 바꾸면 사이트의 '어떻게 만드나요' 페이지(`docs/app.js`의 `about()`, `#/about`), README 표, `pipeline/report.py`의 `ENGINES`·`API`(모델 id·이름·요금)를 함께 고친다. 서비스 모델이면 `notes/launch.md` 비용도.
- `install.sh`나 설치 요구사항을 바꾸면 사이트의 `#/install`(`docs/app.js`의 `install()`)과 README '다른 사람이 자기 Mac에서 쓰기'도 맞춘다.
- `.env`(Supabase 비밀 키 · DB 비밀번호 · 카카오 · Google 열쇠)를 커밋하거나 출력하지 않는다. 사용자 Claude API 키를 로그 · 화면에 남기지 않는다.
- `.owner`를 지우거나 커밋하지 않는다. 지우면 이 Mac이 개인 모드가 되어 수업이 `mydata/`로 간다.
- 원본 녹음(`recordings/`), `work/`, `models/`, `pipeline/profile/`, `mydata/`, `.owner`는 커밋하지 않는다.
- 미리 보기는 `uv run pipeline/serve.py`로 한다(Range 지원). `python -m http.server`로는 음성 구간 재생이 깨진다.
