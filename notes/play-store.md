# SpeakLoop Android 앱 · Google Play 스토어 등록

2026-12-09. 웹앱(https://djaxodnjs1234.github.io/speakloop/)을 그대로 감싼 Android 앱(TWA)이에요.
웹을 고치면 앱도 바로 바뀌고, 앱을 다시 올릴 일은 이름 · 아이콘 · 색 · 버전을 바꿀 때뿐이에요.

## 앱 정보

| 항목 | 값 |
|---|---|
| 패키지 이름 (바꿀 수 없음) | `app.maesil.speakloop` |
| 앱 이름 · 홈 화면 이름 | SpeakLoop |
| 버전 | 1.0.0 (versionCode 1) |
| Android | 최소 7.0(API 24) · 대상 16(API 36) |
| 만든 도구 | Bubblewrap 1.28.1 (`android/twa-manifest.json` → `android/` 프로젝트) |
| 업로드 키 | `~/.speakloop-android/upload.jks` (별칭 `upload`, 저장소 밖) · 비밀번호는 `.env` 의 `ANDROID_KEYSTORE_PASSWORD` |
| 업로드 키 SHA-256 | `71:A8:0F:EA:D3:1E:06:EA:74:2B:A4:44:E0:CA:BB:0E:DF:78:13:5B:E3:5E:A5:0C:CD:10:11:6B:2F:A6:E6:EA` |

**업로드 키 파일과 비밀번호는 꼭 따로 백업**해 두세요(예: 비밀번호 관리자 + 외장 디스크). 잃어버리면 Play Console 에서 업로드 키 재설정을 요청해야 해요(앱 서명 키는 Google 이 보관하므로 앱은 계속 업데이트할 수 있어요).

## 사이트 연결 (Digital Asset Links)

앱이 주소창 없이 전체 화면으로 열리려면 사이트가 "이 앱은 내 것"이라고 알려야 해요.

- 위치: `https://djaxodnjs1234.github.io/.well-known/assetlinks.json` — 사이트 맨 위라서 **블로그 저장소**(`djaxodnjs1234/djaxodnjs1234.github.io`)에 두어요. 블로그는 Jekyll 이라 `_config.yml` 의 `include:` 에 `.well-known` 을 더해야 올라가요.
- 넣을 지문(SHA-256) 두 개:
  1. 업로드 키 (위 표) — 이 Mac 에서 만든 APK 로 시험할 때
  2. **Play 앱 서명 키** — Play Console 에 AAB 를 처음 올린 뒤 *테스트 및 출시 → 설정 → 앱 서명(앱 무결성)* 에 나오는 'SHA-256 인증서 지문'. 스토어에서 받은 앱은 이 키로 서명돼요.
- 내용:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "app.maesil.speakloop",
    "sha256_cert_fingerprints": [
      "71:A8:0F:EA:D3:1E:06:EA:74:2B:A4:44:E0:CA:BB:0E:DF:78:13:5B:E3:5E:A5:0C:CD:10:11:6B:2F:A6:E6:EA",
      "<Play 앱 서명 키 SHA-256>"
    ]
  }
}]
```

연결이 안 되어 있어도 앱은 열리지만, 맨 위에 브라우저 주소창이 보여요.

- **2026-12-09**: 업로드 키 지문 하나로 올림 (블로그 저장소 `.well-known/assetlinks.json` + `_config.yml` include). Play 앱 서명 키 지문은 첫 AAB 업로드 뒤 더한다.

## 다시 빌드하기

```bash
# 처음 한 번 (이미 해 둠): brew install openjdk@17 · brew install --cask android-commandlinetools
#   sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.1.0"
#   ~/.bubblewrap/config.json = {"jdkPath": "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk",
#                                "androidSdkPath": "/opt/homebrew/share/android-commandlinetools"}
#   (Bubblewrap 은 SDK 폴더에 bin/ 이 있어야 해서 bin → cmdline-tools/latest/bin 링크를 만들어 둠)
cd android
# 버전 올리기: twa-manifest.json 의 appVersionCode(+1) · appVersionName 을 바꾸고
npx @bubblewrap/cli update --skipVersionUpgrade
set -a; source ../.env; set +a
BUBBLEWRAP_KEYSTORE_PASSWORD="$ANDROID_KEYSTORE_PASSWORD" BUBBLEWRAP_KEY_PASSWORD="$ANDROID_KEYSTORE_PASSWORD" \
  npx @bubblewrap/cli build --skipPwaValidation
# → android/app-release-bundle.aab (Play 에 올림) · app-release-signed.apk (폰에 직접 설치해 시험)
```

Play 는 같은 versionCode 를 두 번 받지 않아요. 올릴 때마다 1씩 올려요.

## Play Console 등록 순서

개인 개발자 계정은 **비공개 테스트(테스터 12명 이상, 14일 연속)** 를 거쳐야 정식 출시를 신청할 수 있어요.

1. **앱 만들기**: 앱 이름 `SpeakLoop`, 기본 언어 한국어, 앱, 무료.
2. **앱 콘텐츠** (대시보드의 '앱 설정'):
   - 개인정보처리방침: `https://djaxodnjs1234.github.io/speakloop/#/privacy`
   - 앱 액세스: 일부 기능은 로그인이 필요해요 → "로그인 없이 예시 수업으로 모든 화면을 볼 수 있고, 내 수업 올리기는 누구나 자기 Google 계정으로 가입해 쓸 수 있어요(별도 시험 계정 없음)."
   - 광고: 없음
   - 콘텐츠 등급 설문: 카테고리 '교육/참고 자료 등 기타', 폭력 · 성적 콘텐츠 · 도박 · 약물 없음, 사용자끼리 소통 · 콘텐츠 공유 없음, 위치 공유 없음
   - 타겟층: 18세 이상 (서비스 대상은 성인 학습자)
   - 데이터 보안: 아래 '데이터 보안 답변'
   - 뉴스 앱 · 정부 앱 · 금융 기능 · 건강 앱: 아니요
3. **기본 스토어 등록정보**: 아래 '스토어 문구' + 바탕화면 `SpeakLoop Play 스토어` 폴더의 이미지
   - 앱 아이콘 `앱_아이콘_512.png`, 대표 그래픽 `대표_그래픽_1024x500.jpg`, 휴대전화 스크린샷 `스크린샷_1~6.jpg`
   - 카테고리: 교육 · 연락처 이메일 `maesil.app@gmail.com` · 웹사이트 `https://djaxodnjs1234.github.io/speakloop/`
4. **테스트 → 비공개 테스트**: 트랙 만들기 → 테스터(이메일 목록, 12명 이상 — 15명쯤 모으면 안전) → 새 버전 만들기 → `app-release-bundle.aab` 올리기 (Play 앱 서명 사용) → 검토 · 출시
   - 올린 뒤 **앱 서명 키 SHA-256** 을 assetlinks.json 에 더하기 (위 '사이트 연결')
   - 테스터에게 '웹에서 참여' 링크를 보내고, 14일 동안 앱을 지우지 않게 부탁
5. 14일이 지나면 대시보드에서 **프로덕션 액세스 신청** (보통 7일 안에 답) → 프로덕션 출시

## 스토어 문구

**앱 이름** (30자 안): SpeakLoop - 영어 수업 복습

**간단한 설명** (80자 안):
영어 수업 녹음을 올리면 받아 적기 · 교정 리포트 · 발음 분석 · 연습 카드를 만들어 줘요

**자세한 설명**:

```
화상영어 · 전화영어 · 회화 수업, 듣고 나면 끝이었나요?
SpeakLoop은 수업 녹음 하나로 복습 거리를 만들어 줘요.

■ 문장마다 받아 적기
누가 무슨 말을 했는지 문장마다 적어 줘요. 문장을 누르면 그 부분부터 다시 들어요.
반복 · 멈춤 · 가리기로 받아쓰기와 따라 말하기를 할 수 있어요.

■ 발음 분석
내 말에서 한국어식으로 들린 소리(th, r/l, v/b, f/p …)를 찾아 빨간 밑줄로 보여 주고,
어떤 소리가 약한지 수업마다 비율로 알려 줘요.

■ 교정 리포트
선생님이 고쳐 준 말, 어색했던 표현과 더 자연스러운 말, 다음 수업에서 물어볼 것을 정리해요.
(교정 리포트는 내 Claude API 키를 넣으면 만들어요. 요금은 내 Anthropic 계정에 청구되고, 리포트 1개에 약 15~600원이에요.)

■ 연습 카드
틀린 단어와 문장이 카드가 돼요. 수업 속 내 발음과 여러 원어민의 실제 녹음을 듣고, 따라 녹음해 비교해요.
간격 반복으로 매일 할 복습을 골라 줘요.

■ 이렇게 시작해요
1. 로그인 없이 '1분 둘러보기'로 예시 수업을 살펴봐요.
2. 카카오 · Google로 로그인하면 내 계정에 예시 수업 1개가 들어가요.
3. 수업 녹음(mp3 · m4a …)이나 줌 · 팀즈 자막, 카카오톡 대화 내보내기(txt)를 올려요.

■ 개인정보
원본 녹음은 처리가 끝나면 바로 지우고, 탈퇴하면 모든 데이터를 지워요.
개인정보 처리방침: https://djaxodnjs1234.github.io/speakloop/#/privacy
문의: 카카오톡 채널 '매실' · maesil.app@gmail.com

■ 만든 사람
엄태원 · 김건우 · 박준석
```

## 데이터 보안 답변 (초안 — 제출 전에 한 번 더 확인)

- 사용자 데이터를 수집하거나 공유하나요? **예** (수집)
- 전송 중 암호화? **예** (모두 HTTPS)
- 사용자가 데이터 삭제를 요청할 수 있나요? **예** — 계정 삭제 URL: `https://djaxodnjs1234.github.io/speakloop/#/delete-account`

| 데이터 유형 | 수집 | 공유 | 필수/선택 | 목적 |
|---|---|---|---|---|
| 개인 정보 → 이름(닉네임) | 예 | 아니요 | 필수 | 계정 관리 |
| 개인 정보 → 이메일 주소 | 예 | 아니요 | 선택(카카오는 동의한 경우만) | 계정 관리 |
| 개인 정보 → 사용자 ID | 예 | 아니요 | 필수 | 계정 관리 |
| 오디오 → 음성 또는 사운드 녹음 | 예 (올린 수업 녹음) | 아니요 | 선택(대화 파일만 올려도 됨) | 앱 기능 |
| 앱 활동 → 기타 사용자 생성 콘텐츠 (대화 파일 · 받아 적은 글 · 진도) | 예 | 아니요 | 필수 | 앱 기능 |

- 저장(Supabase) · 처리(운영자 처리 컴퓨터)는 서비스 제공자라 '공유'가 아니에요.
- 교정 리포트를 쓸 때 받아 적은 글을 Anthropic(Claude)에 보내는 것은 사용자가 **자기 API 키를 넣고 직접 요청**할 때만이라, Play 기준의 '사용자가 시작한 전송'이에요(공유 아님). 처리방침에 국외 이전으로 적혀 있어요.
- 연습할 때 녹음한 내 목소리는 기기 안에만 저장되고 서버로 가지 않아요(수집 아님).
- 위치 · 연락처 · 사진 · 금융 정보 · 기기 ID: 수집하지 않아요.
