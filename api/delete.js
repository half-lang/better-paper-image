const {
  IMAGE_EXTS,
  ROOT_DIR,
  checkAdmin,
  encodeGitHubPath,
  getRepoConfig,
  ghFetch,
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

  const auth = checkAdmin(req);
  if (!auth.ok) return sendJson(res, 403, { error: auth.error });

  const body = await parseJsonBody(req);
  const targetPath = normalizePath(body.path);
  if (!targetPath.startsWith(`${ROOT_DIR}/`) || targetPath === `${ROOT_DIR}/.gitkeep`) {
    return sendJson(res, 400, { error: '仅允许删除 images/ 下的图片或子目录占位文件' });
  }

  const fileName = targetPath.split('/').pop();
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (fileName !== '.gitkeep' && !IMAGE_EXTS.has(ext)) {
    return sendJson(res, 400, { error: '仅允许删除图片文件或 .gitkeep' });
  }

  const getRes = await ghFetch(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(targetPath)}?ref=${encodeURIComponent(cfg.branch)}`
  );
  if (!getRes.ok) {
    return sendJson(res, getRes.status, { error: getRes.data?.message || `目标文件不存在 (${getRes.status})` });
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
    return sendJson(res, delRes.status, { error: delRes.data?.message || `删除失败 (${delRes.status})` });
  }

  // Best-effort: remove likes entry for deleted image
  await mutateLikes(
    cfg,
    (likes) => {
      if (!likes[targetPath]) return false;
      delete likes[targetPath];
      return true;
    },
    `cleanup likes: ${targetPath}`
  ).catch(() => {});

  return sendJson(res, 200, { ok: true, deleted: targetPath });
};
