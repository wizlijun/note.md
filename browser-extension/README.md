# note.md Markdown Reader（Chromium 浏览器扩展）

在 Chrome / Edge / Arc / Brave 等 Chromium 内核浏览器中，将纯文本显示 Markdown 的页面按 **note.md** 的排版与主题体系直接渲染为清晰易读的页面。

## 核心能力

- **远程原始 `.md` 自动渲染**：支持 `Content-Type: text/markdown` / `text/x-markdown`，以及 `text/plain` 且 URL 以 `.md` / `.markdown` / `.mdown` / `.mkd` / `.mkdn` / `.mdx` 结尾的页面（如 GitHub Raw、Gist Raw、GitLab Raw、静态站、内网文档）。
- **本地 `file:///*.md` 渲染与热刷新**：开启「允许访问文件网址」后可直接用浏览器打开本地 `.md`，并可选开启 2 秒变动自动刷新（保留当前滚动位置）。
- **任意网页选中片段右键预览**：在任意网页选中 Markdown 文本，右键点击「用 note.md 预览选中的 Markdown」即可在隔离弹窗中即时渲染。
- **与 note.md 一致的完整渲染管线**：GFM 表格/任务列表、`highlight.js` 代码高亮、`KaTeX` 离线公式、`Pele` 离线 Mermaid 图表、Frontmatter 折叠卡片、CriticMarkup 高亮与批注角标（`==`、`^^`、`{==...==}{>>...<<}`），全链路经 DOMPurify 严格净化。
- **个人偏好与自定义 CSS**：内置 `Default`（16px / 行距 1.7 / 标题行距 1.3 / 表格 14px）、`Effie`、`暖纸阅读` 主题，支持跟随系统/浅色/深色外观、字号/行距/标题行距/表格字号/版心宽度调节、TOC 目录大纲、源码/渲染一键切换（`Alt+M`）与兼容 Typora `#write` 选择器的自定义 CSS。

## 构建与打包

在仓库根目录执行：

```bash
pnpm build:extension
```

构建产物：
- 解压版扩展目录：`browser-extension/dist/`
- 分发压缩包：`browser-extension/notemd-chrome-extension.zip`

## 在 Chrome / Edge / Arc / Brave 中安装

1. 打开浏览器扩展管理页（`chrome://extensions` 或 `edge://extensions`）。
2. 打开右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择 `browser-extension/dist/` 目录。
4. 如需渲染本地 `file:///*.md` 文件：点击本扩展的 **详情**，打开 **允许访问文件网址**（扩展弹窗内也会自动检测并提供一键跳转提示）。
