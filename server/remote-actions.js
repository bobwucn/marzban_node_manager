/**
 * 远程维护命令（与 deploy-template 相同的 RUN/sudo 约定）
 */
export function scriptDockerComposePs(installDir) {
  const d = installDir.replace(/'/g, "'\\''");
  return `set -euo pipefail
RUN() {
  if [ "$(id -u)" = "0" ]; then "$@"; elif command -v sudo >/dev/null 2>&1; then sudo -n "$@" || exit 1; else exit 1; fi
}
INSTALL_DIR='${d}'
RUN bash -c "cd \\"$INSTALL_DIR\\" && docker compose -f docker-compose.yml ps -a 2>&1"
`;
}

export function scriptDockerComposeRestart(installDir) {
  const d = installDir.replace(/'/g, "'\\''");
  return `set -euo pipefail
RUN() {
  if [ "$(id -u)" = "0" ]; then "$@"; elif command -v sudo >/dev/null 2>&1; then sudo -n "$@" || exit 1; else exit 1; fi
}
INSTALL_DIR='${d}'
RUN bash -c "cd \\"$INSTALL_DIR\\" && docker compose -f docker-compose.yml restart"
`;
}

export function scriptDockerComposeLogs(installDir, tail = 200) {
  const d = installDir.replace(/'/g, "'\\''");
  const n = Math.min(Math.max(parseInt(String(tail), 10) || 200, 10), 5000);
  return `set -euo pipefail
RUN() {
  if [ "$(id -u)" = "0" ]; then "$@"; elif command -v sudo >/dev/null 2>&1; then sudo -n "$@" || exit 1; else exit 1; fi
}
INSTALL_DIR='${d}'
RUN bash -c "cd \\"$INSTALL_DIR\\" && docker compose -f docker-compose.yml logs --no-color --tail=${n} 2>&1"
`;
}
