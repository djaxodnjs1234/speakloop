#!/bin/zsh
# SpeakLoop 스튜디오 (내 PC 모드)
# 더블클릭하면 이 창에서 스튜디오가 켜지고 브라우저에 http://localhost:8765 가 열려요.
# 그 창에서만 '수업 추가(끌어다 놓기)'와 '발음 정밀 분석'이 돼요. 끝내려면 이 창을 닫으세요.
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
export UV_NO_DEV=1   # 시험용 개발 도구(playwright 등)는 받지 않음
cd "$(dirname "$0")" || exit 1
# 이미 켜져 있으면 브라우저만 다시 연다
if curl -fs --max-time 2 http://127.0.0.1:8765/api/ping 2>/dev/null | grep -q speakloop-studio; then
  echo "SpeakLoop 스튜디오가 이미 켜져 있어요. 브라우저 창을 열게요."
  open "http://localhost:8765/"
  exit 0
fi
echo "SpeakLoop 스튜디오를 켜는 중… (처음에는 발음 모델을 불러오느라 20초쯤 걸려요)"
exec uv run pipeline/studio.py
