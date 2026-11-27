#!/usr/bin/env bash
# Deploy (or roll back) a given image tag to a host over SSH.
#   scripts/deploy.sh <staging|production> <image-sha>
# Requires env: SSH_KEY (private key), HOST (user@host). The host holds its own
# /opt/worksphere/.env (secrets never leave the server or GitHub secrets).
set -euo pipefail
ENVIRONMENT="$1"; TAG="$2"
: "${SSH_KEY:?}"; : "${HOST:?}"
KEY=$(mktemp); trap 'rm -f "$KEY"' EXIT; printf '%s\n' "$SSH_KEY" > "$KEY"; chmod 600 "$KEY"
ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$HOST" bash -s -- "$ENVIRONMENT" "$TAG" <<'REMOTE'
set -euo pipefail
cd /opt/worksphere
echo "IMAGE_TAG=$2" > .image-tag
docker compose -f docker-compose.yml -f docker-compose.prod.yml -f docker-compose.images.yml pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml -f docker-compose.images.yml up -d --remove-orphans
for i in $(seq 1 30); do curl -fsS http://localhost/ready && exit 0; sleep 4; done
echo "readiness check failed after deploy of $2" >&2; exit 1
REMOTE
