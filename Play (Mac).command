#!/bin/bash
# One-click launcher for Mac: double-click this file.
# Works from inside the game folder, or from anywhere else (it then downloads
# the game into a folder called RTSgame2 next to this file the first time).
cd "$(dirname "$0")"
SELF="$(pwd)/$(basename "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Opening the download page..."
  echo "Install the \"LTS\" version, then double-click this file again."
  open https://nodejs.org
  read -n 1 -s -r -p "Press any key to close."
  exit 1
fi
if ! command -v git >/dev/null 2>&1; then
  echo "Git is not installed. A window will ask to install Apple's developer tools: click Install,"
  echo "then double-click this file again."
  xcode-select --install
  read -n 1 -s -r -p "Press any key to close."
  exit 1
fi

if [ ! -f package.json ]; then
  if [ ! -f RTSgame2/package.json ]; then
    echo "Downloading the game for the first time..."
    if ! git clone https://github.com/Volatella/RTSgame2.git; then
      echo "The download failed. Check your internet connection and GitHub login, then try again."
      read -n 1 -s -r -p "Press any key to close."
      exit 1
    fi
  fi
  cd RTSgame2
fi

# First run: put an "RTS 2D" button on the desktop that starts this launcher.
DESK="$HOME/Desktop/RTS 2D.command"
if [ ! -e "$DESK" ] && [ "$SELF" != "$DESK" ]; then
  printf '#!/bin/bash\nexec "%s"\n' "$SELF" > "$DESK" && chmod +x "$DESK" && echo "Made an \"RTS 2D\" button on your desktop: double-click it to play."
fi

echo
echo "Starting the game. Your browser will open. Close this window to stop the game."
echo
npm run play
