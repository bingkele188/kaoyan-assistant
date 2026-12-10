# 部署与综合验收

## 部署结构

生产采用单个 Bun/Express 实例，同时提供 Vite 构建的网页与 `/api`，不运行 Vite 开发服务器。Caddy 在前方终止 HTTPS，SQLite 保存在独立命名卷 `app_data`。默认只向外发布80和443端口，后端3000不映射到宿主机。

本目录配置是可部署模板；尚未在当前环境执行 Docker 构建或公网证书申请。当前机器没有 Docker 命令。请在具备 Docker Compose 的服务器上执行以下步骤，再做正式验收。

## 1. 本地检查

在项目根目录运行：

```powershell
bun install --frozen-lockfile
bun run typecheck
bun run test
bun run build
```

开发运行 `bun run dev`。生产启动使用 `bun run start`，需设置 `NODE_ENV=production` 和无末尾斜杠的 HTTPS `APP_ORIGIN`；前端未构建或来源配置无效时会拒绝启动。生产 Cookie 使用 Secure，普通 HTTP 不是正式登录验收环境。

## 2. 配置服务器

准备已解析到服务器的域名、可访问的80/443端口及 Docker Compose。示例以下假设域名为 `study.example.com`，需要换成自己的域名。

将项目部署到服务器，复制 `packages/server/.env.example` 为 `packages/server/.env`（已有配置不要覆盖）。按 `production.env.example` 填写配置，至少包含：

```env
APP_ORIGIN=https://study.example.com
LLM_PROVIDER=openai
LLM_API_KEY=在服务器填写真实密钥
LLM_BASE_URL=https://api.deepseek.com
LLM_MODEL=deepseek-flash
```

模型名以服务商账号实际权限为准。不要把密钥提交到仓库、写入前端或发到聊天。部署目录和 `.env` 仅允许受信任的管理员访问。`.dockerignore` 排除真实环境文件、数据库和本机依赖，不把它们打进镜像；运行时通过 env_file 注入密钥。

在服务器的项目根目录创建仅含域名的根 `.env`：

```env
APP_DOMAIN=study.example.com
```

根 `.env` 供 Compose 解析域名；`packages/server/.env` 保存后端配置，两个文件用途不同。

## 3. 构建并启动

```sh
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 app proxy
```

通过 `https://study.example.com` 访问。Caddy 管理证书，`flush_interval -1` 禁止代理积攒流式输出。官方参考：[Bun Docker 指南](https://bun.sh/guides/ecosystem/docker)、[Caddy 反向代理](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)。

Compose 的 `NODE_ENV`、`PORT`、`DATABASE_PATH` 和 `TRUST_PROXY_HOPS` 固定在服务配置中，优先于 env_file；数据库始终位于 `/app/data/app.db`。不要改成容器临时目录。

当前 `TRUST_PROXY_HOPS=1` 仅适用于本模板中“一个 Caddy → 未向公网暴露的 app”的拓扑。直接访问后端时使用0；更改代理层数必须同时检查可信来源与 IP 限流，不要直接公开3000端口。多实例/跨主机运行不在当前 SQLite 部署方案范围内。

## 4. 发布后验收

| 检查 | 预期 |
|---|---|
| 打开首页与静态资源 | 正常加载，无 `/api` 开发代理依赖 |
| `GET /api/health` | 200，`{"status":"ok"}`，并检查数据库连接 |
| 注册、刷新、退出、重新登录 | Cookie 正常保持，退出后失效 |
| 检查 Cookie | HttpOnly、SameSite=Lax、Secure |
| 从另一个站点发起注册写请求 | 拒绝来源不匹配的请求 |
| 问答与追问 | 分段出现回答、停止可用、上下文正确 |
| 数学公式、英文列表或表格 | 正常排版，不重复显示公式 |
| 会话刷新和切换 | 历史保留，不同账号隔离 |
| 档案、计划生成、保存、打卡 | 首页进度同步，刷新后保留 |
| 收藏独立问题和追问 | 独立题不混入其他话题；追问保留最近条件 |
| 删除来源会话 | 已收藏错题仍保留 |
| 使用次数与限流 | 问答与计划共用额度，零点按上海时区重置 |
| 重启 app 容器 | 账号、问答、计划、错题均保留 |
| 手机与桌面 | 页面无横向溢出，输入框不随消息上下移动 |

真实问答和计划生成会产生 API 费用。自动化测试使用模拟模型，不能代替真实模型与公网 HTTPS 联调。

## 5. 更新、备份和回退

更新前保存当前源码/镜像版本，并备份数据库。先停止 app，避免复制正在写入的 SQLite 文件：

```sh
docker compose stop app
mkdir -p backups
docker compose run --rm --no-deps --user root --entrypoint sh -v "$PWD/backups:/backup" app -c 'tar -czf /backup/app-data.tgz -C /app/data .'
docker compose up -d app
```

备份示例会覆盖同名归档，正式使用请每次指定不同备份名并检查归档内容。归档包含密码哈希、登录会话与聊天内容，应加密并限制访问。

发布新版执行 `docker compose up -d --build`，数据库迁移自动执行且保留已有记录。`docker compose down` 不删除命名卷，**不要使用 `down -v`**，除非明确要删除全部持久数据。

回退时先停止 app、另存当前数据库，再恢复已验证的旧源码/镜像和对应备份。恢复数据库必须包含同批次的 SQLite 主文件与可能存在的 WAL 文件；不要在服务运行中混用不同时刻的文件。当前没有自动向下迁移，不要假设只换代码就能回退任意数据库版本。

## 6. 当前边界

- 前端为同一页面内的功能标签，尚未实现独立 URL 路由；SPA 回退只保证非资源路径可加载页面。
- 不提供邮件验证、找回密码、管理后台、文件知识库或图片识题。
- 追问收藏通过保守规则选择最近上下文，复杂跨话题指代仍需用户检查。
- 前端构建仍有大包提示，后续可拆分数学渲染与非首屏页面。
- 容器构建、公网域名证书与真实 API 联调需要目标环境验证，不能以本地测试代替。

## 私有图片目录

拍照答疑上传预览使用 `/app/data/images`（IMAGE_STORAGE_PATH），Compose已与SQLite一起挂载到 app_data。请同时备份数据库和图片目录。定时运行 `docker compose exec app bun run --cwd packages/server images:cleanup` 清理过期临时图片；不要把私有目录配置成公开静态目录。当前只完成上传/摄像头/预览，识别与解答等待用户确认后开发。
