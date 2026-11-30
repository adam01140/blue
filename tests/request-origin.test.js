#!/usr/bin/env node
/**
 * request-origin.js: the visitor's address for the wrong-password limit, and where Stripe sends a buyer
 * back (audit, November 30, 2026).
 *   - Through Cloudflare to Render: the visitor Cloudflare names (CF-Connecting-IP), not the Cloudflare
 *     server every visitor there shared a count with;
 *   - straight to the Render address with a made-up CF-Connecting-IP: not believed;
 *   - the Tailscale share and this Mac: as before (the proxy's last entry, or the connection's own);
 *   - Stripe's return address: the site's own hosts only, https outside this Mac.
 *
 *   node tests/request-origin.test.js
 */
const { clientAddress, siteOrigin, isCloudflare } = require('../request-origin');

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + name + (ok ? '' : ': ' + detail)); };
const req = (peer, headers) => ({ socket: { remoteAddress: peer }, headers: headers || {}, protocol: 'http', get(n) { return this.headers[n.toLowerCase()]; } });

check('Cloudflare addresses are known', isCloudflare('172.70.1.2') && isCloudflare('2606:4700::1') && !isCloudflare('8.8.8.8') && !isCloudflare('nonsense'), 'wrong');
check('through Cloudflare to Render: the visitor', clientAddress(req('10.201.4.7', { 'x-forwarded-for': '203.0.113.9, 172.70.1.2', 'cf-connecting-ip': '203.0.113.9' })) === '203.0.113.9', 'wrong');
check('two visitors through one Cloudflare server: two counts', clientAddress(req('10.201.4.7', { 'x-forwarded-for': '172.70.1.2', 'cf-connecting-ip': '198.51.100.1' })) !== clientAddress(req('10.201.4.7', { 'x-forwarded-for': '172.70.1.2', 'cf-connecting-ip': '198.51.100.2' })), 'shared');
check('straight to Render with a made-up CF-Connecting-IP: the real address', clientAddress(req('10.201.4.7', { 'x-forwarded-for': '198.51.100.77', 'cf-connecting-ip': '1.2.3.4' })) === '198.51.100.77', clientAddress(req('10.201.4.7', { 'x-forwarded-for': '198.51.100.77', 'cf-connecting-ip': '1.2.3.4' })));
check('the Tailscale share (a proxy on this Mac): the last entry', clientAddress(req('127.0.0.1', { 'x-forwarded-for': '100.64.0.5' })) === '100.64.0.5', 'wrong');
check('a direct connection: its own address, forwarded headers ignored', clientAddress(req('::ffff:203.0.113.50', { 'x-forwarded-for': '1.1.1.1', 'cf-connecting-ip': '1.1.1.1' })) === '203.0.113.50', clientAddress(req('::ffff:203.0.113.50', { 'x-forwarded-for': '1.1.1.1' })));

check('Stripe return: the live site', siteOrigin(req('10.0.0.1', { host: 'blue-9tnf.onrender.com', 'x-forwarded-host': 'www.form-star.com', 'x-forwarded-proto': 'https' })) === 'https://www.form-star.com', 'wrong');
check('a made-up host is not used', siteOrigin(req('10.0.0.1', { host: 'blue-9tnf.onrender.com', 'x-forwarded-host': 'evil.example' })) === 'https://www.form-star.com', siteOrigin(req('10.0.0.1', { 'x-forwarded-host': 'evil.example' })));
check('the share and this Mac keep their own', siteOrigin(req('127.0.0.1', { host: 'platnms-mac-mini.tail7f705f.ts.net' })) === 'https://platnms-mac-mini.tail7f705f.ts.net' && siteOrigin(req('127.0.0.1', { host: 'localhost:3000' })) === 'http://localhost:3000', siteOrigin(req('127.0.0.1', { host: 'localhost:3000' })));
check('http is never used outside this Mac', siteOrigin(req('10.0.0.1', { host: 'www.form-star.com', 'x-forwarded-proto': 'http' })) === 'https://www.form-star.com', 'wrong');

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
