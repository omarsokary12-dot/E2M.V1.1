// Response envelope for /api/v1 only. Legacy /api responses are untouched.
//   success: { "data": ..., "meta": { "requestId": "...", ...pagination } }
//   error:   { "error": { "code": "...", "message": "...", "details": null, "fieldErrors": null } }
// Route modules keep calling res.json as before; this wrapper reshapes the body on the way out.
const CODES = {
  400: 'validation_error', 401: 'unauthenticated', 403: 'forbidden', 404: 'not_found',
  405: 'method_not_allowed', 409: 'conflict', 413: 'payload_too_large', 415: 'unsupported_media_type',
  429: 'rate_limited', 502: 'upstream_unavailable', 503: 'service_unavailable',
};

function codeFor(status) {
  return CODES[status] || (status >= 500 ? 'internal_error' : 'request_failed');
}

function envelope(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400) {
      const message = body && typeof body === 'object' && typeof body.error === 'string'
        ? body.error : 'The request could not be completed.';
      return json({ error: { code: res.locals.errorCode || codeFor(res.statusCode), message, details: null, fieldErrors: null } });
    }
    // A route can attach a shape function (see forward.js and adapters.js) to control data and meta.
    const shape = res.locals.v1Shape;
    const out = shape ? shape(body, req) : { data: body === undefined ? null : body };
    return json({ data: out.data, meta: { requestId: req.requestId, ...(out.meta || {}) } });
  };
  next();
}

module.exports = { envelope, codeFor };
