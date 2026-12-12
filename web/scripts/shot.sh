#!/bin/sh
# Screenshot a rendered figure sheet with headless Chrome. Usage: scripts/shot.sh <file.html> <out.png> [height] [width]
# In Claude Code this has to run outside the sandbox.
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars \
  --window-size="${4:-1096}","${3:-1300}" --screenshot="$2" "file://$1" 2>/dev/null
