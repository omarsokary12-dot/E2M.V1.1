/* E2M API client. Cookie-session model: every request is same-origin with credentials,
   and the HttpOnly session cookies are set and refreshed by the server. No token is ever
   read or stored by JavaScript. Success resolves to { data, meta }; failures throw E2M.ApiError. */
(function () {
  'use strict';
  const E2M = window.E2M;
  if (!E2M) throw new Error('api.js requires core.js');

  const DEFAULT_TIMEOUT = 20000;

  class E2MApiError extends Error {
    constructor(status, error) {
      const e = error || {};
      super(e.message || 'Something went wrong. Please try again.');
      this.name = 'E2MApiError';
      this.status = status || 0;
      this.code = e.code || (status ? 'http_' + status : 'unknown_error');
      this.details = e.details === undefined ? null : e.details;
      this.fieldErrors = e.fieldErrors || null;
    }
  }
  E2M.ApiError = E2MApiError;

  /* Accepts the standard { error: {...} } shape and the older { error: "text" } shape. */
  function normalizeError(status, body, rawText) {
    if (body && typeof body === 'object' && body.error && typeof body.error === 'object') return new E2MApiError(status, body.error);
    if (body && typeof body.error === 'string') return new E2MApiError(status, { code: 'http_' + status, message: body.error });
    if (status === 413) return new E2MApiError(status, { code: 'payload_too_large', message: 'That file or request is too large.' });
    if (status === 429) return new E2MApiError(status, { code: 'rate_limited', message: 'Too many requests. Wait a moment and try again.' });
    if (status === 403 && rawText && /blocked/i.test(rawText)) return new E2MApiError(status, { code: 'request_blocked', message: 'The request was blocked. Refresh the page and try again.' });
    if (status >= 500) return new E2MApiError(status, { code: 'server_error', message: 'The server could not complete this request. Please try again.' });
    return new E2MApiError(status, { code: 'request_failed', message: 'The request could not be completed.' });
  }

  function buildUrl(path, query) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.indexOf('//') === 0) {
      throw new E2MApiError(0, { code: 'invalid_path', message: 'Absolute URLs are not allowed.' });
    }
    const clean = path.charAt(0) === '/' ? path : '/' + path;
    let url = E2M.config.apiBase + clean;
    if (query && typeof query === 'object') {
      const qs = new URLSearchParams();
      Object.keys(query).forEach(function (k) {
        const v = query[k];
        if (v !== undefined && v !== null && v !== '') qs.append(k, String(v));
      });
      const s = qs.toString();
      if (s) url += '?' + s;
    }
    return url;
  }

  async function parseResponse(res) {
    const text = await res.text();
    let body = null;
    if (text) { try { body = JSON.parse(text); } catch (e) { body = null; } }
    return { body: body, text: text };
  }

  /* Common headers. X-E2M-Request satisfies the server's CSRF guard on state-changing calls. */
  function baseHeaders() {
    return { Accept: 'application/json', 'X-E2M-Request': '1' };
  }

  function unauthorized(opts, error) {
    // The server already tried a transparent refresh using the HttpOnly refresh cookie.
    // A 401 here means the session is really gone, unless the caller is probing silently.
    if (!opts.silentAuth && E2M.auth) E2M.auth.handleExpired();
    return error;
  }

  /**
   * Core request. Resolves to { data, meta } for the standard success envelope.
   * options: { query, body, timeout, headers, signal, silentAuth }
   *   silentAuth: a 401 resolves as an E2MApiError without redirecting (used for session probes).
   */
  async function request(method, path, options) {
    const opts = options || {};
    const headers = Object.assign(baseHeaders(), opts.headers || {});
    let body;
    if (opts.body instanceof FormData) {
      body = opts.body;
    } else if (opts.body !== undefined && method !== 'GET' && method !== 'DELETE') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }

    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, opts.timeout || DEFAULT_TIMEOUT);
    if (opts.signal) opts.signal.addEventListener('abort', function () { controller.abort(); });

    let res, parsed;
    try {
      res = await fetch(buildUrl(path, opts.query), {
        method: method, headers: headers, body: body,
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
      });
      parsed = await parseResponse(res);
    } catch (err) {
      if (err && err.name === 'AbortError') throw new E2MApiError(0, { code: 'timeout', message: 'The request took too long. Check your connection and try again.' });
      throw new E2MApiError(0, { code: 'network_error', message: 'You appear to be offline or the server cannot be reached.' });
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 401) throw unauthorized(opts, normalizeError(401, parsed.body, parsed.text));
    if (!res.ok) throw normalizeError(res.status, parsed.body, parsed.text);
    if (res.status === 204 || !parsed.body) return { data: null, meta: null };
    if (!('data' in parsed.body)) return { data: parsed.body, meta: null };
    return { data: parsed.body.data, meta: parsed.body.meta || null };
  }

  /**
   * Sends a JSON object or FormData with real upload progress (XHR).
   * options: { method: 'POST'|'PATCH'|'PUT', onProgress(percent), silentAuth, timeout }
   */
  function upload(path, payload, options) {
    const opts = options || {};
    const method = opts.method || 'POST';
    return new Promise(function (resolve, reject) {
      const xhr = new XMLHttpRequest();
      xhr.open(method, buildUrl(path), true);
      xhr.withCredentials = true; // same-origin; cookies are sent automatically
      const h = baseHeaders();
      let sendBody = payload;
      if (!(payload instanceof FormData)) {
        h['Content-Type'] = 'application/json';
        sendBody = JSON.stringify(payload === undefined ? {} : payload);
      }
      Object.keys(h).forEach(function (k) { xhr.setRequestHeader(k, h[k]); });
      xhr.timeout = opts.timeout || 60000;
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && typeof opts.onProgress === 'function') opts.onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = function () {
        let body = null;
        try { body = JSON.parse(xhr.responseText); } catch (e) { body = null; }
        if (xhr.status >= 200 && xhr.status < 300) {
          if (typeof opts.onProgress === 'function') opts.onProgress(100);
          resolve(body && 'data' in body ? { data: body.data, meta: body.meta || null } : { data: body, meta: null });
          return;
        }
        const err = normalizeError(xhr.status, body, xhr.responseText);
        if (xhr.status === 401) unauthorized(opts, null);
        reject(err);
      };
      xhr.onerror = function () { reject(new E2MApiError(0, { code: 'network_error', message: 'The upload failed. Check your connection and try again.' })); };
      xhr.ontimeout = function () { reject(new E2MApiError(0, { code: 'timeout', message: 'The upload took too long. Try again.' })); };
      xhr.send(sendBody);
    });
  }

  E2M.api = {
    request: request,
    get: function (path, query, options) { return request('GET', path, Object.assign({}, options || {}, { query: query })); },
    post: function (path, body, options) { return request('POST', path, Object.assign({}, options || {}, { body: body || {} })); },
    patch: function (path, body, options) { return request('PATCH', path, Object.assign({}, options || {}, { body: body || {} })); },
    put: function (path, body, options) { return request('PUT', path, Object.assign({}, options || {}, { body: body || {} })); },
    del: function (path, options) { return request('DELETE', path, options || {}); },
    upload: upload,
    /** Maps server field errors onto inputs in a form, by input name. */
    applyFieldErrors: function (form, fieldErrors) {
      if (!form || !fieldErrors) return;
      Object.keys(fieldErrors).forEach(function (name) {
        const input = form.querySelector('[name="' + name.replace(/"/g, '') + '"]');
        if (input && E2M.ui && E2M.ui.setFieldError) E2M.ui.setFieldError(input, String(fieldErrors[name]));
      });
    },
    ApiError: E2MApiError,
  };
})();
