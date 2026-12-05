#!/usr/bin/env bash
# Shot of a view on a remote Linux box with headless Chromium. FOCUS_SHOT_HOST = its ssh host:
#   FOCUS_SHOT_HOST=<ssh host> tools/view-harness/remote-shot.sh <view> <sample> <skin> <out.png> [WxH] [extra query, e.g. "update=1&lang=en&rest=1"]
# Run from the repo root (a worktree is fine). Copies views/, the harness, skins, static, i18n and the sources
# the samples read (app/src, server without builds) to
# ~/focus-check/<tag> on the server, serves them on 127.0.0.1 for one shot, prints the page console, brings the PNG back.
set -euo pipefail
: "${FOCUS_SHOT_HOST:?set FOCUS_SHOT_HOST to an ssh host with chromium}"
view=$1; sample=$2; skin=$3; out=$4; size=${5:-1200x800}; extra=${6:-}
tag=$(basename "$(pwd)")-$view
w=${size%x*}; h=${size#*x}
port=$(( 20000 + RANDOM % 20000 ))
# "rest=1" in the extra query: prefers-reduced-motion, so the shot shows the end state, not an animation mid-flight.
motion=; case "&$extra&" in *'&rest=1&'*) motion=--force-prefers-reduced-motion ;; esac
tar -cf - --exclude=server/bin --exclude=server/obj --exclude=server/publish \
    views tools/view-harness app/skins app/static app/i18n app/src server \
  | ssh -o BatchMode=yes $FOCUS_SHOT_HOST "rm -rf ~/focus-check/$tag && mkdir -p ~/focus-check/$tag && tar -xf - -C ~/focus-check/$tag"
ssh -o BatchMode=yes $FOCUS_SHOT_HOST "cd ~/focus-check/$tag && \
  { timeout 60 nice -n 19 python3 -m http.server $port --bind 127.0.0.1 >/dev/null 2>&1 & echo \$! > srv.pid; } && sleep 0.5 && \
  timeout 50 nice -n 19 chromium --headless=new --no-sandbox --disable-gpu --hide-scrollbars $motion \
    --window-size=$w,$h --virtual-time-budget=4000 --enable-logging=stderr --v=0 \
    --screenshot=shot.png 'http://127.0.0.1:$port/tools/view-harness/index.html?view=$view&sample=$sample&skin=$skin&$extra' \
    2>&1 | grep -i 'CONSOLE\|error' | grep -v -i 'dbus\|gpu\|vaapi\|sandbox\|fontconfig' | head -40; \
  kill \$(cat srv.pid) 2>/dev/null || true"
scp -q -o BatchMode=yes "$FOCUS_SHOT_HOST:~/focus-check/$tag/shot.png" "$out"
echo "saved $out"
