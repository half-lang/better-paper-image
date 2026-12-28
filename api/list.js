const { IMAGE_EXTS, ROOT_DIR, getRepoConfig, ghFetch, sendJson, setCors } = require('./_shared');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const cfg = getRepoConfig();
  if (!cfg.token) return sendJson(res, 500, { error: '服务端尚未配置 GITHUB_TOKEN 环境变量' });

  const r = await ghFetch(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`
  );
  if (!r.ok) return sendJson(res, r.status, { error: r.data?.message || `GitHub API ${r.status}` });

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

  return sendJson(res, 200, { ok: true, folders, images, count: images.length });
};
