// Runs an existing route module for a versioned path.
//
// The target router keeps every guard, validator, permission check and database call it already has,
// so /api/v1 and /api share one implementation. This helper only:
//   1. rewrites the URL to the legacy path (path params from the v1 route are substituted),
//   2. optionally changes the method and the body,
//   3. restores the request if the target does not handle it (so the next v1 route can run).
const fill = (template, params) =>
  template.replace(/:([A-Za-z]+)/g, (_, key) => encodeURIComponent(params[key] == null ? '' : params[key]));

function forward(target, { method, to, body, shape } = {}) {
  return function forwarded(req, res, next) {
    const saved = { url: req.url, method: req.method, body: req.body };
    const restore = () => { req.url = saved.url; req.method = saved.method; req.body = saved.body; };
    try {
      req.url = typeof to === 'function' ? to(req) : fill(to, req.params || {});
      if (method) req.method = method;
      if (body) req.body = body(req);
      if (shape) res.locals.v1Shape = shape;
      target(req, res, (err) => { restore(); next(err); });
    } catch (err) {
      restore();
      next(err);
    }
  };
}

module.exports = { forward, fill };
