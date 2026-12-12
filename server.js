const path = require('path');
const express = require('express');
const config = require('./src/config');
const db = require('./src/db');
const auth = require('./src/auth');
const gsc = require('./src/gsc');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false }));

app.get('/healthz', (req, res) => { const s = db.status(); res.json({ ok: true, uptime: process.uptime(), storage: s.type, storageOk: s.ok }); });

// Google OAuth 콜백 (브라우저 리다이렉트라 쿠키 인증 대신 state만 확인)
app.get('/api/integrations/gsc/callback', async (req, res) => {
  try {
    if (!req.query.code) throw new Error(req.query.error || 'no code');
    const base = config.PUBLIC_BASE_URL || `${req.headers['x-forwarded-proto'] || req.protocol}://${req.get('host')}`;
    const tok = await gsc.exchangeCode(base, req.query.code);
    db.setting('gscToken', { access_token: tok.access_token, refresh_token: tok.refresh_token, expiresAt: Date.now() + (tok.expires_in || 3600) * 1000 });
    res.redirect('/#/integrations?gsc=connected');
  } catch (e) { res.redirect('/#/integrations?gsc=error&msg=' + encodeURIComponent(e.message)); }
});

app.use('/api', require('./src/routes/api'));
app.use(require('./src/routes/report'));

app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.use(express.static(path.join(__dirname, 'public'), { index: false, etag: true, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
app.get('/', (req, res) => {
  if (!auth.current(req)) return res.redirect('/login');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use((req, res) => res.status(404).send('Not found'));

// 저장소(Postgres 또는 파일)를 먼저 불러온 뒤 요청을 받는다.
db.init().then((s) => {
  const server = app.listen(config.PORT, '0.0.0.0', () => console.log(`weplatform-geo listening on :${config.PORT} (storage: ${s.detail}, AI: ${config.ANTHROPIC_API_KEY ? 'env key' : 'none'})`));
  // 재배포·종료 시 남은 변경을 저장하고 끝낸다
  const stop = (sig) => { console.log(`${sig} received, saving data`); server.close(); db.close().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 8000).unref(); };
  process.on('SIGTERM', () => stop('SIGTERM')); process.on('SIGINT', () => stop('SIGINT'));
}).catch((e) => {
  // 데이터베이스에 연결하지 못하면 빈 상태로 서비스하지 않고 종료한다 (빈 상태로 덮어쓰는 사고 방지)
  console.error('storage init failed:', e.message);
  process.exit(1);
});
