// V2 라우트: api.js에서 requireAuth 이후에 마운트된다.
const express = require('express');
const db = require('../db');
const jobs = require('../jobs');
const ai = require('../ai');
const engines = require('../aiengines');
const ga4 = require('../ga4');
const v2 = require('../services/v2');
const { normalizeUrl } = require('../crawler');

const router = express.Router();
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const latestRun = (siteId, kind) => db.find('promptRuns', r => r.siteId === siteId && r.kind === kind).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null;
const siteOr404 = (req, res) => { const s = db.get('sites', req.params.id); if (!s) { res.status(404).json({ ok: false, error: 'not found' }); return null; } return s; };
const listify = v => Array.isArray(v) ? v.map(s => String(s).trim()).filter(Boolean) : String(v || '').split(/[\n,]/).map(s => s.trim()).filter(Boolean);

// 사이트별 V2 분석 결과 한 번에 조회
router.get('/sites/:id/v2', (req, res) => {
  const site = siteOr404(req, res); if (!site) return;
  const cmpRuns = db.find('promptRuns', r => r.siteId === site.id && r.kind === 'compare' && r.result && r.result.ok).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json({
    ok: true,
    discover: latestRun(site.id, 'discover'), landings: latestRun(site.id, 'landings'), citations: latestRun(site.id, 'citations'), engines: latestRun(site.id, 'engines'),
    ckeywords: latestRun(site.id, 'ckeywords'), demand: latestRun(site.id, 'demand'), aiAvailable: ai.available(), engineStatus: engines.status(),
    compareHistory: cmpRuns.map(r => ({ date: r.createdAt, sites: r.result.sites.map(s => ({ name: s.name, region: s.region || (s.own ? 'own' : ''), overall: s.overall })) }))
  });
});

// 기술·광고 항목·랜딩 URL 저장
router.put('/sites/:id/v2-settings', (req, res) => {
  const site = siteOr404(req, res); if (!site) return;
  const b = req.body || {}; const patch = {};
  if (b.techs !== undefined) patch.techs = listify(b.techs);
  if (b.industry !== undefined) patch.industry = String(b.industry || '');
  if (b.adItems !== undefined) {
    patch.adItems = (Array.isArray(b.adItems) ? b.adItems : []).map(x => ({ name: String(x.name || '').trim(), keywords: listify(x.keywords), landing: x.landing ? (normalizeUrl(x.landing) || '') : '' })).filter(x => x.name).slice(0, 20);
  }
  if (b.landingUrls !== undefined) { // 대표 URL 외 추가 랜딩 (최대 4개)
    patch.urls = listify(b.landingUrls).map(u => normalizeUrl(u)).filter(Boolean).filter(u => u !== site.url).slice(0, 4);
  }
  if (b.competitorRegions && typeof b.competitorRegions === 'object') { // { 호스트: 'kr' | 'global' }
    patch.competitorSites = (site.competitorSites || []).map(c => { let h = ''; try { h = new URL(c.url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ } const r = b.competitorRegions[h]; return r === 'kr' || r === 'global' ? { ...c, region: r } : c; });
  }
  res.json({ ok: true, item: db.update('sites', site.id, patch) });
});

// 경쟁사 후보 등록
router.post('/sites/:id/competitors/add', (req, res) => {
  const site = siteOr404(req, res); if (!site) return;
  const m = v2.mergeCompetitors(site, (req.body || {}).items || []);
  res.json({ ok: true, item: db.update('sites', site.id, { competitorSites: m.competitorSites, competitors: m.competitors }), added: m.added });
});

const startJob = (kind, label, fn) => (req, res) => {
  const site = siteOr404(req, res); if (!site) return;
  const job = jobs.start(kind, { siteId: site.id }, async (progress) => {
    progress(label);
    const result = await fn(site, progress);
    const row = db.insert('promptRuns', { siteId: site.id, kind, result });
    return { id: row.id, ok: true };
  });
  res.json({ ok: true, jobId: job.id });
};

router.post('/sites/:id/discover', startJob('discover', '잠재 경쟁사 검색 중...', (site, p) => v2.discoverCompetitors(site, p)));
router.post('/sites/:id/landings', startJob('landings', '랜딩페이지 수집 중...', (site, p) => v2.analyzeLandings(site, p)));
router.post('/sites/:id/analysis/citations', startJob('citations', '인용 채널 수집 중...', (site, p) => v2.citationChannels(site, p)));
router.post('/sites/:id/analysis/ckeywords', startJob('ckeywords', '경쟁사 키워드 수집 중...', (site, p) => v2.competitorKeywords(site, p)));
const enginePrompts = (site) => {
  const prompts = db.find('prompts', x => x.siteId === site.id && x.active !== false);
  if (!prompts.length) throw new Error('먼저 프롬프트 메뉴에서 이 사이트의 프롬프트를 등록하세요.');
  if (!Object.keys(engines.ENGINES).some(engines.available)) throw new Error('사용 가능한 AI 엔진이 없습니다. 연동 관리에서 API 키를 등록하세요.');
  return prompts;
};
router.post('/sites/:id/analysis/engines', (req, res) => {
  const site = siteOr404(req, res); if (!site) return;
  let prompts; try { prompts = enginePrompts(site); } catch (e) { return res.status(400).json({ ok: false, error: e.message }); }
  const job = jobs.start('engines', { siteId: site.id }, async (progress) => {
    progress('AI 엔진에 질문 중...');
    const result = await v2.crossEngine(site, prompts, progress);
    const row = db.insert('promptRuns', { siteId: site.id, kind: 'engines', result }); return { id: row.id, ok: true };
  });
  res.json({ ok: true, jobId: job.id });
});
router.post('/sites/:id/analysis/demand', (req, res) => {
  const site = siteOr404(req, res); if (!site) return;
  if (!ai.available()) return res.status(400).json({ ok: false, error: '업종별 수요 추정에는 Claude API 키가 필요합니다. 연동 관리에서 등록하세요.' });
  const kws = [...(site.keywords || []), ...(site.techs || [])];
  const job = jobs.start('demand', { siteId: site.id }, async (progress) => {
    progress('업종별 상대 수요 추정 중...');
    const result = await v2.industryDemand(site, kws);
    const row = db.insert('promptRuns', { siteId: site.id, kind: 'demand', result }); return { id: row.id, ok: true };
  });
  res.json({ ok: true, jobId: job.id });
});

// GA4 폼 트래킹 이벤트 수신 현황
router.get('/sites/:id/ga4/form-events', wrap(async (req, res) => {
  const site = siteOr404(req, res); if (!site) return;
  res.json({ ok: true, result: await ga4.formEvents(site.ga4PropertyId, Number(req.query.days) || 28) });
}));

// 기술별 프롬프트 생성 (저장하지 않고 후보만 돌려준다. 추가는 /prompts/bulk)
router.post('/prompts/techs', (req, res) => {
  const b = req.body || {}; const techs = listify(b.techs);
  if (!techs.length) return res.status(400).json({ ok: false, error: '기술/서비스를 하나 이상 선택하세요.' });
  const brand = String(b.brand || '').trim();
  res.json({ ok: true, groups: techs.map(t => ({ tech: t, items: v2.promptsForTech(t, brand) })) });
});
router.get('/tech-names', (req, res) => res.json({ ok: true, items: v2.TECH_NAMES }));

// 블로그 콘텐츠 생성
router.post('/content/blog', wrap(async (req, res) => {
  const b = req.body || {};
  if (!String(b.topic || '').trim() || !String(b.keyword || '').trim()) return res.status(400).json({ ok: false, error: '주제와 핵심 키워드를 입력하세요.' });
  const r = await v2.generateBlog({ topic: String(b.topic).trim(), keyword: String(b.keyword).trim(), tech: String(b.tech || '').trim(), brand: String(b.brand || '').trim(), tone: String(b.tone || '전문적') });
  res.json({ ok: true, ...r });
}));

// 다중 AI 엔진 키·모델 설정
router.get('/integrations/engines', (req, res) => res.json({ ok: true, items: engines.status() }));
router.post('/integrations/engines/:engine', (req, res) => {
  try { engines.setConfig(req.params.engine, req.body || {}); res.json({ ok: true, items: engines.status() }); } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

module.exports = router;
