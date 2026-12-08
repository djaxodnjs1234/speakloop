# SpeakLoop 서비스 출시 (카카오 로그인)

2026-12-08. 누구나 영어 수업 녹음이나 대화 파일을 올려 쓰는 서비스로 바꿨어요.
처음 계획은 [service-plan.md](service-plan.md)(보류했던 것)이고, 이 문서가 실제로 정해서 만든 내용이에요.

## 한눈에

- **로그인 전**: 공개 사이트에서 지금 있는 수업(`docs/data`)을 **예시**로 둘러봐요. 누구에게나 보여요.
- **카카오로 로그인** → 약관 동의 → 내 계정에 **예시 수업 1개**가 들어가요 → 내 녹음 · 대화 파일을 올려요 → 처리가 끝나면 내 수업이 돼요.

```
브라우저 (docs/, GitHub Pages)
  │  supabase-js (로그인한 사람만 불러옴)
  ▼
Supabase (서울) ── 카카오 로그인 · Postgres + RLS · 비공개 저장소(uploads · media)
  ▲  claim_job · 결과 쓰기 (secret key, .env)
  │
운영자 Mac: 메뉴 막대 앱 → studio.py → service.py 워커 ── Claude API (Opus 5.5, 리포트만)
             Whisper · 화자 구분 · wav2vec2 는 이 Mac 에서 (녹음 소리는 밖으로 안 나감)
```

## 정한 것

| 정한 것 | 이유 |
|---|---|
| 로그인은 **카카오만** (Supabase Auth, PKCE). 이메일 가입은 서버에서 끔 | 한국 사용자에게 가장 쉬움. 공개 키로 이메일 계정을 마구 만드는 것을 막음 |
| 카카오에서 이메일을 받지 않아도 가입 (Allow users without an email) | 이메일은 쓰지 않음. Supabase 가 이메일 동의를 항상 요청하므로 카카오 앱을 **비즈 앱**으로 바꾸고 이메일은 '선택 동의'로 둠 |
| 저장은 **Supabase 서울 리전**, 무료 요금제로 시작 | 고정비 0원. 화면은 읽기와 검사하는 함수(RPC)만 쓰고, 모든 표에 RLS |
| 녹음 처리는 **운영자 Mac** (지금 파이프라인 그대로) | GPU 서버(Modal) 없이 고정비 0원, 코드 재사용. 대신 Mac 이 꺼져 있으면 차례를 기다림 (화면에 안내) |
| 작업마다 따로 폴더(`work/svc/<작업>` = `SPEAKLOOP_HOME`) | 다른 사람 · 주인의 데이터와 섞이지 않음 |
| **목소리 프로필은 저장하지 않음** → 수업마다 '나 / 상대 확인'을 한 번 물음 | 목소리 임베딩은 생체 정보에 가까움 |
| 리포트는 **Claude API `claude-opus-5-5`, effort medium**, JSON 스키마(구조화 출력) + `validate.py` 검사, 틀리면 이어서 2번 더 | 예시 리포트와 같은 품질. 구독 계정(`claude -p`)은 개인용이라 서비스에 쓰지 않음 |
| 안전 분류기가 거절하면 서버가 다른 모델로 다시 (server-side fallback 베타) | 멀쩡한 수업이 거절로 멈추지 않게 |
| **대화 파일**(vtt · srt · txt: 줌 · 팀즈 · 클로바노트 · 카카오톡 내보내기)도 받음 → 리포트만 | 녹음이 없는 사람도 쓸 수 있게 |
| 한도: 한 사람 한 달 **4개**, 서비스 전체 한 달 **100개**, 파일 50MB, 녹음 90분 | 리포트 비용 상한. 운영 중 SQL 한 줄로 바꿈 |
| 원본 파일은 처리 직후 지움. 재생용 m4a 만 비공개 저장, 6시간짜리 서명 주소로만 재생 | 개인정보 최소 보관 |
| 예시: 공개 사이트 = 지금 수업들, 새 계정 = `2026-11-20` 수업 사본(`2026-11-20-ex`, 음성은 사이트 파일) | 리포트가 잘 나온 수업. 저장 공간을 쓰지 않음 |
| 진도는 계정에 저장(rev 로 엇갈림 방지, 화면이 합침). 처음 로그인하면 둘러보며 한 연습을 이어 감. 연습 녹음(내 목소리)은 기기에만 | 어느 기기에서나 이어짐. 목소리 파일은 서버에 쌓지 않음 |
| 동의: 만 14세 이상 · 이용약관 · 개인정보 수집 · 이용 · 국외 이전(Anthropic) 모두 필수. 약관 버전이 바뀌면 다시 동의 | 개인정보 보호법 |
| 탈퇴 · 내 데이터 내려받기 · 수업 지우기: 기록 탭 · 수업 화면 | 이용자 권리 |
| 검색 엔진 노출 허용 (`noindex` 뺌) | 서비스로 출시 |
| 주인 Mac 스튜디오 · 폰 연결 · 설치판(`#/install`)은 그대로 | 기존 사용법 유지. 계정으로 로그인한 브라우저는 계정이 우선 |
| `ACCOUNTS_OPEN` 스위치(`docs/js/core.js`)로 로그인을 엶 | 카카오 · API 키가 준비되기 전에 사이트를 먼저 배포할 수 있게 |

## 비용 (추정)

- 리포트 1개: 입력 약 17k 토큰 + 출력(생각 포함) 약 15k 토큰 → **약 $0.35~0.45 (500~650원)**. 실제 값은 `uv run pipeline/service.py status`에 쌓여요.
- 전체 상한 100개면 한 달 최대 약 **$45 (6~7만원)**. Anthropic 콘솔에서 월 사용 한도도 꼭 걸어 두세요.
- 반으로 줄이려면 `pipeline/report.py`의 `API`를 `claude-sonnet-5-5`($2/$10)로 바꿔요(사이트 `#/about`, README 도 같이).
- Supabase 무료: DB 500MB · 저장 1GB · 전송 5GB/월. 재생용 음성(20분 ≈ 7MB) 기준 **수업 약 140개**면 저장이 차요 → 그때 Pro($25/월) 또는 음성 비트레이트 낮추기.

## 지금 된 것 (2026-12-08)

- [x] Supabase 프로젝트 `speakloop` (ref `szprsepdkieqcwhjopxe`, 서울) 만들고 연결 (`supabase link`)
- [x] DB 구조 올림 (`supabase db push` → `supabase/migrations/20261208000000_service.sql`)
- [x] 로그인 설정 올림 (`supabase/config.jsonc`: 사이트 주소 · 돌아올 주소 · 이메일 가입 끔)
- [x] 보안 점검 (`supabase db advisors`): 경고는 '로그인한 사용자가 부를 수 있는 SECURITY DEFINER 함수' 11개뿐 — 화면용 API 라 의도한 것이고, 함수마다 `auth.uid()` 로 본인만 처리
- [x] 공개 키로 표 · 워커 함수 · 저장소를 읽을 수 없는 것 확인
- [x] 예시 수업 올림 (`service.py seed-sample 2026-11-20`)
- [x] `.env`: Supabase 주소 · 비밀 키 · DB 비밀번호 (git 제외). 카카오 · Claude API 키 자리는 비어 있음
- [x] 사이트: Supabase 주소 · 공개 키 · 운영자(`SpeakLoop 운영자`) · 문의(`maesil.app@gmail.com`), **`ACCOUNTS_OPEN: false`** (로그인 버튼 대신 '곧 열어요')
- [x] **실제 Supabase 로 처음부터 끝까지** (`tests/live/e2e.py`, 카카오 대신 익명 로그인을 잠깐 켬 · Claude API 는 가짜): 가입 → 동의 → 예시 수업 → 대화 파일 · 녹음 올리기 → 워커 → 나/상대 확인(서명 주소 ▶) → 완료 수업 재생 → 진도 저장 → 탈퇴 → 표 · 저장소 · 로그인 계정에 남은 것 없음. 모두 통과
- [x] `supabase config push` 로 카카오 열쇠가 들어가는 것 확인 (시험 값으로 넣어 보고 다시 끔)
- [x] 메뉴 막대 앱에 '☁️ 계정 서비스' 상태 줄 (꺼짐 · 기다리는 중 · 처리 중 · 연결 문제)
- [x] 워커는 Claude API 키가 없으면 일감을 받지 않음 (받아 놓고 리포트에서 실패하지 않게)

## 남은 것 — 운영자가 직접 (본인 계정 · 본인 인증이 필요해서)

### 1. 카카오 앱 만들기 (developers.kakao.com)
1. 내 애플리케이션 → **애플리케이션 추가하기**: 앱 이름 `SpeakLoop`, 회사명은 개인 이름.
2. **앱 설정 → 플랫폼 → Web**: 사이트 도메인 `https://djaxodnjs1234.github.io` (미리 보기 시험도 하려면 `http://localhost:8000` 도)
3. **제품 설정 → 카카오 로그인**: 활성화 ON, **Redirect URI** `https://szprsepdkieqcwhjopxe.supabase.co/auth/v1/callback`
4. **앱 설정 → 비즈니스 → 개인 개발자 비즈 앱 전환** (본인 인증). Supabase 가 이메일 동의(`account_email`)를 항상 요청하기 때문에 필요해요.
5. **카카오 로그인 → 동의항목**: 닉네임 = 필수 동의, 프로필 사진 = 선택 동의, 카카오계정(이메일) = **선택 동의**.
6. **카카오 로그인 → 보안 → Client Secret**: 코드 생성, 활성화 상태 '사용함'.
7. 루트의 `.env` 에 넣기: `SUPABASE_AUTH_EXTERNAL_KAKAO_CLIENT_ID=` ← **앱 키 → REST API 키**, `SUPABASE_AUTH_EXTERNAL_KAKAO_SECRET=` ← Client Secret.

### 2. Claude API 키
https://platform.claude.com/settings/keys → 새 키 → 루트의 `.env` 의 `ANTHROPIC_API_KEY=` 에 붙여 넣기.
Billing 에서 크레딧을 넣고 **월 사용 한도**(예: $50)를 걸어 두세요. (서비스 워커는 계속 켜 두는 것이라 브라우저 로그인 대신 키를 써요)

### 3. 열기 (1 · 2 를 마치면 Claude Code 에게 "열어줘" 라고 하면 돼요)
1. `supabase/config.jsonc` 의 `auth` 에 카카오를 더함 (열쇠는 `.env` 에서 읽음):
   ```jsonc
   "external": { "kakao": { "enabled": true, "email_optional": true,
     "client_id": "env(SUPABASE_AUTH_EXTERNAL_KAKAO_CLIENT_ID)", "secret": "env(SUPABASE_AUTH_EXTERNAL_KAKAO_SECRET)" } }
   ```
   → `set -a; source .env; set +a; supabase config diff` 로 확인 → `supabase config push`.
   `email_optional: true` 가 대시보드의 'Allow users without an email' 이에요.
2. 메뉴 막대 SpeakLoop → 끄기 → 다시 켜기 (studio.py 가 `.env` 를 읽고 워커를 켬). 메뉴에 '☁️ 계정 서비스: 켜짐', `uv run pipeline/service.py status` 에 경고가 없으면 OK.
3. 미리 보기에서 시험: `docs/js/core.js` 의 `ACCOUNTS_OPEN: true` → `uv run pipeline/serve.py` → http://localhost:8000 → 카카오 로그인 → 동의 → 예시 수업 → 짧은 녹음 올리기 → 나/상대 확인 → 리포트 (진짜 리포트 1개 ≈ $0.4).
4. `docs/sw.js` 의 `VERSION` 을 올리고 커밋 · 푸시 → 공개 사이트에 카카오 로그인 버튼이 생겨요.

### 출시 전에 한 번 더
- 예시 수업에 **선생님 목소리**가 나와요. 공개 사이트 · 새 계정 예시로 쓰는 것을 선생님께 알리고 동의를 받아 두세요 (안 되면 `seed-sample` 로 다른 수업, 공개 사이트의 수업도 바꾸기).
- 이름: App Store 에 같은 이름 'SpeakLoop' 앱이 있어요. 상표를 확인하거나 이름을 바꿀지 정해요.
- Mac: 전원 연결 시 잠자기 끄기(시스템 설정 → 배터리/에너지), 메뉴 막대 앱 '로그인할 때 자동으로 켜기'.

## 운영

| 할 일 | 방법 |
|---|---|
| 상태 · 이번 달 사용량 · 비용 · 최근 가입 | `uv run pipeline/service.py status` |
| 처리 워커만 따로 켜기 (스튜디오 없이) | `uv run pipeline/service.py worker` |
| 새로 받기 멈춤 / 다시 | SQL: `update service_config set open = false;` / `true` (대시보드 SQL Editor) |
| 한도 바꾸기 | `update service_config set monthly_per_user = 6, monthly_total = 200;` |
| 약관 · 처리방침 바꾸기 | `docs/js/legal.js` 의 `EFFECTIVE` + `update service_config set terms_version = 'YYYY-MM-DD';` → 다음 로그인 때 다시 동의 |
| 새 계정 예시 바꾸기 | `uv run pipeline/service.py seed-sample <수업 id>` (이미 있는 계정은 그대로) |
| 내 Mac 수업을 내 계정으로 | `uv run pipeline/service.py copy-lesson <id …> --to <사용자 id>` (id 는 status 에 나옴) |
| 남은 파일 정리 | 워커가 1시간마다 자동 (`service.py sweep` 으로 바로) — 탈퇴 · 지운 수업의 음성, 끝난 작업의 원본, 14일 지난 작업 폴더 |
| DB 구조 바꾸기 | `supabase/migrations/` 에 새 파일 → `supabase db push --remote` → `uv run --no-project --python 3.12 --with pgserver --with "psycopg[binary]" python tests/sql/test_sql.py` |

## 시험 (`tests/`)

돈이 드는 호출 없이 돌려요. 자세한 것은 [tests/README.md](../tests/README.md).
- `tests/sql`: 마이그레이션 + RLS · 동의 · 한도 · 지우기 · 탈퇴 (46개 확인)
- `tests/worker`: 가짜 Supabase · 가짜 Claude API 로 대화 파일 · 녹음 작업을 끝까지 (녹음은 실제 Whisper · 화자 구분 · 발음 분석)
- `tests/ui`: Chrome 으로 로그인 전 화면, 가짜 supabase-js 로 계정 화면 전체 흐름
- `tests/live`: **실제 Supabase** 에서 처음부터 끝까지 (익명 로그인을 잠깐 켰다가 끄고, 시험 계정은 지움 · Claude API 는 가짜)
