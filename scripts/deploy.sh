#!/usr/bin/env bash
# Deploy the latest code on the EC2 server.
# Run on the server from the repo folder:  bash scripts/deploy.sh [branch]
# GitHub Actions calls this over SSH after every push to main.
set -euo pipefail

BRANCH="${1:-main}"
APP=sheuli
IMAGE=sheuli
DATA_DIR=/var/lib/sheuli
PORT=3000

cd "$(dirname "$0")/.."

echo "==> Updating code ($BRANCH)"
git fetch --quiet origin "$BRANCH"
git reset --quiet --hard "origin/$BRANCH"
git log --oneline -1

echo "==> Building image (the old container keeps running meanwhile)"
sudo docker build -q -t "$IMAGE:new" . >/dev/null

echo "==> Swapping container"
if sudo docker image inspect "$IMAGE:latest" >/dev/null 2>&1; then
  sudo docker tag "$IMAGE:latest" "$IMAGE:previous"
fi
sudo docker tag "$IMAGE:new" "$IMAGE:latest"

run_container() {
  sudo docker stop -t 20 "$APP" >/dev/null 2>&1 || true
  sudo docker rm -f "$APP" >/dev/null 2>&1 || true
  sudo mkdir -p "$DATA_DIR"
  sudo docker run -d --name "$APP" --restart unless-stopped --stop-timeout 20 \
    --env-file .env -e STORAGE_DIR=/data -e PORT=$PORT \
    -v "$DATA_DIR":/data \
    -p 127.0.0.1:$PORT:$PORT \
    --shm-size=2g \
    "$1" >/dev/null
}

run_container "$IMAGE:latest"

echo "==> Health check"
for _ in $(seq 1 30); do
  if curl -fs -o /dev/null "http://127.0.0.1:$PORT/"; then
    echo "==> Deploy OK"
    sudo docker image prune -f >/dev/null
    exit 0
  fi
  sleep 2
done

echo "!! Health check failed — rolling back"
sudo docker logs --tail 50 "$APP" || true
if sudo docker image inspect "$IMAGE:previous" >/dev/null 2>&1; then
  sudo docker tag "$IMAGE:previous" "$IMAGE:latest"
  run_container "$IMAGE:latest"
  echo "!! Rolled back to the previous image"
fi
exit 1
