import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import { encryptSecret, decryptSecret } from './crypto-secret.js';
import { buildSshConnectionOptions } from './ssh-config.js';
import { runRemoteScript } from './ssh-exec.js';
import { buildDeployScript } from './deploy-template.js';
import { scriptDockerComposePs, scriptDockerComposeRestart, scriptDockerComposeLogs } from './remote-actions.js';
import { marzbanAddNode, marzbanGetNodeCertificate, marzbanGetToken } from './marzban-api.js';
import {
  store,
  getUserByUsername,
  getUserById,
  updateUserPassword,
  listSshHosts,
  getSshHost,
  createSshHost,
  deleteSshHost,
  countNodesBySshHost,
  listNodes,
  getNode,
  createNode,
  patchNode,
  deleteNode,
  getPanelConfig,
  upsertPanelConfig,
} from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || '3780', 10);
const JWT_SECRET = process.env.JWT_SECRET || 'dev-insecure-secret';
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'dev-insecure-encryption-key-change-me';
const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

function authMiddleware(req, res, next) {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录' });
  }
  try {
    const token = h.slice(7);
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: '登录已失效' });
  }
}

app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: '缺少用户名或密码' });
  }
  const user = getUserByUsername(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }
  const token = jwt.sign({ sub: user.id, username: user.username }, JWT_SECRET, {
    expiresIn: '7d',
  });
  res.json({ token, user: { id: user.id, username: user.username } });
});

app.get('/api/me', authMiddleware, (req, res) => {
  res.json({ user: { id: req.user.sub, username: req.user.username } });
});

app.post('/api/me/password', authMiddleware, async (req, res) => {
  const { old_password, new_password } = req.body || {};
  if (!old_password || !new_password) return res.status(400).json({ error: '缺少旧密码或新密码' });
  if (String(new_password).length < 8) return res.status(400).json({ error: '新密码至少 8 位' });
  const u = getUserById(req.user.sub);
  if (!u || !bcrypt.compareSync(old_password, u.password_hash)) {
    return res.status(400).json({ error: '旧密码不正确' });
  }
  await updateUserPassword(req.user.sub, String(new_password));
  res.json({ ok: true });
});

/* 面板配置 */
app.get('/api/panel-config', authMiddleware, (req, res) => {
  const cfg = getPanelConfig(req.user.sub);
  if (!cfg) return res.json(null);
  res.json({ base_url: cfg.base_url, username: cfg.username, updated_at: cfg.updated_at });
});

app.put('/api/panel-config', authMiddleware, async (req, res) => {
  const { base_url, username, password } = req.body || {};
  if (!base_url || !username) return res.status(400).json({ error: '缺少 base_url 或 username' });
  let url;
  try {
    url = new URL(base_url);
  } catch {
    return res.status(400).json({ error: 'base_url 不是合法 URL（例如 https://panel.example.com:8000）' });
  }
  const password_blob = password ? encryptSecret(String(password), ENCRYPTION_KEY) : null;
  const row = await upsertPanelConfig(req.user.sub, {
    base_url: url.toString().replace(/\/$/, ''),
    username: String(username),
    password_blob,
  });
  res.json({ ok: true, base_url: row.base_url, username: row.username, updated_at: row.updated_at });
});

app.post('/api/panel/test', authMiddleware, async (req, res) => {
  const cfg = getPanelConfig(req.user.sub);
  if (!cfg) return res.status(400).json({ error: '请先保存面板配置' });
  const password = decryptSecret(cfg.password_blob, ENCRYPTION_KEY);
  if (!password) return res.status(400).json({ error: '请在面板配置中填写密码并保存' });
  try {
    const token = await marzbanGetToken({ baseUrl: cfg.base_url, username: cfg.username, password });
    res.json({ ok: true, token_preview: `${token.slice(0, 8)}...` });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

/* SSH 主机 */
app.get('/api/ssh-hosts', authMiddleware, (req, res) => {
  const rows = listSshHosts(req.user.sub).map((h) => ({
    id: h.id,
    name: h.name,
    host: h.host,
    port: h.port,
    username: h.username,
    auth_type: h.auth_type,
    created_at: h.created_at,
  }));
  res.json(rows);
});

app.post('/api/ssh-hosts', authMiddleware, async (req, res) => {
  const { name, host, port, username, auth_type, password, privateKey, passphrase } = req.body || {};
  if (!name || !host || !username || !auth_type) {
    return res.status(400).json({ error: '缺少必填字段' });
  }
  if (auth_type === 'password' && !password) {
    return res.status(400).json({ error: '请填写 SSH 密码' });
  }
  if (auth_type === 'privateKey' && !privateKey) {
    return res.status(400).json({ error: '请填写私钥 PEM' });
  }

  const secret_blob =
    auth_type === 'password' ? encryptSecret(password, ENCRYPTION_KEY) : null;
  const private_key_blob =
    auth_type === 'privateKey' ? encryptSecret(privateKey, ENCRYPTION_KEY) : null;
  const passphrase_blob =
    auth_type === 'privateKey' && passphrase
      ? encryptSecret(passphrase, ENCRYPTION_KEY)
      : null;

  const created = await createSshHost(req.user.sub, {
    name,
    host,
    port: parseInt(port || '22', 10),
    username,
    auth_type,
    secret_blob,
    private_key_blob,
    passphrase_blob,
  });
  res.status(201).json({ id: created.id });
});

app.delete('/api/ssh-hosts/:id', authMiddleware, async (req, res) => {
  const c = countNodesBySshHost(req.params.id);
  if (c > 0) {
    return res.status(400).json({ error: '请先删除使用该主机的节点' });
  }
  const ok = await deleteSshHost(req.user.sub, req.params.id);
  if (!ok) return res.status(404).json({ error: '未找到' });
  res.json({ ok: true });
});

app.post('/api/ssh-hosts/:id/test', authMiddleware, async (req, res) => {
  const row = getSshHost(req.user.sub, req.params.id);
  if (!row) return res.status(404).json({ error: '未找到' });
  try {
    const opts = buildSshConnectionOptions(row, ENCRYPTION_KEY);
    const r = await runRemoteScript(opts, `echo OK && uname -a`, { timeoutMs: 30000 });
    if (r.code !== 0) {
      return res.status(400).json({ error: r.stderr || r.stdout || '命令失败', detail: r });
    }
    res.json({ ok: true, stdout: r.stdout.trim() });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

/* 节点 */
function nodePublic(row) {
  if (!row) return null;
  const ssh = getSshHost(row.user_id, row.ssh_host_id);
  return {
    id: row.id,
    ssh_host_id: row.ssh_host_id,
    ssh_host_name: ssh?.name,
    ssh_host_host: ssh?.host,
    name: row.name,
    panel_address: row.panel_address,
    service_port: row.service_port,
    xray_api_port: row.xray_api_port,
    remote_install_dir: row.remote_install_dir,
    status: row.status,
    last_error: row.last_error,
    deployed_at: row.deployed_at,
    updated_at: row.updated_at,
  };
}

app.get('/api/nodes', authMiddleware, (req, res) => {
  const rows = listNodes(req.user.sub);
  res.json(rows.map(nodePublic));
});

app.get('/api/nodes/:id', authMiddleware, (req, res) => {
  const row = getNode(req.user.sub, req.params.id);
  if (!row) return res.status(404).json({ error: '未找到' });
  res.json(nodePublic(row));
});

app.post('/api/nodes', authMiddleware, async (req, res) => {
  const {
    ssh_host_id,
    name,
    panel_address,
    service_port,
    xray_api_port,
    remote_install_dir,
    usage_coefficient,
    add_as_new_host,
  } = req.body || {};
  if (!ssh_host_id || !name) return res.status(400).json({ error: '缺少 ssh_host_id 或 name' });
  const host = getSshHost(req.user.sub, ssh_host_id);
  if (!host) return res.status(400).json({ error: 'SSH 主机无效' });

  const node = await createNode(req.user.sub, {
    ssh_host_id,
    name,
    panel_address: panel_address || null,
    service_port: parseInt(service_port || '62050', 10),
    xray_api_port: parseInt(xray_api_port || '62051', 10),
    remote_install_dir: remote_install_dir || '/opt/marzban-node',
    usage_coefficient: usage_coefficient != null ? Number(usage_coefficient) : 1,
    add_as_new_host: add_as_new_host != null ? Boolean(add_as_new_host) : true,
  });
  res.status(201).json({ id: node.id });
});

app.patch('/api/nodes/:id', authMiddleware, async (req, res) => {
  const row = getNode(req.user.sub, req.params.id);
  if (!row) return res.status(404).json({ error: '未找到' });
  const { name, panel_address, client_cert_pem, service_port, xray_api_port, remote_install_dir } =
    req.body || {};
  const patch = {};
  if (name != null) patch.name = name;
  if (panel_address !== undefined) patch.panel_address = panel_address || null;
  if (client_cert_pem) patch.client_cert_blob = encryptSecret(client_cert_pem.trim(), ENCRYPTION_KEY);
  if (service_port != null) patch.service_port = parseInt(String(service_port), 10);
  if (xray_api_port != null) patch.xray_api_port = parseInt(String(xray_api_port), 10);
  if (remote_install_dir != null) patch.remote_install_dir = remote_install_dir;
  const updated = await patchNode(req.user.sub, req.params.id, patch);
  res.json(nodePublic(updated));
});

app.delete('/api/nodes/:id', authMiddleware, async (req, res) => {
  const ok = await deleteNode(req.user.sub, req.params.id);
  if (!ok) return res.status(404).json({ error: '未找到' });
  res.json({ ok: true });
});

app.post('/api/nodes/:id/deploy', authMiddleware, async (req, res) => {
  const nod = getNode(req.user.sub, req.params.id);
  if (!nod) return res.status(404).json({ error: '未找到' });

  await patchNode(req.user.sub, req.params.id, {
    status: 'deploying',
    last_error: null,
    last_deploy_log: null,
  });

  try {
    const cfg = getPanelConfig(req.user.sub);
    if (!cfg) throw new Error('未配置 Marzban 面板（请先到「面板」页签保存）');
    const panelPassword = decryptSecret(cfg.password_blob, ENCRYPTION_KEY);
    if (!panelPassword) throw new Error('面板密码未保存（请到「面板」页签重新填写并保存）');

    const token = await marzbanGetToken({
      baseUrl: cfg.base_url,
      username: cfg.username,
      password: panelPassword,
    });

    // 证书：优先用本地已保存的；否则从面板取
    const certPem = nod.client_cert_blob
      ? decryptSecret(nod.client_cert_blob, ENCRYPTION_KEY)
      : await marzbanGetNodeCertificate({ baseUrl: cfg.base_url, token });

    const certB64 = Buffer.from(certPem, 'utf8').toString('base64');
    const script = buildDeployScript({
      installDir: nod.remote_install_dir,
      servicePort: nod.service_port,
      xrayApiPort: nod.xray_api_port,
      clientCertPemBase64: certB64,
    });

    const sshHost = getSshHost(req.user.sub, nod.ssh_host_id);
    const opts = buildSshConnectionOptions(sshHost, ENCRYPTION_KEY);
    const r = await runRemoteScript(opts, script, { timeoutMs: 600000 });

    const log = [r.stdout, r.stderr].filter(Boolean).join('\n');
    if (r.code !== 0 || !r.stdout.includes('DEPLOY_OK')) {
      await patchNode(req.user.sub, req.params.id, {
        status: 'error',
        last_error: r.stderr || `exit ${r.code}`,
        last_deploy_log: log,
      });
      return res.status(400).json({ error: '部署失败', log });
    }

    // 部署成功后：自动注册到面板（需要 address）
    const address = (nod.panel_address || '').trim() || String(sshHost.host || '').trim();
    if (!address) throw new Error('缺少节点 address：请在节点里填写「面板侧节点 IP」');

    const created = await marzbanAddNode({
      baseUrl: cfg.base_url,
      token,
      name: nod.name,
      address,
      port: nod.service_port,
      api_port: nod.xray_api_port,
      add_as_new_host: nod.add_as_new_host ?? true,
      usage_coefficient: nod.usage_coefficient ?? 1,
    });

    await patchNode(req.user.sub, req.params.id, {
      status: 'running',
      last_error: null,
      last_deploy_log: log,
      deployed_at: new Date().toISOString(),
      panel_node_id: created?.id ?? null,
      client_cert_blob: nod.client_cert_blob ? nod.client_cert_blob : encryptSecret(certPem.trim(), ENCRYPTION_KEY),
    });
    res.json({ ok: true, log, panel_node: created });
  } catch (e) {
    const msg = String(e.message || e);
    await patchNode(req.user.sub, req.params.id, { status: 'error', last_error: msg });
    res.status(400).json({ error: msg });
  }
});

app.post('/api/nodes/:id/restart', authMiddleware, async (req, res) => {
  try {
    const nod = getNode(req.user.sub, req.params.id);
    if (!nod) return res.status(404).json({ error: '未找到' });
    const sshHost = getSshHost(req.user.sub, nod.ssh_host_id);
    const opts = buildSshConnectionOptions(sshHost, ENCRYPTION_KEY);
    const r = await runRemoteScript(opts, scriptDockerComposeRestart(nod.remote_install_dir), {
      timeoutMs: 120000,
    });
    const log = [r.stdout, r.stderr].filter(Boolean).join('\n');
    if (r.code !== 0) return res.status(400).json({ error: log || '重启失败' });
    res.json({ ok: true, log });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/nodes/:id/status-remote', authMiddleware, async (req, res) => {
  try {
    const nod = getNode(req.user.sub, req.params.id);
    if (!nod) return res.status(404).json({ error: '未找到' });
    const sshHost = getSshHost(req.user.sub, nod.ssh_host_id);
    const opts = buildSshConnectionOptions(sshHost, ENCRYPTION_KEY);
    const r = await runRemoteScript(opts, scriptDockerComposePs(nod.remote_install_dir), { timeoutMs: 60000 });
    res.json({ code: r.code, stdout: r.stdout, stderr: r.stderr });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.get('/api/nodes/:id/logs-remote', authMiddleware, async (req, res) => {
  try {
    const tail = parseInt(req.query.tail || '200', 10);
    const nod = getNode(req.user.sub, req.params.id);
    if (!nod) return res.status(404).json({ error: '未找到' });
    const sshHost = getSshHost(req.user.sub, nod.ssh_host_id);
    const opts = buildSshConnectionOptions(sshHost, ENCRYPTION_KEY);
    const r = await runRemoteScript(opts, scriptDockerComposeLogs(nod.remote_install_dir, tail), {
      timeoutMs: 120000,
    });
    res.json({ code: r.code, stdout: r.stdout, stderr: r.stderr });
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.use(express.static(path.join(__dirname, '..', 'public')));

app.listen(PORT, () => {
  console.log(`Marzban 节点控制台 http://127.0.0.1:${PORT}`);
});
