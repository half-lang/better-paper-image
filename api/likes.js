const { getRepoConfig, readLikes, sendJson, setCors } = require('./_shared');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const cfg = getRepoConfig();
  if (!cfg.token) return sendJson(res, 500, { error: '服务端尚未配置 GITHUB_TOKEN 环境变量' });

  const r = await readLikes(cfg);
  if (!r.ok) return sendJson(res, r.status || 500, { error: r.error });
  return sendJson(res, 200, { ok: true, likes: r.likes });
};
