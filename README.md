# WriteAI

WriteAI 是一个本地运行的中文 AI 写作辅助工具，面向长篇小说、奇幻/设定驱动叙事和需要持续维护世界观资料的创作流程。

它提供设定管理、文风参考、大纲规划、正文创作、导入参考正文和多维度审阅润色等功能。应用默认把创作资料保存在本机 `data/` 目录中，适合私有写作项目使用。

## 功能

- **设定管理**：按文件夹维护人物、世界观、地点、组织、时间线等 Markdown 资料。
- **风格设定**：分析参考文本，保存可复用的文风档案。
- **一章大纲**：每次只生成一个章节节点，避免一次生成整卷/整本书。
- **正文创作**：结合项目设定、既有章节、风格档案和导入参考正文生成中文正文。
- **参考正文导入**：把 `.txt` / `.md` 文件复制到项目受控目录中，作为语气和连续性参考。
- **审阅润色**：按出版级叙事、人物弧线、世界观一致性、文体、节奏等维度给出建议。
- **本地优先**：API key、模型配置、设定、正文、数据库和上传文件默认不提交到 Git。

## 技术栈

- 后端：FastAPI + SQLite
- 前端：React + Vite
- AI 接口：OpenAI-compatible `/v1/chat/completions`

## 快速开始

### 1. 安装依赖

```bash
pip install -r requirements.txt
cd frontend
npm install
```

### 2. 配置环境变量

复制模板：

```bash
copy .env.template .env
```

然后编辑 `.env`：

```env
OPENAI_API_KEY=你的 API Key
OPENAI_BASE_URL=你的 OpenAI-compatible 服务地址，例如 https://example.com/v1
SECRET_KEY=请换成随机长字符串
PROJECT_ROOT=./data
SERVER_PORT=8550
```

> 不要把 `.env` 提交到 Git。仓库的 `.gitignore` 已默认忽略 `.env` 和 `.env.*`，只保留 `.env.template`。

### 3. 构建前端

```bash
cd frontend
npm run build
```

### 4. 启动应用

回到项目根目录：

```bash
python app.py
```

默认访问：

```text
http://localhost:8550
```

## 数据与隐私

WriteAI 会把本地创作数据放在 `PROJECT_ROOT` 指向的目录中，默认是：

```text
./data
```

该目录可能包含：

- API 配置数据库
- 私人世界观、人物、设定资料
- 上传/导入的参考正文
- 生成或手写的章节
- 审阅记录与修改建议

这些内容通常属于私有创作资产，默认不会进入 Git 仓库。

本仓库还会忽略：

- `.env` / `.env.*`
- `data/`
- SQLite 数据库文件
- 上传文件和本地参考正文
- `.docx` / `.pdf` 等可能包含私有正文的文档
- 构建产物、依赖目录、缓存和日志

## 示例资料

`examples/` 目录提供的是泛化示例，用来说明目录结构和写法，不包含任何真实项目设定或正文。

你可以参考示例后，在本地应用中创建自己的设定资料；真实资料会保存在 `data/` 下，不应直接提交。

## OpenAI-compatible 服务说明

WriteAI 使用普通 HTTP 请求调用：

```text
POST {OPENAI_BASE_URL}/chat/completions
```

请求格式兼容 OpenAI Chat Completions。你可以使用官方 OpenAI 服务，也可以使用兼容该接口的中转或自部署服务。

如果服务端要求特定模型名，请在应用设置中填写默认模型和备用模型。

## 发布到 GitHub

如果本机没有 GitHub CLI，可以：

1. 在 GitHub 网页创建一个空仓库。
2. 运行项目根目录中的 `publish_to_github.bat`。
3. 按提示粘贴远程仓库 URL。

推送前建议检查：

```bash
git status --ignored --short
git check-ignore -v .env data/app.db
```

确保真实 `.env`、`data/` 和私有资料没有被暂存。

## 开发命令

```bash
# 后端语法检查
python -m compileall app.py backend scripts

# 前端构建
cd frontend
npm run build
```

## License

MIT License. See [LICENSE](LICENSE) for details.
