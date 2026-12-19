// npm run check: verifies the project layout, forbidden technologies, secrets hygiene and configuration status.
// It never prints secret values.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const problems = []; const notes = [];
const exists = (p) => fs.existsSync(path.join(root, p));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const required = ['server.js', 'package.json', '.env.example', '.gitignore', 'README.md', 'DESIGN-SYSTEM.md',
  'public/index.html', 'public/login.html', 'public/signup.html', 'public/dashboard.html', 'public/tasks.html', 'public/task.html',
  'public/team.html', 'public/messages.html', 'public/analytics.html', 'public/organization.html', 'public/styles/tokens.css', 'public/styles/reset.css', 'public/styles/base.css', 'public/styles/layout.css',
  'public/styles/components.css', 'public/styles/motion.css', 'public/styles/responsive.css', 'public/styles/features/features.css',
  'public/shared/core.js', 'public/shared/ui.js', 'public/shared/api.js', 'public/shared/auth.js',
  'public/shared/motion.js', 'public/shared/app-shell.js', 'public/shared/compat.js', 'public/shared/router.js', 'public/shared/file-picker.js', 'public/shared/pages/login.js', 'public/shared/pages/signup.js', 'public/shared/pages/admin.js', 'public/admin.html', 'public/styles/auth.css', 'public/styles/admin.css', 'public/assets/e2m-logo.png', 'public/vendor/chart.umd.js', 'server/app.js', 'server/config.js',
  'server/supabase.js', 'server/session.js', 'server/auth-errors.js', 'server/admin-access.js', 'server/routes/admin.js', 'supabase/migrations/001_init.sql', 'supabase/migrations/002_multi_tenant.sql',
  'supabase/migrations/003_v1_api_extensions.sql', 'supabase/migrations/004_security_hardening.sql', 'supabase/tests/security-function-privileges.sql', 'tests/security/security-regressions.test.js', 'supabase/policies/storage.sql', 'supabase/policies/storage-conversations.sql'];
for (const f of required) if (!exists(f)) problems.push(`Missing required file: ${f}`);

// Forbidden technologies
const pkg = JSON.parse(read('package.json'));
const deps = { ...pkg.dependencies, ...pkg.devDependencies };
for (const bad of ['react', 'react-dom', 'next', 'typescript', 'vite', '@types/react']) if (deps[bad]) problems.push(`Forbidden dependency: ${bad}`);
if (pkg.scripts.start !== 'node server.js') problems.push('npm start must run "node server.js"');
const forbiddenFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git'].includes(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(tsx|jsx|ts)$/.test(e.name)) forbiddenFiles.push(path.relative(root, full));
  }
})(root);
for (const f of forbiddenFiles) problems.push(`Forbidden source file: ${f}`);

// Secrets hygiene: templates hold placeholders only; browser code never references server secrets.
const envKeys = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GEMINI_API_KEY', 'GEMINI_MODEL', 'PORT', 'NODE_ENV', 'APP_BASE_URL', 'E2M_TRUST_PROXY', 'E2M_RATE_LIMIT_MODE', 'E2M_SINGLE_INSTANCE_ACK', 'E2M_ADMIN_USER_ID'];
for (const f of ['.env', '.env.example']) {
  if (!exists(f)) continue;
  const lines = read(f).split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  for (const l of lines) {
    const [k, ...v] = l.split('='); const val = v.join('=').trim();
    if (!envKeys.includes(k)) problems.push(`${f}: unexpected key ${k}`);
    if (['SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GEMINI_API_KEY'].includes(k) && f === '.env' && val) {
      notes.push(`.env has a value for ${k}. Make sure this file is never shared.`);
    }
  }
}
if (exists('.env') && /eyJ[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}/.test(read('.env'))) problems.push('.env contains something that looks like a real key. Do not share or bundle this file.');
const gi = exists('.gitignore') ? read('.gitignore') : '';
for (const p of ['.env', 'node_modules']) if (!gi.split(/\r?\n/).some((l) => l.trim() === p || l.trim() === p + '/')) problems.push(`.gitignore must exclude ${p}`);
const publicFiles = []; (function walkPublic(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walkPublic(f); else if (/\.(html|js|css)$/.test(e.name)) publicFiles.push(f); } })(path.join(root, 'public'));
for (const f of publicFiles) {
  const txt = fs.readFileSync(f, 'utf8');
  if (/SUPABASE_SERVICE_ROLE|GEMINI_API_KEY|service_role|x-goog-api-key/i.test(txt)) problems.push(`Server secret name referenced in browser file: ${path.relative(root, f)}`);
}

// Runtime configuration (presence only)
// Prefer dotenv when installed. Keep this source-only checker usable before npm install
// by loading a minimal .env fallback without printing any values.
try {
  require('dotenv').config({ path: path.join(root, '.env') });
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND' || !String(error.message).includes('dotenv')) throw error;
  if (exists('.env')) {
    for (const line of read('.env').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (match && !Object.prototype.hasOwnProperty.call(process.env, match[1])) {
        process.env[match[1]] = match[2].replace(/^(\"|')(.+)\1$/, '$2');
      }
    }
  }
  notes.push('dotenv is not installed in this environment; used a minimal built-in .env reader for source diagnostics only. Install dependencies before starting the app.');
}
const { diagnostics } = require('../server/config');
const d = diagnostics();
const major = Number(process.versions.node.split('.')[0]);
if (major < 18) problems.push(`Node 18 or newer is required (found ${process.versions.node})`);

console.log('E2M project check');
console.log(`  Node ${process.versions.node}`);
console.log(`  Supabase: ${d.supabase.configured ? 'configured' : 'NOT configured'}${d.supabase.urlValid ? '' : ' (URL: ' + d.supabase.urlProblem + ')'}`);
console.log(`  Gemini:   ${d.gemini.configured ? 'configured' : 'not configured (assistant disabled; sign-in works)'}`);
for (const n of notes) console.log('  note: ' + n);
if (problems.length) {
  console.log('\nProblems:');
  for (const p of problems) console.log('  - ' + p);
  process.exitCode = 1;
} else {
  console.log('\nProject structure and hygiene: OK');
}
