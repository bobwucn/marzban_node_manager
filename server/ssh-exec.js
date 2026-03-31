import { Client } from 'ssh2';

function withTimeout(promise, ms, label) {
  let t;
  const timeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error(`${label} 超时 (${ms}ms)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

export function runRemoteScript(connConfig, scriptBody, options = {}) {
  const timeoutMs = options.timeoutMs ?? 600000;
  const conn = new Client();

  const run = new Promise((resolve, reject) => {
    conn
      .on('ready', () => {
        conn.exec(`bash -se`, (err, stream) => {
          if (err) {
            conn.end();
            reject(err);
            return;
          }
          let stdout = '';
          let stderr = '';
          stream
            .on('close', (code) => {
              conn.end();
              resolve({ stdout, stderr, code: code ?? 0 });
            })
            .on('data', (d) => {
              stdout += d.toString();
            })
            .stderr.on('data', (d) => {
              stderr += d.toString();
            });
          stream.end(scriptBody);
        });
      })
      .on('error', reject)
      .connect(connConfig);
  });

  return withTimeout(run, timeoutMs, 'SSH 执行');
}

export function runRemoteCommand(connConfig, command, options = {}) {
  const timeoutMs = options.timeoutMs ?? 120000;
  const conn = new Client();

  const run = new Promise((resolve, reject) => {
    conn
      .on('ready', () => {
        conn.exec(command, (err, stream) => {
          if (err) {
            conn.end();
            reject(err);
            return;
          }
          let stdout = '';
          let stderr = '';
          stream
            .on('close', (code) => {
              conn.end();
              resolve({ stdout, stderr, code: code ?? 0 });
            })
            .on('data', (d) => {
              stdout += d.toString();
            })
            .stderr.on('data', (d) => {
              stderr += d.toString();
            });
        });
      })
      .on('error', reject)
      .connect(connConfig);
  });

  return withTimeout(run, timeoutMs, 'SSH 命令');
}
