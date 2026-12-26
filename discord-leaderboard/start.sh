#!/bin/sh
# Keeps the bot running: restarts it 30 seconds after it stops. Start with:  sh start.sh
cd "$(dirname "$0")" || exit 1
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock
while true; do
  node --disable-warning=ExperimentalWarning index.js
  code=$?
  [ "$code" -eq 3 ] && exit 0 # another copy is already running
  echo "Botul s-a oprit (cod $code). Repornesc în 30 de secunde... (Ctrl+C ca să-l oprești de tot)"
  sleep 30
done
