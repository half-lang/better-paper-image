const { MAX_UPLOAD_BYTES, getRepoConfig, sendJson, setCors } = require('./_shared');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  const cfg = getRepoConfig();
  return sendJson(res, 200, {
    ok: true,
    configured: Boolean(cfg.token),
    adminConfigured: Boolean(process.env.ADMIN_PASSWORD),
    requiresUploadPasscode: Boolean(process.env.UPLOAD_PASSCODE),
    owner: cfg.owner,
    repo: cfg.repo,
    branch: cfg.branch,
    maxUploadBytes: MAX_UPLOAD_BYTES,
  });
};
