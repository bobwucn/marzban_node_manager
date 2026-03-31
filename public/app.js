const API = '';

function token() {
  return localStorage.getItem('token');
}

function authHeaders() {
  const t = token();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

async function api(path, opts = {}) {
  const r = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...opts.headers,
    },
  });
  const text = await r.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!r.ok) {
    const err = new Error(data.error || r.statusText);
    err.data = data;
    err.status = r.status;
    throw err;
  }
  return data;
}

function showLogin() {
  document.getElementById('view-login').classList.remove('hidden');
  document.getElementById('view-main').classList.add('hidden');
}

function showMain(user) {
  document.getElementById('view-login').classList.add('hidden');
  document.getElementById('view-main').classList.remove('hidden');
  document.getElementById('whoami').textContent = user?.username || '';
}

function setTab(name) {
  document.querySelectorAll('.tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === name);
  });
  document.getElementById('tab-nodes').classList.toggle('hidden', name !== 'nodes');
  document.getElementById('tab-hosts').classList.toggle('hidden', name !== 'hosts');
  document.getElementById('tab-panel').classList.toggle('hidden', name !== 'panel');
  document.getElementById('tab-help').classList.toggle('hidden', name !== 'help');
  if (name === 'nodes') refreshNodes();
  if (name === 'hosts') refreshHosts();
  if (name === 'panel') loadPanelConfig();
}

async function boot() {
  const t = token();
  if (!t) {
    showLogin();
    return;
  }
  try {
    const me = await api('/api/me');
    showMain(me.user);
    setTab('nodes');
  } catch {
    localStorage.removeItem('token');
    showLogin();
  }
}

document.getElementById('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const errEl = document.getElementById('login-error');
  errEl.textContent = '';
  try {
    const data = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({
        username: fd.get('username'),
        password: fd.get('password'),
      }),
    });
    localStorage.setItem('token', data.token);
    showMain(data.user);
    setTab('nodes');
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('btn-logout').addEventListener('click', () => {
  localStorage.removeItem('token');
  showLogin();
});

document.getElementById('btn-change-password').addEventListener('click', async () => {
  const old_password = prompt('请输入旧密码');
  if (old_password == null) return;
  const new_password = prompt('请输入新密码（至少 8 位）');
  if (new_password == null) return;
  try {
    await api('/api/me/password', {
      method: 'POST',
      body: JSON.stringify({ old_password, new_password }),
    });
    alert('密码已修改，请重新登录');
    localStorage.removeItem('token');
    showLogin();
  } catch (e) {
    alert(e.message);
  }
});

document.querySelectorAll('.tab').forEach((b) => {
  b.addEventListener('click', () => setTab(b.dataset.tab));
});

/* —— 面板配置 —— */
async function loadPanelConfig() {
  const errEl = document.getElementById('panel-form-error');
  errEl.textContent = '';
  const f = document.getElementById('form-panel');
  const cfg = await api('/api/panel-config');
  if (cfg) {
    f.querySelector('[name="base_url"]').value = cfg.base_url || '';
    f.querySelector('[name="username"]').value = cfg.username || '';
  } else {
    f.reset();
  }
  f.querySelector('[name="password"]').value = '';
}

document.getElementById('form-panel').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const errEl = document.getElementById('panel-form-error');
  errEl.textContent = '';
  try {
    await api('/api/panel-config', {
      method: 'PUT',
      body: JSON.stringify({
        base_url: fd.get('base_url'),
        username: fd.get('username'),
        password: fd.get('password') || undefined,
      }),
    });
    alert('已保存');
    e.target.querySelector('[name="password"]').value = '';
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById('btn-panel-test').addEventListener('click', async () => {
  const errEl = document.getElementById('panel-form-error');
  errEl.textContent = '';
  try {
    const r = await api('/api/panel/test', { method: 'POST', body: '{}' });
    alert(`连接成功：${r.token_preview}`);
  } catch (e) {
    errEl.textContent = e.message;
  }
});

/* —— SSH 主机 —— */
function hideHostEditor() {
  document.getElementById('host-editor').classList.add('hidden');
}

document.getElementById('btn-new-host').addEventListener('click', () => {
  document.getElementById('form-host').reset();
  document.getElementById('host-auth-type').value = 'password';
  toggleHostAuth();
  document.getElementById('host-form-error').textContent = '';
  document.getElementById('host-editor').classList.remove('hidden');
});

document.getElementById('host-cancel').addEventListener('click', hideHostEditor);

document.getElementById('host-auth-type').addEventListener('change', toggleHostAuth);

function toggleHostAuth() {
  const type = document.getElementById('host-auth-type').value;
  document.getElementById('host-pass-label').classList.toggle('hidden', type !== 'password');
  document.getElementById('host-key-label').classList.toggle('hidden', type !== 'privateKey');
  document.getElementById('host-keyphrase-label').classList.toggle('hidden', type !== 'privateKey');
}

document.getElementById('form-host').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const errEl = document.getElementById('host-form-error');
  errEl.textContent = '';
  const auth_type = fd.get('auth_type');
  const body = {
    name: fd.get('name'),
    host: fd.get('host'),
    port: parseInt(fd.get('port') || '22', 10),
    username: fd.get('username'),
    auth_type,
  };
  if (auth_type === 'password') body.password = fd.get('password');
  else {
    body.privateKey = fd.get('privateKey');
    body.passphrase = fd.get('passphrase') || undefined;
  }
  try {
    await api('/api/ssh-hosts', { method: 'POST', body: JSON.stringify(body) });
    hideHostEditor();
    refreshHosts();
    loadHostOptions();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

async function refreshHosts() {
  const wrap = document.getElementById('hosts-list');
  wrap.innerHTML = '';
  const hosts = await api('/api/ssh-hosts');
  hosts.forEach((h) => {
    const div = document.createElement('div');
    div.className = 'card host-row';
    div.innerHTML = `
      <div>
        <strong>${escapeHtml(h.name)}</strong>
        <span class="muted"> — ${escapeHtml(h.username)}@${escapeHtml(h.host)}:${h.port}</span>
        <div class="muted small">${escapeHtml(h.auth_type)}</div>
      </div>
      <div class="host-actions">
        <button type="button" data-test="${h.id}" class="secondary small">测试</button>
        <button type="button" data-del="${h.id}" class="danger small">删除</button>
      </div>
    `;
    wrap.appendChild(div);
  });

  wrap.querySelectorAll('[data-test]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const r = await api(`/api/ssh-hosts/${btn.dataset.test}/test`, { method: 'POST', body: '{}' });
        alert(`连接成功：\n${r.stdout}`);
      } catch (e) {
        alert(`失败：${e.message}`);
      }
    });
  });
  wrap.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('确定删除该 SSH 主机？')) return;
      try {
        await api(`/api/ssh-hosts/${btn.dataset.del}`, { method: 'DELETE' });
        refreshHosts();
        loadHostOptions();
      } catch (e) {
        alert(e.message);
      }
    });
  });
}

/* —— 节点 —— */
async function loadHostOptions() {
  const sel = document.querySelector('#form-node select[name="ssh_host_id"]');
  const hosts = await api('/api/ssh-hosts');
  sel.innerHTML = hosts.map((h) => `<option value="${h.id}">${escapeHtml(h.name)} (${escapeHtml(h.host)})</option>`).join('');
  if (!hosts.length) {
    sel.innerHTML = '<option value="">请先添加 SSH 主机</option>';
  }
}

function hideNodeEditor() {
  document.getElementById('node-editor').classList.add('hidden');
}

document.getElementById('btn-new-node').addEventListener('click', async () => {
  document.getElementById('form-node').reset();
  document.querySelector('#form-node input[name="id"]').value = '';
  document.getElementById('node-editor-title').textContent = '新建节点';
  document.getElementById('node-form-error').textContent = '';
  await loadHostOptions();
  document.getElementById('node-editor').classList.remove('hidden');
});

document.getElementById('node-cancel').addEventListener('click', hideNodeEditor);

document.getElementById('form-node').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const id = fd.get('id');
  const errEl = document.getElementById('node-form-error');
  errEl.textContent = '';
  const body = {
    ssh_host_id: fd.get('ssh_host_id'),
    name: fd.get('name'),
    panel_address: fd.get('panel_address') || undefined,
    remote_install_dir: fd.get('remote_install_dir') || '/opt/marzban-node',
    service_port: parseInt(fd.get('service_port') || '62050', 10),
    xray_api_port: parseInt(fd.get('xray_api_port') || '62051', 10),
    usage_coefficient: Number(fd.get('usage_coefficient') || 1),
    add_as_new_host: fd.get('add_as_new_host') === 'on',
  };
  try {
    if (id) {
      await api(`/api/nodes/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    } else {
      await api('/api/nodes', { method: 'POST', body: JSON.stringify(body) });
    }
    hideNodeEditor();
    refreshNodes();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

function statusClass(s) {
  if (s === 'running') return 'running';
  if (s === 'deploying') return 'deploying';
  if (s === 'error') return 'error';
  return 'draft';
}

async function refreshNodes() {
  const wrap = document.getElementById('nodes-list');
  wrap.innerHTML = '';
  const nodes = await api('/api/nodes');
  const tmpl = document.getElementById('tmpl-node-card');

  nodes.forEach((n) => {
    const node = tmpl.content.cloneNode(true);
    const card = node.querySelector('.node-card');
    node.querySelector('.node-title').textContent = n.name;
    const st = node.querySelector('.status');
    st.textContent = n.status;
    st.classList.add(statusClass(n.status));
    node.querySelector('.node-host').textContent = `${n.ssh_host_name || ''} — ${n.ssh_host_host || ''}`;
    node.querySelector('.node-ports').textContent = `SERVICE ${n.service_port} / API ${n.xray_api_port} · ${n.remote_install_dir}`;
    const err = node.querySelector('.node-err');
    if (n.last_error) {
      err.textContent = n.last_error;
      err.classList.remove('hidden');
    }
    card.dataset.id = n.id;

    node.querySelector('.btn-deploy').addEventListener('click', () => deployNode(n.id));
    node.querySelector('.btn-restart').addEventListener('click', () => restartNode(n.id, card));
    node.querySelector('.btn-ps').addEventListener('click', () => psNode(n.id, card));
    node.querySelector('.btn-logs').addEventListener('click', () => logsNode(n.id, card));
    node.querySelector('.btn-edit').addEventListener('click', () => editNode(n));
    node.querySelector('.btn-del').addEventListener('click', () => delNode(n.id));

    wrap.appendChild(node);
  });

  if (!nodes.length) {
    wrap.innerHTML = '<p class="muted">暂无节点，点击「新建节点」开始。</p>';
  }
}

async function deployNode(id) {
  if (!confirm('将在远端执行安装与 docker compose，可能需数分钟。继续？')) return;
  try {
    const r = await api(`/api/nodes/${id}/deploy`, { method: 'POST', body: '{}' });
    alert('部署完成');
  } catch (e) {
    const log = e.data?.log ? `\n\n${e.data.log}` : '';
    alert(`失败：${e.message}${log}`);
  }
  refreshNodes();
}

async function restartNode(id, card) {
  try {
    const r = await api(`/api/nodes/${id}/restart`, { method: 'POST', body: '{}' });
    showLog(card, r.log || '');
  } catch (e) {
    alert(e.message);
  }
}

async function psNode(id, card) {
  try {
    const r = await api(`/api/nodes/${id}/status-remote`);
    showLog(card, [r.stdout, r.stderr].filter(Boolean).join('\n'));
  } catch (e) {
    alert(e.message);
  }
}

async function logsNode(id, card) {
  try {
    const r = await api(`/api/nodes/${id}/logs-remote?tail=300`);
    showLog(card, [r.stdout, r.stderr].filter(Boolean).join('\n'));
  } catch (e) {
    alert(e.message);
  }
}

function showLog(card, text) {
  const pre = card.querySelector('.node-log');
  pre.textContent = text || '(空)';
  pre.classList.remove('hidden');
}

async function editNode(n) {
  await loadHostOptions();
  document.getElementById('node-editor-title').textContent = '编辑节点';
  const f = document.getElementById('form-node');
  f.querySelector('[name="id"]').value = n.id;
  f.querySelector('[name="name"]').value = n.name;
  f.querySelector('[name="ssh_host_id"]').value = n.ssh_host_id;
  f.querySelector('[name="panel_address"]').value = n.panel_address || '';
  f.querySelector('[name="remote_install_dir"]').value = n.remote_install_dir || '/opt/marzban-node';
  f.querySelector('[name="service_port"]').value = n.service_port;
  f.querySelector('[name="xray_api_port"]').value = n.xray_api_port;
  f.querySelector('[name="client_cert_pem"]').value = '';
  f.querySelector('[name="client_cert_pem"]').placeholder = '不修改请留空';
  f.querySelector('[name="client_cert_pem"]').required = false;
  document.getElementById('node-form-error').textContent = '';
  document.getElementById('node-editor').classList.remove('hidden');
}

async function delNode(id) {
  if (!confirm('确定删除该节点记录？（不会卸载远端 Docker）')) return;
  try {
    await api(`/api/nodes/${id}`, { method: 'DELETE' });
    refreshNodes();
  } catch (e) {
    alert(e.message);
  }
}

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s ?? '';
  return d.innerHTML;
}

boot();
