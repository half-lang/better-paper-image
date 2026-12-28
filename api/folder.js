const {
  ROOT_DIR,
  checkPublicPasscode,
  encodeGitHubPath,
  getRepoConfig,
  ghFetch,
  normalizePath,
  parseJsonBody,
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
  if (!folderNorm) return sendJson(res, 400, { error: '目录名称不能为空' });
  const vf = validateRelativeFolder(folderNorm);
  if (!vf.ok) return sendJson(res, 400, { error: vf.error });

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
    return sendJson(res, r.status, { error: r.data?.message || `创建目录失败 (${r.status})` });
  }
  return sendJson(res, 200, { ok: true, folder: vf.path, existed: r.status === 422 });
};
