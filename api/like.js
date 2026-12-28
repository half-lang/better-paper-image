const {
  IMAGE_EXTS,
  ROOT_DIR,
  getRepoConfig,
  mutateLikes,
  normalizePath,
  parseJsonBody,
  sendJson,
  setCors,
} = require('./_shared');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });

  const cfg = getRepoConfig();
  if (!cfg.token) return sendJson(res, 500, { error: '服务端尚未配置 GITHUB_TOKEN 环境变量' });

  const body = await parseJsonBody(req);
  const imgPath = normalizePath(body.path);
  if (!imgPath.startsWith(`${ROOT_DIR}/`)) {
    return sendJson(res, 400, { error: '仅支持对 images/ 目录内的图片点赞' });
  }
  const ext = (imgPath.split('.').pop() || '').toLowerCase();
  if (!IMAGE_EXTS.has(ext)) {
    return sendJson(res, 400, { error: '无效的图片路径' });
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

  if (!r.ok) return sendJson(res, r.status || 500, { error: r.error });
  return sendJson(res, 200, {
    ok: true,
    path: imgPath,
    count: Number(r.likes[imgPath]) || 0,
    likes: r.likes,
  });
};
