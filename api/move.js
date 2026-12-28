const {
  IMAGE_EXTS,
  ROOT_DIR,
  checkPublicPasscode,
  encodeGitHubPath,
  getRepoConfig,
  ghFetch,
  mutateLikes,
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
  const oldPath = normalizePath(body.oldPath);
  const destFolderNorm = normalizePath(body.destFolder);
  const vf = validateRelativeFolder(destFolderNorm);
  if (!vf.ok) return sendJson(res, 400, { error: vf.error });

  if (!oldPath.startsWith(`${ROOT_DIR}/`)) {
    return sendJson(res, 400, { error: '仅允许移动 images/ 目录内的图片' });
  }
  const fileName = oldPath.split('/').pop();
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (!IMAGE_EXTS.has(ext)) return sendJson(res, 400, { error: '仅允许移动图片文件' });

  const newPath = vf.path ? `${ROOT_DIR}/${vf.path}/${fileName}` : `${ROOT_DIR}/${fileName}`;
  if (newPath === oldPath) return sendJson(res, 400, { error: '目标目录与当前目录相同' });

  const getRes = await ghFetch(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(oldPath)}?ref=${encodeURIComponent(cfg.branch)}`
  );
  if (!getRes.ok) {
    return sendJson(res, getRes.status, { error: getRes.data?.message || `原图片不存在 (${getRes.status})` });
  }

  const sha = getRes.data?.sha;
  let base64 = String(getRes.data?.content || '').replace(/\s+/g, '');
  if (!base64 && sha) {
    const blobRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/blobs/${sha}`);
    if (!blobRes.ok) return sendJson(res, blobRes.status, { error: `读取原图数据失败 (${blobRes.status})` });
    base64 = String(blobRes.data?.content || '').replace(/\s+/g, '');
  }
  if (!base64) return sendJson(res, 500, { error: '无法读取原图片内容' });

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
      return sendJson(res, 409, { error: '目标目录已存在同名图片，已取消移动以防覆盖' });
    }
    return sendJson(res, putRes.status, { error: putRes.data?.message || `写入新路径失败 (${putRes.status})` });
  }

  const delRes = await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/contents/${encodeGitHubPath(oldPath)}`, {
    method: 'DELETE',
    body: JSON.stringify({
      message: `move(public): remove old ${oldPath}`,
      sha,
      branch: cfg.branch,
    }),
  });
  if (!delRes.ok) {
    return sendJson(res, 500, { error: `新路径已创建，但清理原文件失败：${delRes.data?.message || delRes.status}` });
  }

  // Best-effort: preserve like count across folder move
  await mutateLikes(
    cfg,
    (likes) => {
      if (!likes[oldPath]) return false;
      likes[newPath] = (Number(likes[newPath]) || 0) + (Number(likes[oldPath]) || 0);
      delete likes[oldPath];
      return true;
    },
    `move likes: ${oldPath} -> ${newPath}`
  ).catch(() => {});

  return sendJson(res, 200, { ok: true, oldPath, newPath, folder: vf.path });
};
