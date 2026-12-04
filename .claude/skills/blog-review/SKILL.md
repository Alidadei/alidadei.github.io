---
name: blog-review
description: 在本博客仓库写稿、改稿、审稿、精修文章或预览草稿时自动使用（包括用户说「一起写/改这篇博客」「帮我审稿」「用批注改文章」「开个预览看看」）。通过 Astro 真实构建 + annotatable inject/regen 保留 100% 现有博客样式，把浏览器批注直接改回 src/content/posts/ 下的 Markdown 源文件。
---

# 博客批注审稿（保持博客原样式）

用户不会告诉你用哪个命令；只要是在本仓库协作写/改某篇文章，就按下面流程主动做。

## 铁律
- **严禁**用 `annotatable md` / `annotatable new` 生成文章审稿页（会换成批注工具自己的样式）。必须走 `npm run review -- <slug>`：它用 Astro 按博客真实样式构建，再只注入悬浮批注层。
- 不要往任何 `AGENTS.md` 写批注规则。`.review/` 已被 gitignore，不提交、不部署。

## 1. 启动审稿
1. 运行 `npm run review -- <slug>`。
   - `<slug>` 可以是文件名（不带 .md）或 `src/content/posts/<lang>/xxx.md` 路径；英文文章加 `--lang en`。
   - 用户没说哪篇：不带参数，自动选最近修改的文章。`draft: true` 草稿同样支持。
   - 只想复用上次构建：加 `--no-build`。
2. 按 `annotatable-html` 技能：起或复用 `annotatable serve .review --port 0`，把 `http://127.0.0.1:<port>/<slug>.html` 发给用户，并按当前宿主后台挂 `annotatable poll .review/<slug>.html`。

## 2. 收到批注后的闭环
1. `annotatable read .review/<slug>.html` 读待回应批注。
2. 疑问/讨论：直接 `annotatable reply` 回复。
3. 要求改正文：**直接改源文件** `src/content/posts/<lang>/<slug>.md`（遵守 `docs/技术博客排版规范.md`），不要把 `.review/` 里的 HTML 当正文来源。
4. 改完再运行 `npm run review -- <slug>`：自动重建，并走 `annotatable regen --go` 保留所有批注与对话，随后做锚点审计；有 LOST/DRIFT 用 `annotatable anchors .review/<slug>.html --fix <id> --quote "新原句"` 重挂。
   - 退出码 3 = 用户正在浏览器里编辑，等其收笔再重试，不要 `--force`。
5. `annotatable reply` 简述改了什么，然后重新挂起 poll。
