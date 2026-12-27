#!/usr/bin/env bash
set -euo pipefail

# Zero-downtime Blue-Green deployment script with automated health gate & rollback.
#
# Usage:
#   ./scripts/deploy-blue-green.sh <image_repo> <target_tag>
#
# Optional env vars:
#   SKIP_PULL=true     Skip `docker compose pull` (useful for local prebuilt images)
#   DRAIN_SECONDS=5    Seconds to wait before stopping the previous color container
#   KEEP_PREVIOUS=true Keep previous color container running alongside the new active color
#   HEALTH_RETRIES=18  Max attempts to poll the candidate color (5s interval)

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <image_repo> <target_tag>" >&2
  exit 1
fi

TARGET_IMAGE="$1"
TARGET_TAG="$2"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${PROJECT_DIR}"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

HTTP_PORT="${HTTP_PORT:-80}"
SKIP_PULL="${SKIP_PULL:-false}"
DRAIN_SECONDS="${DRAIN_SECONDS:-5}"
KEEP_PREVIOUS="${KEEP_PREVIOUS:-false}"
HEALTH_RETRIES="${HEALTH_RETRIES:-18}"

STATE_DIR="${PROJECT_DIR}/.deploy-state"
UPSTREAM_DIR="${PROJECT_DIR}/nginx/upstream"
UPSTREAM_FILE="${UPSTREAM_DIR}/active.conf"

mkdir -p "${STATE_DIR}" "${UPSTREAM_DIR}"

read_state() {
  local key="$1"
  local default="${2:-}"
  if [[ -f "${STATE_DIR}/${key}" ]]; then
    cat "${STATE_DIR}/${key}"
  else
    echo "${default}"
  fi
}

write_upstream() {
  local color="$1"
  local tmp_file="${UPSTREAM_DIR}/.active.conf.tmp"
  cat > "${tmp_file}" <<EOF
set \$active_color "${color}";
set \$api_backend "http://api-${color}:5000";
EOF
  mv -f "${tmp_file}" "${UPSTREAM_FILE}"
  docker exec clouddeploy-nginx nginx -t >/dev/null
  docker exec clouddeploy-nginx nginx -s reload
}

check_candidate_health() {
  local color="$1"
  local container="clouddeploy-api-${color}"
  local url_base="http://api-${color}:5000"

  for i in $(seq 1 "${HEALTH_RETRIES}"); do
    if docker exec clouddeploy-nginx sh -c \
      "wget -qO- '${url_base}/health' >/dev/null 2>&1 && \
       wget -qO- '${url_base}/ready' >/dev/null 2>&1 && \
       wget -qO- '${url_base}/api/v1/services?limit=1' >/dev/null 2>&1"; then
      echo "Candidate '${color}' (${container}) passed /health, /ready, and /api/v1/services checks on attempt ${i}."
      return 0
    fi
    echo "Waiting for candidate '${color}' readiness (attempt ${i}/${HEALTH_RETRIES})..."
    sleep 5
  done
  return 1
}

check_public_switch() {
  local expected_color="$1"
  for i in $(seq 1 6); do
    local headers
    headers="$(curl -sS -D - -o /dev/null "http://127.0.0.1:${HTTP_PORT}/ready" 2>/dev/null || true)"
    local code
    code="$(printf '%s\n' "${headers}" | head -n 1 | awk '{print $2}' || true)"
    local active_header
    active_header="$(printf '%s\n' "${headers}" | grep -i '^x-deployed-color:' | awk '{print $2}' | tr -d '\r' || true)"

    if [[ "${code}" == "200" && "${active_header}" == "${expected_color}" ]]; then
      echo "Public Nginx switch verified: HTTP 200, X-Deployed-Color=${active_header}"
      return 0
    fi
    sleep 2
  done
  return 1
}

ACTIVE_COLOR="$(read_state active_color "")"
ACTIVE_TAG="$(read_state active_tag "")"

if [[ "${ACTIVE_COLOR}" == "blue" ]]; then
  NEXT_COLOR="green"
elif [[ "${ACTIVE_COLOR}" == "green" ]]; then
  NEXT_COLOR="blue"
else
  # First-time Blue-Green bootstrap
  NEXT_COLOR="blue"
fi

echo "================================================================"
echo "Blue-Green Deploy Starting"
echo "  Current live : ${ACTIVE_COLOR:-<none>} (${ACTIVE_TAG:-<none>})"
echo "  Next target  : ${NEXT_COLOR} (${TARGET_IMAGE}:${TARGET_TAG})"
echo "================================================================"

# Ensure core infrastructure (MongoDB + Nginx) is running without disturbing active API
if [[ ! -f "${UPSTREAM_FILE}" ]]; then
  cat > "${UPSTREAM_FILE}" <<EOF
set \$active_color "${NEXT_COLOR}";
set \$api_backend "http://api-${NEXT_COLOR}:5000";
EOF
fi
docker compose up -d mongo nginx

# Keep current color's tag intact while assigning target tag to the idle color
export API_IMAGE="${TARGET_IMAGE}"
if [[ "${NEXT_COLOR}" == "blue" ]]; then
  export BLUE_TAG="${TARGET_TAG}"
  export GREEN_TAG="${ACTIVE_TAG:-${TARGET_TAG}}"
else
  export GREEN_TAG="${TARGET_TAG}"
  export BLUE_TAG="${ACTIVE_TAG:-${TARGET_TAG}}"
fi

if [[ "${SKIP_PULL}" != "true" ]]; then
  echo "Pulling image ${TARGET_IMAGE}:${TARGET_TAG}..."
  docker compose --profile "${NEXT_COLOR}" pull "api-${NEXT_COLOR}"
fi

echo "Starting idle candidate container: clouddeploy-api-${NEXT_COLOR}..."
docker compose --profile "${NEXT_COLOR}" up -d --no-deps --force-recreate "api-${NEXT_COLOR}"

# Gate 1: Verify candidate directly over internal edge-net BEFORE shifting any user traffic
if ! check_candidate_health "${NEXT_COLOR}"; then
  echo "ERROR: Candidate '${NEXT_COLOR}' (${TARGET_TAG}) failed health/smoke checks!" >&2
  echo "Recent candidate logs:" >&2
  docker logs --tail 40 "clouddeploy-api-${NEXT_COLOR}" >&2 || true

  echo "Aborting switch: stopping unhealthy '${NEXT_COLOR}' container." >&2
  docker compose --profile "${NEXT_COLOR}" stop "api-${NEXT_COLOR}" >/dev/null 2>&1 || true
  docker compose --profile "${NEXT_COLOR}" rm -f "api-${NEXT_COLOR}" >/dev/null 2>&1 || true

  echo "Zero-downtime rollback complete: live traffic remained on '${ACTIVE_COLOR:-<none>}' (${ACTIVE_TAG:-<none>})." >&2
  exit 1
fi

# Switch Nginx traffic atomically from ACTIVE_COLOR -> NEXT_COLOR
echo "Switching Nginx upstream to '${NEXT_COLOR}'..."
write_upstream "${NEXT_COLOR}"

# Gate 2: Verify live traffic through Nginx; revert immediately on any failure
if ! check_public_switch "${NEXT_COLOR}"; then
  echo "ERROR: Post-switch check through Nginx failed for '${NEXT_COLOR}'!" >&2
  if [[ -n "${ACTIVE_COLOR}" ]]; then
    echo "Immediately rolling Nginx upstream back to '${ACTIVE_COLOR}' (${ACTIVE_TAG})..." >&2
    write_upstream "${ACTIVE_COLOR}"
    docker compose --profile "${NEXT_COLOR}" stop "api-${NEXT_COLOR}" >/dev/null 2>&1 || true
    docker compose --profile "${NEXT_COLOR}" rm -f "api-${NEXT_COLOR}" >/dev/null 2>&1 || true
    echo "Rollback complete: traffic restored to '${ACTIVE_COLOR}' (${ACTIVE_TAG})." >&2
  fi
  exit 1
fi

# Persist deployment state
if [[ -n "${ACTIVE_COLOR}" ]]; then
  echo "${ACTIVE_COLOR}" > "${STATE_DIR}/previous_color"
  echo "${ACTIVE_TAG}" > "${STATE_DIR}/previous_tag"
fi
echo "${NEXT_COLOR}" > "${STATE_DIR}/active_color"
echo "${TARGET_TAG}" > "${STATE_DIR}/active_tag"

# Gracefully drain & retire previous color (conserves RAM on Free Tier micro instances)
if [[ -n "${ACTIVE_COLOR}" && "${ACTIVE_COLOR}" != "${NEXT_COLOR}" && "${KEEP_PREVIOUS}" != "true" ]]; then
  echo "Draining in-flight requests on '${ACTIVE_COLOR}' for ${DRAIN_SECONDS}s..."
  sleep "${DRAIN_SECONDS}"
  echo "Stopping previous color container 'clouddeploy-api-${ACTIVE_COLOR}' (image kept cached for rollback)..."
  docker compose --profile "${ACTIVE_COLOR}" stop "api-${ACTIVE_COLOR}" >/dev/null 2>&1 || true
  docker compose --profile "${ACTIVE_COLOR}" rm -f "api-${ACTIVE_COLOR}" >/dev/null 2>&1 || true
fi

docker image prune -f >/dev/null 2>&1 || true

echo "================================================================"
echo "Blue-Green Deploy SUCCEEDED!"
echo "  Active color   : ${NEXT_COLOR} (${TARGET_TAG})"
echo "  Previous color : ${ACTIVE_COLOR:-<none>} (${ACTIVE_TAG:-<none>})"
echo "================================================================"
