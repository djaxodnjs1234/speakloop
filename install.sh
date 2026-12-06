#!/bin/bash
# SpeakLoop 스튜디오 설치 · 업데이트 (Apple 칩 Mac 전용)
#
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/djaxodnjs1234/speakloop/main/install.sh)"
#
# 하는 일: (없을 때만) Homebrew · ffmpeg · eSpeak NG · uv 설치 → ~/SpeakLoop 에 프로그램 받기(있으면 업데이트)
#          → 파이썬 패키지 → 무료 모델 3개 → 메뉴 막대 앱(mac/build.sh) → 열기
# 다시 실행하면 업데이트예요. 내 수업(~/SpeakLoop/mydata)은 그대로 남아요.
# 시험용 환경변수: SPEAKLOOP_DIR(설치 위치) SPEAKLOOP_REPO(받아 올 저장소) SPEAKLOOP_NO_OPEN=1 SPEAKLOOP_NO_DESKTOP=1
set -euo pipefail

DIR="${SPEAKLOOP_DIR:-$HOME/SpeakLoop}"
REPO="${SPEAKLOOP_REPO:-https://github.com/djaxodnjs1234/speakloop.git}"
export UV_NO_DEV=1

say()  { printf '\n\033[1;34m▶ %s\033[0m\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
die()  { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
trap 'printf "\n\033[1;31m✗ 설치가 중간에 멈췄어요.\033[0m 인터넷을 확인하고 같은 명령을 다시 실행해 주세요(된 단계는 건너뛰어요).\n" >&2' ERR

echo ""
echo "  SpeakLoop 스튜디오 설치를 시작해요."
echo "  · 시간: 15~30분 (인터넷 속도에 따라)  · 공간: 약 6GB  · 설치 위치: $DIR"
echo ""

# 1. Mac + Apple 칩 ---------------------------------------------------------------
[ "$(uname -s)" = "Darwin" ] || die "Mac에서만 설치할 수 있어요."
[ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ] || die "Apple 칩(M1 이상) Mac에서만 돌아가요. 인텔 Mac은 지원하지 않아요."
avail=$(df -g "$HOME" | awk 'NR==2 {print $4}')
if [ "${avail:-0}" -lt 7 ]; then warn "빈 공간이 ${avail}GB 예요. 모델을 받다가 모자랄 수 있어요(약 6GB 필요)."; fi

# 2. Homebrew + ffmpeg + eSpeak NG ---------------------------------------------------
say "기본 프로그램 (Homebrew · ffmpeg · eSpeak NG)"
if ! command -v brew >/dev/null 2>&1; then
  if [ -x /opt/homebrew/bin/brew ]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
  else
    echo "  Homebrew(맥용 프로그램 설치 도구)를 설치해요."
    echo "  Mac 로그인 비밀번호를 물으면 입력하고 Enter — 입력해도 글자가 보이지 않는 게 정상이에요."
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    eval "$(/opt/homebrew/bin/brew shellenv)"
    if ! grep -qs 'brew shellenv' "$HOME/.zprofile"; then
      echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> "$HOME/.zprofile"
    fi
  fi
fi
ok "Homebrew"
for f in ffmpeg espeak-ng; do
  if brew list --formula "$f" >/dev/null 2>&1; then ok "$f (이미 있음)"; else brew install "$f"; ok "$f"; fi
done

# 3. uv (파이썬 도구) ------------------------------------------------------------------
export PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null 2>&1; then
  say "uv (파이썬 도구) 설치"
  curl -LsSf https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$PATH"
fi
ok "uv $(uv --version | awk '{print $2}')"

# 4. SpeakLoop 받기 / 업데이트 -----------------------------------------------------------
if [ -d "$DIR/.git" ]; then
  say "SpeakLoop 업데이트"
  git -C "$DIR" pull --ff-only -q || die "업데이트하지 못했어요. $DIR 안의 프로그램 파일을 직접 고쳤다면 되돌린 뒤 다시 실행해 주세요."
elif [ -e "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
  die "$DIR 폴더가 이미 있는데 SpeakLoop가 아니에요. 폴더 이름을 바꾼 뒤 다시 실행해 주세요."
else
  say "SpeakLoop 받기"
  git clone -q --depth 1 "$REPO" "$DIR"
fi
cd "$DIR"
mkdir -p mydata
ok "$DIR (내 수업은 mydata 폴더에 저장돼요)"

# 5. 파이썬 패키지 ------------------------------------------------------------------------
say "파이썬 패키지 (처음에는 몇 분 걸려요)"
uv sync --no-dev -q
ok "패키지"

# 6. 무료 모델 ----------------------------------------------------------------------------
say "무료 모델 받기 (받아 적기 · 발음 판정 · 화자 구분, 약 3GB)"
uv run pipeline/setup_models.py

# 7. 메뉴 막대 앱 (터미널 창 대신 화면 오른쪽 위에서 켜 두기) ----------------------------------
chmod +x "$DIR/SpeakLoop 스튜디오.command" "$DIR/mac/build.sh"
say "메뉴 막대 앱 만들기"
old="$HOME/Desktop/SpeakLoop 스튜디오.command"   # 예전 버전이 만든 바로가기
[ -f "$old" ] && grep -q "SpeakLoop 스튜디오.command" "$old" 2>/dev/null && rm -f "$old"
if [ -n "${SPEAKLOOP_NO_DESKTOP:-}" ]; then app_ok=""; elif "$DIR/mac/build.sh" --no-open; then app_ok=1; else app_ok=""; fi
if [ -n "$app_ok" ]; then
  ok "메뉴 막대 앱: ~/Applications/SpeakLoop (바탕화면에도 있어요)"
else
  warn "메뉴 막대 앱을 만들지 못했어요. 대신 $DIR 폴더의 'SpeakLoop 스튜디오'를 더블클릭하세요."
fi

trap - ERR
echo ""
printf '\033[1;32m✓ 설치 끝!\033[0m\n'
echo "  1) 화면 오른쪽 위 메뉴 막대에 SpeakLoop 아이콘이 생겨요. 로그인할 때 자동으로 켜져요."
echo "     [SpeakLoop 열기]를 누르면 브라우저에 스튜디오가 열려요. (꺼져 있으면 바탕화면의 SpeakLoop 더블클릭)"
echo "  2) 처음에는 '시작하기'에서 리포트를 쓸 AI(Claude 또는 ChatGPT)를 고르고 로그인해요."
echo "  3) 수업 녹음 파일을 끌어다 놓으면 끝! 업데이트는 같은 명령을 다시 실행하면 돼요."
echo ""
if [ -z "${SPEAKLOOP_NO_OPEN:-}" ]; then
  if [ -n "$app_ok" ]; then open "$HOME/Applications/SpeakLoop.app"; else open "$DIR/SpeakLoop 스튜디오.command"; fi
fi
