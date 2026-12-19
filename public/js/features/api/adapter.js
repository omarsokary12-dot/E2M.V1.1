/*
 * E2MFeatures.api: compatibility adapter for Part 3 feature modules.
 *
 * API mode: this project mounts /api/v1 in server/api-v1/index.js, so use it directly.
 * Avoid a separate /health round-trip on every full-page navigation. The narrowly-scoped
 * ROUTE_NOT_FOUND fallback below remains available for routes that still live on /api.
 *
 * Per-request fallback:
 *   Only when the response error code is exactly "ROUTE_NOT_FOUND" (a structured code that Part 1
 *   must return for an unregistered /api/v1 route). Resource errors (missing task, member, etc.)
 *   never carry that code and never trigger a fallback. Matching on message text is not used.
 *
 * Never falls back on 401, 403, 404 resource errors, 409, 422, 429, 500, or network errors.
 * Does NOT create or modify window.E2M (owned by Part 2).
 * Returns { data, meta }. Throws ApiError with status, code, message, details, fieldErrors.
 */
(function () {
  'use strict';
  const root = (window.E2MFeatures = window.E2MFeatures || {});
  const V1 = '/api/v1';
  const LEGACY = '/api';
  const ROUTE_NOT_FOUND = 'ROUTE_NOT_FOUND';

  // The current application always mounts the v1 router. Keeping this synchronous avoids
  // an extra network request before every feature request after a page navigation.
  let mode = 'v1';

  class ApiError extends Error {
    constructor(status, code, message, details, fieldErrors) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code || 'error';
      this.details = details || null;
      this.fieldErrors = fieldErrors || null;
    }
  }

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NETWORK_MSG = 'Network error. Check your connection and try again.';

  function sessionExpired(path) {
    if (String(path).startsWith('/auth/')) return;
    location.replace('/login.html?expired=1&next=' + encodeURIComponent(location.pathname + location.search));
  }

  async function readJson(res) {
    const type = res.headers.get('content-type') || '';
    if (!type.includes('application/json')) return null;
    try { return await res.json(); } catch (_) { return null; }
  }

  function errorFrom(status, json) {
    const e = json && json.error;
    if (e && typeof e === 'object') return new ApiError(status, e.code, e.message || 'Request failed.', e.details, e.fieldErrors);
    if (typeof e === 'string') return new ApiError(status, 'error', e);
    return new ApiError(status, 'error', 'Something went wrong. Please try again.');
  }

  function isRouteNotFound(json) {
    return !!(json && json.error && typeof json.error === 'object' && json.error.code === ROUTE_NOT_FOUND);
  }

  function detectMode() {
    return Promise.resolve(mode);
  }

  function normalize(json) {
    if (json && typeof json === 'object' && !Array.isArray(json) && 'data' in json) {
      return { data: json.data, meta: json.meta || null };
    }
    return { data: json, meta: null };
  }

  async function send(base, path, method, body) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['x-e2m-request'] = '1';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(base + path, {
      method, headers, credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function request(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body;
    const base = (await detectMode()) === 'v1' ? V1 : LEGACY;
    let res;
    let json;
    try {
      res = await send(base, path, method, body);
      json = await readJson(res);
      if (base === V1 && !res.ok && isRouteNotFound(json)) {
        res = await send(LEGACY, path, method, body);
        json = await readJson(res);
      }
    } catch (_) {
      throw new ApiError(0, 'network', NETWORK_MSG);
    }
    if (res.status === 401) {
      sessionExpired(path);
      throw new ApiError(401, 'unauthenticated', 'Your session has expired. Sign in again.');
    }
    if (!res.ok) throw errorFrom(res.status, json);
    return normalize(json);
  }

  // Upload with real byte progress. Same mode and fallback rules as request().
  async function upload(path, body, onProgress) {
    const base = (await detectMode()) === 'v1' ? V1 : LEGACY;
    const post = (b) => new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', b + path, true);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('x-e2m-request', '1');
      xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      xhr.onerror = () => reject(new ApiError(0, 'network', 'Network error during upload. Check your connection and try again.'));
      xhr.onload = () => {
        let j = null;
        try { j = JSON.parse(xhr.responseText); } catch (_) { j = null; }
        resolve({ status: xhr.status, json: j });
      };
      xhr.send(JSON.stringify(body));
    });
    let r = await post(base);
    if (base === V1 && r.status >= 400 && isRouteNotFound(r.json)) r = await post(LEGACY);
    if (r.status === 401) { sessionExpired(path); throw new ApiError(401, 'unauthenticated', 'Your session has expired.'); }
    if (r.status < 200 || r.status >= 300) throw errorFrom(r.status, r.json);
    return normalize(r.json);
  }

  // Returns the array for a key whether the server sent an array, { key: [] }, or { data: { key: [] } }.
  const pick = (data, key) => {
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data[key])) return data[key];
    return [];
  };

  root.api = {
    request,
    get: (p) => request(p),
    post: (p, b) => request(p, { method: 'POST', body: b || {} }),
    patch: (p, b) => request(p, { method: 'PATCH', body: b || {} }),
    put: (p, b) => request(p, { method: 'PUT', body: b || {} }),
    del: (p) => request(p, { method: 'DELETE' }),
    upload,
    detectMode,
    ApiError,
  };
  root.esc = esc;
  root.pick = pick;
})();
