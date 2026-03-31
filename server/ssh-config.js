import { decryptSecret } from './crypto-secret.js';

export function buildSshConnectionOptions(hostRow, encryptionKey) {
  const base = {
    host: hostRow.host,
    port: hostRow.port || 22,
    username: hostRow.username,
    readyTimeout: 30000,
    keepaliveInterval: 10000,
  };

  if (hostRow.auth_type === 'password') {
    const password = decryptSecret(hostRow.secret_blob, encryptionKey);
    return { ...base, password };
  }

  if (hostRow.auth_type === 'privateKey') {
    const privateKey = decryptSecret(hostRow.private_key_blob, encryptionKey);
    const passphrase = hostRow.passphrase_blob
      ? decryptSecret(hostRow.passphrase_blob, encryptionKey)
      : undefined;
    return { ...base, privateKey, passphrase: passphrase || undefined };
  }

  throw new Error('不支持的 SSH 认证类型');
}
