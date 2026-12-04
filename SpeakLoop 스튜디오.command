#!/bin/zsh
# SpeakLoop 스튜디오 (내 PC 모드)
# 더블클릭하면 이 창에서 스튜디오가 켜지고 브라우저에 http://localhost:8765 가 열려요.
# 그 창에서만 '수업 추가(끌어다 놓기)'와 '발음 정밀 분석'이 돼요. 끝내려면 이 창을 닫으세요.
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
cd "$(dirname "$0")" || exit 1
echo "SpeakLoop 스튜디오를 켜는 중… (처음에는 발음 모델을 불러오느라 20초쯤 걸려요)"
exec uv run pipeline/studio.py
