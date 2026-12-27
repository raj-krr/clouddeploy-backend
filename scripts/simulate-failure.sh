#!/usr/bin/env bash
set -euo pipefail

# Controlled failure & recovery drill for an isolated test environment.
# Demonstrates:
#   1. API validation error (400) & structured correlation logging
#   2. MongoDB outage -> /ready fails closed (503) -> DB restart -> recovers (200)
#   3. API container crash (docker kill) -> Docker restart policy auto-recovers

BASE_URL="${BASE_URL:-http://127.0.0.1}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
if [[ -z "${API_CONTAINER:-}" ]]; then
  if [[ -f "${PROJECT_DIR}/.deploy-state/active_color" ]]; then
    ACTIVE_COLOR="$(cat "${PROJECT_DIR}/.deploy-state/active_color")"
    API_CONTAINER="clouddeploy-api-${ACTIVE_COLOR}"
  else
    API_CONTAINER="clouddeploy-api-blue"
  fi
fi
MONGO_CONTAINER="${MONGO_CONTAINER:-clouddeploy-mongo}"

echo "=== [1/4] Baseline health & readiness ==="
curl -i -sS "${BASE_URL}/health" | head -n 12
echo ""
curl -sS "${BASE_URL}/ready"
echo -e "\n"

echo "=== [2/4] API 400 validation error & X-Request-Id trace ==="
curl -i -sS -X POST "${BASE_URL}/api/v1/services" \
  -H "Content-Type: application/json" \
  -d '{"name":"X","slug":"Bad Slug!","version":"bad"}' | head -n 16
echo -e "\n"

echo "=== [3/4] Simulate MongoDB outage & verify /ready returns 503 ==="
docker stop "${MONGO_CONTAINER}" >/dev/null
sleep 2
RAW_DOWN="$(curl -sS -w $'\n%{http_code}' "${BASE_URL}/ready" || true)"
STATUS_DOWN="$(printf '%s\n' "${RAW_DOWN}" | tail -n 1)"
BODY_DOWN="$(printf '%s\n' "${RAW_DOWN}" | sed '$d')"
echo "HTTP status during DB outage: ${STATUS_DOWN}"
echo "${BODY_DOWN}"
docker start "${MONGO_CONTAINER}" >/dev/null
echo "Waiting for MongoDB + API readiness recovery..."
for i in $(seq 1 20); do
  CODE="$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/ready" || true)"
  if [[ "${CODE}" == "200" ]]; then
    echo "Recovered! /ready returned 200 after ${i} attempt(s)."
    break
  fi
  sleep 2
done
echo ""

echo "=== [4/4] Simulate API process crash & verify auto-restart ==="
# Note: Kill the Node process inside the container rather than `docker kill`,
# because `restart: unless-stopped` treats `docker kill` as an intentional manual stop.
OLD_RESTARTS="$(docker inspect -f '{{.RestartCount}}' "${API_CONTAINER}")"
docker exec "${API_CONTAINER}" sh -c 'kill -9 $(pidof node)' >/dev/null
sleep 5
for i in $(seq 1 15); do
  CODE="$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}/health" || true)"
  if [[ "${CODE}" == "200" ]]; then
    NEW_RESTARTS="$(docker inspect -f '{{.RestartCount}}' "${API_CONTAINER}")"
    echo "API auto-recovered! /health=200 (RestartCount: ${OLD_RESTARTS} -> ${NEW_RESTARTS})"
    break
  fi
  sleep 2
done

echo ""
echo "Inspect recent structured JSON logs with:"
echo "  docker logs --tail 30 ${API_CONTAINER}"
