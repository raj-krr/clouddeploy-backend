#!/usr/bin/env bash
set -euo pipefail

# Runs once when MongoDB initializes an empty data volume.
# Creates a least-privilege application user restricted to MONGO_DB_NAME.

echo "Initializing least-privilege MongoDB user '${MONGO_APP_USER}' on database '${MONGO_DB_NAME}'..."

mongosh --quiet \
  --username "${MONGO_INITDB_ROOT_USERNAME}" \
  --password "${MONGO_INITDB_ROOT_PASSWORD}" \
  --authenticationDatabase admin \
  "${MONGO_DB_NAME}" <<EOF
const existing = db.getUser("${MONGO_APP_USER}");
if (!existing) {
  db.createUser({
    user: "${MONGO_APP_USER}",
    pwd: "${MONGO_APP_PASSWORD}",
    roles: [{ role: "readWrite", db: "${MONGO_DB_NAME}" }]
  });
  print("Created least-privilege user: ${MONGO_APP_USER}");
} else {
  print("User already exists: ${MONGO_APP_USER}");
}
EOF
