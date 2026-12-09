# SpeakLoop 시험

진짜 Supabase · Claude API · 카카오 없이 서비스(카카오 계정) 부분을 끝까지 돌려 보는 시험이에요. 돈이 드는 호출은 하지 않아요.

| 시험 | 하는 일 | 실행 |
|---|---|---|
| `sql/` | 임시 Postgres(pgserver)에 Supabase 흉내(`stubs.sql`: 역할 · auth · storage · vault)를 깔고 `supabase/migrations/*.sql` 을 적용한 뒤 RLS · 동의 · 예시 수업 · 올리기 한도 · 사용자 키(Vault) · 리포트만 쓰기 · 지우기 · 탈퇴 흐름을 확인 | `uv run --no-project --python 3.12 --with pgserver --with "psycopg[binary]" python tests/sql/test_sql.py` |
| `worker/` | 메모리 속 가짜 Supabase + 가짜 Claude API(`fake_anthropic.py`)로 `pipeline/service.py` 워커가 대화 파일 · 녹음 작업을 끝까지 처리하는지, 리포트를 사용자 키(가짜 Vault)로 부르는지 · 키 없음 · 틀린 키 · 리포트만 쓰기 (녹음은 실제 Whisper · 화자 구분 · 발음 분석을 돌려 몇 분 걸림, `--no-audio` 로 건너뜀) | `uv run python tests/worker/test_worker.py [--no-audio]` |
| `ui/guest.py` | 로그인 전(공개 사이트) 화면: 첫 화면(#/intro) → 1분 둘러보기(단계마다 그 화면으로 옮겨 가는지 · 밝힌 곳을 설명 상자가 가리지 않는지 · 멈춤 · 다시 보기 · Esc · 뒤로 가기) → 미리 보기 막대 → 사용법 → 로그인 화면, 켜진 로그인 방법만 버튼(`/auth/v1/settings` · `/auth/v1/authorize` 는 가로챔) | `uv run pipeline/serve.py 8791` 을 켠 채로 `uv run --with playwright python tests/ui/guest.py` |
| `ui/account.py` | 가짜 supabase-js(`fake_supabase.js`)로 계정 모드: 로그인하고 돌아옴 → 동의 → 예시 수업 → 진도 저장 → 키 없이 안내 → 내 Claude API 키 넣기 → 올리기(리포트 AI) → 나/상대 확인 → 완료 수업 → 리포트 없는 수업에 '리포트 쓰기' → 설정 · 키 지우기 → 수업 지우기 → 로그아웃 → 탈퇴 | 위와 같이 서버를 켠 채로 `uv run --with playwright python tests/ui/account.py` |
| `live/e2e.py` | **실제 Supabase** 에서: 익명 로그인을 잠깐 켜고 화면에서 가입 → 동의 → 예시 수업 → 가짜 Claude API 키 넣기(실제 Vault) → 대화 파일 · 녹음 올리기(실제 저장소) → 워커(`service.py once`, 가짜 Claude API, 사용자 키로 부르는지) → 나/상대 확인 → 완료 수업 재생 → 키 지우고 올림(리포트 없이) → '리포트 쓰기' → 탈퇴 → 표 · 저장소 · Vault · 로그인 계정에 남은 것이 없는지 (Vault 는 `supabase db query --read-only` 로 확인). 끝나면(실패해도) 익명 로그인을 끄고 시험 계정을 지움. `.env` 와 `supabase link` 가 필요 | 서버를 켠 채로 `uv run --with playwright python tests/live/e2e.py [--no-audio]` |

- 화면 시험은 이 Mac 의 Google Chrome 을 씁니다(`channel="chrome"`). 스크린샷은 임시 폴더의 `speakloop-shots/` 에 남아요.
- 워커 시험은 `pipeline/profile`(주인 목소리 프로필)을 건드리지 않는지도 확인해요. 작업 폴더는 임시 폴더에 만들어요.
