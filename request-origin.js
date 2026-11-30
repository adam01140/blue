/**
 * Who sent a request, and which address of the site it came to (audit, November 30, 2026).
 *
 * clientAddress(req): the visitor's address, for the wrong-password limit (server.js).
 *   www.form-star.com runs on Render behind Cloudflare: Cloudflare -> Render's proxy -> this server. The
 *   last X-Forwarded-For entry (the one Render's proxy adds) is then a Cloudflare server, so every visitor
 *   coming through the same Cloudflare server shared one count of wrong passwords. Cloudflare names the
 *   visitor in CF-Connecting-IP, but anyone can send that header to the Render address directly
 *   (blue-9tnf.onrender.com), so it's believed only when the request reached Render from one of
 *   Cloudflare's own addresses (https://www.cloudflare.com/ips/, copied November 30, 2026).
 *   Behind a proxy on this machine or a private network (the Tailscale share, Render's proxy), the
 *   address is the one that proxy added last; otherwise the connection's own.
 *
 * siteOrigin(req): where Stripe sends a buyer back. It was built from X-Forwarded-Host, which a visitor
 *   can set, so a checkout could return to any domain. Now only the site's own addresses; anything else
 *   gets https://www.form-star.com.
 *
 * Test: tests/request-origin.test.js.
 */
const net = require('net');

const CLOUDFLARE = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
  '2a06:98c0::/29', '2c0f:f248::/32',
];
const cloudflare = new net.BlockList();
CLOUDFLARE.forEach((r) => { const [a, bits] = r.split('/'); cloudflare.addSubnet(a, Number(bits), net.isIPv6(a) ? 'ipv6' : 'ipv4'); });

function plain(ip) { return String(ip || '').trim().replace(/^::ffff:/, ''); }
function isCloudflare(ip) {
  ip = plain(ip);
  const kind = net.isIPv4(ip) ? 'ipv4' : net.isIPv6(ip) ? 'ipv6' : null;
  return !!kind && cloudflare.check(ip, kind);
}
const PRIVATE = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/i;

function clientAddress(req) {
  const peer = plain(req.socket && req.socket.remoteAddress);
  const forwarded = String((req.get ? req.get('x-forwarded-for') : req.headers['x-forwarded-for']) || '')
    .split(',').map(plain).filter(Boolean);
  if (!PRIVATE.test(peer) || !forwarded.length) return peer || 'unknown';
  const last = forwarded[forwarded.length - 1];
  const cf = plain(req.get ? req.get('cf-connecting-ip') : req.headers['cf-connecting-ip']);
  if (cf && net.isIP(cf) && isCloudflare(last)) return cf;
  return last || 'unknown';
}

const OWN_HOSTS = /^(www\.form-star\.com|form-star\.com|blue-9tnf\.onrender\.com|platnms-mac-mini\.tail7f705f\.ts\.net|localhost(:\d+)?|127\.0\.0\.1(:\d+)?)$/i;
function siteOrigin(req) {
  const h = (name) => String((req.get ? req.get(name) : req.headers[name]) || '').split(',')[0].trim();
  const host = h('x-forwarded-host') || h('host');
  if (!OWN_HOSTS.test(host)) return 'https://www.form-star.com';
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const proto = local ? (h('x-forwarded-proto') || req.protocol || 'http') : 'https';
  return (proto === 'http' && local ? 'http' : 'https') + '://' + host;
}

module.exports = { clientAddress, siteOrigin, isCloudflare, CLOUDFLARE };
