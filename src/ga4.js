// Google Analytics 4 연동: 실제 유입(세션) 데이터를 채널 그룹·소스별로 가져온다.
// Google Search Console과 같은 OAuth 연결(src/gsc.js)을 쓰며 analytics.readonly 범위가 필요하다.
const gsc = require('./gsc');

async function call(url, body) {
  const t = await gsc.accessToken();
  const res = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (j.error && j.error.message) || 'GA4 API 오류';
    if (res.status === 403 && /scope|insufficient/i.test(msg)) throw new Error('Google 계정 연결에 애널리틱스 읽기 권한이 없습니다. 연동 관리에서 "다시 연결"을 눌러 권한을 추가하세요.');
    throw new Error(msg);
  }
  return j;
}

// 접근 가능한 GA4 속성 목록
async function properties() {
  const j = await call('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200');
  const out = [];
  for (const a of j.accountSummaries || []) for (const p of a.propertySummaries || []) out.push({ id: String(p.property || '').replace('properties/', ''), name: p.displayName, account: a.displayName });
  return out;
}

const rows = (j, dims, mets) => (j.rows || []).map(r => {
  const o = {};
  dims.forEach((d, i) => { o[d] = r.dimensionValues[i].value; });
  mets.forEach((m, i) => { o[m] = Number(r.metricValues[i].value); });
  return o;
});

// 소스 이름 → 플랫폼 (등록 채널과 대응시키기 위한 분류. GA4가 기록한 소스 문자열 기준)
const SOURCE_MAP = [
  ['instagram', /instagram|^ig$|l\.instagram/i], ['youtube', /youtube|youtu\.be/i], ['tiktok', /tiktok/i], ['naverblog', /blog\.naver|m\.blog\.naver/i],
  ['facebook', /facebook|^fb$|l\.facebook|m\.facebook/i], ['x', /^t\.co$|twitter|^x\.com$/i], ['kakao', /kakao/i], ['threads', /threads/i], ['linkedin', /linkedin|lnkd/i], ['naverstore', /smartstore|shopping\.naver|brand\.naver/i]
];
const platformOfSource = (s) => { for (const [k, re] of SOURCE_MAP) if (re.test(s)) return k; return ''; };

async function inflow(propertyId, days = 28) {
  const id = String(propertyId || '').replace(/\D/g, '');
  if (!id) throw new Error('GA4 속성 ID가 설정되지 않았습니다. 프로젝트 설정에서 입력하세요.');
  const base = `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`;
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }];
  const metrics = [{ name: 'sessions' }, { name: 'totalUsers' }, { name: 'engagedSessions' }];
  const mets = ['sessions', 'totalUsers', 'engagedSessions'];
  const orderBys = [{ metric: { metricName: 'sessions' }, desc: true }];
  const [g, s] = await Promise.all([
    call(base, { dateRanges, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics, orderBys, limit: 25 }),
    call(base, { dateRanges, dimensions: [{ name: 'sessionSource' }, { name: 'sessionMedium' }], metrics, orderBys, limit: 100 })
  ]);
  const groups = rows(g, ['channelGroup'], mets);
  const sources = rows(s, ['source', 'medium'], mets).map(r => ({ ...r, platform: platformOfSource(r.source) }));
  const total = groups.reduce((a, r) => a + r.sessions, 0);
  const byPlatform = {};
  sources.forEach(r => { if (r.platform) { const p = byPlatform[r.platform] || { platform: r.platform, sessions: 0, totalUsers: 0, engagedSessions: 0, sources: [] }; p.sessions += r.sessions; p.totalUsers += r.totalUsers; p.engagedSessions += r.engagedSessions; p.sources.push(`${r.source} / ${r.medium}`); byPlatform[r.platform] = p; } });
  return {
    propertyId: id, days, fetchedAt: new Date().toISOString(), totalSessions: total, groups, sources: sources.slice(0, 30), byPlatform: Object.values(byPlatform).sort((a, b) => b.sessions - a.sessions),
    note: `Google Analytics 4 Data API에서 가져온 최근 ${days}일(어제까지) 세션 데이터입니다. 채널별 유입은 GA4가 기록한 소스 문자열로 분류하며, 상위 100개 소스/매체만 조회합니다. UTM이 없는 앱 내 링크는 direct로 집계될 수 있습니다.`
  };
}

// 랜딩폼 트래킹 이벤트 수신 현황: 폼 항목 유효/무효 이벤트가 GA4에 실제로 들어오는지 확인한다.
// field_name 별 분해는 GA4에서 field_name을 이벤트 범위 맞춤 측정기준으로 등록해야 조회된다(미등록이면 byField=null).
const FORM_EVENTS = ['form_field_valid', 'form_field_invalid', 'form_submit_attempt', 'generate_lead'];
async function formEvents(propertyId, days = 28) {
  const id = String(propertyId || '').replace(/\D/g, '');
  if (!id) throw new Error('GA4 속성 ID가 설정되지 않았습니다. 프로젝트 설정에서 입력하세요.');
  const base = `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`;
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }];
  const filter = { filter: { fieldName: 'eventName', inListFilter: { values: FORM_EVENTS } } };
  const j = await call(base, { dateRanges, dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: filter, limit: 20 });
  const counts = Object.fromEntries(FORM_EVENTS.map(n => [n, 0]));
  rows(j, ['eventName'], ['eventCount']).forEach(r => { counts[r.eventName] = r.eventCount; });
  let byField = null; let byFieldNote = '';
  try {
    const f = await call(base, { dateRanges, dimensions: [{ name: 'eventName' }, { name: 'customEvent:field_name' }], metrics: [{ name: 'eventCount' }], dimensionFilter: filter, limit: 100 });
    byField = rows(f, ['eventName', 'field'], ['eventCount']);
  } catch (e) { byFieldNote = 'field_name 측정기준이 GA4에 등록되어 있지 않아 항목별 분해는 조회하지 못했습니다. (관리 > 맞춤 정의 > 맞춤 측정기준 > 이벤트 범위, 매개변수 field_name)'; }
  return { propertyId: id, days, fetchedAt: new Date().toISOString(), counts, byField, byFieldNote, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}

module.exports = { properties, inflow, platformOfSource, formEvents, FORM_EVENTS };
