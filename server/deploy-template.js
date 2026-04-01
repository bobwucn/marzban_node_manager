import { buildComposeYaml } from './marzban-compose.js';

/**
 * Ubuntu：安装 Docker、写入证书与 compose、启动 Marzban Node。
 */
export function buildDeployScript({
  installDir,
  servicePort,
  xrayApiPort,
  clientCertPemBase64,
}) {
  const dir = (installDir || '/opt/marzban-node').replace(/\/$/, '');
  const dirQ = dir.replace(/'/g, "'\\''");

  const composeYaml = buildComposeYaml({ servicePort, xrayApiPort });
  const composeB64 = Buffer.from(composeYaml, 'utf8').toString('base64');

  return `set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

RUN() {
  if [ "$(id -u)" = "0" ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo -n "$@" || { echo "需要无密码 sudo 或以 root 用户连接" >&2; exit 1; }
  else
    echo "需要 root 或无密码 sudo" >&2
    exit 1
  fi
}

CERT_B64='${clientCertPemBase64}'
COMPOSE_B64='${composeB64}'
INSTALL_DIR='${dirQ}'
DATA_DIR="/var/lib/marzban-node"
SERVICE_PORT='${String(servicePort ?? 62050)}'
XRAY_API_PORT='${String(xrayApiPort ?? 62051)}'

RUN apt-get update -qq
RUN apt-get install -y -qq curl ca-certificates

if ! command -v docker >/dev/null 2>&1; then
  RUN bash -c 'curl -fsSL https://get.docker.com | sh'
fi
RUN systemctl enable docker 2>/dev/null || true
RUN systemctl start docker 2>/dev/null || true

open_firewall_ports() {
  # UFW（Ubuntu 常见）
  if command -v ufw >/dev/null 2>&1; then
    if ufw status 2>/dev/null | grep -qi 'Status: active'; then
      ufw allow "${SERVICE_PORT}/tcp" >/dev/null 2>&1 || true
      ufw allow "${XRAY_API_PORT}/tcp" >/dev/null 2>&1 || true
    fi
  fi

  # firewalld（部分发行版/面板环境会用）
  if command -v firewall-cmd >/dev/null 2>&1; then
    if firewall-cmd --state >/dev/null 2>&1; then
      firewall-cmd --permanent --add-port="${SERVICE_PORT}/tcp" >/dev/null 2>&1 || true
      firewall-cmd --permanent --add-port="${XRAY_API_PORT}/tcp" >/dev/null 2>&1 || true
      firewall-cmd --reload >/dev/null 2>&1 || true
    fi
  fi
}

open_firewall_ports

RUN mkdir -p "$DATA_DIR" "$INSTALL_DIR"
RUN bash -c "echo \\"$CERT_B64\\" | base64 -d - > \\"$DATA_DIR/ssl_client_cert.pem\\""
RUN chmod 600 "$DATA_DIR/ssl_client_cert.pem"
RUN bash -c "echo \\"$COMPOSE_B64\\" | base64 -d - > \\"$INSTALL_DIR/docker-compose.yml\\""

RUN bash -c "cd \\"$INSTALL_DIR\\" && docker compose -f docker-compose.yml pull && (docker compose -f docker-compose.yml down --remove-orphans || true) && docker compose -f docker-compose.yml up -d --remove-orphans"

RUN bash -c "cd \\"$INSTALL_DIR\\" && docker compose -f docker-compose.yml ps -a"

echo "DEPLOY_OK"
`;
}
