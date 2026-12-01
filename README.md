# Pi Vue Desk

一个独立的 Vue 3 本地网页客户端，用来在浏览器里和 [Pi](https://pi.dev/) 对话。同一个包提供 Pi 扩展 `/vue-desk` 和独立命令 `pi-vue-desk`。不需要另外启动 Vite 或配置数据库。

## 在 Pi 里打开

需要 **Node.js ≥ 22.19**；已测试 `@earendil-works/pi-coding-agent@1.7.0`。先在 Pi 终端用 `/login` 配置凭据，在 `/model` 中选择模型并保存为默认值。已配置的兼容服务也可通过 Pi 的 `models.json` 使用。

```sh
pi install git:github.com/RinKokawa/pi-vue-desk
```

重启 Pi，或在当前终端执行 `/reload`，然后输入：

| Pi 命令 | 用途 |
| --- | --- |
| `/vue-desk` | 在默认浏览器打开当前工作目录的 Desk；重复执行复用同一实例 |
| `/vue-desk url` | 只在终端显示私有链接，不唤起浏览器 |
| `/vue-desk projects url` | 允许切换到本机其他 Pi 历史项目；只给链接，不弹浏览器 |
| `/vue-desk stop` | 停止这个 Desk，不退出 Pi |

**网页会话不等于当前终端会话。** Desk 使用同一份 Pi 模型配置，默认显示启动目录的 Desk 会话及原生 Pi 历史。原生记录只读；点「在 Desk 副本中继续」才会创建一个可写的新会话。终端切换会话、重载或退出时，扩展会关闭自己启动的服务。

npm 包名为 `pi-vue-desk`。**Git 安装不依赖 npm 上是否已发布此项目**。待公共 npm 发布后，也可用 `pi install npm:pi-vue-desk` 安装。

## 不开 Pi 终端，独立运行

```sh
git clone https://github.com/RinKokawa/pi-vue-desk.git
cd pi-vue-desk
npm ci
npm start -- --cwd "/path/to/your/project"
```

- CLI 和 Pi 扩展都默认监听 **`http://127.0.0.1:35844`**。固定的是端口，不是访问密钥：请用启动时给出的 `#key=…` 链接。CLI 不加 `--open` 只打印链接。端口被占用会报错，不换端口、不关闭已有进程。
- 覆盖顺序：CLI 的 `--port <端口>` > 环境变量 `PI_VUE_DESK_PORT`（CLI / 扩展通用，在启动进程前设置）> `35844`。只有显式指定 `0` 才请求临时空闲端口。
- 默认只启用 `read`、`ls`、`find`、`grep`。**只读不代表文件系统沙箱**。如确实需要修改文件和执行命令，可在受信任的项目中显式使用 `npm start -- --cwd <目录> --coding`。扩展启动的 Desk 始终为只读工具模式。
- 可从项目选择器打开启动目录中的子项目。独立启动时显式加 `--pi-projects` 才会开放本机 Pi 历史中其他项目的记录和文件，请勿把这种实例的链接分享出去。
- `Ctrl+C` 关闭独立服务。同一配置名下，一个工作目录只允许一个 Desk 实例写入。要同时试用新版本而不碰已有实例，可指定 `--profile preview --port 0` 使用独立的 Desk 记录和临时端口；Pi 的模型凭据不变。

## 使用体验

新版实机截图（CI 示例项目，不含真实会话）：[桌面首页](https://github.com/RinKokawa/pi-vue-desk/blob/main/docs/images/field-notes-home.png) · [手机布局](https://github.com/RinKokawa/pi-vue-desk/blob/main/docs/images/field-notes-mobile.png)。

- **项目手记**：首页把草稿和最近会话并排展示；聊天页改用同一阅读方向的编号记录。顶部「会话索引」「项目文件」按需打开右侧目录；按 `Ctrl/⌘ + K` 直接搜索会话。点击左上角书册返回首页，不中止正在生成的会话。
- 小屏上索引、预览和书写区分开显示，给阅读留出整屏。支持浅色、深色、跟随系统和宽版对话。
- 流式对话、停止生成、标题搜索和排序、完整历史定位、消息复制、按消息分叉及 Markdown 导出。切换会话或关闭标签不会停止后台生成。
- 项目文件目录、搜索和多标签 UTF-8/Markdown 预览，可返回目录继续打开其他文件；Git 变更列表和只读 diff 仅在点击时查询。文件浏览不跟随链接，排除隐藏文件、依赖目录和常见密钥文件。预览限制为 192 KiB。
- 输入 `/` 选择命令、`@` 引用项目路径、`#` 将另一会话的有限摘录放入草稿（不会自动发送）。可附加文本或 PNG/JPEG/WebP；图片合计最多 2 MiB，需要模型支持图像。
- 会话内切换已配置的模型、推理级别、工具预设，查看当前系统提示词、工具定义、上下文和费用。手动压缩需要确认并会调用模型。技能页是只读索引。
- 功能对照与尚未实现的部分见 [工作台功能与边界](./docs/workbench.md)。
- 标签标题取**自定义会话名**，未命名时取**首条用户消息**，不用目录名。只有可见且聚焦的长标题每 350 ms 滚动；短标题、后台标签及系统「减少动态效果」模式均保持静止。用「新标签打开」为另一个会话留出独立标签。
- 会话存在 Pi 配置目录的 `pi-vue-desk/sessions/<工作目录哈希>/` 下，采用 Pi SDK 的 JSONL 格式。不会修改项目文件夹来保存聊天。文本草稿按项目与会话保存在该浏览器标签的 `sessionStorage`，附件只放在内存。

## 访问与隐私

启动链接 `http://127.0.0.1:<port>/#key=…` 是本次运行的**访问凭证**，请不要分享、贴进 issue、反向代理或暴露到公网。密钥不会随首次页面请求发送；网页读取后移除 URL 片段，在当前标签的 `sessionStorage` 中暂存它。每次服务启动都会换一个新密钥。

浏览器只访问本地服务，模型请求由本机 Pi 发给你选择的提供方。连接提供方的凭据由 Pi 管理，不需要在网页中输入；Desk 也不渲染模型思考块。它也**不自动加载终端或项目的扩展、技能、MCP 和提示词**；目前不支持仅由其他扩展注册的模型。聊天记录、模型输入和工具输出可能包含工作目录的敏感信息。

## 开发和验证

```sh
npm ci
npm run typecheck
npm test                        # 构建、真实 SDK + 本机模拟模型、CLI / HTTP / 持久化测试
npx playwright install chromium
npm run test:browser            # Vue 端到端；可选 DESK_BROWSER_CHANNEL=msedge 或 chrome
npm run test:package            # 打包 -> 临时本地 registry -> pi install npm:... -> RPC 调用 /vue-desk
npm pack                        # 生成 pi-vue-desk-0.3.0.tgz
```

`web/` 是 Vue 界面，`src/` 是 Node 服务、SDK 适配、CLI 和扩展入口，`test/` 是测试。`dist/` 有意提交：Pi 从 Git 安装时不会安装前端构建工具，检出即可使用。发布包只包含运行产物、说明、许可证和变更记录。扩展使用 Pi 宿主提供的 SDK；单独通过 npm 安装 CLI 时则使用 peer dependency。测试配置与真实 Pi 配置隔离，不使用付费模型。

[MIT License](./LICENSE) · [前端依赖许可证](./dist/public/third-party.txt)
