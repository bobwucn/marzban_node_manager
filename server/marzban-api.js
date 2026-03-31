function joinUrl(baseUrl, path) {
  const b = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  return `${b}${path}`;
}

export async function marzbanGetToken({ baseUrl, username, password }) {
  const url = joinUrl(baseUrl, '/api/admin/token');
  const body = new URLSearchParams();
  body.set('username', username);
  body.set('password', password);

  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.detail || data?.error || `面板登录失败: ${r.status}`);
  if (!data?.access_token) throw new Error('面板未返回 access_token');
  return data.access_token;
}

export async function marzbanGetNodeCertificate({ baseUrl, token }) {
  const url = joinUrl(baseUrl, '/api/node/settings');
  const r = await fetch(url, {
    headers: {
      accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.detail || data?.error || `获取证书失败: ${r.status}`);
  if (!data?.certificate) throw new Error('面板未返回 certificate');
  return data.certificate;
}

export async function marzbanAddNode({
  baseUrl,
  token,
  name,
  address,
  port,
  api_port,
  add_as_new_host,
  usage_coefficient,
}) {
  const url = joinUrl(baseUrl, '/api/node');
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      name,
      address,
      port,
      api_port,
      add_as_new_host,
      usage_coefficient,
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.detail || data?.error || `面板添加节点失败: ${r.status}`);
  return data;
}

