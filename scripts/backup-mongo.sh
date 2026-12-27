#!/usr/bin/env bash
set -euo pipefail

# Timestamped compressed MongoDB backup with local retention and optional encrypted S3 upload.
# Usage: ./scripts/backup-mongo.sh
# Optional cron (daily 02:00 UTC): 0 2 * * * /opt/clouddeploy/scripts/backup-mongo.sh >> /var/log/clouddeploy-backup.log 2>&1

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ -f "${PROJECT_DIR}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${PROJECT_DIR}/.env"
  set +a
fi

MONGO_CONTAINER="${MONGO_CONTAINER:-clouddeploy-mongo}"
MONGO_DB_NAME="${MONGO_DB_NAME:-clouddeploy}"
MONGO_ROOT_USER="${MONGO_ROOT_USER:?MONGO_ROOT_USER must be set}"
MONGO_ROOT_PASSWORD="${MONGO_ROOT_PASSWORD:?MONGO_ROOT_PASSWORD must be set}"
BACKUP_DIR="${PROJECT_DIR}/backups"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE_NAME="clouddeploy-${MONGO_DB_NAME}-${TIMESTAMP}.archive.gz"

mkdir -p "${BACKUP_DIR}"

echo "[$(date -u +%FT%TZ)] Starting MongoDB backup: ${ARCHIVE_NAME}"

docker exec "${MONGO_CONTAINER}" mongodump \
  --username "${MONGO_ROOT_USER}" \
  --password "${MONGO_ROOT_PASSWORD}" \
  --authenticationDatabase admin \
  --db "${MONGO_DB_NAME}" \
  --archive="/backups/${ARCHIVE_NAME}" \
  --gzip

if [[ ! -s "${BACKUP_DIR}/${ARCHIVE_NAME}" ]]; then
  echo "ERROR: Backup archive is missing or empty!" >&2
  exit 1
fi

SIZE="$(du -h "${BACKUP_DIR}/${ARCHIVE_NAME}" | cut -f1)"
echo "[$(date -u +%FT%TZ)] Backup complete: ${BACKUP_DIR}/${ARCHIVE_NAME} (${SIZE})"

# Optional off-host encrypted upload to Amazon S3 (uses EC2 IAM Instance Profile by default)
if [[ -n "${S3_BACKUP_BUCKET:-}" ]] && command -v aws >/dev/null 2>&1; then
  REGION_ARGS=()
  if [[ -n "${AWS_REGION:-}" ]]; then
    REGION_ARGS=(--region "${AWS_REGION}")
  fi
  echo "[$(date -u +%FT%TZ)] Uploading backup to s3://${S3_BACKUP_BUCKET}/mongodb/${ARCHIVE_NAME}"
  aws s3 cp "${BACKUP_DIR}/${ARCHIVE_NAME}" \
    "s3://${S3_BACKUP_BUCKET}/mongodb/${ARCHIVE_NAME}" \
    --sse AES256 \
    "${REGION_ARGS[@]}"
  echo "[$(date -u +%FT%TZ)] S3 upload complete."
else
  echo "[$(date -u +%FT%TZ)] Skipping S3 upload (S3_BACKUP_BUCKET unset or aws CLI unavailable)."
fi

# Prune local backups older than retention window
find "${BACKUP_DIR}" -type f -name "clouddeploy-*.archive.gz" -mtime +"${RETENTION_DAYS}" -delete
echo "[$(date -u +%FT%TZ)] Pruned local backups older than ${RETENTION_DAYS} days."
