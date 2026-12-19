// Boots the real Express app against the local Supabase stand-in (real PostgreSQL + RLS) and a stub Gemini server.
const http = require('http');
const { resetTestDatabase } = require('../../scripts/db-reset');
const { startMockSupabase } = require('./mock-supabase');

const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PHOTO = 'data:image/png;base64,' + PNG_1x1.toString('base64');

async function bootStack({ databaseUrl, geminiReply = 'Stub reply from Gemini.' } = {}) {
  await resetTestDatabase(databaseUrl);
  const mock = await startMockSupabase({ databaseUrl, anonKey: 'anon-test-key', serviceKey: 'service-test-key', autoConfirm: true });
  const gemini = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
      gemini.lastRequest = { headers: req.headers, body: JSON.parse(raw || '{}') };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: geminiReply }] } }] }));
    });
  });
  await new Promise((r) => gemini.listen(0, '127.0.0.1', r));
  process.env.SUPABASE_URL = mock.url;
  process.env.SUPABASE_ANON_KEY = 'anon-test-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test-key';
  process.env.GEMINI_API_KEY = 'gemini-test-key';
  process.env.GEMINI_MODEL = 'gemini-test-model';
  process.env.E2M_GEMINI_BASE = `http://127.0.0.1:${gemini.address().port}`;
  process.env.APP_BASE_URL = 'http://localhost:3000';
  process.env.E2M_QUIET = '1';
  process.env.E2M_RATE_LIMIT_SCALE = '1000';
  const { createApp } = require('../../server/app');
  const app = createApp();
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  // Minimal cookie-aware client, like a browser for one origin.
  function client() {
    let jar = {};
    const api = async (path, { method = 'GET', body, headers = {}, raw = false } = {}) => {
      const h = { ...headers, Origin: 'http://localhost:3000' };
      if (method !== 'GET') h['x-e2m-request'] = '1';
      if (Object.keys(jar).length) h.Cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const sc of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
        const [pair] = sc.split(';'); const i = pair.indexOf('=');
        const expires = /Max-Age=0|Expires=Thu, 01 Jan 1970/.test(sc);
        if (expires) delete jar[pair.slice(0, i)]; else jar[pair.slice(0, i)] = pair.slice(i + 1);
      }
      if (raw) return res;
      const text = await res.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      return { status: res.status, data, headers: res.headers };
    };
    api.api = api;
    api.cookies = () => jar;
    api.clearCookies = () => { jar = {}; };
    return api;
  }

  return {
    base, mock, gemini, client,
    close: async () => { await new Promise((r) => server.close(r)); gemini.close(); await mock.close(); },
  };
}

module.exports = { bootStack, PHOTO, PNG_1x1 };
