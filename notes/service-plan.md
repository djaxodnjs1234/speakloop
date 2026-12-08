# (지난 계획) SpeakLoop를 누구나 쓰는 서비스로 만들 때의 계획

> 2026-12-03에 세운 계획이에요. 비용 때문에 보류했다가 **2026-12-08에 다르게 정해서 출시 준비를 했어요 → [launch.md](launch.md)**.
> 바뀐 점: 로그인은 Google 대신 **카카오**, 녹음 처리는 Modal GPU 대신 **운영자 Mac**(고정비 0원), 리포트는 Sonnet 대신 **Opus 5.5 (effort medium)**,
> 대화 파일(글)도 받음. 아래는 기록으로 남겨 둔 처음 계획이에요.

## 목표
- 누구나 가입해서 자기 수업 녹음(화상영어, 전화영어, 어떤 선생님이든)을 올림.
- 올리면 지금 나에게 주는 것과 같은 결과를 받음: 스크립트와 문장 클릭 재생, 교정 리포트, 발음 패턴, 반복 연습.

## 구조
```
브라우저(지금 PWA) ── Supabase(서울: Google 로그인 · Postgres+RLS · 비공개 Storage)
                         ▲ 결과 쓰기
                   Modal(Python): API 엔드포인트 + L4 GPU 처리 ── Claude API(Sonnet 5.5)
```
- **녹음 처리**: 지금 `pipeline/` 코드를 재사용함.
  - 전사: mlx-whisper 대신 faster-whisper(CUDA)를 씀.
  - 처리 순서: 전사 → 화자 구분 → "어느 쪽이 나예요?" 선택 → 발음 분석 → 리포트.
- **리포트**: `/analyze-lesson` 규칙을 시스템 프롬프트로 옮김.
  - 모델은 Sonnet 5.5, effort는 medium.
  - JSON 스키마로 출력 형식을 강제하고, `validate.py`로 검사함.
- **목소리 프로필**(화자 임베딩): 민감정보일 수 있음. 따로 동의한 사람만 저장함.
- **저장**
  - 원본 녹음은 처리 후 삭제함.
  - 재생용 음성은 모노 AAC 32kbps로 저장함. 20분에 약 4.6MB.
  - 서명 URL로만 재생함.
- **사용량 제한**: 1인 한 달 4개. 서비스 전체 한 달 예산 2만원(약 150개). 45분, 50MB 이하.

## 비용 (Sonnet 5.5, 무료 요금제 기준)
- **수업 1개**
  - 리포트: 약 $0.09(약 130원).
  - GPU: 약 $0.04. Modal 월 $30 무료 크레딧 안이면 0원.
- **고정비**: 0원.
  - GitHub Pages, Supabase Free(저장 1GB, 전송 5GB, DB 500MB), Modal Starter 모두 무료.
- **한 달 예시**
  - 50개: 약 6,500원
  - 150개: 약 1.9만원
  - 200개: 약 2.6만원
- Batch API를 쓰면 리포트 비용이 절반이 되는 대신 결과가 늦게 나옴.
- Opus 5.5 + Supabase Pro로 하면 200개에 약 12만원이었음. 너무 비싸서 탈락.

## 출시 전에 필요한 것
- 개인정보처리방침과 이용약관.
  - 국외 이전 안내: Anthropic, Modal은 미국.
  - 만 14세 이상만 가입.
  - 상대방(선생님) 녹음 권리는 올린 사람 책임.
- 계정 삭제와 데이터 내보내기.
- 이름 중복 확인: App Store에 같은 이름의 "SpeakLoop" 앱이 있음.
- 데모 수업은 선생님 동의를 받기.

## 참고
- 링글 AI 분석(경쟁): https://ringleplus.com/en/student/landing/blog/ai-analysis-about-eng
- Modal 요금: https://modal.com/pricing
- Supabase 요금: https://supabase.com/pricing
