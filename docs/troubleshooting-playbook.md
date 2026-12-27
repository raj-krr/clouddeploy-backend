# Monitoring, Security & Troubleshooting Playbook

Quick reference runbook for diagnosing and recovering from common production incidents in **CloudDeploy**.

---

## 1. API Failures (`4xx` / `5xx`)

### Symptoms
- Client receives `400 VALIDATION_ERROR`, `409 DUPLICATE_RESOURCE`, or `500 INTERNAL_SERVER_ERROR`.
- Error JSON always contains a correlation `requestId` matching the `X-Request-Id` response header.

### Diagnosis
```bash
# Search structured JSON logs by correlation ID
docker logs clouddeploy-api | grep "<requestId>"

# Inspect only 5xx error events
docker logs --tail 200 clouddeploy-api | grep '"level":50'
```

### Resolution
- `400 VALIDATION_ERROR`: Inspect `details[]` field-level Zod issues in the response.
- `400 MALFORMED_JSON`: Fix client JSON syntax / `Content-Type: application/json`.
- `409 DUPLICATE_RESOURCE`: Service `slug` already exists; update existing record or choose a unique slug.
- `500 INTERNAL_SERVER_ERROR`: Check stack trace inside container logs (never leaked to API clients outside `development`).

---

## 2. Database Connection Issues (`503` on `/ready`)

### Symptoms
- `GET /health` returns `200` (process alive), while `GET /ready` returns `503` with `checks.database.status: "down"`.
- Logs emit `mongo_disconnected`, `mongo_error`, or `mongo_ping_failed`.

### Diagnosis
```bash
# Check MongoDB container health
docker ps -a --filter name=clouddeploy-mongo
docker logs --tail 100 clouddeploy-mongo

# Verify connectivity from inside API container
docker exec clouddeploy-api node -e "fetch('http://127.0.0.1:5000/ready').then(r=>r.text()).then(console.log)"
```

### Resolution
1. If MongoDB stopped: `docker compose up -d mongo`.
2. If auth failed (`AuthenticationFailed`): verify `MONGO_APP_USER` / `MONGO_APP_PASSWORD` in `.env` match initialized DB user (`docker/mongo-init.sh` runs only on an empty volume).
3. Verify disk space (`df -h`) — MongoDB pauses writes if disk is nearly full.
4. Once MongoDB recovers, Mongoose reconnects automatically and `/ready` flips back to `200`.

---

## 3. Server Downtime / Container Crashes / Nginx `502`

### Diagnosis
```bash
# Check host & container status
sudo systemctl status nginx clouddeploy
docker ps -a
docker inspect -f '{{.Name}} restarts={{.RestartCount}} status={{.State.Status}} health={{.State.Health.Status}}' clouddeploy-api clouddeploy-mongo clouddeploy-nginx

# Check host resources (OOM check)
free -h
df -h
dmesg | grep -i -E "oom|killed process" | tail -n 10

# Inspect Nginx error log
sudo tail -n 50 /var/log/nginx/error.log
```

### Resolution
- If `clouddeploy-api` exited cleanly or was killed, Docker's `restart: unless-stopped` brings it back automatically.
- If **Nginx `502 Bad Gateway`**: verify `clouddeploy-api` is healthy and `HTTP_PORT` in `.env` matches the proxy target (`8080` in `nginx/ec2-ssl.conf`).
- If a bad release caused crash loops, trigger an **instant rollback**:
  - From GitHub Actions: run `workflow_dispatch` with `rollback_tag=<previous_sha_tag>`.
  - Or directly on EC2:
    ```bash
    cd /opt/clouddeploy
    export IMAGE_TAG="$(cat .last_healthy_tag)"
    docker compose up -d --no-deps api
    ```

---

## 4. Essential Server Security Checklist

- [x] Non-root Docker runtime (`USER node`) with `read_only: true` root filesystem + `no-new-privileges:true`
- [x] MongoDB isolated on `internal: true` Docker network (port `27017` never published)
- [x] Least-privilege MongoDB user (`readWrite` on app DB only; root never used by API)
- [x] Express hardening: `helmet()`, strict CORS allowlist, `express-rate-limit`, `64kb` body cap, `x-powered-by` disabled
- [x] Nginx hardening: `server_tokens off`, rate limit zone, HSTS + security headers, TLS via Certbot
- [x] Structured Pino logger automatically redacts `authorization`, `cookie`, `x-admin-api-key`, passwords, tokens
- [x] Constant-time API key comparison (`crypto.timingSafeEqual`) for ops routes
- [x] Failure simulation endpoints disabled by default (`ENABLE_FAILURE_SIMULATION=false`)
- [x] Host hardening: UFW (`22`, `80`, `443` only), Security Group `22` restricted to `My IP`, Fail2Ban enabled, IAM Instance Profile (no static AWS keys)
