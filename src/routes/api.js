const express = require('express');
const multer = require('multer');
const db = require('../db');
const auth = require('../auth');
const jobs = require('../jobs');
const ai = require('../ai');
const gsc = require('../gsc');
const config = require('../config');
const { crawlSite, normalizeUrl, storePlatform } = require('../crawler');
const { runAudit } = require('../engines');
const analysis = require('../services/analysis');
const tracking = require('../services/tracking');
const ocr = require('../ocr');
const platforms = require('../platforms');
const channels = require('../services/channels');
const ga4 = require('../ga4');
const actions = require('../services/actions');
const compare = require('../services/compare');
const proposals = require('../services/proposals');
const render = require('../render');
const { gradeInfo } = require('../engines/grade');
const reportRouter = require('./report');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function baseUrl(req) {
  if (config.PUBLIC_BASE_URL) return config.PUBLIC_BASE_URL;
  const proto = req.headers['x-forwarded-proto'] || req.protocol;
  return `${proto}://${req.get('host')}`;
}
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const listify = v => Array.isArray(v) ? v.map(s => String(s).trim()).filter(Boolean) : String(v || '').split(/[\n,]/).map(s => s.trim()).filter(Boolean);

// ---------- 인증 ----------
router.post('/login', auth.login);
router.post('/logout', auth.logout);
router.get('/me', (req, res) => { const u = auth.current(req); res.json({ ok: !!u, user: u ? { username: u.u } : null }); });
router.use(auth.requireAuth);

// ---------- 작업 상태 ----------
router.get('/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  if (!j) return res.status(404).json({ ok: false, error: 'job not found' });
  res.json({ ok: true, job: { id: j.id, type: j.type, status: j.status, progress: j.progress, error: j.error, result: j.status === 'done' ? j.result : null } });
});

// ---------- 광고주 ----------
router.get('/advertisers', (req, res) => {
  const list = db.all('advertisers').map(a => ({ ...a, siteCount: db.find('sites', s => s.advertiserId === a.id).length }));
  res.json({ ok: true, items: list });
});
router.post('/advertisers', (req, res) => {
  const { name, contact, memo } = req.body || {};
  if (!name) return res.status(400).json({ ok: false, error: '광고주명을 입력하세요.' });
  res.json({ ok: true, item: db.insert('advertisers', { name: String(name).trim(), contact: contact || '', memo: memo || '' }) });
});
router.put('/advertisers/:id', (req, res) => {
  const { name, contact, memo } = req.body || {};
  const item = db.update('advertisers', req.params.id, { ...(name ? { name } : {}), contact: contact || '', memo: memo || '' });
  if (!item) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true, item });
});
router.delete('/advertisers/:id', (req, res) => {
  db.find('sites', s => s.advertiserId === req.params.id).forEach(s => removeSite(s.id));
  db.remove('advertisers', req.params.id);
  res.json({ ok: true });
});

// ---------- 사이트(프로젝트) ----------
function removeSite(id) {
  ['audits', 'prompts', 'promptRuns', 'reports', 'tracks', 'trackRuns', 'extractions'].forEach(c => db.find(c, x => x.siteId === id).forEach(x => db.remove(c, x.id)));
  db.remove('sites', id);
}
function siteView(s) {
  const audits = db.find('audits', a => a.siteId === s.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const last = audits[0];
  const adv = db.get('advertisers', s.advertiserId);
  const plat = storePlatform(s.url);
  return { ...s, advertiserName: adv ? adv.name : '', auditCount: audits.length, lastAudit: last ? { id: last.id, createdAt: last.createdAt, summary: last.result.summary } : null,
    // 대표 URL이 스토어 플랫폼이면 사이트 진단이 불가능하므로 화면에 안내한다 (채널·Off-site·가시성 분석은 사용 가능)
    urlNotice: plat ? `대표 URL이 ${plat} 주소입니다. ${plat}는 자동 수집을 차단하고 페이지 구조도 플랫폼 공통 템플릿이라 사이트 진단을 할 수 없습니다. 프로젝트 설정에서 대표 URL을 브랜드 공식 웹사이트로 바꾸고, 스토어 주소는 "기타 채널"에 등록하세요. 공식 웹사이트가 없다면 채널·유입, Off-site, 브랜드 가시성 분석은 그대로 사용할 수 있습니다.` : '' };
}
router.get('/sites', (req, res) => {
  let list = db.all('sites');
  if (req.query.advertiserId) list = list.filter(s => s.advertiserId === req.query.advertiserId);
  res.json({ ok: true, items: list.map(siteView) });
});
router.get('/sites/:id', (req, res) => {
  const s = db.get('sites', req.params.id); if (!s) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true, item: siteView(s) });
});
function defaultAdvertiser() {
  let a = db.find('advertisers', x => x.isDefault)[0];
  if (!a) a = db.insert('advertisers', { name: '미분류 광고주', isDefault: true, contact: '', memo: '' });
  return a;
}
// SNS·채널 입력 정리: 플랫폼별 필드(핸들만 입력해도 됨)와 자유 입력(otherChannels, channels)을 합쳐 채널 목록으로 만든다.
const CHANNEL_FIELDS = ['instagram', 'youtube', 'tiktok', 'naverblog'];
const hasChannelInput = (b) => [...CHANNEL_FIELDS, 'otherChannels', 'channels'].some(k => b[k] !== undefined);
function channelsFrom(b) {
  const inputs = [];
  CHANNEL_FIELDS.forEach(k => { if (b[k]) String(b[k]).split(/[\n,]+/).forEach(v => { if (v.trim()) inputs.push(platforms.fromField(k, v)); }); });
  if (b.otherChannels) inputs.push(b.otherChannels);
  if (b.channels) inputs.push(b.channels);
  return platforms.parseChannels(inputs);
}
const mergeChannels = (a, b) => [...new Map([...(a || []), ...(b || [])].map(c => [c.key, c])).values()];
// 경쟁사 입력: "이름 URL" 또는 URL 또는 이름. URL이 있는 항목만 사이트 비교 대상이 된다 (최대 3곳).
const hostKey = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
const mergeCompetitorSites = (a, b) => [...new Map([...(a || []), ...(b || [])].map(c => [hostKey(c.url), c])).values()].slice(0, compare.MAX_COMPETITORS);

router.post('/sites', (req, res) => {
  const b = req.body || {};
  const url = normalizeUrl(b.url);
  if (!url) return res.status(400).json({ ok: false, error: '올바른 URL을 입력하세요.' });
  const advertiserId = b.advertiserId || defaultAdvertiser().id;
  const ch = channelsFrom(b);
  const cp = compare.parseCompetitors(b.competitors);
  const item = db.insert('sites', {
    advertiserId, url, name: b.name || new URL(url).hostname, brand: b.brand || '', keywords: listify(b.keywords), competitors: cp.names, competitorSites: cp.sites.slice(0, compare.MAX_COMPETITORS),
    urls: listify(b.urls), techs: listify(b.techs), adItems: [], industry: b.industry || '', description: b.description || '', gscSiteUrl: b.gscSiteUrl || '', channels: ch.channels, ga4PropertyId: String(b.ga4PropertyId || '').replace(/\D/g, '')
  });
  res.json({ ok: true, item: siteView(item), rejectedChannels: ch.rejected, rejectedCompetitors: cp.rejected });
});
// 채널 추가 (사이트에서 발견된 채널을 한 번에 등록할 때 사용)
router.post('/sites/:id/channels', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const ch = platforms.parseChannels((req.body || {}).urls || []);
  const item = db.update('sites', site.id, { channels: mergeChannels(site.channels, ch.channels) });
  res.json({ ok: true, item: siteView(item), added: ch.channels.length, rejectedChannels: ch.rejected });
});
router.put('/sites/:id', (req, res) => {
  const b = req.body || {};
  const patch = {};
  if (b.url) { const u = normalizeUrl(b.url); if (!u) return res.status(400).json({ ok: false, error: '올바른 URL' }); patch.url = u; }
  ['name', 'brand', 'industry', 'description', 'advertiserId', 'gscSiteUrl'].forEach(k => { if (b[k] !== undefined) patch[k] = b[k]; });
  ['keywords', 'urls', 'techs'].forEach(k => { if (b[k] !== undefined) patch[k] = listify(b[k]); });
  let rejected = []; let rejectedCompetitors = [];
  if (b.competitors !== undefined) { const cp = compare.parseCompetitors(b.competitors); patch.competitors = cp.names; patch.competitorSites = cp.sites.slice(0, compare.MAX_COMPETITORS); rejectedCompetitors = cp.rejected; }
  if (hasChannelInput(b)) { const ch = channelsFrom(b); patch.channels = ch.channels; rejected = ch.rejected; }
  if (b.ga4PropertyId !== undefined) patch.ga4PropertyId = String(b.ga4PropertyId || '').replace(/\D/g, '');
  const item = db.update('sites', req.params.id, patch);
  if (!item) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true, item: siteView(item), rejectedChannels: rejected, rejectedCompetitors });
});
router.delete('/sites/:id', (req, res) => { removeSite(req.params.id); res.json({ ok: true }); });

// ---------- 진단 ----------
function startAudit(site) {
  return jobs.start('audit', { siteId: site.id }, async (progress) => {
    progress('사이트 크롤링 중...');
    const crawl = await crawlSite(site.url, { maxPages: config.CRAWL_MAX_PAGES });
    progress(`페이지 ${crawl.pages.length}개 분석 중...`);
    const result = runAudit(crawl, site);
    const audit = db.insert('audits', { siteId: site.id, url: site.url, result, crawlMeta: { pages: crawl.pages.length, errors: crawl.errors, log: crawl.log, robotsRaw: crawl.robots.raw, llmsRaw: crawl.llmsTxt.raw, social: crawl.social } });
    // 등록한 채널이 있거나 사이트에서 채널 링크가 발견되면 채널·유입 경로 분석도 함께 실행한다. 실패해도 진단 결과는 유지한다.
    let channelScore = null;
    const fresh = db.get('sites', site.id) || site;
    if ((fresh.channels || []).length || crawl.social.links.length) {
      try {
        progress(`SNS 채널 ${(fresh.channels || []).length}개 분석 중...`);
        const ch = await channels.analyzeChannels(fresh, crawl.social);
        db.insert('promptRuns', { siteId: site.id, kind: 'channels', result: ch });
        channelScore = ch.score;
      } catch (e) { console.error('channel analysis failed', e); }
    }
    // 경쟁사가 등록되어 있으면 같은 조건으로 진단해 비교한다. 실패해도 자사 진단 결과는 유지한다.
    let compareRank = null;
    if ((fresh.competitorSites || []).length) {
      try {
        const cmp = await compare.runComparison(fresh, result, crawl.social.links, progress);
        db.insert('promptRuns', { siteId: site.id, kind: 'compare', result: cmp });
        compareRank = cmp.ok ? cmp.rank : null;
      } catch (e) { console.error('competitor comparison failed', e); }
    }
    return { auditId: audit.id, summary: result.summary, channelScore, compareRank };
  });
}
// 경쟁사 비교만 다시 실행 (자사는 최신 진단 결과를 쓴다)
router.post('/sites/:id/analysis/compare', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  if (!(site.competitorSites || []).length) return res.status(400).json({ ok: false, error: '비교할 경쟁사 사이트가 없습니다. 프로젝트 설정에서 경쟁사 이름과 URL을 입력하세요.' });
  const audit = latestAudit(site.id);
  if (!audit) return res.status(400).json({ ok: false, error: '먼저 사이트 진단을 실행하세요.' });
  const job = jobs.start('compare', { siteId: site.id }, async (progress) => {
    const social = audit.crawlMeta && audit.crawlMeta.social ? audit.crawlMeta.social.links : [];
    const result = await compare.runComparison(site, audit.result, social, progress);
    const row = db.insert('promptRuns', { siteId: site.id, kind: 'compare', result });
    return { id: row.id, ok: result.ok };
  });
  res.json({ ok: true, jobId: job.id });
});
router.post('/sites/:id/audit', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const job = startAudit(site); res.json({ ok: true, jobId: job.id });
});
// 대시보드 URL 입력 → 사이트 자동 생성 + 진단
router.post('/quick-audit', (req, res) => {
  const b = req.body || {};
  // 웹사이트 URL은 최대 5개. 첫 번째는 대표 URL(진단 대상), 나머지는 랜딩페이지로 함께 등록한다.
  const given = [b.url, ...(Array.isArray(b.urls) ? b.urls : listify(b.urls))].map(u => normalizeUrl(u)).filter(Boolean);
  const all = [...new Set(given)].slice(0, 5);
  const url = all[0];
  if (!url) return res.status(400).json({ ok: false, error: '올바른 URL을 입력하세요.' });
  const extras = all.slice(1);
  const host = new URL(url).hostname;
  const ch = channelsFrom(b);
  const cp = compare.parseCompetitors(b.competitors);
  let site = db.find('sites', s => { try { return new URL(s.url).hostname === host; } catch (e) { return false; } })[0];
  if (!site) site = db.insert('sites', { advertiserId: defaultAdvertiser().id, url, name: host, brand: b.brand || '', keywords: listify(b.keywords), techs: listify(b.techs), adItems: [], industry: b.industry || '', competitors: cp.names, competitorSites: cp.sites.slice(0, compare.MAX_COMPETITORS), urls: extras, channels: ch.channels });
  else {
    // 이미 등록된 사이트면 새로 입력한 값만 반영한다 (빈 칸은 기존 값을 지우지 않는다).
    const patch = {};
    if (String(b.brand || '').trim()) patch.brand = String(b.brand).trim();
    if (String(b.industry || '').trim()) patch.industry = String(b.industry).trim();
    if (listify(b.keywords).length) patch.keywords = [...new Set([...(site.keywords || []), ...listify(b.keywords)])];
    if (listify(b.techs).length) patch.techs = [...new Set([...(site.techs || []), ...listify(b.techs)])];
    if (extras.length) patch.urls = [...new Set([...(site.urls || []), ...extras])].filter(u => u !== site.url).slice(0, 4);
    if (ch.channels.length) patch.channels = mergeChannels(site.channels, ch.channels);
    if (cp.sites.length || cp.names.length) { patch.competitorSites = mergeCompetitorSites(site.competitorSites, cp.sites); patch.competitors = [...new Set([...(site.competitors || []), ...cp.names])]; }
    if (Object.keys(patch).length) site = db.update('sites', site.id, patch);
  }
  const job = startAudit(site); res.json({ ok: true, jobId: job.id, siteId: site.id, channels: (site.channels || []).length, competitors: (site.competitorSites || []).length, landingUrls: 1 + (site.urls || []).length, rejectedChannels: ch.rejected, rejectedCompetitors: cp.rejected });
});
router.get('/sites/:id/audits', (req, res) => {
  const list = db.find('audits', a => a.siteId === req.params.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(a => ({ id: a.id, createdAt: a.createdAt, summary: a.result.summary }));
  res.json({ ok: true, items: list });
});
router.get('/audits/:id', (req, res) => {
  const a = db.get('audits', req.params.id); if (!a) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true, item: a });
});
router.delete('/audits/:id', (req, res) => { db.remove('audits', req.params.id); res.json({ ok: true }); });

// ---------- 프롬프트 ----------
const PROMPT_TEMPLATES = (site) => {
  const b = site.brand || new URL(site.url).hostname; const kws = site.keywords && site.keywords.length ? site.keywords : [site.industry || '서비스'];
  const out = [];
  kws.slice(0, 5).forEach(k => {
    out.push({ text: `${k} 추천해줘`, category: '추천' });
    out.push({ text: `${k} 고를 때 뭘 봐야 해?`, category: '정보' });
    out.push({ text: `${k} 잘하는 업체(브랜드) 알려줘`, category: '추천' });
  });
  out.push({ text: `${b} 어떤 회사야?`, category: '브랜드' });
  out.push({ text: `${b} 후기 어때?`, category: '브랜드' });
  if (site.competitors && site.competitors[0]) out.push({ text: `${b} vs ${site.competitors[0]} 비교해줘`, category: '비교' });
  return out;
};
router.get('/prompts', (req, res) => {
  let list = db.all('prompts');
  if (req.query.siteId) list = list.filter(p => p.siteId === req.query.siteId);
  res.json({ ok: true, items: list });
});
router.post('/prompts', (req, res) => {
  const { siteId, text, category } = req.body || {};
  if (!siteId || !text) return res.status(400).json({ ok: false, error: '사이트와 프롬프트 내용을 입력하세요.' });
  res.json({ ok: true, item: db.insert('prompts', { siteId, text: String(text).trim(), category: category || '', active: true }) });
});
router.post('/prompts/bulk', (req, res) => {
  const { siteId, items } = req.body || {};
  if (!siteId || !Array.isArray(items)) return res.status(400).json({ ok: false, error: 'invalid' });
  const created = items.filter(i => i && i.text).map(i => db.insert('prompts', { siteId, text: String(i.text).trim(), category: i.category || '', active: true }));
  res.json({ ok: true, items: created });
});
router.put('/prompts/:id', (req, res) => {
  const { text, category, active } = req.body || {};
  const item = db.update('prompts', req.params.id, { ...(text !== undefined ? { text } : {}), ...(category !== undefined ? { category } : {}), ...(active !== undefined ? { active: !!active } : {}) });
  if (!item) return res.status(404).json({ ok: false, error: 'not found' });
  res.json({ ok: true, item });
});
router.delete('/prompts/:id', (req, res) => { db.remove('prompts', req.params.id); res.json({ ok: true }); });
router.post('/prompts/generate', wrap(async (req, res) => {
  const site = db.get('sites', (req.body || {}).siteId); if (!site) return res.status(404).json({ ok: false, error: 'site not found' });
  let items = PROMPT_TEMPLATES(site); let engine = 'templates';
  if (ai.available()) {
    try {
      const j = await ai.json('당신은 한국 소비자가 ChatGPT·Perplexity·네이버 AI에게 실제로 물어볼 법한 질문을 설계하는 GEO 전략가입니다.',
        `브랜드: ${site.brand || ''}\n사이트: ${site.url}\n업종: ${site.industry || ''}\n설명: ${site.description || ''}\n키워드: ${(site.keywords || []).join(', ')}\n경쟁사: ${(site.competitors || []).join(', ')}\n\n이 브랜드가 AI 답변에 추천·인용되어야 하는 자연어 질문 15개를 만드세요. 카테고리는 추천/정보/비교/브랜드/구매 중 하나. 브랜드명을 직접 넣은 질문은 3개 이하로.\n[{"text":"질문","category":"추천"}]`, { maxTokens: 3000, effort: 'low' });
      if (Array.isArray(j) && j.length) { items = j; engine = 'claude'; }
    } catch (e) { /* 템플릿 사용 */ }
  }
  res.json({ ok: true, engine, items });
}));

// ---------- 실행: 이미지 → HTML ----------
router.post('/extract', upload.single('image'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: '이미지 파일을 업로드하세요.' });
  const mime = req.file.mimetype;
  if (!/^image\/(png|jpeg|jpg|webp|gif)$/.test(mime)) return res.status(400).json({ ok: false, error: 'PNG, JPG, WEBP, GIF 이미지만 지원합니다.' });
  const { siteId, productName, brand } = req.body || {};
  const site = siteId ? db.get('sites', siteId) : null;
  const job = jobs.start('extract', { siteId }, async (progress) => {
    progress(ai.available() ? 'Claude Vision으로 텍스트 추출 중...' : 'OCR(tesseract) 처리 중... (최초 실행 시 언어 데이터 다운로드로 1~2분 소요)');
    const out = await ocr.imageToHtml(req.file.buffer, mime === 'image/jpg' ? 'image/jpeg' : mime, { productName, brand: brand || (site && site.brand) || '' });
    const row = db.insert('extractions', { siteId: siteId || '', fileName: req.file.originalname, engine: out.engine, data: out.data, html: out.html, productName: out.data.productName });
    return { id: row.id, engine: out.engine, data: out.data, html: out.html };
  });
  res.json({ ok: true, jobId: job.id });
}));
router.get('/extractions', (req, res) => {
  let list = db.all('extractions'); if (req.query.siteId) list = list.filter(x => x.siteId === req.query.siteId);
  res.json({ ok: true, items: list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(x => ({ id: x.id, siteId: x.siteId, fileName: x.fileName, engine: x.engine, productName: x.productName, createdAt: x.createdAt, html: x.html, data: x.data })) });
});
router.delete('/extractions/:id', (req, res) => { db.remove('extractions', req.params.id); res.json({ ok: true }); });

// ---------- 분석 ----------
function latestAudit(siteId) { return db.find('audits', a => a.siteId === siteId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null; }
function latestRun(siteId, kind) { return db.find('promptRuns', r => r.siteId === siteId && r.kind === kind).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null; }
// 등급 근거·경쟁사 비교·보완 방안·운영 제안 HTML (공유 리포트와 같은 렌더러)
function proposalData(site, audit) {
  const r = (k) => (latestRun(site.id, k) || {}).result || null;
  return { audit: audit ? audit.result : null, compare: r('compare'), offsite: r('offsite'), channels: r('channels'), visibility: r('visibility'), ga4: r('ga4'),
    prompts: db.find('prompts', p => p.siteId === site.id && p.active !== false).map(p => p.text), gscConnected: gsc.connected() };
}
function fragmentsFor(site, audit) {
  const d = proposalData(site, audit); const P = proposals.all(site, d);
  return { grade: audit ? render.grade(gradeInfo(audit.result)) : '', compare: render.compare(d.compare, site), content: render.content(P.content), press: render.press(P.press), operation: render.operation(P.operation),
    gradeLine: audit ? (() => { const g = gradeInfo(audit.result); return `${g.grade}(${g.label}) · ${g.band.min}~${g.band.max}점 구간${g.capped ? ` · 결격 항목으로 상한 ${g.grade} 적용` : ''}${g.next ? ` · ${g.next.grade}등급까지 ${g.next.need}점` : ''}`; })() : '' };
}
router.get('/sites/:id/analysis', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const audit = latestAudit(site.id);
  res.json({ ok: true, site: siteView(site), audit: audit ? { id: audit.id, createdAt: audit.createdAt, result: audit.result, crawlMeta: audit.crawlMeta } : null,
    visibility: latestRun(site.id, 'visibility'), offsite: latestRun(site.id, 'offsite'), strategy: latestRun(site.id, 'strategy'), aiAvailable: ai.available(),
    actionPlan: actions.plan(site, { audit: audit ? audit.result : null, channels: (latestRun(site.id, 'channels') || {}).result, ga4: (latestRun(site.id, 'ga4') || {}).result }),
    compare: latestRun(site.id, 'compare'), fragments: fragmentsFor(site, audit),
    channels: latestRun(site.id, 'channels'), ga4: { googleConfigured: gsc.configured(), connected: gsc.connected(), propertyId: site.ga4PropertyId || '', last: latestRun(site.id, 'ga4') } });
});
// 채널·유입 경로 분석 (사이트 → 채널 링크는 최근 진단 때 수집한 페이지 기준)
router.post('/sites/:id/analysis/channels', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const audit = latestAudit(site.id);
  const social = audit && audit.crawlMeta ? audit.crawlMeta.social || null : null;
  if (!(site.channels || []).length && !(social && social.links.length)) return res.status(400).json({ ok: false, error: '등록된 SNS 채널이 없습니다. 프로젝트 설정이나 대시보드에서 채널 링크를 입력하세요.' });
  const job = jobs.start('channels', { siteId: site.id }, async (progress) => {
    progress(`SNS 채널 ${(site.channels || []).length}개의 공개 데이터 수집 중...`);
    const result = await channels.analyzeChannels(site, social);
    const row = db.insert('promptRuns', { siteId: site.id, kind: 'channels', result });
    return { id: row.id, result };
  });
  res.json({ ok: true, jobId: job.id });
});
// GA4 실제 유입 데이터
router.get('/sites/:id/ga4', wrap(async (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const result = await ga4.inflow(site.ga4PropertyId, Number(req.query.days) || 28);
  const row = db.insert('promptRuns', { siteId: site.id, kind: 'ga4', result });
  res.json({ ok: true, item: row });
}));
router.get('/integrations/ga4/properties', wrap(async (req, res) => { res.json({ ok: true, items: await ga4.properties() }); }));
router.post('/sites/:id/analysis/visibility', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const prompts = db.find('prompts', p => p.siteId === site.id && p.active !== false);
  if (!prompts.length) return res.status(400).json({ ok: false, error: '먼저 프롬프트 메뉴에서 이 사이트의 프롬프트를 등록하세요.' });
  if (!ai.available()) return res.status(400).json({ ok: false, error: 'AI 가시성 테스트에는 Claude API 키가 필요합니다. 연동 관리에서 등록하세요.' });
  const job = jobs.start('visibility', { siteId: site.id }, async (progress) => {
    progress(`프롬프트 ${Math.min(prompts.length, 10)}개 AI 답변 생성·평가 중...`);
    const result = await analysis.brandVisibility(site, prompts, { max: 10 });
    const row = db.insert('promptRuns', { siteId: site.id, kind: 'visibility', result });
    return { id: row.id, result };
  });
  res.json({ ok: true, jobId: job.id });
});
router.post('/sites/:id/analysis/offsite', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const job = jobs.start('offsite', { siteId: site.id }, async (progress) => {
    progress('외부 언급 검색 중...');
    const result = await analysis.offsite(site);
    const row = db.insert('promptRuns', { siteId: site.id, kind: 'offsite', result });
    return { id: row.id, result };
  });
  res.json({ ok: true, jobId: job.id });
});
router.post('/sites/:id/analysis/strategy', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const audit = latestAudit(site.id);
  if (!audit) return res.status(400).json({ ok: false, error: '먼저 사이트 진단을 실행하세요.' });
  const job = jobs.start('strategy', { siteId: site.id }, async (progress) => {
    progress(ai.available() ? 'AI가 개선 전략 보고서를 작성 중...' : '규칙 기반 보고서 생성 중...');
    const vis = latestRun(site.id, 'visibility'); const off = latestRun(site.id, 'offsite');
    const result = await analysis.strategyReport(site, audit.result, vis && vis.result, off && off.result);
    const row = db.insert('promptRuns', { siteId: site.id, kind: 'strategy', result: { ...result, auditId: audit.id } });
    return { id: row.id, result };
  });
  res.json({ ok: true, jobId: job.id });
});

// ---------- 공유 리포트 ----------
router.post('/sites/:id/report', (req, res) => {
  const site = db.get('sites', req.params.id); if (!site) return res.status(404).json({ ok: false, error: 'not found' });
  const audit = latestAudit(site.id);
  if (!audit) return res.status(400).json({ ok: false, error: '먼저 사이트 진단을 실행하세요.' });
  const token = db.id(22);
  const report = db.insert('reports', {
    id: token, siteId: site.id, title: (req.body || {}).title || `${site.brand || site.name} AI 검색 최적화 진단 보고서`,
    snapshot: reportRouter.snapshotFor(site), views: 0
  });
  res.json({ ok: true, item: { id: report.id, url: `${baseUrl(req)}/r/${report.id}`, createdAt: report.createdAt, title: report.title } });
});
router.get('/reports', (req, res) => {
  let list = db.all('reports'); if (req.query.siteId) list = list.filter(r => r.siteId === req.query.siteId);
  res.json({ ok: true, items: list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(r => ({ id: r.id, siteId: r.siteId, title: r.title, createdAt: r.createdAt, views: r.views || 0, url: `${baseUrl(req)}/r/${r.id}` })) });
});
router.delete('/reports/:id', (req, res) => { db.remove('reports', req.params.id); res.json({ ok: true }); });

// ---------- 성과추적 ----------
router.get('/tracks', (req, res) => {
  let list = db.all('tracks'); if (req.query.siteId) list = list.filter(t => t.siteId === req.query.siteId);
  res.json({ ok: true, items: list.map(t => {
    const runs = db.find('trackRuns', r => r.trackId === t.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { ...t, runCount: runs.length, lastRun: runs[0] || null, history: runs.slice(0, 20).reverse().map(r => ({ createdAt: r.createdAt, pageScore: r.result.pageScore, readiness: r.result.readiness && r.result.readiness.score, cited: r.result.citations && r.result.citations.citedUrlCount, ok: r.result.ok })) };
  }) });
});
router.post('/tracks', (req, res) => {
  const { siteId, url, label } = req.body || {};
  const u = normalizeUrl(url); if (!u) return res.status(400).json({ ok: false, error: '올바른 URL을 입력하세요.' });
  const site = siteId ? db.get('sites', siteId) : null;
  const item = db.insert('tracks', { siteId: site ? site.id : '', url: u, label: label || '' });
  res.json({ ok: true, item });
});
router.post('/tracks/:id/run', (req, res) => {
  const t = db.get('tracks', req.params.id); if (!t) return res.status(404).json({ ok: false, error: 'not found' });
  const site = t.siteId ? db.get('sites', t.siteId) : {};
  const prompts = t.siteId ? db.find('prompts', p => p.siteId === t.siteId && p.active !== false) : [];
  const job = jobs.start('track', { trackId: t.id }, async (progress) => {
    progress('페이지 분석 및 인용 추적 중...');
    const result = await tracking.trackUrl(t, site || {}, prompts);
    const row = db.insert('trackRuns', { trackId: t.id, result });
    return { id: row.id, result };
  });
  res.json({ ok: true, jobId: job.id });
});
router.get('/tracks/:id/runs', (req, res) => {
  res.json({ ok: true, items: db.find('trackRuns', r => r.trackId === req.params.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
});
router.delete('/tracks/:id', (req, res) => { db.find('trackRuns', r => r.trackId === req.params.id).forEach(r => db.remove('trackRuns', r.id)); db.remove('tracks', req.params.id); res.json({ ok: true }); });

// ---------- 연동 관리 ----------
router.get('/integrations', (req, res) => {
  res.json({ ok: true, anthropic: { configured: ai.available(), source: db.setting('anthropicApiKey') ? 'settings' : (config.ANTHROPIC_API_KEY ? 'env' : 'none'), model: ai.MODEL },
    google: { configured: gsc.configured(), connected: gsc.connected(), redirectUri: baseUrl(req) + '/api/integrations/gsc/callback' },
    naver: { note: '네이버 서치어드바이저는 공개 API가 없어 사이트 등록·사이트맵 제출은 수동으로 진행합니다.', url: 'https://searchadvisor.naver.com/' },
    publicBaseUrl: baseUrl(req), storage: db.status() });
});
router.post('/integrations/anthropic', (req, res) => { db.setting('anthropicApiKey', String((req.body || {}).apiKey || '').trim()); res.json({ ok: true, configured: ai.available() }); });
router.post('/integrations/google', (req, res) => {
  const b = req.body || {}; db.setting('googleClientId', String(b.clientId || '').trim()); db.setting('googleClientSecret', String(b.clientSecret || '').trim());
  res.json({ ok: true, configured: gsc.configured() });
});
router.post('/integrations/gsc/disconnect', (req, res) => { db.setting('gscToken', null); res.json({ ok: true }); });
router.get('/integrations/gsc/auth', (req, res) => {
  if (!gsc.configured()) return res.status(400).send('Google Client ID/Secret을 먼저 등록하세요.');
  res.redirect(gsc.authUrl(baseUrl(req), db.id(8)));
});
router.get('/integrations/gsc/sites', wrap(async (req, res) => { res.json({ ok: true, items: await gsc.sites() }); }));
router.get('/integrations/gsc/performance', wrap(async (req, res) => {
  const { siteUrl, dimension, days } = req.query;
  if (!siteUrl) return res.status(400).json({ ok: false, error: 'siteUrl 필요' });
  res.json({ ok: true, rows: await gsc.performance(siteUrl, Number(days) || 28, dimension || 'query') });
}));

// ---------- 대시보드 ----------
router.get('/dashboard', (req, res) => {
  const sites = db.all('sites').map(siteView);
  const audits = db.all('audits').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const withAudit = sites.filter(s => s.lastAudit);
  const avg = (k) => withAudit.length ? Math.round(withAudit.reduce((a, s) => a + (k === 'overall' ? s.lastAudit.summary.overall : s.lastAudit.summary.scores[k]), 0) / withAudit.length) : 0;
  const trend = audits.slice(0, 30).reverse().map(a => ({ date: a.createdAt, site: (db.get('sites', a.siteId) || {}).name || '', overall: a.result.summary.overall, geo: a.result.summary.scores.geo, seo: a.result.summary.scores.seo }));
  const issueCount = {};
  withAudit.forEach(s => { const a = db.get('audits', s.lastAudit.id); if (a) a.result.priorities.slice(0, 10).forEach(p => { issueCount[p.label] = (issueCount[p.label] || { label: p.label, engine: p.engine, count: 0 }); issueCount[p.label].count++; }); });
  const vis = db.find('promptRuns', r => r.kind === 'visibility');
  res.json({ ok: true, stats: { advertisers: db.all('advertisers').length, sites: sites.length, audits: audits.length, prompts: db.all('prompts').length, tracks: db.all('tracks').length, reports: db.all('reports').length, extractions: db.all('extractions').length,
    avgOverall: avg('overall'), avgSeo: avg('seo'), avgGeo: avg('geo'), avgNaver: avg('naver'), avgAeo: avg('aeo'),
    avgVisibility: vis.length ? Math.round(vis.reduce((a, r) => a + (r.result.visibilityRate || 0), 0) / vis.length) : null },
    sites: sites.sort((a, b) => (b.lastAudit ? b.lastAudit.createdAt : '').localeCompare(a.lastAudit ? a.lastAudit.createdAt : '')).slice(0, 10),
    trend, topIssues: Object.values(issueCount).sort((a, b) => b.count - a.count).slice(0, 8), aiAvailable: ai.available(), runningJobs: jobs.running().map(j => ({ id: j.id, type: j.type, progress: j.progress })) });
});

router.use(require('./v2'));

router.use((err, req, res, next) => { console.error(err); res.status(500).json({ ok: false, error: err.message || 'server error' }); });
module.exports = router;
