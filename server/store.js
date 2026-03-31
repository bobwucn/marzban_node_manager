import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Low } from 'lowdb';
import { JSONFile } from 'lowdb/node';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataPath = process.env.DATA_PATH || path.join(__dirname, '..', 'data', 'db.json');

function randomId() {
  return crypto.randomBytes(16).toString('hex');
}

async function openDb() {
  fs.mkdirSync(path.dirname(dataPath), { recursive: true });
  const adapter = new JSONFile(dataPath);
  const db = new Low(adapter, { users: [], ssh_hosts: [], nodes: [], panel_configs: [] });
  await db.read();
  db.data ||= { users: [], ssh_hosts: [], nodes: [], panel_configs: [] };
  await seedAdminIfEmpty(db);
  return db;
}

async function seedAdminIfEmpty(db) {
  if (db.data.users.length > 0) return;
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  const user = {
    id: randomId(),
    username,
    password_hash: bcrypt.hashSync(password, 10),
    created_at: new Date().toISOString(),
  };
  db.data.users.push(user);
  await db.write();
  console.log(`[store] 已创建初始用户: ${username} / ${password}（请在生产环境修改密码）`);
}

export const store = await openDb();

/* Users */
export function getUserByUsername(username) {
  return store.data.users.find((u) => u.username === username) || null;
}

export function getUserById(id) {
  return store.data.users.find((u) => u.id === id) || null;
}

export async function updateUserPassword(userId, newPassword) {
  const u = getUserById(userId);
  if (!u) return false;
  u.password_hash = bcrypt.hashSync(newPassword, 10);
  await store.write();
  return true;
}

/* SSH Hosts */
export function listSshHosts(userId) {
  return store.data.ssh_hosts
    .filter((h) => h.user_id === userId)
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}

export function getSshHost(userId, id) {
  return store.data.ssh_hosts.find((h) => h.user_id === userId && h.id === id) || null;
}

export async function createSshHost(userId, input) {
  const host = {
    id: randomId(),
    user_id: userId,
    name: input.name,
    host: input.host,
    port: input.port ?? 22,
    username: input.username,
    auth_type: input.auth_type,
    secret_blob: input.secret_blob ?? null,
    passphrase_blob: input.passphrase_blob ?? null,
    private_key_blob: input.private_key_blob ?? null,
    created_at: new Date().toISOString(),
  };
  store.data.ssh_hosts.push(host);
  await store.write();
  return host;
}

export async function deleteSshHost(userId, id) {
  const idx = store.data.ssh_hosts.findIndex((h) => h.user_id === userId && h.id === id);
  if (idx === -1) return false;
  store.data.ssh_hosts.splice(idx, 1);
  await store.write();
  return true;
}

export function countNodesBySshHost(sshHostId) {
  return store.data.nodes.filter((n) => n.ssh_host_id === sshHostId).length;
}

/* Nodes */
export function listNodes(userId) {
  return store.data.nodes
    .filter((n) => n.user_id === userId)
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
}

export function getNode(userId, id) {
  return store.data.nodes.find((n) => n.user_id === userId && n.id === id) || null;
}

export async function createNode(userId, input) {
  const node = {
    id: randomId(),
    user_id: userId,
    ssh_host_id: input.ssh_host_id,
    name: input.name,
    panel_address: input.panel_address ?? null,
    client_cert_blob: input.client_cert_blob ?? null,
    service_port: input.service_port ?? 62050,
    xray_api_port: input.xray_api_port ?? 62051,
    remote_install_dir: input.remote_install_dir ?? '/opt/marzban-node',
    usage_coefficient: input.usage_coefficient ?? 1,
    add_as_new_host: input.add_as_new_host ?? true,
    panel_node_id: input.panel_node_id ?? null,
    status: 'draft',
    last_deploy_log: null,
    last_error: null,
    deployed_at: null,
    updated_at: new Date().toISOString(),
  };
  store.data.nodes.push(node);
  await store.write();
  return node;
}

export async function patchNode(userId, id, patch) {
  const node = getNode(userId, id);
  if (!node) return null;
  Object.assign(node, patch, { updated_at: new Date().toISOString() });
  await store.write();
  return node;
}

export async function deleteNode(userId, id) {
  const idx = store.data.nodes.findIndex((n) => n.user_id === userId && n.id === id);
  if (idx === -1) return false;
  store.data.nodes.splice(idx, 1);
  await store.write();
  return true;
}

/* Panel Config */
export function getPanelConfig(userId) {
  return store.data.panel_configs.find((c) => c.user_id === userId) || null;
}

export async function upsertPanelConfig(userId, cfg) {
  let row = getPanelConfig(userId);
  if (!row) {
    row = { id: randomId(), user_id: userId };
    store.data.panel_configs.push(row);
  }
  row.base_url = cfg.base_url;
  row.username = cfg.username;
  row.password_blob = cfg.password_blob ?? row.password_blob ?? null;
  row.updated_at = new Date().toISOString();
  await store.write();
  return row;
}

