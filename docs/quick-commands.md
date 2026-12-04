# 常用快捷命令

所有命令在项目根目录执行（Node >= 22.12.0）。

---

## 最常用（写文章 & 预览 & 上线）

| 命令 | 做什么 | 说明 |
|---|---|---|
| `npm run dev:named` | **写文章 & 本地预览** | 固定打开 `http://blog.localhost`（自带「＋ 写新文章」「✍️ 编辑本文」，自动豁免锁站；代理不可用时自动退回普通端口） |
| `npm run review -- <slug>` | **批注叫 Agent 改稿** | 按博客原样式构建（含草稿）并加批注层；平时直接喊 Agent 帮你开就行，或在写作页点「💬 批注叫 Agent 改」 |
| `npm run build` | **上线前检查** | 完整构建 `dist/`，全绿后直接 `git push` 即自动部署到 GitHub Pages |
| `npm run preview` | **预览线上效果** | 跑在 `dist/` 上（需先 `build`）。锁站期间只见 07 星球，按 F12 控制台跑 `localStorage.setItem('cms_owner_at', Date.now())` 刷新可看全站 |
| `npm run cms` | **改分类 / 标签** | 交互式菜单；重命名分类 slug 时自动同步文章并补旧链接重定向 |

> 新电脑拉取仓库后先跑一次 `npm install`。端口被占被卡住时可用 `npx kill-port 4321`。

---

## 手机端 / 在线管理后台

- 入口：`https://alidadei.github.io/zh/admin/`（GitHub 白名单登录）
- 可直接用 Vditor 写改文章、传图、切换 **「🔒 站点开关」**（对外一键隐藏/开放）。
- 登过后台的手机或浏览器，在任意已发布文章页都会出现 **「✍️ 编辑本文」**，点开直接改。
- 在线修改会直接 commit 到 `master`，回本地继续写之前先 `git pull`。

---

## 常用文件位置

| 内容 | 路径 |
|---|---|
| 博客文章（Markdown） | `src\content\posts\zh\` |
| 博客配图 | `public\images\posts\`（Markdown 里写 `../../../../public/images/posts/xxx.png`，Typora 和线上通用） |
| 关于页正文 | `src\content\about\` |
| 项目卡片 & 详情页 | `src\content\portfolio\`（卡片）+ `public\portfolio\`（点开详情 HTML） |
| 站点配置 / 邮箱 / 导航 | `src\data\site.ts` |
| 每日一句 / 友链 / 分类 / 知识树 | `src\data\quotes.json`、`friends.json`、`categories.json`、`knowledge.json` |

### 图注模板

```html
<figure style="text-align: center;">
  <img src=" " style="width: 60%; max-width: 360px; margin: 1.5em auto 0.5em;" />
  <figcaption style="font-size: 0.9em; color: #777;"> 这是图注 </figcaption>
</figure>
```

---

## 偶尔用到

| 命令 | 作用 |
|---|---|
| `npm run favicon -- <源图>` | 换网站图标并自动递增 `?v` 清缓存 |
| `npm run avatar -- <源图>` | 换关于页头像（自动适配透明 PNG / JPG） |
| `npm run compress-posts` | 压缩 `public/images/posts/` 下大图（加 `-- --webp` 转 WebP 并自动改引用） |
| `npm run thumbs` | 换了项目图后刷新 `public/images/thumbs/` 缩略图 |
