/**
 * Better Paper Image — Cloudflare Worker Backend Proxy
 *
 * 权限模型：
 * - 所有人（无需登录/Token）：查看实时列表、上传图片（防覆盖）、新建目录、移动整理图片
 * - 仅管理员（需匹配 ADMIN_PASSWORD）：删除图片、删除空目录
 *
 * 环境变量（在 Cloudflare Workers -> Settings -> Variables and Secrets 中配置）：
 * - GITHUB_TOKEN   (Secret, 必填): 仅授予 half-lang/better-paper-image 仓库 Contents: Read and write 的 Fine-grained PAT
 * - ADMIN_PASSWORD (Secret, 必填): 管理员删除密码（仅你自己知道）
 * - GITHUB_OWNER   (可选, 默认 "half-lang")
 * - GITHUB_REPO    (可选, 默认 "better-paper-image")
 * - GITHUB_BRANCH  (可选, 默认 "main")
 * - ALLOWED_ORIGIN (可选, 默认 "*")
 * - UPLOAD_PASSCODE (可选, 留空则对所有人开放；设置后上传/建目录/移动需填写该口令)
 */

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif']);
const ROOT_DIR = 'images';
const LIKES_BRANCH = 'likes-data';
const LIKES_FILE = 'likes.json';
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Password, X-Upload-Passcode',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(data, status, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(env),
    },
  });
}

function safeEqual(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  const len = Math.max(s1.length, s2.length);
  let diff = s1.length ^ s2.length;
  for (let i = 0; i < len; i++) {
    diff |= (s1.charCodeAt(i) || 0) ^ (s2.charCodeAt(i) || 0);
  }
  return diff === 0 && s1.length > 0;
}

function normalizePath(raw) {
  return String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

function validateRelativeFolder(folder) {
  if (!folder) return { ok: true, path: '' };
  const segs = folder.split('/');
  for (const seg of segs) {
    if (!seg || seg === '.' || seg === '..') {
      return { ok: false, error: '目录不能包含 . 或 .. 路径段' };
    }
    if (/[?#%*:"<>|]/.test(seg)) {
      return { ok: false, error: '目录包含非法字符' };
    }
  }
  return { ok: true, path: folder };
}

function sanitizeFilename(name) {
  const base = String(name || '').split('/').pop().split('\\').pop();
  const clean = base.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
  return clean || `image_${Date.now()}.png`;
}

function encodeGitHubPath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function getRepoConfig(env) {
  return {
    owner: env.GITHUB_OWNER || 'half-lang',
    repo: env.GITHUB_REPO || 'better-paper-image',
    branch: env.GITHUB_BRANCH || 'main',
    token: env.GITHUB_TOKEN || '',
  };
}

async function ghFetch(cfg, path, options = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'better-paper-image-worker',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }
  return { ok: res.ok, status: res.status, data };
}

function checkPublicPasscode(request, env) {
  const required = env.UPLOAD_PASSCODE || '';
  if (!required) return true;
  const provided = request.headers.get('X-Upload-Passcode') || '';
  return safeEqual(provided, required);
}

function checkAdmin(request, env) {
  const adminPwd = env.ADMIN_PASSWORD || '';
  if (!adminPwd) return { ok: false, error: '服务端尚未配置 ADMIN_PASSWORD 环境变量' };
  const provided = request.headers.get('X-Admin-Password') || '';
  if (!safeEqual(provided, adminPwd)) {
    return { ok: false, error: '管理员密码错误，仅管理员可执行删除操作' };
  }
  return { ok: true };
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64ToUtf8(b64) {
  const bin = atob(String(b64 || '').replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function ensureLikesBranch(cfg) {
  const refRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${LIKES_BRANCH}`);
  if (refRes.ok) return true;
  const mainRef = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodeURIComponent(cfg.branch)}`);
  if (!mainRef.ok || !mainRef.data?.object?.sha) return false;
  const createRef = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/refs`, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/heads/${LIKES_BRANCH}`, sha: mainRef.data.object.sha }),
  });
  return createRef.ok || createRef.status === 422;
}

async function readLikes(cfg) {
  const r = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${LIKES_FILE}?ref=${encodeURIComponent(LIKES_BRANCH)}`);
  if (!r.ok) {
    if (r.status === 404) return { ok: true, likes: {}, sha: null };
    return { ok: false, status: r.status, error: r.data?.message || `读取点赞数据失败 (${r.status})` };
  }
  try {
    const parsed = JSON.parse(base64ToUtf8(r.data?.content || '') || '{}');
    const likes = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    return { ok: true, likes, sha: r.data?.sha || null };
  } catch {
    return { ok: true, likes: {}, sha: r.data?.sha || null };
  }
}

async function mutateLikes(cfg, mutator, commitMessage = 'chore: update likes') {
  await ensureLikesBranch(cfg);
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await readLikes(cfg);
    if (!cur.ok) return cur;
    const nextLikes = { ...cur.likes };
    if (mutator(nextLikes) === false) return { ok: true, likes: nextLikes };
    const putRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${LIKES_FILE}`, {
      method: 'PUT',
      body: JSON.stringify({
        message: commitMessage,
        content: utf8ToBase64(JSON.stringify(nextLikes, null, 2) + '\n'),
        branch: LIKES_BRANCH,
        ...(cur.sha ? { sha: cur.sha } : {}),
      }),
    });
    if (putRes.ok) return { ok: true, likes: nextLikes };
    if (putRes.status !== 409 && putRes.status !== 422) {
      return { ok: false, status: putRes.status, error: putRes.data?.message || `保存点赞失败 (${putRes.status})` };
    }
  }
  return { ok: false, status: 409, error: '点赞并发冲突，请稍后重试' };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const cfg = getRepoConfig(env);

    // Health & capability status
    if (request.method === 'GET' && (pathname === '/' || pathname === '/api/status')) {
      return jsonResponse({
        ok: true,
        configured: Boolean(cfg.token),
        adminConfigured: Boolean(env.ADMIN_PASSWORD),
        requiresUploadPasscode: Boolean(env.UPLOAD_PASSCODE),
        owner: cfg.owner,
        repo: cfg.repo,
        branch: cfg.branch,
        maxUploadBytes: MAX_UPLOAD_BYTES,
      }, 200, env);
    }

    if (!cfg.token) {
      return jsonResponse({ error: '服务端尚未配置 GITHUB_TOKEN 环境变量' }, 500, env);
    }

    // Real-time list of images and folders
    if (request.method === 'GET' && pathname === '/api/list') {
      const r = await ghFetch(
        cfg,
        `/repos/${cfg.owner}/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`
      );
      if (!r.ok) {
        return jsonResponse({ error: r.data?.message || `GitHub API ${r.status}` }, r.status, env);
      }
      const tree = r.data?.tree || [];
      const folders = tree
        .filter(n => n.type === 'tree' && n.path.startsWith(`${ROOT_DIR}/`))
        .map(n => n.path.slice(ROOT_DIR.length + 1))
        .filter(Boolean)
        .sort();

      const images = tree
        .filter(n => n.type === 'blob' && n.path.startsWith(`${ROOT_DIR}/`))
        .filter(n => IMAGE_EXTS.has((n.path.split('.').pop() || '').toLowerCase()))
        .map(n => {
          const parts = n.path.split('/');
          const name = parts[parts.length - 1];
          const folder = parts.slice(1, -1).join('/');
          return {
            name,
            path: n.path,
            folder,
            size: n.size || 0,
            ext: (name.split('.').pop() || '').toLowerCase(),
            updatedAt: '',
          };
        })
        .reverse();

      return jsonResponse({ ok: true, folders, images, count: images.length }, 200, env);
    }

    // Get all like counts
    if (request.method === 'GET' && pathname === '/api/likes') {
      const r = await readLikes(cfg);
      if (!r.ok) return jsonResponse({ error: r.error }, r.status || 500, env);
      return jsonResponse({ ok: true, likes: r.likes }, 200, env);
    }

    // Admin login check
    if (request.method === 'POST' && pathname === '/api/admin-check') {
      const auth = checkAdmin(request, env);
      if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, 403, env);
      return jsonResponse({ ok: true }, 200, env);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Not Found' }, 404, env);
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: '无效的 JSON 请求体' }, 400, env);
    }

    // Public Like / Unlike
    if (pathname === '/api/like') {
      const imgPath = normalizePath(body.path);
      if (!imgPath.startsWith(`${ROOT_DIR}/`)) {
        return jsonResponse({ error: '仅支持对 images/ 目录内的图片点赞' }, 400, env);
      }
      const ext = (imgPath.split('.').pop() || '').toLowerCase();
      if (!IMAGE_EXTS.has(ext)) {
        return jsonResponse({ error: '无效的图片路径' }, 400, env);
      }
      const delta = body.action === 'unlike' ? -1 : 1;
      const r = await mutateLikes(
        cfg,
        (likes) => {
          const prev = Number(likes[imgPath]) || 0;
          const next = Math.max(0, prev + delta);
          if (next === 0) delete likes[imgPath];
          else likes[imgPath] = next;
          return true;
        },
        `${delta > 0 ? 'like' : 'unlike'}: ${imgPath}`
      );
      if (!r.ok) return jsonResponse({ error: r.error }, r.status || 500, env);
      return jsonResponse({ ok: true, path: imgPath, count: Number(r.likes[imgPath]) || 0, likes: r.likes }, 200, env);
    }

    // Public Upload (anti-overwrite)
    if (pathname === '/api/upload') {
      if (!checkPublicPasscode(request, env)) {
        return jsonResponse({ error: '上传口令错误' }, 403, env);
      }
      const folderNorm = normalizePath(body.folder);
      const vf = validateRelativeFolder(folderNorm);
      if (!vf.ok) return jsonResponse({ error: vf.error }, 400, env);

      const safeName = sanitizeFilename(body.filename);
      const ext = (safeName.split('.').pop() || '').toLowerCase();
      if (!IMAGE_EXTS.has(ext)) {
        return jsonResponse({ error: `不支持的文件格式：.${ext}` }, 400, env);
      }

      const content = String(body.content || '').replace(/\s+/g, '');
      if (!content) return jsonResponse({ error: '图片内容为空' }, 400, env);

      const approxBytes = Math.floor((content.length * 3) / 4);
      if (approxBytes > MAX_UPLOAD_BYTES) {
        return jsonResponse({ error: `图片过大（上限 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB）` }, 413, env);
      }

      const addPrefix = body.addPrefix !== false;
      const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
      const rand = Math.random().toString(36).slice(2, 6);
      const finalName = addPrefix ? `${stamp}_${rand}_${safeName}` : safeName;
      const fullPath = vf.path ? `${ROOT_DIR}/${vf.path}/${finalName}` : `${ROOT_DIR}/${finalName}`;

      // PUT without sha strictly prevents overwriting existing files
      const r = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(fullPath)}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: `upload(public): ${fullPath}`,
          content,
          branch: cfg.branch,
        }),
      });

      if (!r.ok) {
        if (r.status === 422) {
          return jsonResponse({ error: '同名图片已存在，请勾选「自动加时间戳防重名」后重试（公开上传禁止覆盖已有图片）' }, 409, env);
        }
        return jsonResponse({ error: r.data?.message || `上传失败 (${r.status})` }, r.status, env);
      }

      return jsonResponse({
        ok: true,
        name: finalName,
        path: fullPath,
        folder: vf.path,
        size: approxBytes,
      }, 201, env);
    }

    // Public Create Folder
    if (pathname === '/api/folder') {
      if (!checkPublicPasscode(request, env)) {
        return jsonResponse({ error: '上传口令错误' }, 403, env);
      }
      const folderNorm = normalizePath(body.folder);
      if (!folderNorm) return jsonResponse({ error: '目录名称不能为空' }, 400, env);
      const vf = validateRelativeFolder(folderNorm);
      if (!vf.ok) return jsonResponse({ error: vf.error }, 400, env);

      const gitkeepPath = `${ROOT_DIR}/${vf.path}/.gitkeep`;
      const r = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(gitkeepPath)}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: `chore(public): create folder ${ROOT_DIR}/${vf.path}`,
          content: '',
          branch: cfg.branch,
        }),
      });

      if (!r.ok && r.status !== 422) {
        return jsonResponse({ error: r.data?.message || `创建目录失败 (${r.status})` }, r.status, env);
      }
      return jsonResponse({ ok: true, folder: vf.path, existed: r.status === 422 }, 200, env);
    }

    // Public Move / Organize Image (copy first, delete old only on success, no overwrite)
    if (pathname === '/api/move') {
      if (!checkPublicPasscode(request, env)) {
        return jsonResponse({ error: '上传口令错误' }, 403, env);
      }
      const oldPath = normalizePath(body.oldPath);
      const destFolderNorm = normalizePath(body.destFolder);
      const vf = validateRelativeFolder(destFolderNorm);
      if (!vf.ok) return jsonResponse({ error: vf.error }, 400, env);

      if (!oldPath.startsWith(`${ROOT_DIR}/`)) {
        return jsonResponse({ error: '仅允许移动 images/ 目录内的图片' }, 400, env);
      }
      const fileName = oldPath.split('/').pop();
      const ext = (fileName.split('.').pop() || '').toLowerCase();
      if (!IMAGE_EXTS.has(ext)) {
        return jsonResponse({ error: '仅允许移动图片文件' }, 400, env);
      }

      const newPath = vf.path ? `${ROOT_DIR}/${vf.path}/${fileName}` : `${ROOT_DIR}/${fileName}`;
      if (newPath === oldPath) {
        return jsonResponse({ error: '目标目录与当前目录相同' }, 400, env);
      }

      // 1. Read original file metadata & content
      const getRes = await ghFetch(
        cfg,
        `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(oldPath)}?ref=${encodeURIComponent(cfg.branch)}`
      );
      if (!getRes.ok) {
        return jsonResponse({ error: getRes.data?.message || `原图片不存在 (${getRes.status})` }, getRes.status, env);
      }
      const sha = getRes.data?.sha;
      let base64 = String(getRes.data?.content || '').replace(/\s+/g, '');
      if (!base64 && sha) {
        const blobRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/blobs/${sha}`);
        if (!blobRes.ok) {
          return jsonResponse({ error: `读取原图数据失败 (${blobRes.status})` }, blobRes.status, env);
        }
        base64 = String(blobRes.data?.content || '').replace(/\s+/g, '');
      }
      if (!base64) return jsonResponse({ error: '无法读取原图片内容' }, 500, env);

      // 2. Create at destination (without sha -> refuses overwriting existing file)
      const putRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(newPath)}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: `move(public): ${oldPath} -> ${newPath}`,
          content: base64,
          branch: cfg.branch,
        }),
      });
      if (!putRes.ok) {
        if (putRes.status === 422) {
          return jsonResponse({ error: '目标目录已存在同名图片，已取消移动以防覆盖' }, 409, env);
        }
        return jsonResponse({ error: putRes.data?.message || `写入新路径失败 (${putRes.status})` }, putRes.status, env);
      }

      // 3. Remove original path
      const delRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(oldPath)}`, {
        method: 'DELETE',
        body: JSON.stringify({
          message: `move(public): remove old ${oldPath}`,
          sha,
          branch: cfg.branch,
        }),
      });
      if (!delRes.ok) {
        return jsonResponse({ error: `新路径已创建，但清理原文件失败：${delRes.data?.message || delRes.status}` }, 500, env);
      }

      await mutateLikes(cfg, (likes) => {
        if (!likes[oldPath]) return false;
        likes[newPath] = (Number(likes[newPath]) || 0) + (Number(likes[oldPath]) || 0);
        delete likes[oldPath];
        return true;
      }, `move likes: ${oldPath} -> ${newPath}`).catch(() => {});

      return jsonResponse({ ok: true, oldPath, newPath, folder: vf.path }, 200, env);
    }

    // Admin-Only Delete (image or empty folder)
    if (pathname === '/api/delete') {
      const auth = checkAdmin(request, env);
      if (!auth.ok) return jsonResponse({ error: auth.error }, 403, env);

      const targetPath = normalizePath(body.path);
      if (!targetPath.startsWith(`${ROOT_DIR}/`) || targetPath === `${ROOT_DIR}/.gitkeep`) {
        return jsonResponse({ error: '仅允许删除 images/ 下的图片或子目录占位文件' }, 400, env);
      }

      const fileName = targetPath.split('/').pop();
      const ext = (fileName.split('.').pop() || '').toLowerCase();
      if (fileName !== '.gitkeep' && !IMAGE_EXTS.has(ext)) {
        return jsonResponse({ error: '仅允许删除图片文件或 .gitkeep' }, 400, env);
      }

      const getRes = await ghFetch(
        cfg,
        `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(targetPath)}?ref=${encodeURIComponent(cfg.branch)}`
      );
      if (!getRes.ok) {
        return jsonResponse({ error: getRes.data?.message || `目标文件不存在 (${getRes.status})` }, getRes.status, env);
      }

      const delRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(targetPath)}`, {
        method: 'DELETE',
        body: JSON.stringify({
          message: `delete(admin): ${targetPath}`,
          sha: getRes.data.sha,
          branch: cfg.branch,
        }),
      });
      if (!delRes.ok) {
        return jsonResponse({ error: delRes.data?.message || `删除失败 (${delRes.status})` }, delRes.status, env);
      }

      await mutateLikes(cfg, (likes) => {
        if (!likes[targetPath]) return false;
        delete likes[targetPath];
        return true;
      }, `cleanup likes: ${targetPath}`).catch(() => {});

      return jsonResponse({ ok: true, deleted: targetPath }, 200, env);
    }

    return jsonResponse({ error: 'Not Found' }, 404, env);
  },
};
