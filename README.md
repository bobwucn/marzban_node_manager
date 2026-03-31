# Marzban Node Deploy Console

一个轻量 Web 控制台：登录后可通过 SSH 在 Ubuntu 服务器上一键部署 `Marzban Node`，并通过 Marzban 面板 API 自动把节点注册到 Marzban 网络中；同时支持节点的基础管理（部署/重启/远程状态/日志）。

## 功能

- **账号**：支持登录与修改密码
- **SSH 主机**：保存 SSH 连接信息（密码或私钥），可测试连接
- **节点**：
  - 一键部署（远端安装 Docker、写入证书、启动 `gozargah/marzban-node`，启用 REST）
  - 部署成功后自动调用面板 API 注册节点（`POST /api/node`）
  - 远程状态 / 日志 / 重启容器
- **Marzban 面板**：保存面板 URL/账号/密码，提供测试连接

## 本地运行（开发/自测）

```bash
cd marzban_node_deploy
npm install
cp .env.example .env
node server/index.js
```

访问：`http://127.0.0.1:3780`

## 服务器一键部署（推荐）

### 1) 准备

- Ubuntu 20.04/22.04/24.04 均可
- 一个可公开访问的端口（默认 **3780**）
- 有 sudo 权限的账号（建议配置 **NOPASSWD sudo**，否则脚本会提示需要输入 sudo 密码而失败）

### 2) 从 Git 一键安装

在服务器上执行（替换成你的 GitHub 仓库地址）：

```bash
sudo apt-get update -y
sudo apt-get install -y git
git clone https://github.com/<you>/<repo>.git
cd <repo>
sudo REPO_URL="https://github.com/<you>/<repo>.git" APP_PORT=3780 BRANCH=main bash deploy/install.sh
```

安装完成后：

- 服务名：`marzban-node-deploy-console`
- 代码目录：`/opt/marzban-node-deploy-console`
- 启动/查看日志：

```bash
sudo systemctl status marzban-node-deploy-console
sudo journalctl -u marzban-node-deploy-console -f
```

### 3) 首次登录与配置

1. 打开 `http://<server-ip>:3780`
2. 用 `.env` 里自动生成的初始账号登录（脚本会保留 `.env.example` 的默认 admin 账号逻辑；首次启动也会在服务日志里提示）
3. 右上角 **修改密码**
4. 在 **面板** 页签填写 Marzban 面板 URL/账号/密码并测试
5. 添加 **SSH 主机**
6. 新建 **节点**，填写节点公网 IP（用于面板注册），点击 **部署/更新**

## 更新代码（一键）

在服务器上执行：

```bash
cd /opt/marzban-node-deploy-console
sudo BRANCH=main bash deploy/update.sh
```

## 说明：面板 API

本项目默认使用以下 Marzban API（需面板可访问）：

- `POST /api/admin/token`：获取 token（OAuth2PasswordBearer）
- `GET /api/node/settings`：获取节点连接证书（`certificate`）
- `POST /api/node`：创建/注册节点

## 安全建议

- 生产环境务必设置强随机 `JWT_SECRET` 与 `ENCRYPTION_KEY`（安装脚本会自动生成）
- 仅开放控制台端口给可信来源（建议配合反向代理 + 访问控制）
- SSH 建议使用最小权限账号 + 无密码 sudo（或自行扩展为可交互 sudo）

