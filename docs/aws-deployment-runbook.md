# AWS Cloud Infrastructure Deployment Runbook (Free Tier Safe)

This runbook deploys **CloudDeploy** on an **AWS EC2 Free Tier Linux instance** (`t2.micro` or `t3.micro`, Ubuntu 22.04/24.04 LTS) with Nginx, Let's Encrypt SSL on your custom domain, automated reboot recovery (`systemd`), off-host **S3 backups**, least-privilege **IAM instance profile**, and **CloudWatch Logs / Alarms**.

> [!IMPORTANT]
> Stay strictly within AWS Free Tier limits:
> - Single `t2.micro` or `t3.micro` instance (750 hrs/month free in first 12 months)
> - 20–30 GB `gp3` EBS root volume (30 GB free)
> - Avoid NAT Gateways, ALB, or RDS (all incur hourly charges)
> - Set an AWS Billing Budget alert at **\$1** before provisioning resources.

---

## 1. Security Group Configuration (Least Privilege)

Create a Security Group named `clouddeploy-ec2-sg` with these **Inbound Rules**:

| Type | Protocol | Port | Source | Purpose |
|------|----------|------|--------|---------|
| SSH | TCP | `22` | `My IP` (`/32`) | Restricted admin SSH access |
| HTTP | TCP | `80` | `0.0.0.0/0` | Certbot challenge + redirect to HTTPS |
| HTTPS | TCP | `443` | `0.0.0.0/0` | Public TLS API traffic |

- **DO NOT expose** port `5000` (Express API) or port `27017` (MongoDB). They stay strictly internal to Docker networks / `127.0.0.1`.
- **Outbound Rules:** Allow all (`0.0.0.0/0`) for `apt`, Docker Hub/GHCR pulls, Certbot, S3, and CloudWatch.

---

## 2. Launch & Bootstrap EC2

1. Launch **Ubuntu 22.04 or 24.04 LTS** (`t2.micro` / `t3.micro`, 20–30 GB `gp3`, attach `clouddeploy-ec2-sg`).
2. Download the `.pem` key locally (keep permissions `chmod 400`, **never commit to Git**).
3. SSH into the instance and run bootstrap:

```bash
ssh -i ~/.ssh/clouddeploy-key.pem ubuntu@<EC2_PUBLIC_IP>

git clone https://github.com/raj-krr/clouddeploy-backend.git /opt/clouddeploy
cd /opt/clouddeploy
sudo bash scripts/ec2-bootstrap.sh
```

Log out and back in so the `ubuntu` user picks up the `docker` group.

---

## 3. Configure Environment & Start Stack

```bash
cd /opt/clouddeploy
cp .env.example .env
nano .env
```

Set strong unique values (never reuse example strings):
- `NODE_ENV=production`
- `HTTP_PORT=8080` *(host Nginx terminates TLS on `443` and proxies to `127.0.0.1:8080`)*
- `ADMIN_API_KEY=<32+ random hex chars: openssl rand -hex 24>`
- `ENABLE_FAILURE_SIMULATION=false` *(enable only temporarily during isolated drills)*
- `MONGO_ROOT_PASSWORD=<strong random password>`
- `MONGO_APP_PASSWORD=<strong random password>`
- `CORS_ORIGIN=https://your-domain.com`
- `S3_BACKUP_BUCKET=<your-s3-bucket-name>`
- `AWS_REGION=ap-south-1`

Start the stack and verify:

```bash
docker compose up -d --build
curl -sS http://127.0.0.1:8080/ready
```

Install the `systemd` unit so the stack starts automatically after every EC2 reboot:

```bash
sudo cp /opt/clouddeploy/systemd/clouddeploy.service /etc/systemd/system/clouddeploy.service
sudo systemctl daemon-reload
sudo systemctl enable --now clouddeploy
sudo systemctl status clouddeploy
```

Test reboot persistence: `sudo reboot`, reconnect after ~60 seconds, and verify `docker ps` + `curl -sS http://127.0.0.1:8080/ready`.

---

## 4. Custom Domain & Free SSL (Certbot)

1. In your domain DNS provider, add an **`A` record**:
   - Host: `api` (for `api.yourdomain.com`)
   - Value: `<EC2_PUBLIC_IP>`
   - TTL: `300`
2. Configure host Nginx and issue TLS certificate:

```bash
sudo cp /opt/clouddeploy/nginx/ec2-ssl.conf /etc/nginx/sites-available/clouddeploy.conf
sudo sed -i 's/api.example.com/api.yourdomain.com/g' /etc/nginx/sites-available/clouddeploy.conf
sudo ln -sf /etc/nginx/sites-available/clouddeploy.conf /etc/nginx/sites-enabled/clouddeploy.conf
sudo rm -f /etc/nginx/sites-enabled/default

# Temporarily obtain cert via Certbot standalone/nginx plugin
sudo certbot --nginx -d api.yourdomain.com --non-interactive --agree-tos -m you@yourdomain.com

sudo nginx -t
sudo systemctl reload nginx

# Verify auto-renewal timer
sudo systemctl status certbot.timer
sudo certbot renew --dry-run
```

Verify live HTTPS endpoint:

```bash
curl -i https://api.yourdomain.com/health
curl -sS https://api.yourdomain.com/ready
```

---

## 5. Amazon S3 Backup Bucket (Security & Lifecycle)

1. Create a private S3 bucket (e.g., `clouddeploy-mongo-backups-<unique-suffix>`):
   - **Block all public access:** ON
   - **Bucket Versioning:** Enabled
   - **Default encryption:** SSE-S3 (`AES256`)
2. Add a **Lifecycle Rule** to stay inside Free Tier:
   - Expire current versions after `30` days
   - Permanently delete noncurrent versions after `7` days

```json
{
  "Rules": [
    {
      "ID": "ExpireOldMongoBackups",
      "Status": "Enabled",
      "Filter": { "Prefix": "mongodb/" },
      "Expiration": { "Days": 30 },
      "NoncurrentVersionExpiration": { "NoncurrentDays": 7 }
    }
  ]
}
```

3. Schedule automated daily backups via `cron` (`crontab -e`):

```cron
0 2 * * * /opt/clouddeploy/scripts/backup-mongo.sh >> /var/log/clouddeploy-backup.log 2>&1
```

---

## 6. IAM Least-Privilege Instance Profile (Zero Static Keys)

Never store `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` on EC2. Instead:

1. Create an IAM Policy named `CloudDeployEC2OpsPolicy`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "S3BackupWriteReadOnlyPrefix",
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:ListBucket"
      ],
      "Resource": [
        "arn:aws:s3:::clouddeploy-mongo-backups-YOUR-SUFFIX",
        "arn:aws:s3:::clouddeploy-mongo-backups-YOUR-SUFFIX/mongodb/*"
      ]
    },
    {
      "Sid": "CloudWatchLogsAndMetrics",
      "Effect": "Allow",
      "Action": [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents",
        "logs:DescribeLogStreams",
        "cloudwatch:PutMetricData"
      ],
      "Resource": "*"
    }
  ]
}
```

2. Create an IAM Role (`EC2` trusted entity) named `CloudDeployEC2Role` and attach `CloudDeployEC2OpsPolicy`.
3. In EC2 Console → Instance → **Actions → Security → Modify IAM role** → select `CloudDeployEC2Role`.
4. `scripts/backup-mongo.sh` automatically authenticates via EC2 Instance Metadata Service (IMDSv2).

---

## 7. CloudWatch Logging & Alarms

Install the CloudWatch Agent to forward Nginx, systemd, and backup logs + host memory/disk metrics:

```json
{
  "metrics": {
    "append_dimensions": { "InstanceId": "${aws:InstanceId}" },
    "metrics_collected": {
      "mem": { "measurement": ["mem_used_percent"], "metrics_collection_interval": 60 },
      "disk": { "measurement": ["used_percent"], "resources": ["/"], "metrics_collection_interval": 60 }
    }
  },
  "logs": {
    "logs_collected": {
      "files": {
        "collect_list": [
          {
            "file_path": "/var/log/nginx/error.log",
            "log_group_name": "/clouddeploy/nginx",
            "log_stream_name": "{instance_id}/error"
          },
          {
            "file_path": "/var/log/clouddeploy-backup.log",
            "log_group_name": "/clouddeploy/backups",
            "log_stream_name": "{instance_id}/mongo-backup"
          }
        ]
      }
    }
  }
}
```

Recommended Free Tier CloudWatch Alarms (up to 10 standard alarms free):
- **High CPU:** `CPUUtilization > 80%` for 2 consecutive 5-minute periods
- **Disk Space:** `used_percent > 85%` on `/`
- **Memory Pressure:** `mem_used_percent > 85%`
- **Status Check Failed:** `StatusCheckFailed >= 1`

---

## 8. GitHub Actions CI/CD Secrets

Add these repository secrets under **Settings → Secrets and variables → Actions** to enable automated SSH deploy + rollback:

| Secret | Value |
|--------|-------|
| `EC2_HOST` | EC2 public IP or domain |
| `EC2_USER` | `ubuntu` |
| `EC2_SSH_KEY` | Contents of dedicated deploy private key (`.pem`) |
| `EC2_SSH_PORT` | `22` (optional) |

To trigger a **manual rollback** at any time:
**Actions → CI / CD with Automated Rollback → Run workflow → enter `rollback_tag` (e.g. `sha-abc123def456`).**
