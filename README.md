# 行笺 · 本机旅行助手

在本机双击 **启动行笺.cmd**，用浏览器访问 http://127.0.0.1:8765/ 。运行期间保持启动窗口打开，用 Ctrl+C 停止。已有服务时双击会重新打开页面。

## 第一次使用

- 点击“新建行程”，选一张灵感卡修改示例，或直接输入目的地、日期、预算和偏好。按 Enter 发送，Shift+Enter 换行。明确要求“规划并保存”时，助手会生成行程单。后续可以在同一趟行程里要求修改。
- 行程生成后，展开“工具记录与引用”可以核对检索结果，行程单右上角可下载 Markdown。
- “旅行偏好”按行程隔离，可直接保存或撤回兴趣、步行上限与预算。通过聊天说“这次请记住我喜欢历史建筑”时，核对候选卡片后点“确认保存”。只有确认操作写入偏好。开启新对话会保留同一行程的偏好与行程单。
- 输入框下方可以切换联网搜索、高德地图和本地检索方法。打开工具允许模型按需调用。首次使用语义模型可能需要等待加载。知识库是杭州、苏州的指南快照。行程与票价、营业、预约等信息需结合日期核实。
- 行程、对话和偏好放在 data/。每趟旅行的目录包含 trip.json 与保存后的 itinerary.md。偏好按行程编号保存在 data/preferences.sqlite。撤回会留存版本记录。文件仅保存在本机，生成时会把相关对话、偏好和工具结果提交给配置的模型，联网查询按需发给 Tavily 或高德。本项目面向单人本机使用。

## 配置和迁移

将 `.env.example` 复制为 `.env`，填写自己的模型地址、模型名和密钥。模型服务需支持工具调用。高德地图与 Tavily 搜索密钥可选。修改后重启，行程和偏好保存在本地 `data/`。

在新电脑上使用 64 位 Python 3.13，进入本目录执行

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-mcp-lock.txt -r requirements-retrieval-lock.txt
```

未下载语义模型时可使用 BM25。需要混合检索和重排时，先在本机 Hugging Face 默认缓存准备 retrieval.py 记录的 BGE 和 MiniLM 固定版本，启动时会自动识别。首次运行还需要 tiktoken 的 cl100k_base 缓存或联网下载。

## 代码入口

- server.py 管理本机接口、行程状态、任务进度与偏好确认。
- agent.py 组织工具调用、检索、上下文预算与行程回读。plugins/maps.py 接入高德 MCP。
- knowledge.py、retrieval.py、fusion.py 负责来源回读和排序。memory_review.py 与 memory.py 负责候选、确认和版本选择。
- static/ 存放网页及本地图片，页面使用 Lucide 图标。

## 来源与许可

基于 Datawhale How-Agentic 第四章代码改编，版本为 `755e8b4320c91bc37058404f77ece517f56188ca`。本项目增加本机网页、行程管理和工具执行反馈，沿用 [CC BY-NC-SA 4.0](LICENSE.txt)。[上游第四章](https://github.com/datawhalechina/how-agentic/tree/755e8b4320c91bc37058404f77ece517f56188ca/code/chapter04)

杭州和苏州指南来自维基导游贡献者，按 CC BY-SA 4.0 提供，出处、作者及版本见 [来源记录](knowledge/sources.json)。Lucide 许可见 [图标许可](static/lucide-LICENSE.txt)。插画与目的地图片由 AI 生成，仅作旅行灵感展示。
