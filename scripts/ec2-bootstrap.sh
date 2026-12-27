#!/usr/bin/env bash
set -euo pipefail

# Bootstrap script for Ubuntu 22.04 / 24.04 AWS EC2 Free Tier (t2.micro / t3.micro).
# Run as a sudo-capable user: sudo bash scripts/ec2-bootstrap.sh

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run as root (sudo bash scripts/ec2-bootstrap.sh)." >&2
  exit 1
fi

echo "[1/6] Updating system packages..."
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg lsb-release ufw fail2ban nginx certbot python3-certbot-nginx awscli

echo "[2/6] Configuring 2GB swap file (prevents OOM on t2.micro / t3.micro)..."
if [[ ! -f /swapfile ]]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "[3/6] Installing Docker Engine & Compose plugin..."
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
    $(. /etc/os-release && echo "${VERSION_CODENAME}") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

systemctl enable docker
systemctl start docker

if id ubuntu >/dev/null 2>&1; then
  usermod -aG docker ubuntu
fi

echo "[4/6] Configuring UFW firewall (allow OpenSSH, HTTP, HTTPS only)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "[5/6] Enabling Fail2Ban for SSH brute-force protection..."
systemctl enable fail2ban
systemctl start fail2ban

echo "[6/6] Preparing /opt/clouddeploy directory and Certbot webroot..."
mkdir -p /opt/clouddeploy /var/www/certbot
if id ubuntu >/dev/null 2>&1; then
  chown -R ubuntu:ubuntu /opt/clouddeploy
fi

echo ""
echo "Bootstrap complete!"
echo "Next steps:"
echo "  1. Log out & back in so ubuntu user picks up the docker group."
echo "  2. Copy repo or docker-compose.yml + nginx + scripts to /opt/clouddeploy."
echo "  3. Create /opt/clouddeploy/.env with HTTP_PORT=8080 and strong secrets."
echo "  4. Install systemd unit: sudo cp systemd/clouddeploy.service /etc/systemd/system/ && sudo systemctl enable --now clouddeploy"
echo "  5. Configure host Nginx with nginx/ec2-ssl.conf and issue TLS via Certbot."
