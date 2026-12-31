#!/bin/sh
# Keeps the bot running: restarts it 30 seconds after it crashes. Start with:  sh start.sh  (stop: Ctrl+C)
cd "$(dirname "$0")" || exit 1
trap 'exit 0' INT TERM
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock
while true; do
  node --disable-warning=ExperimentalWarning index.js
  code=$?
  [ "$code" -eq 0 ] && exit 0 # stopped on purpose (Ctrl+C)
  [ "$code" -eq 3 ] && exit 0 # another copy is already running
  echo "Botul s-a oprit (cod $code). Repornesc în 30 de secunde..."
  sleep 30
done
