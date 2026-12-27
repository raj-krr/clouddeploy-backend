# CloudDeploy — Backend Deployment & Infrastructure Management

> Technical Assessment Project for **Backend & DevOps Intern** at **NEXU Technologies Private Limited** (`https://nexutech.in`).

CloudDeploy is a production-grade **Node.js + Express + TypeScript + MongoDB** REST API paired with full **Docker Compose**, **Nginx reverse proxy**, **TLS/Certbot**, **MongoDB security & backup/restore**, **GitHub Actions CI/CD with zero-downtime Blue-Green deployment & automated rollback**, and **AWS Free Tier (EC2, S3, IAM, CloudWatch)** infrastructure runbooks.

- **Live API:** `https://cloud.rajkrr.dev`
- **Liveness Probe:** `https://cloud.rajkrr.dev/health`
- **Readiness Probe:** `https://cloud.rajkrr.dev/ready`
- **Services Endpoint:** `https://cloud.rajkrr.dev/api/v1/services`

## System Architecture

```mermaid
flowchart TB
    Client["Clients & Postman (HTTPS :443)"]

    subgraph EC2["AWS EC2 Ubuntu (t2/t3.micro) · SG: 22 (My IP), 80, 443 · UFW + Fail2Ban + systemd"]
        direction TB
        HostNginx["Host Nginx (Let's Encrypt TLS + HSTS + Rate Limit)"]

        subgraph Docker["Docker Compose Stack (restart: unless-stopped)"]
            direction LR
            EdgeNginx["Docker Nginx Proxy (127.0.0.1:8080 · X-Deployed-Color)"]
            subgraph ApiSlots["Blue-Green API Slots (Node 20 · Non-root :5000)"]
                direction TB
                Blue["api-blue (Active / Idle)"]
                Green["api-green (Idle / Active)"]
            end
            Mongo[("MongoDB 7 (Internal Network Only · Least-Priv User)")]
        end

        Cron["Daily Backup Cron (02:00 UTC · mongodump .archive.gz)"]
    end

    subgraph AWS["AWS Managed Services (Zero Static Keys)"]
        direction TB
        IAM["IAM Instance Profile (CloudDeployEC2Role)"]
        S3[("Amazon S3 (AES-256 · Versioning · 30d Lifecycle)")]
        CW["CloudWatch (Alarms & Logs)"]
    end

    Client -->|"TLS 1.2/1.3 (cloud.rajkrr.dev)"| HostNginx
    HostNginx --> EdgeNginx
    EdgeNginx -->|"Active Upstream"| Blue
    EdgeNginx -.->|"Atomic Reload Cutover"| Green
    Blue --> Mongo
    Green --> Mongo
    Mongo --> Cron
    Cron -->|"IMDSv2"| S3
    Cron -.->|"IMDSv2"| IAM
    IAM -.-> S3
    IAM -.-> CW
```

### CI/CD Blue-Green Deployment Flow

```mermaid
flowchart LR
    Push["Push to main"] --> CI["CI Checks (typecheck · build · test · compose)"]
    CI -->|"Pass"| GHCR["Push GHCR Image (sha-commit + latest)"]
    GHCR --> SSH["SSH to EC2 (deploy-blue-green.sh)"]
    SSH --> Idle["Start Idle Color (blue or green)"]
    Idle --> Gate1{"Gate 1: Internal /health · /ready · /services"}
    Gate1 -->|"Fail"| Abort["Stop Broken Container (Live Unchanged)"]
    Gate1 -->|"Pass"| Switch["Atomic Nginx Reload (active.conf)"]
    Switch --> Gate2{"Gate 2: Public HTTP 200 + X-Deployed-Color"}
    Gate2 -->|"Fail"| Revert["Revert active.conf & Reload Nginx"]
    Gate2 -->|"Pass"| Drain["Drain Old Color (5s) & Stop Container"]
```

---

## Features & Assessment Coverage

| Requirement | Implementation |
|---|---|
| **Backend Development** | Modular Express + TypeScript API (`routes → validators → controllers → services → models`), full CRUD on `/api/v1/services`, `/health` & `/ready` probes, Zod env + request validation, global error handler, Pino structured JSON logs with secret redaction and `X-Request-Id` tracing |
| **AWS Cloud Infrastructure** | Free Tier EC2 runbook ([docs/aws-deployment-runbook.md](docs/aws-deployment-runbook.md)), Security Groups + UFW + Fail2Ban, host Nginx reverse proxy + Certbot SSL ([nginx/ec2-ssl.conf](nginx/ec2-ssl.conf)), reboot persistence ([systemd/clouddeploy.service](systemd/clouddeploy.service)), S3 encrypted backups, least-privilege IAM instance profile, CloudWatch logs & alarms |
| **Database Management** | MongoDB 7 with retry/backoff, least-privilege app user (`readWrite` on app DB only via [docker/mongo-init.sh](docker/mongo-init.sh)), internal-only Docker network (`27017` closed), timestamped gzip backup ([scripts/backup-mongo.sh](scripts/backup-mongo.sh)) & verified restore ([scripts/restore-mongo.sh](scripts/restore-mongo.sh)) |
| **Docker & CI/CD** | Multi-stage non-root [Dockerfile](Dockerfile) (`node:20-alpine`, `dumb-init`, `HEALTHCHECK`), hardened [docker-compose.yml](docker-compose.yml) (`read_only`, `no-new-privileges`, log rotation), GitHub Actions workflow ([.github/workflows/ci-cd-rollback.yml](.github/workflows/ci-cd-rollback.yml)) with GHCR SHA tagging, `/ready` health gate, automatic rollback on failure, and manual `rollback_tag` dispatch |
| **Monitoring & Troubleshooting** | Correlation request IDs, structured JSON logging, failure drill script ([scripts/simulate-failure.sh](scripts/simulate-failure.sh)), gated ops simulation endpoints (`/api/v1/ops/*`), and runbook ([docs/troubleshooting-playbook.md](docs/troubleshooting-playbook.md)) |
| **Testing & API Docs** | Automated unit & HTTP integration tests ([tests/api.test.ts](tests/api.test.ts)) and ready-to-import Postman collection ([postman/CloudDeploy.postman_collection.json](postman/CloudDeploy.postman_collection.json)) |

---

## Project Structure

```text
clouddeploy-backend/
├── .github/workflows/
│   └── ci-cd-rollback.yml          # CI tests, GHCR publish, EC2 deploy & auto-rollback
├── docker/
│   └── mongo-init.sh               # Least-privilege MongoDB app user bootstrap
├── docs/
│   ├── architecture.svg            # System & AWS architecture diagram
│   ├── aws-deployment-runbook.md   # EC2, SG, SSL, S3, IAM, CloudWatch setup guide
│   └── troubleshooting-playbook.md # Incident response & security checklist
├── nginx/
│   ├── default.conf                # Container reverse proxy (local HTTP)
│   └── ec2-ssl.conf                # Production EC2 Nginx + Certbot TLS config
├── postman/
│   └── CloudDeploy.postman_collection.json
├── scripts/
│   ├── backup-mongo.sh             # Timestamped mongodump + optional S3 upload
│   ├── ec2-bootstrap.sh            # Ubuntu EC2 hardening, Docker, UFW, Fail2Ban
│   ├── restore-mongo.sh            # mongorestore + document count verification
│   └── simulate-failure.sh         # DB drop / API crash recovery demonstration
├── src/
│   ├── config/                     # env.ts (Zod), logger.ts (Pino), db.ts (retry + ping)
│   ├── controllers/                # health, service, ops controllers
│   ├── middlewares/                # requestLogger, validate, opsAuth, notFound, globalError
│   ├── models/                     # Mongoose DeploymentService schema + indexes
│   ├── routes/                     # Versioned /api/v1 router + root /health, /ready
│   ├── seed/                       # Idempotent seed script (5 sample services)
│   ├── services/                   # CRUD business logic & pagination
│   ├── types/                      # Domain TypeScript types & Express augmentation
│   ├── utils/                      # ApiError, ApiResponse, asyncHandler
│   ├── validators/                 # Strict Zod schemas (SemVer, slug, URL checks)
│   ├── app.ts                      # Express app factory (Helmet, CORS, rate limit)
│   └── server.ts                   # Graceful SIGTERM/SIGINT shutdown & bootstrap
├── systemd/
│   └── clouddeploy.service         # Auto-start Compose stack after EC2 reboot
├── tests/
│   └── api.test.ts                 # Node test runner unit + HTTP smoke tests
├── .env.example
├── .gitattributes
├── Dockerfile
├── docker-compose.yml
├── package.json
└── tsconfig.json
```

---

## REST API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | API metadata & route directory |
| `GET` | `/health` | Liveness probe (`200 ok`) — used by Docker `HEALTHCHECK` |
| `GET` | `/ready` | Readiness probe (`200 healthy` / `503 degraded`) — pings MongoDB + reports memory/uptime |
| `GET` | `/api/v1/services` | Paginated list with `?page=1&limit=10&environment=&status=&ownerTeam=&search=&sort=` |
| `GET` | `/api/v1/services/:id` | Fetch single deployment service by ObjectId |
| `POST` | `/api/v1/services` | Create a new deployment service (strict Zod validation) |
| `PUT` / `PATCH` | `/api/v1/services/:id` | Update a deployment service (auto-refreshes `lastDeployedAt` on version bump) |
| `DELETE` | `/api/v1/services/:id` | Delete a deployment service |
| `POST` | `/api/v1/ops/simulate-error` | Trigger a logged `500` error *(requires `X-Admin-Api-Key` AND `ENABLE_FAILURE_SIMULATION=true`)* |
| `POST` | `/api/v1/ops/simulate-crash` | Trigger controlled `exit(1)` to test auto-restart *(same guards)* |

---

## Quick Start (Local Development)

### Prerequisites
- Node.js `>= 20`
- Docker Desktop (recommended for full MongoDB + Nginx stack)

### Option A: Run Full Stack with Docker Compose (Recommended)

```bash
cp .env.example .env
# Update MONGO_ROOT_PASSWORD, MONGO_APP_PASSWORD, and ADMIN_API_KEY in .env

docker compose up -d --build
docker compose ps
curl -sS http://localhost/ready
```

Seed sample deployment services (optional):

```bash
docker exec clouddeploy-api node dist/seed/seedData.js
```

### Option B: Run TypeScript API Locally

```bash
npm install
cp .env.example .env
# Point MONGO_URI to your local MongoDB or MongoDB Atlas cluster
npm run typecheck
npm run test
npm run dev
```

---

## Backup, Restore & Failure Recovery Drills

```bash
# 1. Create compressed backup (uploads to S3 automatically if S3_BACKUP_BUCKET + IAM role are configured)
bash scripts/backup-mongo.sh

# 2. Restore backup and verify collection counts
bash scripts/restore-mongo.sh backups/<archive-name>.archive.gz

# 3. Run controlled outage & auto-restart demonstration (isolated environment only)
bash scripts/simulate-failure.sh
```

---

## AWS EC2 Production Deployment

Follow the step-by-step Free Tier runbook: [docs/aws-deployment-runbook.md](docs/aws-deployment-runbook.md).

Summary:
1. Launch Ubuntu `t2.micro` / `t3.micro` with Security Group (`22` My IP, `80`, `443`).
2. Run `sudo bash scripts/ec2-bootstrap.sh` (Docker, UFW, Fail2Ban, 2GB swap, Certbot).
3. Configure `/opt/clouddeploy/.env` with `HTTP_PORT=8080` and strong secrets.
4. Enable `systemd/clouddeploy.service` for reboot auto-start.
5. Point domain DNS `A` record → EC2 IP and enable HTTPS with `nginx/ec2-ssl.conf` + Certbot.
6. Attach least-privilege IAM instance profile for S3 backups and CloudWatch logs/alarms.
7. Add `EC2_HOST`, `EC2_USER`, `EC2_SSH_KEY` secrets in GitHub to activate automated CI/CD deploys + rollback.

---

## CI/CD & Zero-Downtime Blue-Green Deployment

Every push to `main` runs [.github/workflows/ci-cd-rollback.yml](.github/workflows/ci-cd-rollback.yml):

1. **CI validation:** `npm ci`, `npm run typecheck`, `npm run build`, `npm test`, `Dockerfile` build check, and `docker compose --profile blue|green config -q`.
2. **Image publish:** Builds and pushes an immutable `sha-<commit>` tag plus `:latest` to GitHub Container Registry (`ghcr.io`).
3. **Blue-Green deploy (`scripts/deploy-blue-green.sh`):**
   - Pulls the new image and starts the **idle color** (`api-green` while `api-blue` keeps serving 100% of live traffic, or vice versa).
   - **Gate 1 (pre-switch):** Runs internal `/health`, `/ready`, and `/api/v1/services?limit=1` smoke checks against the candidate before routing any user traffic. If any check fails, the candidate is stopped immediately and live traffic never moves.
   - **Atomic cutover:** Updates `nginx/upstream/active.conf`, runs `nginx -t && nginx -s reload`, and exposes the active color via the `X-Deployed-Color` response header.
   - **Gate 2 (post-switch):** Verifies live HTTP `200` + matching `X-Deployed-Color` through Nginx. On failure, immediately flips Nginx back to the previous color.
   - **Drain & retire:** Waits for in-flight requests to drain, then stops the old color container while keeping its image cached locally for instant rollback.
4. **Manual rollback:** Trigger `workflow_dispatch` with an explicit `rollback_tag` (or leave blank to roll back directly to `.deploy-state/previous_tag`).

For local Blue-Green testing with prebuilt images:

```bash
docker build -t clouddeploy-backend:v1 .
SKIP_PULL=true bash scripts/deploy-blue-green.sh clouddeploy-backend v1
```

---

## Verification

```bash
npm run typecheck   # Strict TypeScript type checking
npm run build       # Compile production output to dist/
npm test            # Unit & HTTP integration smoke tests
```

For incident response, log tracing, and the server hardening checklist, see [docs/troubleshooting-playbook.md](docs/troubleshooting-playbook.md).

