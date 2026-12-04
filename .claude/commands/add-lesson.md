---
description: 새 수업 녹음 추가 — 처리(전사·화자·발음) → 교정 리포트 → 배포
argument-hint: <mp3 경로> [...]   예: ~/Downloads/2026-12-04*.mp3
---

새 수업 녹음 $ARGUMENTS 를 SpeakLoop 에 추가한다.

1. **처리**: `uv run pipeline/process.py $ARGUMENTS`
   - 파일명에 날짜(YYYY-MM-DD)가 있어야 한다. 없으면 사용자에게 수업 날짜를 묻고 `recordings/<날짜>.mp3` 로 복사한 뒤 `--ids <날짜>` 로 처리한다.
   - 로그의 `나 = 화자 N (...)` 을 확인한다. `guess` 이거나 `margin` 이 0.1 미만이면, 함께 찍힌 `[me]`/`[t]` 샘플 문장을 보고 학습자(한국인)가 맞는지 판단한다. 반대면 `uv run pipeline/process.py --set-me <날짜> <다른 화자 번호>` 로 고친다.
   - `⚠️ 내 마이크 소리가 거의 녹음되지 않음`(me_quiet) 또는 `⚠️ 내 목소리가 작게 녹음됨`(me_soft)이 나오면 보고할 때 꼭 알리고, 다음 수업 전에 녹음 설정(마이크+상대 소리 모두 녹음, 마이크 음량)을 확인하라고 권한다.
   - 화자 재판정 로그(`단어 N개의 화자를 바로잡음`)가 크면 `uv run pipeline/dump.py <날짜>`로 선생님 말이 '나'로 붙지 않았는지 훑어본다.
2. **리포트**: 새 수업마다 `/analyze-lesson` 과 같은 절차로 `analysis.json` 을 쓰고 `uv run pipeline/validate.py <날짜>` 로 검사한다 (`.claude/commands/analyze-lesson.md` 를 읽고 그대로 따른다. 규칙은 `pipeline/report_prompt.md`).
3. **앱 갱신**: `docs/sw.js` 맨 위 `VERSION` 끝의 날짜를 오늘 날짜(YYYYMMDD)로 바꾼다 (같은 날 두 번째면 `-2` 를 붙임). 그래야 폰에 저장된 옛 화면이 새로 바뀐다.
4. **배포**: `git add docs pipeline .claude && git commit -m "수업 추가: <날짜들>"` 후 `git push`. GitHub Pages 가 1~2분 뒤 반영한다.
5. 한국어로 짧게 보고: 수업별 내 발화 비율·WPM, 고칠 점 개수, 발음 1순위 패턴, 지난 수업 대비 달라진 점.
