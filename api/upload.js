const {
  IMAGE_EXTS,
  ROOT_DIR,
  MAX_UPLOAD_BYTES,
  checkPublicPasscode,
  encodeGitHubPath,
  getRepoConfig,
  ghFetch,
  normalizePath,
  parseJsonBody,
  sanitizeFilename,
  sendJson,
  setCors,
  validateRelativeFolder,
} = require('./_shared');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });

  const cfg = getRepoConfig();
  if (!cfg.token) return sendJson(res, 500, { error: '服务端尚未配置 GITHUB_TOKEN 环境变量' });
  if (!checkPublicPasscode(req)) return sendJson(res, 403, { error: '上传口令错误' });

  const body = await parseJsonBody(req);
  const folderNorm = normalizePath(body.folder);
  const vf = validateRelativeFolder(folderNorm);
  if (!vf.ok) return sendJson(res, 400, { error: vf.error });

  const safeName = sanitizeFilename(body.filename);
  const ext = (safeName.split('.').pop() || '').toLowerCase();
  if (!IMAGE_EXTS.has(ext)) return sendJson(res, 400, { error: `不支持的文件格式：.${ext}` });

  const content = String(body.content || '').replace(/\s+/g, '');
  if (!content) return sendJson(res, 400, { error: '图片内容为空' });

  const approxBytes = Math.floor((content.length * 3) / 4);
  if (approxBytes > MAX_UPLOAD_BYTES) {
    return sendJson(res, 413, { error: '单张图片超过 Vercel 接口上限（约 3.2 MB），如需更大图片请使用 Cloudflare Worker 代理' });
  }

  const addPrefix = body.addPrefix !== false;
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 6);
  const finalName = addPrefix ? `${stamp}_${rand}_${safeName}` : safeName;
  const fullPath = vf.path ? `${ROOT_DIR}/${vf.path}/${finalName}` : `${ROOT_DIR}/${finalName}`;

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
      return sendJson(res, 409, { error: '同名图片已存在，请开启「自动加时间戳防重名」后重试（禁止覆盖已有图片）' });
    }
    return sendJson(res, r.status, { error: r.data?.message || `上传失败 (${r.status})` });
  }

  return sendJson(res, 201, {
    ok: true,
    name: finalName,
    path: fullPath,
    folder: vf.path,
    size: approxBytes,
  });
};
