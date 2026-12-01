#!/usr/bin/env node
// Checks the website server's lockdown (November 21, 2026) against a running server:
//   node scripts/test-server-lockdown.js [http://localhost:3000]
// - owner-only routes answer 401 without the admin sign-in;
// - the old AI form picker (/Bot/, /api/chat) is gone;
// - no CORS for other sites;
// - the admin cookie works and can't be forged;
// - the wrong-password limit works;
// - interview fills reach the tools engine without a Referer;
// - a marked test answer appears in no server log ($FORMSTAR_LOGS, default ~/Library/Logs/FormStar).
// It reads website/.env for the admin password and never prints it; it prints status codes only.
const path = require('path');
const fs = require('fs');
const WEBSITE = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(WEBSITE, '.env') });
const BASE = process.argv[2] || 'http://localhost:3000';
const ADMIN = process.env.ADMIN_PASSWORD;
let failed = 0;
const check = (ok, label) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) failed++; };

(async () => {
  // 1. Owner-only routes answer 401 without the admin cookie.
  const locked = [
    ['POST', '/email-pdf'], ['GET', '/api/admin-forms'], ['POST', '/api/admin-save-forms'],
    ['POST', '/api/admin-save-form'], ['DELETE', '/api/admin-delete-form/x'], ['GET', '/api/debug-forms'],
    ['POST', '/api/transfer-forms'], ['POST', '/api/transfer-forms-data'], ['POST', '/latex_to_pdf'],
    ['POST', '/api/auto-form/publish'], ['POST', '/api/auto-form/help-answer'], ['POST', '/api/auto-form/fill-pdf/x'],
    ['GET', '/api/demo-hub/entries'], ['DELETE', '/api/demo-hub/entries/x'], ['POST', '/api/generate-form-config'],
    ['POST', '/api/generate-field-config'], ['POST', '/api/unlock-pdf'], ['POST', '/api/sanitize-pdf']
  ];
  for (const [method, url] of locked) {
    const r = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : '{}' });
    check(r.status === 401, `${method} ${url} without sign-in -> ${r.status}`);
  }
  // 1b. The old AI form picker is gone for good (business/FINDING-FORMS-PLAN.md, November 30, 2026):
  // FormStar never chooses forms for people, so neither its page nor its chat route may come back.
  for (const [method, url] of [['GET', '/Bot/'], ['GET', '/Bot/index.html'], ['POST', '/api/chat']]) {
    const r = await fetch(BASE + url, { method, redirect: 'manual', headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : '{}' });
    check(r.status === 404, `${method} ${url} (the old form picker) -> ${r.status}`);
  }
  // 2. CORS: another site gets no Access-Control-Allow-Origin.
  const cors = await fetch(BASE + '/stripe-prices', { headers: { Origin: 'https://evil.example' } });
  check(!cors.headers.get('access-control-allow-origin'), 'no CORS header for another site (' + (cors.headers.get('access-control-allow-origin') || 'none') + ')');

  // 3. Admin sign-in sets an HttpOnly, SameSite=Strict cookie that opens the owner routes; a forged one doesn't.
  const login = await fetch(BASE + '/api/admin-login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.7' }, body: JSON.stringify({ password: ADMIN }) });
  const setCookie = login.headers.get('set-cookie') || '';
  check(login.status === 200 && /fs_admin=/.test(setCookie) && /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie), `admin sign-in -> ${login.status}, cookie HttpOnly SameSite=Strict`);
  const cookie = setCookie.split(';')[0];
  const forms = await fetch(BASE + '/api/admin-forms', { headers: { cookie } });
  check(forms.status === 200, `GET /api/admin-forms signed in -> ${forms.status}`);
  const forged = cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  const bad = await fetch(BASE + '/api/admin-forms', { headers: { cookie: forged } });
  check(bad.status === 401, `forged cookie -> ${bad.status}`);
  const expired = 'fs_admin=' + encodeURIComponent('1000.' + 'x'.repeat(43));
  const old = await fetch(BASE + '/api/admin-forms', { headers: { cookie: expired } });
  check(old.status === 401, `expired cookie -> ${old.status}`);

  // 4. Wrong passwords: 10 allowed per address, then 429 (a test address, so localhost is not locked out).
  // A fresh test address each run: the one a run locks stays locked for 15 minutes, and a second run
  // inside that time failed (November 30, 2026).
  const n = 1 + Math.floor(Math.random() * 250);
  const IP = '203.0.113.' + n, OTHER = '203.0.113.' + (n === 251 ? 1 : n + 1);
  const tryPw = (pw, ip) => fetch(BASE + '/api/verify-password', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ password: pw }) });
  const right = await tryPw(process.env.PREVIEW_PASSWORD || ADMIN, IP);
  check(right.status === 200, `preview password right -> ${right.status}`);
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await tryPw('wrong-' + i, IP)).status);
  check(codes.slice(0, 10).every((c) => c === 401) && codes[10] === 429, `11 wrong passwords -> ${codes.join(',')}`);
  const locked2 = await tryPw(process.env.PREVIEW_PASSWORD || ADMIN, IP);
  check(locked2.status === 429, `right password while locked -> ${locked2.status}`);
  const other = await tryPw(process.env.PREVIEW_PASSWORD || ADMIN, OTHER);
  check(other.status === 200, `another address unaffected -> ${other.status}`);

  // 5. Fills: an interview's fill goes to the tools engine by its header even with no Referer.
  const MARK = 'ZZQMARK' + Date.now();
  const fill = async (headers) => {
    const fd = new FormData();
    fd.append('fw001_name', MARK);
    fd.append('fw001_street_address', MARK + ' street');
    return fetch(BASE + '/edit_pdf?pdf=fw001.pdf', { method: 'POST', body: fd, headers });
  };
  const tagged = await fill({ 'X-FormStar-Interview': 'request-to-waive-court-fees' });
  const taggedBody = Buffer.from(await tagged.arrayBuffer());
  check(tagged.status === 200 && tagged.headers.has('x-fill-shrunk') && taggedBody.slice(0, 5).toString() === '%PDF-', `fill with the interview header, no Referer -> ${tagged.status}, tools engine: ${tagged.headers.has('x-fill-shrunk')}`);
  const referred = await fill({ Referer: BASE + '/Forms/request-to-waive-court-fees/section.html' });
  await referred.arrayBuffer();
  check(referred.status === 200 && referred.headers.has('x-fill-shrunk'), `fill with the Referer -> ${referred.status}, tools engine: ${referred.headers.has('x-fill-shrunk')}`);
  const bogus = await fill({ 'X-FormStar-Interview': '../../etc' });
  await bogus.arrayBuffer();
  check(!bogus.headers.has('x-fill-shrunk'), `a bad folder name is not trusted -> old filler (${bogus.status})`);
  const bare = await fill({});
  await bare.arrayBuffer();
  check(!bare.headers.has('x-fill-shrunk'), `no header, no Referer -> old filler (${bare.status})`);

  // 6. The answers reached neither server's log.
  await new Promise((r) => setTimeout(r, 1500));
  const logDir = process.env.FORMSTAR_LOGS || path.join(process.env.HOME || '', 'Library/Logs/FormStar');
  const logs = ['website.out.log', 'website.err.log', 'tools.out.log', 'tools.err.log'].map((f) => path.join(logDir, f)).filter((f) => fs.existsSync(f));
  if (!logs.length) console.log('SKIP no server logs found in ' + logDir);
  for (const f of logs) check(!fs.readFileSync(f, 'utf8').includes(MARK), `no answer in ${path.basename(f)}`);
  console.log(failed ? `${failed} FAILED` : 'All passed.');
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e.message); process.exit(1); });
