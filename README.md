# Better Paper Image 共享图床

基于 **GitHub + GitHub Pages + jsDelivr CDN** 搭建的公开共享图床，适用于学术论文配图、Markdown 笔记、博客与团队图片协作。

- **在线图库 & 网页上传入口**：<https://half-lang.github.io/better-paper-image/>
- **GitHub 仓库地址**：<https://github.com/half-lang/better-paper-image>

---

## 一、图片外链格式

图片上传到 `images/` 目录后，可通过以下三种方式访问（以 `images/2026/12/demo.png` 为例）：

| 渠道 | URL 模板 | 适用场景 |
| --- | --- | --- |
| **jsDelivr CDN（国内推荐）** | `https://cdn.jsdelivr.net/gh/half-lang/better-paper-image@main/images/2026/12/demo.png` | 全球/国内访问快，Markdown / 博客首选 |
| **GitHub Pages 直链** | `https://half-lang.github.io/better-paper-image/images/2026/12/demo.png` | 稳定免缓存延迟，适合刚上传的新图 |
| **GitHub Raw 原链** | `https://raw.githubusercontent.com/half-lang/better-paper-image/main/images/2026/12/demo.png` | 原始文件直连 |

---

## 二、开放给所有人使用（所有人可上传/下载/管理，仅管理员可删除）

由于静态网页不能直接暴露你的 GitHub Token（会被 GitHub 自动吊销且任何人都可能误删仓库），仓库已内置**免费无服务器权限代理**，支持以下两种免费部署方式：

### 方案 A（推荐）：Cloudflare Workers（免费 10 万次/天，支持单图最高 15 MB）
1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create Worker**。
2. 将本仓库 `worker/worker.js` 的内容粘贴进去并部署，记下分配的 Worker URL（如 `https://better-paper-image-proxy.xxx.workers.dev`）。
3. 在该 Worker 的 `Settings` → `Variables and Secrets` 添加两个 **Secret** 环境变量：
   - `GITHUB_TOKEN`：仅授予 `half-lang/better-paper-image` 仓库 `Contents: Read and write` 权限的 Fine-grained PAT
   - `ADMIN_PASSWORD`：你自己设置的管理员删除密码
4. 将 Worker URL 填入 `index.html` 中的 `defaultApiBase` 并推送即可：
   - **所有访客**打开 `https://half-lang.github.io/better-paper-image/` **无需登录、无需 Token**，即可直接上传、新建目录、移动图片整理、一键下载。
   - **仅你本人**点击右上角 **管理员登录** 输入 `ADMIN_PASSWORD` 后才能删除图片或空目录；普通用户调用删除接口会被后端直接拦截（`403`）。

### 方案 B（最省事）：Vercel 一键导入（用 GitHub 账号直接登录）
1. 打开 [Vercel](https://vercel.com/) 用 GitHub 登录 → **Add New Project** → 导入 `half-lang/better-paper-image`。
2. 在 **Environment Variables** 中添加：
   - `GITHUB_TOKEN`（Fine-grained PAT，需勾选 `better-paper-image` 且 `Contents: Read and write`）
   - `ADMIN_PASSWORD`（你的管理员删除密码）
3. 点击 **Deploy**，部署完成后直接把 Vercel 生成的网址分享给大家即可（前端与 `/api/*` 自动同源联动，无需修改代码；单图上限约 3.2 MB）。

### 常见报错排查：`Resource not accessible by personal access token`
原因：创建的 Fine-grained PAT 缺少仓库写入权限。请到 GitHub `Settings` → `Developer settings` → `Personal access tokens` → `Fine-grained tokens` 确认：
1. **Repository access** 必须选中 `half-lang/better-paper-image`；
2. **Repository permissions** → **Contents** 必须设为 **`Read and write`**（不能是 Read-only 或 No access）。

---

## 三、便捷上传图片的方法

### 方法 1：在线网页端（免装软件，支持自动压缩、新建目录、点赞排行与 Ctrl+V 粘贴）
1. 打开你的 Vercel 共享图床网址（或 <https://half-lang.github.io/better-paper-image/>）。
2. **上传前智能自动压缩**：默认开启「智能压缩（> 2.8 MB 自动转高画质 WebP）」，可将 5–20 MB 的高清论文 PNG 无感压缩至 1–2 MB 以内再上传，轻松绕过 Vercel 4.5 MB 接口限制且显著提升图片加载速度（SVG/GIF 自动保留原格式）；也可切换为「始终转 WebP」或「原图直传」。
3. **目录整理**：点击 **+ 新建目录** 创建分类目录（支持多级路径与中文目录名），已有图片可点击 **移动** 跨目录归档（点赞数自动随图片迁移）。
4. **点赞与热门排行榜**：所有人均可给喜欢的图片点赞，数据持久化存储在独立分支 `likes-data` 的 `likes.json` 中（不污染 `main` 提交记录、无需额外数据库），页面顶部自动展示 **🔥 Top 10 热门排行榜** 并支持按点赞数排序筛选。

### 方法 2：PicGo / PicList 客户端（写论文/Markdown 最顺手）
下载 [PicList](https://piclist.cn/) 或 [PicGo](https://molunerfinn.com/PicGo/)，在「图床设置 → GitHub」中填写：
- **设定仓库名**：`half-lang/better-paper-image`
- **设定分支名**：`main`
- **设定 Token**：你的 GitHub Token
- **设定存储路径**：`images/`（建议勾选按时间/时间戳重命名）
- **设定自定义域名**：`https://cdn.jsdelivr.net/gh/half-lang/better-paper-image@main`（或 `https://half-lang.github.io/better-paper-image`）

配置后即可在 Typora / Obsidian / VS Code 中实现**截图粘贴自动上传并替换为外链**。

### 方法 3：GitHub 网页直接上传
进入 [images/ 目录](https://github.com/half-lang/better-paper-image/tree/main/images) → 点击右上角 `Add file` → `Upload files` → 拖拽图片并提交 `Commit changes`。每次推送后 GitHub Actions 会自动刷新图库索引 `manifest.json`。

### 方法 4：Git 命令行批量上传
```bash
git clone https://github.com/half-lang/better-paper-image.git
cd better-paper-image
# 将图片复制到 images/ 下
git add images/
git commit -m "upload: add paper figures"
git push
```

---

## 四、便捷下载图片的方法

1. **单张下载**：打开在线图库 <https://half-lang.github.io/better-paper-image/>，搜索定位图片后点击 **下载** 按钮即可保存原图。
2. **命令行下载单图**：
   ```bash
   curl -LO https://cdn.jsdelivr.net/gh/half-lang/better-paper-image@main/images/2026/12/demo.png
   ```
3. **一键打包下载全部图片**：
   - 浏览器直接下载全仓 ZIP：<https://github.com/half-lang/better-paper-image/archive/refs/heads/main.zip>
   - 或使用 Git 拉取/增量同步：
     ```bash
     git clone --depth 1 https://github.com/half-lang/better-paper-image.git
     ```

---

## 五、使用注意事项

- **隐私提醒**：本仓库为**公开仓库**，请勿上传涉密数据、未公开敏感材料或私人证件照。
- **单图大小**：jsDelivr CDN 单文件上限约 **20 MB**，GitHub 单文件上限为 **100 MB**，建议论文图片控制在 10 MB 以内（推荐使用 PNG/WebP/SVG）。
- **仓库容量**：GitHub 建议单仓库总容量控制在 **1 GB** 以内（硬上限 5 GB），大批量高清原图建议适度压缩。
