/**
 * Every API response uses the same envelope:
 *   success: { success: true, data, meta? }
 *   failure: { success: false, error: { code, message, details? }, requestId }
 */
function ok(res, data, meta) {
  return res.status(200).json(meta ? { success: true, data, meta } : { success: true, data });
}

function created(res, data) {
  return res.status(201).json({ success: true, data });
}

function noContent(res) {
  return res.status(204).end();
}

module.exports = { ok, created, noContent };
