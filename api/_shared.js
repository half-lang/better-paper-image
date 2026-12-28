const crypto = require('crypto');

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif']);
const ROOT_DIR = 'images';
const LIKES_BRANCH = 'likes-data';
const LIKES_FILE = 'likes.json';
const MAX_UPLOAD_BYTES = 3.2 * 1024 * 1024; // ~3.2 MB (within Vercel 4.5 MB JSON body limit)

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Password, X-Upload-Passcode');
}

function sendJson(res, status, data) {
  setCors(res);
  res.status(status).json(data);
}

async function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function safeEqual(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (!s1 || !s2) return false;
  const h1 = crypto.createHash('sha256').update(s1).digest();
  const h2 = crypto.createHash('sha256').update(s2).digest();
  return crypto.timingSafeEqual(h1, h2);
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
  for (const seg of folder.split('/')) {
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

function getRepoConfig() {
  return {
    owner: process.env.GITHUB_OWNER || 'half-lang',
    repo: process.env.GITHUB_REPO || 'better-paper-image',
    branch: process.env.GITHUB_BRANCH || 'main',
    token: process.env.GITHUB_TOKEN || '',
  };
}

async function ghFetch(cfg, path, options = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'better-paper-image-vercel',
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

function checkPublicPasscode(req) {
  const required = process.env.UPLOAD_PASSCODE || '';
  if (!required) return true;
  return safeEqual(req.headers['x-upload-passcode'], required);
}

function checkAdmin(req) {
  const adminPwd = process.env.ADMIN_PASSWORD || '';
  if (!adminPwd) return { ok: false, error: '服务端尚未配置 ADMIN_PASSWORD 环境变量' };
  if (!safeEqual(req.headers['x-admin-password'], adminPwd)) {
    return { ok: false, error: '管理员密码错误，仅管理员可执行删除操作' };
  }
  return { ok: true };
}

async function ensureLikesBranch(cfg) {
  const refRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${LIKES_BRANCH}`);
  if (refRes.ok) return true;

  // Create likes-data branch from main HEAD if missing
  const mainRef = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodeURIComponent(cfg.branch)}`);
  if (!mainRef.ok || !mainRef.data?.object?.sha) return false;

  const createRef = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/refs`, {
    method: 'POST',
    body: JSON.stringify({
      ref: `refs/heads/${LIKES_BRANCH}`,
      sha: mainRef.data.object.sha,
    }),
  });
  return createRef.ok || createRef.status === 422;
}

async function readLikes(cfg) {
  const r = await ghFetch(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/contents/${LIKES_FILE}?ref=${encodeURIComponent(LIKES_BRANCH)}`
  );
  if (!r.ok) {
    if (r.status === 404) return { ok: true, likes: {}, sha: null };
    return { ok: false, status: r.status, error: r.data?.message || `读取点赞数据失败 (${r.status})` };
  }
  try {
    const raw = Buffer.from(String(r.data?.content || ''), 'base64').toString('utf8');
    const parsed = raw ? JSON.parse(raw) : {};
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
    const changed = mutator(nextLikes);
    if (changed === false) {
      return { ok: true, likes: nextLikes };
    }

    const encoded = Buffer.from(JSON.stringify(nextLikes, null, 2) + '\n', 'utf8').toString('base64');
    const payload = {
      message: commitMessage,
      content: encoded,
      branch: LIKES_BRANCH,
      ...(cur.sha ? { sha: cur.sha } : {}),
    };
    const putRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${LIKES_FILE}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (putRes.ok) {
      return { ok: true, likes: nextLikes };
    }
    if (putRes.status !== 409 && putRes.status !== 422) {
      return { ok: false, status: putRes.status, error: putRes.data?.message || `保存点赞失败 (${putRes.status})` };
    }
  }
  return { ok: false, status: 409, error: '点赞并发冲突，请稍后重试' };
}

module.exports = {
  IMAGE_EXTS,
  ROOT_DIR,
  LIKES_BRANCH,
  LIKES_FILE,
  MAX_UPLOAD_BYTES,
  setCors,
  sendJson,
  parseJsonBody,
  normalizePath,
  validateRelativeFolder,
  sanitizeFilename,
  encodeGitHubPath,
  getRepoConfig,
  ghFetch,
  checkPublicPasscode,
  checkAdmin,
  readLikes,
  mutateLikes,
};
