#!/bin/sh
# Makes the bot start by itself when the phone turns on (needs the Termux:Boot app, opened once). Run:  sh install-boot.sh
DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/start-bot" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
cd "$DIR" || exit 1
# Keeps the log small: the old part goes to bot.log.old.
if [ -f bot.log ] && [ "\$(wc -c < bot.log)" -gt 5000000 ]; then mv bot.log bot.log.old; fi
sh start.sh >> bot.log 2>&1
EOF
chmod +x "$HOME/.termux/boot/start-bot"
echo "Gata: botul pornește singur după o repornire a telefonului. Ce scrie botul vezi cu:  tail -f $DIR/bot.log"
