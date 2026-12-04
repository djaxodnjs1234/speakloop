---
description: 수업 하나의 교정 리포트(analysis.json) 작성 — 선생님이 고쳐 준 것, 어색한 표현, 발음 문제, 유용한 표현
argument-hint: <수업 id 예: 2026-11-02> [...]
---

SpeakLoop 수업 $ARGUMENTS 의 교정 리포트를 만든다. 수업 id 가 여러 개면 하나씩 차례로 한다.

리포트 규칙은 `pipeline/report_prompt.md` 한 곳에 있다(스튜디오의 report.py 와 같은 규칙). 직접 고치지 말고 그 파일을 고친다.

## 1. 읽기
```
uv run pipeline/report.py --prompt <id>
```
- 학습자 정보가 채워진 규칙 + 수업 스크립트 전체가 나온다. 맨 위 줄이 써야 할 `analysis.json` 경로다.
- 규칙의 '출력' 절(JSON 만 출력)은 무시하고, 대신 그 JSON 을 위 경로에 파일로 쓴다.

## 2. 쓰기 · 검사
```
uv run pipeline/validate.py <id>
```
오류가 나오면 고치고 다시 실행한다. 통과하면 lessons.json·deck.json 이 다시 만들어진다.
마지막에 한국어로 한두 줄 요약: 고칠 점 몇 개, 가장 눈에 띈 실수, 발음 1순위 패턴.

(사람 손 없이 쓰려면 `uv run pipeline/report.py <id> --engine claude` — 스튜디오가 쓰는 방식.)
