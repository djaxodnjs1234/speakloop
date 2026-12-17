# SpeakLoop 서비스 출시 (카카오 · Google 로그인)

2026-12-08. 누구나 영어 수업 녹음이나 대화 파일을 올려 쓰는 서비스로 바꿨어요.
처음 계획은 [service-plan.md](service-plan.md)(보류했던 것)이고, 이 문서가 실제로 정해서 만든 내용이에요.

## 한눈에

- **로그인 전 = 미리 보기**: 주소만 열면 홈이 아니라 **첫 화면**(`#/intro`: 한 줄 소개 · 하는 일 3가지 · **▶ 1분 둘러보기** · 바로 로그인 · 그냥 둘러보기). **1분 둘러보기**(`docs/js/tour.js`)는 예시 수업(`docs/data`)의 실제 화면을 7단계로 옮겨 다니며(수업 목록 → 받아 적기 → 리포트 → 발음 → 연습 카드 → 매일 복습 → 올리기) 한 곳씩 밝혀 짧게 설명하고, 끝에 로그인. 화면마다 '미리 보기 — 1분 둘러보기 · 로그인' 막대, 예시 리포트 끝에 '내 수업으로 해 보기'. 글로 된 사용법(`#/guide`)도 그대로 있어요.
- **로그인(`#/login`, 카카오 · Google)** → 약관 동의 → 내 계정에 **예시 수업 1개** → 내 녹음 · 대화 파일을 올리면 받아 적기 · 발음 분석 · 연습이 만들어져요.
- **교정 리포트는 사용자 본인의 Claude API 키로** (2026-12-09 정함): 설정 탭에서 키를 넣으면 올릴 때 리포트 AI(빠르게 · 균형 · 꼼꼼하게)를 골라 리포트까지 만들어요. 요금은 그 사람의 Anthropic 계정에. **운영자 비용 0원**.

```
브라우저 (docs/, GitHub Pages)
  │  supabase-js (로그인한 사람만 불러옴)
  ▼
Supabase (서울) ── 카카오 · Google 로그인 · Postgres + RLS · 비공개 저장소(uploads · media)
  ▲  claim_job · 결과 쓰기 (secret key, .env)
  │
운영자 Mac: 메뉴 막대 앱 → studio.py → service.py 워커 ── Claude API (사용자 키 · 고른 모델: Haiku · Sonnet · Opus 5.5, 리포트만)
             Whisper · 화자 구분 · wav2vec2 는 이 Mac 에서 (녹음 소리는 밖으로 안 나감)
```

## 정한 것

| 정한 것 | 이유 |
|---|---|
| 로그인은 **카카오 · Google** (Supabase Auth, PKCE). 이메일 가입은 서버에서 끔 | 한국 사용자에게 쉬운 두 가지. 공개 키로 이메일 계정을 마구 만드는 것을 막음 |
| 화면의 로그인 버튼은 Supabase 에서 **켜진 방법만** 보임 (`/auth/v1/settings` 를 읽음) | Google 을 켜면 사이트를 다시 배포하지 않아도 버튼이 생김 |
| 카카오에서 이메일을 받지 않아도 가입 (`email_optional`) | 이메일은 쓰지 않음. Supabase 가 이메일 동의를 항상 요청하므로 카카오 앱을 **비즈 앱**으로 바꾸고 이메일은 '선택 동의'로 둠 |
| 저장은 **Supabase 서울 리전**, 무료 요금제로 시작 | 고정비 0원. 화면은 읽기와 검사하는 함수(RPC)만 쓰고, 모든 표에 RLS |
| 녹음 처리는 **운영자 Mac** (지금 파이프라인 그대로) | GPU 서버(Modal) 없이 고정비 0원, 코드 재사용. 대신 Mac 이 꺼져 있으면 차례를 기다림 (화면에 안내) |
| 작업마다 따로 폴더(`work/svc/<작업>` = `SPEAKLOOP_HOME`) | 다른 사람 · 주인의 데이터와 섞이지 않음 |
| **목소리 프로필은 저장하지 않음** → 수업마다 '나 / 상대 확인'을 한 번 물음 | 목소리 임베딩은 생체 정보에 가까움 |
| 리포트는 **사용자 본인의 Claude API 키**(BYOK)로. 키는 **Supabase Vault** 에 암호화(`api_keys` 표엔 끝 4자리 · 동의 시각만), 화면은 키를 다시 못 읽음. 워커가 처리 중인 작업에서만 `job_api_key` 로 꺼내 report.py 에 환경 변수로 넘김 | 운영자가 API 요금을 내지 않기로 함(2026-12-09). 운영자 구독은 약관상 다른 사람 리포트에 못 씀 |
| 키가 **없으면 리포트 없이** 만들고(받아 적기 · 발음 분석 · 연습), 나중에 수업 화면 리포트 탭에서 **'리포트 쓰기'**(`request_report`, kind `report`) | 키 없는 사람도 바로 쓸 수 있게. 리포트만 쓰기는 올리기 횟수에 세지 않음(한 달 30번 상한) |
| 키가 틀리거나 크레딧이 없으면 **수업은 리포트 없이 저장**하고 이유를 보여 줌 (`result.report_error`) | 사용자 키 문제로 받아 적기 결과까지 잃지 않게 |
| 모델은 사용자가 고름: **Haiku 5.5(빠르게) · Sonnet 5.5(균형, 기본) · Opus 5.5(꼼꼼하게)**, effort medium, JSON 스키마(구조화 출력) + `validate.py` 검사, 틀리면 이어서 2번 더 | 사용자가 속도 · 꼼꼼함 · 요금을 고름 |
| **주인 수업은 지금처럼 구독(Claude Code)으로** | Anthropic 약관: 개인 구독(Pro/Max)은 본인 사용용 (code.claude.com/docs/en/legal-and-compliance) |
| **카카오 · Google 계정 연결은 사용자가 직접** (2026-12-18): 설정 탭 → 로그인 방법의 연결하기 · 연결 끊기 (Supabase 수동 연결 `enable_manual_linking` 켬). 하나만 연결된 계정에는 '다른 방법으로 로그인하면 새 계정' 안내 | 카카오 이메일(naver · daum)과 Google 이메일이 달라 자동 합치기가 안 되는 경우가 흔함. 이미 다른 계정에서 쓰는 로그인은 서버가 거절 → 그 계정 탈퇴 뒤 연결 (수업을 옮겨야 하면 운영자가 `copy-lesson`) |
| **주인 본인 로그인 계정**(`.env` `SPEAKLOOP_OWNER_ACCOUNTS`)에서 올린 수업도 주인 구독으로 리포트 (2026-12-17) — 키 없이, 이 Mac 이 주인 모드일 때만 | 본인 수업이라 구독의 본인 사용. 다른 사람 계정에는 쓰지 않음 |
| 안전 분류기가 거절하면 서버가 다른 모델로 다시 (server-side fallback 베타) — Sonnet · Opus 만 | Haiku 5.5 는 이 기능이 없어 보내지 않음 (`report.py` `API_MODELS[*].fallback`) |
| **대화 파일**(vtt · srt · txt: 줌 · 팀즈 · 클로바노트 · 카카오톡 내보내기)도 받음 → 발음 분석 없이 | 녹음이 없는 사람도 쓸 수 있게 |
| 한도: 한 사람 한 달 **4개**, 서비스 전체 한 달 **100개**, 파일 50MB, 녹음 90분 | 처리 Mac 의 시간 · 저장 공간을 나눠 씀. 운영 중 SQL 한 줄로 바꿈 |
| 새 수업 받기 스위치 `service_config.open` (`service.py open` / `close`) — 지금 **열림** | 처리 Mac 을 잠시 못 쓸 때 닫음. 닫혀 있으면 올리기 화면에 '곧 열어요' |
| 원본 파일은 처리 직후 지움. 재생용 m4a 만 비공개 저장, 6시간짜리 서명 주소로만 재생 | 개인정보 최소 보관 |
| 예시: 공개 사이트 = 지금 수업들, 새 계정 = `2026-11-20` 수업 사본(`2026-11-20-ex`, 음성은 사이트 파일) | 리포트가 잘 나온 수업. 저장 공간을 쓰지 않음 |
| 진도는 계정에 저장(rev 로 엇갈림 방지, 화면이 합침). 처음 로그인하면 둘러보며 한 연습을 이어 감. 연습 녹음(내 목소리)은 기기에만 | 어느 기기에서나 이어짐. 목소리 파일은 서버에 쌓지 않음 |
| 동의: 처음엔 만 14세 이상 · 이용약관 · 개인정보 수집 · 이용(필수). **국외 이전(Anthropic)은 키를 넣을 때** 받음(`api_keys.agreed_abroad_at`). 약관 버전(지금 `2026-12-09`)이 바뀌면 다시 동의 | 개인정보 보호법. 키가 없으면 밖으로 보내는 것이 없음 |
| 탈퇴 · 내 데이터 내려받기 · 수업 지우기: 설정 탭 · 수업 화면 | 이용자 권리 |
| 검색 엔진 노출 허용 (`noindex` 뺌) | 서비스로 출시 |
| 주인 Mac 스튜디오 · 폰 연결 · 설치판(`#/install`)은 그대로 | 기존 사용법 유지. 계정으로 로그인한 브라우저는 계정이 우선 |
| `ACCOUNTS_OPEN` 스위치(`docs/js/core.js`)로 로그인 버튼을 엶 (지금 **열림**) | 급하면 로그인을 통째로 닫을 수 있게 |

## 비용 (추정)

- **운영자: 0원** (Supabase 무료 · 처리 Mac · 리포트는 사용자 키). 아래 리포트 요금은 **키를 넣은 사용자**가 내요 — 화면(올리기 · 설정 · 사용법)에 원으로 보여 줘요.
- 리포트 1개: 입력 약 17k 토큰 + 출력(생각 포함) 약 15k 토큰 기준
  - **Haiku 5.5** ($0.10/$0.50 per 1M): 약 **$0.01 (15원)**
  - **Sonnet 5.5** ($2/$10): 약 **$0.18~0.23 (250~330원)**
  - **Opus 5.5** ($4/$20): 약 **$0.35~0.45 (500~650원)**
  - 실제 값은 작업마다 기록되고 `uv run pipeline/service.py status` 에 모여요(고른 모델 수도).
- Supabase 무료: DB 500MB · 저장 1GB · 전송 5GB/월. 재생용 음성(20분 ≈ 7MB) 기준 **수업 약 140개**면 저장이 차요 → 그때 Pro($25/월) 또는 음성 비트레이트 낮추기.

## 지금 된 것

- [x] Supabase 프로젝트 `speakloop` (ref `szprsepdkieqcwhjopxe`, 서울) 만들고 연결 (`supabase link`)
- [x] DB 구조 올림 (`supabase db push --remote`: `20261208000000_service.sql`, `20261208120000_report_model.sql` 리포트 모델 · 약관 2026-12-09, `20261208180000_own_key.sql` 사용자 키(Vault) · 리포트만 쓰기)
- [x] 로그인 설정 올림 (`supabase/config.jsonc`: 사이트 주소 · 돌아올 주소 · 이메일 가입 끔 · **카카오 · Google 켬** · 계정 연결(수동 연결) 켬 2026-12-18)
- [x] 보안 점검 (`supabase db advisors`): 경고는 '로그인한 사용자가 부를 수 있는 SECURITY DEFINER 함수'뿐 — 화면용 API 라 의도한 것이고, 함수마다 `auth.uid()` 로 본인만 처리
- [x] 공개 키로 표 · 워커 함수 · 저장소를 읽을 수 없는 것 확인
- [x] 예시 수업 올림 (`service.py seed-sample 2026-11-20`)
- [x] `.env`: Supabase 주소 · 비밀 키 · DB 비밀번호 · 카카오 REST API 키 · Client Secret · Google 클라이언트 ID · 보안 비밀번호 (git 제외). 운영자 Claude API 키는 **쓰지 않음**
- [x] **카카오 로그인** (2026-12-08): 앱 키 · 돌아올 주소를 카카오가 받아들임, 운영자가 실제 카카오 계정으로 로그인 화면 확인
- [x] **Google 로그인** (2026-12-09): Google 인증 플랫폼(대상 '외부', 웹 애플리케이션 클라이언트) → Supabase 에 켬. 공개 사이트에 버튼이 생기고 Google 로그인 화면까지 오류 없이 가는 것 확인
- [x] 사이트: **로그인 열림**(`ACCOUNTS_OPEN: true`), 첫 화면(`#/intro`) · 1분 둘러보기 · 미리 보기 막대 · 사용법(`#/guide`) · 로그인 화면(`#/login`) · 예시 리포트 끝 '내 수업으로 해 보기' · 리포트 모델 고르기
- [x] **새 수업 받기 열림** (2026-12-09, `service.py open`) — 리포트는 사용자 키로, 키가 없으면 리포트 없이
- [x] **실제 Supabase 로 처음부터 끝까지** (`tests/live/e2e.py`, 카카오 대신 익명 로그인을 잠깐 켬 · Claude API 는 가짜): 가입 → 동의 → 예시 수업 → 내 키 넣기(Vault) → 대화 파일 · 녹음 올리기 → 워커(사용자 키로 부르는지) → 나/상대 확인 → 완료 수업 → 키 지우고 올림(리포트 없이) → '리포트 쓰기' → 진도 저장 → 탈퇴 → 표 · 저장소 · Vault 에 남은 것 없음. 모두 통과
- [x] 문의 연락처: 이메일 `maesil.app@gmail.com` · 카카오톡 채널 '매실' `https://pf.kakao.com/_YqAxmX` (`core.js` 의 `CONTACT` · `KAKAO_CHANNEL`) — 처리방침 · 약관 · 사용법 · 설정 · 홈 소개에 나옴
- [x] 메뉴 막대 앱에 '☁️ 계정 서비스' 상태 줄. 워커는 Supabase 설정만 있으면 돌아요

## 운영자가 직접 하는 것 (본인 계정이 필요해서)

### Google 로그인 설정 (2026-12-09 해 둠 — 다시 만들 때 참고) — 대상 '외부'
1. 새 프로젝트 `SpeakLoop` 만들기.
2. **Google 인증 플랫폼(Google Auth Platform) → 시작하기**: 앱 이름 `SpeakLoop`, 사용자 지원 이메일, 대상 **외부**, 연락처 이메일.
3. **브랜딩**: 앱 홈페이지 `https://djaxodnjs1234.github.io/speakloop/`, 개인정보처리방침 `https://djaxodnjs1234.github.io/speakloop/#/privacy`, 서비스 약관 `https://djaxodnjs1234.github.io/speakloop/#/terms`, 승인된 도메인 `djaxodnjs1234.github.io` · `szprsepdkieqcwhjopxe.supabase.co` (github.io · supabase.co 는 공용 접미사라 그 자체는 안 받아요), 개발자 연락처 `maesil.app@gmail.com`. (로고를 올리면 Google 검토가 필요해져서 올리지 않아요)
4. **클라이언트 → 클라이언트 만들기**: 유형 **웹 애플리케이션**
   - 승인된 JavaScript 원본: `https://djaxodnjs1234.github.io`, `http://localhost:8000`
   - 승인된 리디렉션 URI: `https://szprsepdkieqcwhjopxe.supabase.co/auth/v1/callback`
   - 만들면 나오는 **클라이언트 ID · 클라이언트 보안 비밀번호**를 복사 (보안 비밀번호는 이때만 보여요).
5. **대상(Audience) → 앱 게시**(프로덕션으로). '테스트' 상태면 등록한 테스트 사용자만 로그인돼요. 이름 · 이메일 · 프로필 사진만 받으므로 Google 검토는 필요 없어요.
6. 루트의 `.env`: `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=` · `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=` 에 붙여 넣기.
7. Supabase 에 켜기: `supabase/config.jsonc` 의 `auth.external` 에 아래를 더하고 `set -a; source .env; set +a; supabase config diff` → `supabase config push`. 사이트는 다시 배포하지 않아도 Google 버튼이 생겨요.
   ```jsonc
   "google": { "enabled": true, "client_id": "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)", "secret": "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)" }
   ```
   (`enabled` 는 env() 가 안 되고 true/false 를 직접 적어야 해요. 열쇠가 비어 있는 채로 켜지 않아요.)

### 출시 전에 한 번 더
- 내 계정에서 **실제 리포트 1개**를 써 보려면: 내 Claude API 키를 설정에 넣고(요금은 내 계정, Haiku 약 15원) 수업 하나를 올리거나 '리포트 쓰기'.
- 예시 수업에 **선생님 목소리**가 나와요. 공개 사이트 · 새 계정 예시로 쓰는 것을 선생님께 알리고 동의를 받아 두세요 (안 되면 `seed-sample` 로 다른 수업, 공개 사이트의 수업도 바꾸기).
- 이름: App Store 에 같은 이름 'SpeakLoop' 앱이 있어요. 상표를 확인하거나 이름을 바꿀지 정해요.
- Mac: 전원 연결 시 잠자기 끄기(시스템 설정 → 배터리/에너지), 메뉴 막대 앱 '로그인할 때 자동으로 켜기'.
- 카카오 Client Secret 을 채팅에 붙여 넣었어요. 신경 쓰이면 카카오 개발자 사이트에서 새로 만들어 `.env` 에 넣고 `supabase config push`.

## 운영

| 할 일 | 방법 |
|---|---|
| 상태 · 이번 달 사용량 · 리포트 요금 어림(사용자 키) · 최근 가입 | `uv run pipeline/service.py status` |
| 사용자 키 문제 | 키 자체는 운영자도 화면 · 표에서 볼 수 없음(Vault). 지울 때: 사용자가 설정에서, 또는 `delete from public.api_keys where user_id = '<id>';` (트리거가 Vault 것도 지움) |
| 처리 워커만 따로 켜기 (스튜디오 없이) | `uv run pipeline/service.py worker` |
| 새 수업 받기 닫기 / 열기 | `uv run pipeline/service.py close` / `open` (닫으면 올리기 화면에 '곧 열어요') |
| 로그인을 통째로 닫기 | `docs/js/core.js` 의 `ACCOUNTS_OPEN: false` → `sw.js` VERSION 올리고 배포 |
| 리포트 모델 · 요금 바꾸기 | `pipeline/report.py` 의 `API_MODELS`, `docs/js/account.js` 의 `MODELS`, `jobs.model` check(새 마이그레이션), 사이트 `#/about`, README, 이 문서 비용 |
| 한도 바꾸기 | `update service_config set monthly_per_user = 6, monthly_total = 200;` |
| 약관 · 처리방침 바꾸기 | `docs/js/legal.js` 의 `EFFECTIVE` + `update service_config set terms_version = 'YYYY-MM-DD';` → 다음 로그인 때 다시 동의 |
| 새 계정 예시 바꾸기 | `uv run pipeline/service.py seed-sample <수업 id>` (이미 있는 계정은 그대로) |
| 내 Mac 수업을 내 계정으로 | `uv run pipeline/service.py copy-lesson <id …> --to <사용자 id>` (id 는 status 에 나옴) |
| 남은 파일 정리 | 워커가 1시간마다 자동 (`service.py sweep` 으로 바로) — 탈퇴 · 지운 수업의 음성, 끝난 작업의 원본, 14일 지난 작업 폴더 |
| DB 구조 바꾸기 | `supabase/migrations/` 에 새 파일 → `supabase db push --remote` → `uv run --no-project --python 3.12 --with pgserver --with "psycopg[binary]" python tests/sql/test_sql.py` |

## 시험 (`tests/`)

돈이 드는 호출 없이 돌려요. 자세한 것은 [tests/README.md](../tests/README.md).
- `tests/sql`: 마이그레이션 + RLS · 동의 · 한도 · 리포트 모델 · 사용자 키(Vault 흉내) · 리포트만 쓰기 · 지우기 · 탈퇴 (73개 확인)
- `tests/worker`: 가짜 Supabase · 가짜 Claude API 로 대화 파일 · 녹음 작업을 끝까지 (녹음은 실제 Whisper · 화자 구분 · 발음 분석), 사용자 키로 부르는지, 키 없음 · 틀린 키 → 리포트 없이, 리포트만 쓰기, 고른 모델(Haiku 는 폴백 없이)
- `tests/ui`: Chrome 으로 로그인 전 화면(첫 화면 → 1분 둘러보기 단계마다 그 화면 · 밝힌 곳 → 미리 보기 → 사용법 → 로그인, 켜진 로그인 방법만 버튼), 가짜 supabase-js 로 계정 화면 전체 흐름(키 넣기 · 모델 고르기 · 리포트 쓰기 포함)
- `tests/live`: **실제 Supabase** 에서 처음부터 끝까지 (익명 로그인을 잠깐 켰다가 끄고, 시험 계정은 지움 · Claude API 는 가짜)
