#!/usr/bin/env bash
set -euo pipefail

# Restores a MongoDB .archive.gz backup created by backup-mongo.sh and verifies document counts.
# Usage: ./scripts/restore-mongo.sh backups/clouddeploy-clouddeploy-20261227T020000Z.archive.gz

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path-to-backup.archive.gz>" >&2
  exit 1
fi

BACKUP_PATH="$1"
ARCHIVE_NAME="$(basename "${BACKUP_PATH}")"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ -f "${PROJECT_DIR}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${PROJECT_DIR}/.env"
  set +a
fi

if [[ ! -f "${BACKUP_PATH}" ]]; then
  echo "ERROR: Backup file not found: ${BACKUP_PATH}" >&2
  exit 1
fi

MONGO_CONTAINER="${MONGO_CONTAINER:-clouddeploy-mongo}"
MONGO_DB_NAME="${MONGO_DB_NAME:-clouddeploy}"
MONGO_ROOT_USER="${MONGO_ROOT_USER:?MONGO_ROOT_USER must be set}"
MONGO_ROOT_PASSWORD="${MONGO_ROOT_PASSWORD:?MONGO_ROOT_PASSWORD must be set}"

mkdir -p "${PROJECT_DIR}/backups"
if [[ ! -f "${PROJECT_DIR}/backups/${ARCHIVE_NAME}" ]]; then
  cp "${BACKUP_PATH}" "${PROJECT_DIR}/backups/${ARCHIVE_NAME}"
fi

echo "[$(date -u +%FT%TZ)] Restoring '${ARCHIVE_NAME}' into database '${MONGO_DB_NAME}'..."

docker exec "${MONGO_CONTAINER}" mongorestore \
  --username "${MONGO_ROOT_USER}" \
  --password "${MONGO_ROOT_PASSWORD}" \
  --authenticationDatabase admin \
  --archive="/backups/${ARCHIVE_NAME}" \
  --gzip \
  --drop \
  --nsInclude="${MONGO_DB_NAME}.*"

echo "[$(date -u +%FT%TZ)] Verifying restored collection count..."
docker exec "${MONGO_CONTAINER}" mongosh --quiet \
  --username "${MONGO_ROOT_USER}" \
  --password "${MONGO_ROOT_PASSWORD}" \
  --authenticationDatabase admin \
  "${MONGO_DB_NAME}" \
  --eval "db.getCollectionNames().forEach(c => print(c + ': ' + db.getCollection(c).countDocuments()))"

echo "[$(date -u +%FT%TZ)] Restore complete and verified."
