# Momo Translate for Zotero

兼容 **Zotero 7 ~ 10** 的阅读器划词翻译与 **墨墨背单词（MaiMemo）** 云词本同步插件。

## 核心功能

- **阅读器划词翻译**：基于 Zotero 原生 `renderTextSelectionPopup` 接口，在 PDF / EPUB / 网页快照阅读器中选中英文单词、短语或句子即可弹出轻量卡片（支持亮色/暗色主题自适应）。
- **多引擎翻译与降级链**：
  - 默认内置**免 Key** 混合引擎：单词优先查询有道词典（音标、词性、中文释义与例句），失败时自动降级至 Free Dictionary / Google 翻译 / MyMemory；
  - 设置页可选配置 **OpenAI 兼容接口**（OpenAI / DeepSeek / 通义 / Ollama 等）与 **DeepL API**。
- **学术英语词形还原**：自动修复 PDF 换行连字符（如 `algo-\nrithm → algorithm`），内置不规则动词与高频希腊/拉丁学术复数映射（如 `analyses → analysis`、`criteria → criterion`、`matrices → matrix`、`studied → study`），并保护 `series`/`species`/`basis`/`process`/`focus`/`bias` 等原形词不被误删后缀。
- **墨墨词库校验与云词本去重**：
  - 写入前调用墨墨开放 API `GET /vocabulary` 校验收录状态（带内存缓存），防止符号、拼写错误或公式污染云词本；
  - 若原形与原文均在墨墨词库中，卡片支持点击切换写入目标；
  - 本地维护目标云词本词表缓存（5 分钟 TTL + 手动刷新），实时提示「已在生词本 / + 加入墨墨 / 词库未收录」；
  - 写入时通过**串行异步互斥队列**执行「拉取最新云端内容 → 二次去重 → 安全追加（默认按 `#YYYY-MM-DD` 日期分章节）→ 保留原元数据回写」，避免并发覆盖丢词与触发频控。
- **灵活触发方式**：默认手动点击 `+ 加入墨墨`，也可在设置中开启「自动静默加入生词本」。

## 安装方法

1. 从本仓库构建生成（或下载）`dist/zotero-momo-translate.xpi`；
2. 打开 Zotero，依次点击 **工具 (Tools) → 插件 (Plugins)**；
3. 点击右上角齿轮图标，选择 **Install Plugin From File...**；
4. 选中 `zotero-momo-translate.xpi` 完成安装。

## 获取并配置墨墨 API Token

1. 打开手机端 **墨墨背单词 App**，依次进入：`我的 → 更多设置 → 实验功能 → 开放 API`，复制专属 `Token`；
2. 在 Zotero 中打开 **编辑/Zotero → 设置 → 墨墨划词生词本**；
3. 粘贴 Token（仅保存在你的本地 Zotero 偏好设置中，不会上传到任何第三方），点击 **「测试连接并加载云词本」**；
4. 选择已有目标云词本，或点击 **「新建并选中」** 一键创建专属 `Zotero 论文生词本`。

## 本地开发与构建

```bash
# 安装开发依赖
npm install

# TypeScript 类型检查
npm run typecheck

# 运行单元测试
npm test

# 构建并打包 dist/zotero-momo-translate.xpi
npm run build
```

## 安全说明

请勿将个人墨墨 API Token 或任何翻译 API Key 写入源代码或提交至 Git 仓库。所有密钥均由 Zotero 偏好设置 `extensions.zotero.momoTranslate.*` 在运行时管理。
