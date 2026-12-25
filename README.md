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

## 二、如何共享给他人使用

### 1. 仅共享浏览、引用与下载（推荐对外公开方式）
由于本仓库已设置为 **Public** 并开启了 **GitHub Pages**：
- 直接把在线图库地址发给他人：<https://half-lang.github.io/better-paper-image/>
- 他人**无需注册或登录 GitHub**，即可搜索预览全部图片、一键复制外链/Markdown、以及一键下载原图。

### 2. 共享给熟人/团队成员一起上传图片（最安全推荐）
进入仓库 `Settings` → `Collaborators` → 点击 **Add people**，输入对方的 GitHub 用户名邀请为协作者。对方接受邀请后：
- 可直接用自己的账号在 GitHub 网页上传；
- 或生成自己的 **Fine-grained Personal Access Token**（仅勾选本仓库 `Contents: Read and write`），填入在线网页端或 PicGo / PicList 即可上传。

### 3. 给没有 GitHub 账号的团队成员分发受限上传凭证（仅限可信小范围）
如果你希望免加协作者，可前往 GitHub `Settings` → `Developer settings` → `Personal access tokens` → `Fine-grained tokens` 创建一个**仅限本仓库**的 Token：
- Repository access：选择 **Only select repositories** → `better-paper-image`
- Permissions → Repository permissions → **Contents**：设为 `Read and write`
- 设置合理过期时间（如 30/90 天），发给可信成员粘贴到网页端「上传配置」或 PicGo 中使用。
- ⚠️ **切勿**把 Token 写进代码或公开群聊，避免被滥用或误删图片；随时可在 GitHub 后台一键吊销。

### 4. 面向公开社区征集图片
任意 GitHub 用户都可以 Fork 本仓库，向 `images/` 目录添加图片后发起 **Pull Request**，由仓库管理员审核合并即可自动同步到在线图库。

---

## 三、便捷上传图片的方法

### 方法 1：在线网页端（免装软件，支持新建目录、整理与 Ctrl+V 粘贴截图）
1. 打开 <https://half-lang.github.io/better-paper-image/>
2. 点击右上角 **上传配置 (Token)**，填入具有本仓库写入权限的 Token（仅保存在本地浏览器）。
3. 点击 **+ 新建目录** 创建分类目录（支持多级路径如 `cvpr2026/ablation` 或中文目录名），点击目录标签即可一键筛选并设为默认上传目录；已有图片也可点击 **移动** 按钮归档到其他目录。
4. 拖拽图片、点击选择，或直接按 `Ctrl + V` 粘贴截图，上传完成后即可一键复制 CDN / Markdown 链接。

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
