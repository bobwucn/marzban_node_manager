#!/usr/bin/env bash
set -euo pipefail

APP_NAME="marzban-node-deploy-console"
APP_DIR="/opt/${APP_NAME}"
APP_USER="${APP_USER:-marzban-console}"
APP_PORT="${APP_PORT:-3780}"
REPO_URL="${REPO_URL:-}"
BRANCH="${BRANCH:-main}"

if [[ -z "${REPO_URL}" ]]; then
  echo "缺少 REPO_URL。示例："
  echo "  sudo REPO_URL='https://github.com/<you>/<repo>.git' bash deploy/install.sh"
  exit 1
fi

if [[ "$(id -u)" != "0" ]]; then
  echo "请使用 root 执行（sudo）"
  exit 1
fi

echo "[1/7] 安装依赖（git/curl/nodejs）"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates gnupg

if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y -qq nodejs
fi

echo "[2/7] 创建系统用户 ${APP_USER}"
if ! id -u "${APP_USER}" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "${APP_USER}"
fi

echo "[3/7] 拉取代码到 ${APP_DIR}"
mkdir -p "${APP_DIR}"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}"

if [[ ! -d "${APP_DIR}/.git" ]]; then
  sudo -u "${APP_USER}" git clone --branch "${BRANCH}" "${REPO_URL}" "${APP_DIR}"
else
  sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}' && git fetch --all && git reset --hard 'origin/${BRANCH}'"
fi

echo "[4/7] 安装依赖"
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}' && npm install --omit=dev"

echo "[5/7] 生成 .env（若不存在）"
if [[ ! -f "${APP_DIR}/.env" ]]; then
  cp "${APP_DIR}/.env.example" "${APP_DIR}/.env"
  sed -i "s/^PORT=.*/PORT=${APP_PORT}/" "${APP_DIR}/.env"
  # 生成强随机密钥
  JWT_SECRET="$(openssl rand -hex 32)"
  ENC_KEY="$(openssl rand -hex 32)"
  sed -i "s/^JWT_SECRET=.*/JWT_SECRET=${JWT_SECRET}/" "${APP_DIR}/.env"
  sed -i "s/^ENCRYPTION_KEY=.*/ENCRYPTION_KEY=${ENC_KEY}/" "${APP_DIR}/.env"
  echo "已生成 ${APP_DIR}/.env（请登录后尽快修改 admin 密码，并在「面板」页签配置面板信息）"
fi
chown "${APP_USER}:${APP_USER}" "${APP_DIR}/.env"
chmod 600 "${APP_DIR}/.env"

echo "[6/7] 安装 systemd 服务"
cat > "/etc/systemd/system/${APP_NAME}.service" <<EOF
[Unit]
Description=Marzban Node Deploy Console
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${APP_USER}
WorkingDirectory=${APP_DIR}
Environment=NODE_ENV=production
ExecStart=/usr/bin/node ${APP_DIR}/server/index.js
Restart=always
RestartSec=2
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=${APP_DIR} ${APP_DIR}/data

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "${APP_NAME}"

echo "[7/7] 启动服务"
systemctl restart "${APP_NAME}"
systemctl --no-pager --full status "${APP_NAME}" | sed -n '1,20p' || true

echo "完成。访问：http://<server-ip>:${APP_PORT}"

