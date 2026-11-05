// 로그인 + HMAC 서명 쿠키 세션 (외부 의존성 없음)
const crypto = require('crypto');
const { ADMIN_ID, ADMIN_PW, SESSION_SECRET } = require('./config');

const COOKIE = 'wgeo_session';
const TTL_MS = 1000 * 60 * 60 * 24 * 14;

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
function verify(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (e) { return null; }
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(kv => {
    const i = kv.indexOf('='); if (i < 0) return;
    out[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1).trim());
  });
  return out;
}
function safeEq(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = {
  login(req, res) {
    const { username, password } = req.body || {};
    if (!safeEq(username || '', ADMIN_ID) || !safeEq(password || '', ADMIN_PW)) {
      return res.status(401).json({ ok: false, error: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    }
    const token = sign({ u: username, exp: Date.now() + TTL_MS });
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TTL_MS / 1000}${secure ? '; Secure' : ''}`);
    res.json({ ok: true, user: { username } });
  },
  logout(req, res) {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
    res.json({ ok: true });
  },
  current(req) {
    return verify(parseCookies(req)[COOKIE]);
  },
  requireAuth(req, res, next) {
    const s = verify(parseCookies(req)[COOKIE]);
    if (!s) return res.status(401).json({ ok: false, error: 'unauthorized' });
    req.user = s; next();
  }
};
