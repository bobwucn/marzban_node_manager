#!/usr/bin/env bash
set -euo pipefail

APP_NAME="marzban-node-deploy-console"
APP_DIR="/opt/${APP_NAME}"
APP_USER="${APP_USER:-marzban-console}"
BRANCH="${BRANCH:-main}"

if [[ "$(id -u)" != "0" ]]; then
  echo "请使用 root 执行（sudo）"
  exit 1
fi

if [[ ! -d "${APP_DIR}/.git" ]]; then
  echo "未找到 ${APP_DIR}，请先执行 deploy/install.sh"
  exit 1
fi

echo "[1/4] 拉取最新代码"
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}' && git fetch --all && git reset --hard 'origin/${BRANCH}'"

echo "[2/4] 安装依赖"
sudo -u "${APP_USER}" bash -lc "cd '${APP_DIR}' && npm install --omit=dev"

echo "[3/4] 重启服务"
systemctl restart "${APP_NAME}"

echo "[4/4] 状态"
systemctl --no-pager --full status "${APP_NAME}" | sed -n '1,25p' || true

