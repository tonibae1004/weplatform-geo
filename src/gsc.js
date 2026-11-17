// Google Search Console 연동 (OAuth 2.0). GOOGLE_CLIENT_ID/SECRET 또는 설정 화면의 값을 사용한다.
const config = require('./config');
const db = require('./db');

// Search Console(검색 유입) + Google Analytics 4(전체 유입) 읽기 전용 권한
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly';

function creds() {
  return {
    clientId: db.setting('googleClientId') || config.GOOGLE_CLIENT_ID,
    clientSecret: db.setting('googleClientSecret') || config.GOOGLE_CLIENT_SECRET
  };
}
function configured() { const c = creds(); return !!(c.clientId && c.clientSecret); }
function redirectUri(baseUrl) { return baseUrl + '/api/integrations/gsc/callback'; }

function authUrl(baseUrl, state) {
  const c = creds();
  const p = new URLSearchParams({ client_id: c.clientId, redirect_uri: redirectUri(baseUrl), response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString();
}

async function exchangeCode(baseUrl, code) {
  const c = creds();
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: redirectUri(baseUrl), grant_type: 'authorization_code' })
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error_description || j.error || 'token exchange failed');
  return j;
}

async function accessToken() {
  const tok = db.setting('gscToken');
  if (!tok) throw new Error('Google 계정이 연결되어 있지 않습니다. 연동 관리에서 계정을 연결하세요.');
  if (tok.expiresAt && Date.now() < tok.expiresAt - 60000) return tok.access_token;
  const c = creds();
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: tok.refresh_token, client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'refresh_token' })
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error_description || 'token refresh failed');
  db.setting('gscToken', { ...tok, access_token: j.access_token, expiresAt: Date.now() + (j.expires_in || 3600) * 1000 });
  return j.access_token;
}

async function api(path, body) {
  const t = await accessToken();
  const res = await fetch('https://www.googleapis.com/webmasters/v3' + path, {
    method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined
  });
  const j = await res.json();
  if (!res.ok) throw new Error((j.error && j.error.message) || 'GSC API error');
  return j;
}

async function sites() { const j = await api('/sites'); return (j.siteEntry || []).map(s => ({ siteUrl: s.siteUrl, permission: s.permissionLevel })); }

async function performance(siteUrl, days = 28, dimension = 'query') {
  const end = new Date(); end.setDate(end.getDate() - 2);
  const start = new Date(end); start.setDate(start.getDate() - days);
  const fmt = d => d.toISOString().slice(0, 10);
  const j = await api('/sites/' + encodeURIComponent(siteUrl) + '/searchAnalytics/query', { startDate: fmt(start), endDate: fmt(end), dimensions: [dimension], rowLimit: 50 });
  return (j.rows || []).map(r => ({ key: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: +(r.ctr * 100).toFixed(1), position: +r.position.toFixed(1) }));
}

module.exports = { configured, authUrl, exchangeCode, accessToken, sites, performance, connected: () => !!db.setting('gscToken') };
