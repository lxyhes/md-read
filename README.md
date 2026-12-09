<p align="center">
  <img src="./src/assets/moyue-logo-256.png" width="112" height="112" alt="墨阅的水墨书卷标志">
</p>

<h1 align="center">墨阅 · Moyue Reader</h1>

<p align="center"><strong>长文慢慢读，灵感随手写，答案回到原文。</strong></p>
<p align="center">为技术文档、读书笔记与本地资料打造的 Markdown 桌面工作台。<br>打开一个文件夹，读写与检索都在同一处完成 —— 离线可用，无需账号。</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-556060?style=flat-square" alt="支持 Windows、macOS 与 Linux">
  <img src="https://img.shields.io/badge/Vue-3-4FC08D?style=flat-square" alt="Vue 3">
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square" alt="Tauri 2">
  <img src="https://img.shields.io/badge/Node-%E2%89%A522.12-339933?style=flat-square" alt="需要 Node.js 22.12 或更高版本">
  <img src="https://img.shields.io/badge/status-WIP-orange?style=flat-square" alt="桌面端 V1 开发中">
</p>

<p align="center">
  <a href="#长文慢慢读"><strong>长文慢慢读</strong></a> ·
  <a href="#灵感随手写">灵感随手写</a> ·
  <a href="#答案回到原文">答案回到原文</a> ·
  <a href="#快速上手">快速上手</a> ·
  <a href="#桌面打包">桌面打包</a> ·
  <a href="#开发与反馈">开发与反馈</a>
</p>

<p align="center">
  <img src="./docs/screenshots/reader-overview.png" width="840" alt="墨阅阅读工作区：左侧是文档树和标签，中间展示正文、代码高亮与流程图，右侧提供阅读进度和专注入口。">
  <br><sub>墨阅阅读工作区 · 示例文档</sub>
</p>

---

> 多数 Markdown 工具围绕「写」来设计。墨阅把「读」和「问」放在同等重要的位置：<br>
> 长文有属于它的阅读节奏，想法能在同一份文件里随手记下，AI 给出的每个答案都能点回原文。

## 长文慢慢读

**把长文当书读，而不是当文本滚。**

- **跟着结构走。** 大纲直达任意章节，按 `F` 进入专注模式，只留下正文。
- **留下痕迹。** 划词高亮、写批注；阅读进度与批注保存在本地，下次打开接着读。
- **图表不将就。** Shiki 为代码高亮并显示行号；Mermaid 图表可单独打开、缩放、拖动，导出为 SVG 或 PNG；章节还能切换成思维导图。

<p align="center">
  <img src="./docs/screenshots/focus-mode.png" width="44%" alt="墨阅的专注阅读模式">
  <img src="./docs/screenshots/mermaid-viewer.png" width="44%" alt="墨阅的独立 Mermaid 图表查看器">
  <br><sub>专注阅读模式 · Mermaid 图表查看器</sub>
</p>

## 灵感随手写

**三种视图，同一份 Markdown，同一段撤销历史。**

- **视图随便切。** 所见即所得、源码与分栏预览之间自由切换，不必另存或迁移，撤销历史保持连续。
- **复杂内容就地编辑。** 表格直接编辑，公式与脚注在正文里即可查看，不用跳到预览窗格对照。
- **按你的手感来。** 内置「静默苔原」「纯净白纸」「烟雨竹影」等主题，可自定义或导入导出主题包；打字机模式、草稿恢复与磁盘冲突保护守住每次修改。
- **写完就能交付。** 导出 HTML、DOCX、EPUB、LaTeX、PNG 长图与 PDF；DOCX 支持自定义 Word 模板，桌面端导出 DOCX / LaTeX 需 Pandoc。详见 [写作与导出验收记录](./docs/typora-gap-verification.md)。

## 答案回到原文

**问的是自己的资料，给的是可核对的原文。**

- **范围由你圈定。** 把文档加入「本次资料」，只在这批资料里检索与提问。
- **每个答案都能回溯。** 回答附上原文引用，点击即跳回对应段落 —— 不是「生成一段话」，而是「给出处」。
- **资料留在本地。** 关键词检索开箱即用，无需账号；桌面端可在「设置 → 阅读偏好 → AI 能力」开启本地语义检索，先运行 `ollama pull qwen3-embedding:0.6b` 安装模型，索引在本机后台建立，模型不可用时自动回退关键词检索。
- **AI 是选项，不是依赖。** 可连接本地 Ollama 或 OpenAI-compatible 服务，API Key 仅保留在当前会话；配置 OpenAI 官方接口后，还支持实时字幕、静音与开口打断的语音问答。

更多细节见 [知识库检索设计](./docs/knowledge-base-design.md)。

## 快速上手

### 浏览器预览

需要 Node.js 22.12+（推荐 22 或 24 LTS）。克隆仓库后依次运行：

```bash
git clone https://github.com/lxyhes/md-read.git
cd md-read
npm ci
npm run dev
```

启动后打开 Vite 输出的本地地址，即可体验基础的 Markdown 渲染与写作界面。

### 桌面版

按上面的步骤克隆仓库并执行 `npm ci`，再准备 Rust stable 与对应平台的系统依赖（参见 [Tauri 环境准备](https://v2.tauri.app/start/prerequisites/)）。桌面版额外提供文件夹扫描、外部文件监听、相对图片加载与 SQLite 持久化。

```bash
npm run tauri dev
```

启动后，在应用里点击「导入 Markdown」、打开文件夹，或把 Markdown 文件拖进窗口。安装 Windows 或 macOS 桌面包后，也可通过系统的「打开方式」将 `.md`、`.markdown` 和 `.qmd` 文件交给墨阅；已运行的应用会在新标签中打开文件。

## 常用快捷键

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl / Cmd + K` | 搜索全部文档 |
| `Ctrl / Cmd + F` | 搜索当前文档 |
| `Ctrl / Cmd + O` | 打开 Markdown 文件 |
| `Ctrl / Cmd + Tab` | 切换到下一个文档标签 |
| `F` | 进入或退出专注模式 |
| `↑` / `↓` | 在专注模式中切换阅读区域 |
| `Enter` / `Space` | 在专注模式中聚焦当前区域 |
| `Esc` | 退出聚焦或关闭查看器 |

## 桌面打包

墨阅目前处于桌面端 V1 开发阶段，可在本机生成安装包。Windows 与 macOS 需在对应系统上打包。

| 平台 | 命令 | 产物 |
| --- | --- | --- |
| Windows | `npm run package:windows` | NSIS `.exe` |
| macOS | `npm run package:macos` | `.app`、`.dmg` |
| Linux / WSL | `npm run package:linux` | `.deb`、AppImage |

默认输出目录为 `src-tauri/target/release/bundle/`，也可使用项目根目录的一键打包脚本。推送 `v*` 标签或手动运行工作流，可生成 Windows 与 macOS 的构建产物，详见 [Build desktop packages 工作流](https://github.com/lxyhes/md-read/actions/workflows/build-desktop.yml)。

<details>
<summary>Linux 打包与安装</summary>

在 Ubuntu / Debian 上准备 Node.js 22.12+、Rust stable 与系统依赖：

```bash
sudo apt update
sudo apt install build-essential pkg-config curl wget file libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
bash ./一键打包桌面端.sh
```

在 Windows 上也可启用 Docker Desktop 的 Linux 容器引擎，双击 `一键打包Linux桌面端.bat` 构建 Linux x86-64 安装包。

进入产物目录后，可用 `sudo apt install ./文件名.deb` 安装 Debian 包；AppImage 则运行 `chmod +x ./文件名.AppImage` 后直接执行。需要兼容多个发行版时，请在目标范围内最老且提供 WebKitGTK 4.1 的系统上构建，参见 [AppImage 兼容性说明](https://v2.tauri.app/distribute/appimage/#limitations)。

</details>

## 开发与反馈

墨阅用 Vue 3、TypeScript、Vite 与 Pinia 构建界面，Tauri 2 + Rust 提供桌面能力，SQLite 保存本地状态；Markdown 由 remark / unified 解析，编辑器基于 CodeMirror 6，公式由 MathJax 渲染。

```bash
npm run test      # 运行测试
npm run build     # 类型检查与前端构建
npm run preview   # 预览前端生产构建
```

<details>
<summary>运行知识库检索评测</summary>

安装语义模型并启动 Ollama 后，运行以下命令，比较关键词检索与混合检索在段落级题目上的表现：

```bash
MOYUE_EVAL_OLLAMA=1 npm run test -- src/knowledgeSearch.evaluation.test.ts
```

在 PowerShell 中先运行 `$env:MOYUE_EVAL_OLLAMA = '1'`，再执行 `npm run test -- src/knowledgeSearch.evaluation.test.ts`。

</details>

欢迎用自己的 Markdown 文档试一遍。遇到问题时，附上复现步骤、系统信息与一小段脱敏示例，能帮我们更快定位，[提交 Issue](https://github.com/lxyhes/md-read/issues)。

## 许可证

项目仍处于开发阶段，许可证与发布方式尚未确定。如果你有建议，欢迎在 [Issue](https://github.com/lxyhes/md-read/issues) 中提出。
