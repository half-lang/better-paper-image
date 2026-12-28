const { checkAdmin, sendJson, setCors } = require('./_shared');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method Not Allowed' });
  const auth = checkAdmin(req);
  if (!auth.ok) return sendJson(res, 403, { ok: false, error: auth.error });
  return sendJson(res, 200, { ok: true });
};
