#!/usr/bin/env bash
# Asks for the MySQL details, saves them in .env and tries them:
#   bash scripts/setup-mysql.sh
# It tests the connection, creates the tables (and adds any new columns) and
# copies the accounts across. On the server it redeploys first. A copy from
# your own computer is replaced by the server's the next time the server copies.
set -euo pipefail
cd "$(dirname "$0")/.."

current() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }

save() {
  local tmp
  tmp=$(mktemp)
  touch .env
  grep -v -E "^$1=" .env >"$tmp" || true
  printf '%s=%s\n' "$1" "$2" >>"$tmp"
  cat "$tmp" >.env
  rm -f "$tmp"
}

ask() {
  local value old
  old=$(current "$1")
  read -r -p "$2${old:+ [$old]}: " value
  value=${value:-$old}
  if [ -z "$value" ]; then echo "$2 is needed."; exit 1; fi
  save "$1" "$value"
}

ask MYSQL_HOST "MySQL host (IP address)"
ask MYSQL_USER "MySQL user"
ask MYSQL_DATABASE "Database name (capital letters matter)"
old=$(current MYSQL_PASSWORD)
read -r -s -p "MySQL password${old:+ (Enter keeps the saved one)}: " password
echo
password=${password:-$old}
if [ -z "$password" ]; then echo "The password is needed."; exit 1; fi
save MYSQL_PASSWORD "$password"

if command -v docker >/dev/null 2>&1 && sudo docker ps -a --format '{{.Names}}' | grep -qx sheuli; then
  echo "==> Server found: redeploying with the new settings"
  bash scripts/deploy.sh
  echo "==> Copying to MySQL"
  sudo docker exec sheuli node backend/scripts/seed-mysql.js
else
  echo "==> Testing the connection from this computer"
  node backend/scripts/seed-mysql.js --check
  echo "==> Creating the tables and copying this computer's data"
  node backend/scripts/seed-mysql.js
fi
