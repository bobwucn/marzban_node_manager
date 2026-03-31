export function buildComposeYaml({ servicePort, xrayApiPort }) {
  const sp = String(servicePort ?? 62050);
  const ap = String(xrayApiPort ?? 62051);
  return `services:
  marzban-node:
    image: gozargah/marzban-node:latest
    restart: always
    network_mode: host
    environment:
      SSL_CLIENT_CERT_FILE: "/var/lib/marzban-node/ssl_client_cert.pem"
      SERVICE_PROTOCOL: "rest"
      SERVICE_PORT: "${sp}"
      XRAY_API_PORT: "${ap}"
    volumes:
      - /var/lib/marzban-node:/var/lib/marzban-node
      - /var/lib/marzban:/var/lib/marzban
`;
}
