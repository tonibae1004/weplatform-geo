// 경쟁사 비교: 경쟁사 사이트를 자사와 같은 엔진·같은 조건으로 진단하고, 공통 항목 기준으로 점수·현황·격차 원인을 비교한다.
// 해설은 수집된 진단 결과에서만 만든다. 경쟁사의 실제 매출·순위·트래픽은 알 수 없으므로 언급하지 않는다.
const { crawlSite, normalizeUrl } = require('../crawler');
const { runAudit } = require('../engines');
const { WEIGHTS } = require('../engines/meta');
const { impactOf, categoryOf, CATEGORY_LABEL } = require('../engines/impact');
const platforms = require('../platforms');
const config = require('../config');

const FACTOR = { pass: 1, warn: 0.5, fail: 0 };
const ST = { pass: '양호', warn: '주의', fail: '개선' };
const ENGINE_NAME = { seo: 'SEO', geo: 'GEO (AI 검색)', naver: '네이버', aeo: 'AEO' };
const MAX_COMPETITORS = 6; // 국내 3 + 해외 3 정도를 가정한 상한 (경쟁사 1곳당 약 5~20초 소요)
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const r1 = (n) => Math.round(n * 10) / 10;
// 국내/해외 구분: .kr 도메인, 한글 이름, 대표 국내 포털/커머스 도메인이면 국내, 그 외는 해외. 추정이므로 화면에서 수정할 수 있다.
const KR_HOST = /(^|\.)(naver|kakao|daum|coupang|11st|gmarket|auction|ssg|musinsa|oliveyoung|tistory)\./i;
function regionOf(url, name) {
  const h = hostOf(url);
  if (/\.kr$/i.test(h) || KR_HOST.test(h) || /[가-힣]/.test(String(name || ''))) return 'kr';
  return 'global';
}
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

// "경쟁브랜드 https://comp.com", "comp.com", "경쟁브랜드" 등을 이름·URL로 나눈다. SNS 주소는 경쟁 사이트로 보지 않는다.
function parseCompetitors(input) {
  const lines = (Array.isArray(input) ? input : String(input || '').split(/[\n,]+/)).map(s => String(s).trim()).filter(Boolean);
  const names = []; const sites = []; const rejected = [];
  const isDomain = (t) => /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(t);
  for (const line of lines) {
    const tokens = line.split(/\s+/);
    const urlTok = tokens.find(isDomain);
    if (!urlTok) { names.push(line); continue; }
    const url = normalizeUrl(urlTok);
    if (!url || platforms.detect(url)) { rejected.push(line); continue; }
    const name = tokens.filter(t => t !== urlTok).join(' ').trim();
    if (sites.some(s => hostOf(s.url) === hostOf(url))) continue;
    sites.push({ name, url, region: regionOf(url, name) });
    names.push(name || hostOf(url));
  }
  return { names: [...new Set(names)], sites, rejected };
}

// 비교에 필요한 부분만 남긴다 (저장 용량 절약).
function compact(result) {
  return {
    summary: { overall: result.summary.overall, grade: result.summary.grade, scores: result.summary.scores, pagesCrawled: result.summary.pagesCrawled, site: result.summary.site },
    engines: Object.fromEntries(Object.entries(result.engines).map(([k, e]) => [k, { name: e.name, score: e.score, checks: e.checks.map(c => ({ id: c.id, label: c.label, status: c.status, detail: c.detail, fix: c.fix, weight: c.weight, basis: c.basis, basisLabel: c.basisLabel })) }])),
    pages: result.pages.map(p => ({ url: p.url, words: p.words, textRatio: p.textRatio, images: p.images, missingAlt: p.missingAlt, schema: p.schema, questionHeadings: p.questionHeadings, ms: p.ms })),
    gaps: { keywords: result.gaps.keywords.map(g => ({ keyword: g.keyword, level: g.level, dedicatedPages: g.dedicatedPages, mentionPages: g.mentionPages })) }
  };
}

// 현황 지표 (진단 결과에서 계산). better: 높을수록/낮을수록 좋은지
const METRICS = [
  { key: 'pages', label: '분석한 페이지 수', fmt: v => `${v}개`, better: null, why: '진단 표본 크기입니다. 사이트 규모 비교가 아니라 비교 조건이 같은지 확인하는 용도입니다.' },
  { key: 'sitemapUrls', label: '사이트맵 등록 URL', fmt: v => (v == null ? '없음' : `${v.toLocaleString('ko-KR')}개`), better: 'higher', why: '검색엔진에 수집을 요청한 페이지 규모입니다. 많을수록 검색에 노출될 수 있는 문서가 많습니다.' },
  { key: 'avgWords', label: '페이지당 평균 본문 분량', fmt: v => `${v.toLocaleString('ko-KR')}어절`, better: 'higher', why: '검색엔진과 AI가 읽을 수 있는 정보량입니다. 분량이 적으면 검색어에 답할 근거가 부족합니다.' },
  { key: 'schemaPct', label: '구조화 데이터 적용 페이지', fmt: v => `${v}%`, better: 'higher', pct: true, why: '페이지의 정체(회사·상품·글)를 기계가 읽는 형식으로 알려주는 비율입니다.' },
  { key: 'schemaTypes', label: '구조화 데이터 유형', fmt: v => (v.length ? v.join(', ') : '없음'), better: 'count', why: '상품(Product), FAQ, 글(Article) 같은 유형이 다양할수록 검색결과와 AI 답변에 활용될 수 있는 정보가 많습니다.' },
  { key: 'questionPct', label: '질문형 소제목 보유 페이지', fmt: v => `${v}%`, better: 'higher', pct: true, why: 'AI 검색은 질문에 답하는 방식입니다. 질문형 구조가 많을수록 답변 인용 후보가 됩니다.' },
  { key: 'altMissingPct', label: '이미지 설명(alt) 누락률', fmt: v => (v == null ? '이미지 없음' : `${v}%`), better: 'lower', pct: true, why: '누락률이 높을수록 이미지 검색 노출이 어렵고 AI가 이미지 내용을 알 수 없습니다.' },
  { key: 'avgMs', label: 'HTML 평균 응답 시간', fmt: v => `${v.toLocaleString('ko-KR')}ms`, better: 'lower', why: '진단 서버에서 측정한 값입니다. 느릴수록 크롤링 효율과 체감 속도에 불리합니다.' },
  { key: 'aiBlocked', label: '차단된 AI 크롤러', fmt: v => `${v}개`, better: 'lower', why: '차단된 AI 크롤러가 많을수록 AI 검색이 사이트를 직접 읽지 못합니다.' },
  { key: 'llmsTxt', label: 'llms.txt', fmt: v => (v ? '있음' : '없음'), better: 'bool', why: '제안 단계 표준으로 효과가 공식 확인되지 않아 참고용으로만 봅니다.' },
  { key: 'social', label: '사이트에 연결된 SNS 채널', fmt: v => (v.length ? v.join(', ') : '없음'), better: 'count', why: '사이트와 공식 채널이 연결되어 있을수록 방문 경로와 브랜드 신호가 분명해집니다.' }
];

function metricsOf(a, social) {
  const ps = a.pages || [];
  const imgs = ps.reduce((x, p) => x + p.images, 0); const miss = ps.reduce((x, p) => x + p.missingAlt, 0);
  const sm = a.summary.site.sitemapInfo || {};
  return {
    pages: a.summary.pagesCrawled,
    sitemapUrls: a.summary.site.sitemap ? (sm.type === 'index' && !sm.count ? null : sm.count) : null,
    avgWords: Math.round(avg(ps.map(p => p.words))),
    schemaPct: ps.length ? Math.round(ps.filter(p => (p.schema || []).length).length / ps.length * 100) : 0,
    schemaTypes: [...new Set(ps.flatMap(p => (p.schema || []).map(String)))].slice(0, 8),
    questionPct: ps.length ? Math.round(ps.filter(p => p.questionHeadings > 0).length / ps.length * 100) : 0,
    altMissingPct: imgs ? Math.round(miss / imgs * 100) : null,
    avgMs: Math.round(avg(ps.map(p => p.ms || 0))),
    aiBlocked: Object.values(a.summary.site.aiBots || {}).filter(v => v === 'blocked').length,
    llmsTxt: !!a.summary.site.llmsTxt,
    // 같은 플랫폼 계정이 여러 개면 "Instagram(3)"처럼 묶는다
    social: Object.entries((social || []).reduce((m, s) => { m[s.label] = (m[s.label] || 0) + 1; return m; }, {})).map(([l, n]) => (n > 1 ? `${l}(${n})` : l))
  };
}

function metricInsight(m, own, comps) {
  const vals = comps.map(c => c[m.key]);
  if (m.better === 'higher' || m.better === 'lower') {
    const nums = vals.filter(v => typeof v === 'number');
    if (typeof own !== 'number' || !nums.length) return '';
    const av = avg(nums);
    if (!av && !own) return '경쟁사와 같습니다.';
    const good = m.better === 'higher' ? own >= av : own <= av;
    const tag = good ? ' (자사 유리)' : ' (자사 불리)';
    if (m.pct) { // 비율 지표는 %p 차이로 말한다
      const pp = Math.round(own - av);
      if (Math.abs(pp) < 5) return `경쟁사 평균(${Math.round(av)}%)과 비슷합니다.`;
      return `경쟁사 평균(${Math.round(av)}%)보다 ${Math.abs(pp)}%p ${pp > 0 ? '높습니다' : '낮습니다'}${tag}.`;
    }
    if (m.key === 'aiBlocked') return own === av ? '경쟁사와 같습니다.' : `경쟁사 평균 ${r1(av)}개 대비 ${own}개입니다${tag}.`;
    const diff = av ? Math.round((own - av) / av * 100) : 100;
    if (Math.abs(diff) < 10) return '경쟁사 평균과 비슷합니다.';
    return `경쟁사 평균(${m.fmt(Math.round(av))}) 대비 ${Math.abs(diff)}% ${own > av ? (m.key === 'avgMs' ? '느립니다' : '많습니다') : (m.key === 'avgMs' ? '빠릅니다' : '적습니다')}${tag}.`;
  }
  if (m.better === 'count') {
    const more = comps.filter(c => c[m.key].length > own.length).length;
    if (!own.length && more) return `자사는 없고 경쟁사 ${more}곳은 보유하고 있습니다 (열위).`;
    return more ? `경쟁사 ${more}곳이 자사보다 더 다양하게 갖추고 있습니다.` : '경쟁사보다 적지 않습니다.';
  }
  if (m.better === 'bool') {
    const has = vals.filter(Boolean).length;
    if (own) return has === vals.length ? '경쟁사도 모두 갖추고 있습니다.' : has === 0 ? '비교한 경쟁사 중 자사만 갖추고 있습니다.' : `자사 외에 경쟁사 ${has}곳도 갖추고 있습니다.`;
    return has ? `경쟁사 ${has}곳은 갖추고 있습니다.` : '경쟁사도 갖추지 않았습니다.';
  }
  return '';
}

function band(diff) {
  const d = Math.abs(diff);
  if (d <= 3) return '대등';
  return diff > 0 ? (d > 10 ? '크게 앞섬' : '앞섬') : (d > 10 ? '크게 뒤처짐' : '뒤처짐');
}

// own: { name, url, result(전체 audit result), social } / comps: [{ name, url, ok, result(compact), social, error }]
function buildComparison(site, own, comps) {
  const okComps = comps.filter(c => c.ok);
  const sites = [{ key: 'own', name: own.name, url: own.url, a: own.result, social: own.social, own: true }, ...okComps.map((c, i) => ({ key: 'c' + i, name: c.name || hostOf(c.url), url: c.url, region: c.region || regionOf(c.url, c.name), a: c.result, social: c.social, own: false }))];
  if (!okComps.length) return { ok: false, competitors: comps.map(c => ({ name: c.name || hostOf(c.url), url: c.url, region: c.region || regionOf(c.url, c.name), ok: c.ok, error: c.error })), note: '비교할 수 있는 경쟁사 진단 결과가 없습니다.' };

  // 1) 공통 비교 항목: 모든 사이트에 같은 조건으로 존재하는 항목만 쓴다.
  //    schema-invalid는 오류가 있을 때만 생기는 항목이라, 없는 사이트는 "양호"로 본다.
  const idx = sites.map(s => { const m = {}; for (const [ek, e] of Object.entries(s.a.engines)) for (const c of e.checks) m[ek + ':' + c.id] = { ...c, engine: ek }; return m; });
  const allKeys = [...new Set(idx.flatMap(m => Object.keys(m)))];
  const keys = allKeys.filter(k => k.endsWith(':schema-invalid') || idx.every(m => m[k]));
  const excluded = allKeys.filter(k => !keys.includes(k)).map(k => k.split(':')[1]);
  const get = (si, k) => idx[si][k] || (k.endsWith(':schema-invalid') ? { ...idx.find(m => m[k])[k], status: 'pass', detail: 'JSON-LD 문법 오류 없음' } : null);

  // 2) 공통 항목 기준 점수 (모든 사이트 동일 기준)
  const engineMax = {}; keys.forEach(k => { const [ek] = k.split(':'); engineMax[ek] = (engineMax[ek] || 0) + get(0, k).weight; });
  const scoreOf = (si) => {
    const es = {};
    for (const ek of Object.keys(WEIGHTS)) {
      const ks = keys.filter(k => k.startsWith(ek + ':'));
      const earned = ks.reduce((a, k) => a + get(si, k).weight * FACTOR[get(si, k).status], 0);
      es[ek] = engineMax[ek] ? Math.round(earned / engineMax[ek] * 100) : 0;
    }
    return { engines: es, overall: Math.round(Object.entries(WEIGHTS).reduce((a, [k, w]) => a + es[k] * w, 0)) };
  };
  const scores = sites.map((s, i) => ({ key: s.key, name: s.name, url: s.url, own: s.own, region: s.own ? 'own' : s.region, ...scoreOf(i), headline: s.a.summary.overall, grade: s.a.summary.grade }));
  const ranked = [...scores].sort((a, b) => b.overall - a.overall);
  const ownScore = scores[0]; const compScores = scores.slice(1);
  const compAvg = { overall: r1(avg(compScores.map(s => s.overall))), engines: Object.fromEntries(Object.keys(WEIGHTS).map(ek => [ek, r1(avg(compScores.map(s => s.engines[ek])))])) };

  // 3) 항목별 비교와 격차 기여도 (종합 점수 기준 환산)
  const rows = keys.map(k => {
    const [ek, id] = k.split(':');
    const o = get(0, k); const cs = okComps.map((c, i) => ({ name: sites[i + 1].name, ...get(i + 1, k) }));
    const of = FACTOR[o.status]; const cf = cs.map(c => FACTOR[c.status]);
    const contrib = WEIGHTS[ek] * o.weight * (avg(cf) - of) / engineMax[ek] * 100; // 양수 = 경쟁사 평균이 앞서는 만큼
    return {
      key: k, id, engine: ek, engineName: ENGINE_NAME[ek], label: o.label, weight: o.weight, basis: o.basis, basisLabel: o.basisLabel, category: categoryOf(id),
      own: { status: o.status, detail: o.detail }, comps: cs.map(c => ({ name: c.name, status: c.status, detail: c.detail })),
      ahead: cs.filter(c => FACTOR[c.status] > of).map(c => c.name), behind: cs.filter(c => FACTOR[c.status] < of).map(c => c.name),
      contrib: r1(contrib), fix: o.fix, impact: impactOf(id)
    };
  });
  // 같은 의미의 항목이 영역별로 중복되면(예: FAQ 스키마) 해설에는 기여도가 큰 것 하나만 쓴다.
  const dedupe = (list) => { const seen = new Set(); return list.filter(r => { const g = r.id.replace(/^(naver-|alt-)/, '').replace('faq-schema', 'schema-faq').replace('question-headings', 'qa-format'); if (seen.has(g)) return false; seen.add(g); return true; }); };
  const deficits = dedupe(rows.filter(r => r.ahead.length).sort((a, b) => b.contrib - a.contrib || b.ahead.length - a.ahead.length));
  // 강점: 자사가 경쟁사 평균보다 앞선 항목 (자사가 개선 판정인 항목은 제외)
  const strengths = dedupe(rows.filter(r => r.contrib < 0 && r.own.status !== 'fail').sort((a, b) => a.contrib - b.contrib));
  // 공통 공백: 자사와 경쟁사 모두 미흡하고 서로 우열이 없는 항목 (자사가 조금이라도 앞서면 강점으로 분류)
  const commonGaps = dedupe(rows.filter(r => r.own.status !== 'pass' && r.comps.every(c => c.status !== 'pass') && !r.ahead.length && !r.behind.length).sort((a, b) => b.weight - a.weight));

  // 4) 격차 원인 영역
  const byCat = {};
  rows.forEach(r => { byCat[r.category] = (byCat[r.category] || 0) + r.contrib; });
  const catGaps = Object.entries(byCat).map(([k, v]) => ({ key: k, label: CATEGORY_LABEL[k], gap: r1(v) })).sort((a, b) => b.gap - a.gap);

  // 5) 현황 지표
  const mOwn = metricsOf(own.result, own.social); const mComps = okComps.map((c, i) => metricsOf(c.result, c.social));
  const metrics = METRICS.map(m => ({ key: m.key, label: m.label, why: m.why, own: m.fmt(mOwn[m.key]), comps: mComps.map((v, i) => ({ name: sites[i + 1].name, value: m.fmt(v[m.key]) })), insight: metricInsight(m, mOwn[m.key], mComps) }));

  // 6) 키워드 커버리지 비교 (자사 키워드 기준, 같은 판정 규칙)
  const LV = { covered: 3, partial: 2, weak: 1, missing: 0 };
  const LVL = { covered: '전용 페이지+질문형', partial: '전용 페이지', weak: '본문 언급만', missing: '없음' };
  const keywords = (own.result.gaps.keywords || []).map(g => ({
    keyword: g.keyword, own: LVL[g.level], ownLevel: g.level,
    comps: okComps.map((c, i) => { const cg = (c.result.gaps.keywords || []).find(x => x.keyword === g.keyword); return { name: sites[i + 1].name, value: cg ? LVL[cg.level] : '-', level: cg ? cg.level : null }; }),
    behind: okComps.filter((c, i) => { const cg = (c.result.gaps.keywords || []).find(x => x.keyword === g.keyword); return cg && LV[cg.level] > LV[g.level]; }).map((c, i) => c.name || hostOf(c.url))
  }));

  // 7) 종합 의견 (규칙 기반 해설)
  const diff = r1(ownScore.overall - compAvg.overall);
  const rank = ranked.findIndex(s => s.own) + 1;
  const best = ranked[0];
  const opinion = [];
  const vsAvg = Math.abs(diff) < 0.5 ? `경쟁사 평균(${compAvg.overall}점)과 같은 수준입니다` : `경쟁사 평균 ${compAvg.overall}점보다 ${Math.abs(diff)}점 ${diff > 0 ? '높습니다' : '낮습니다'}`;
  opinion.push(`공통 비교 항목 ${keys.length}개를 같은 기준으로 채점한 결과, 자사는 ${scores.length}개 사이트 중 ${rank}위입니다. 종합 ${ownScore.overall}점으로 ${vsAvg}${best.own ? '.' : ` (최고점: ${best.name} ${best.overall}점).`}`);
  const eng = Object.keys(WEIGHTS).map(ek => ({ ek, name: ENGINE_NAME[ek], d: r1(ownScore.engines[ek] - compAvg.engines[ek]) }));
  const worst = [...eng].sort((a, b) => a.d - b.d)[0]; const bestE = [...eng].sort((a, b) => b.d - a.d)[0];
  opinion.push(`영역별로는 ${eng.map(e => `${e.name} ${band(e.d)}(${e.d > 0 ? '+' : ''}${e.d}점)`).join(', ')}입니다.${worst.d < -3 ? ` 가장 큰 격차는 ${worst.name} 영역입니다.` : ''}${bestE.d > 3 ? ` ${bestE.name} 영역은 경쟁사보다 앞서 있습니다.` : ''}`);
  // 격차 원인: 경쟁사가 앞선 영역(양수)과 자사가 앞선 영역(음수)을 나눠 설명한다
  const behindCats = catGaps.filter(c => c.gap >= 0.5); const aheadCats = catGaps.filter(c => c.gap <= -0.5).reverse();
  if (behindCats.length) {
    const tot = behindCats.reduce((a, c) => a + c.gap, 0);
    const lead = behindCats.length === 1 ? ` 경쟁사 대비 열위는 '${behindCats[0].label}' 영역에 집중되어 있습니다.` : behindCats[0].gap / tot >= 0.4 ? ` 열위의 ${Math.round(behindCats[0].gap / tot * 100)}%가 '${behindCats[0].label}'에서 발생하므로 이 영역부터 보완하는 것이 효율적입니다.` : '';
    opinion.push(`점수 차이를 영역별로 나누면, 경쟁사 평균이 앞선 영역은 ${behindCats.slice(0, 3).map(c => `'${c.label}'(${c.gap}점)`).join(', ')}입니다.${lead}${aheadCats.length ? ` 반대로 ${aheadCats.slice(0, 2).map(c => `'${c.label}'(${Math.abs(c.gap)}점)`).join(', ')}에서는 자사가 앞서 격차 일부를 상쇄하고 있습니다.` : ''}`);
  } else if (aheadCats.length) {
    opinion.push(`자사가 앞선 영역은 ${aheadCats.slice(0, 3).map(c => `'${c.label}'(${Math.abs(c.gap)}점)`).join(', ')}입니다.`);
  }
  if (deficits.length) {
    const top = deficits.slice(0, 3);
    opinion.push(`경쟁사가 갖추고 자사가 갖추지 못한 핵심 항목은 ${top.map(r => `'${r.label}'(경쟁사 ${r.ahead.length}곳 우위)`).join(', ')}입니다. ${top[0].impact}`);
  }
  if (commonGaps.length) opinion.push(`${commonGaps.slice(0, 3).map(r => `'${r.label}'`).join(', ')}은(는) 비교한 경쟁사도 갖추지 못한 영역입니다. 먼저 갖추면 같은 검색어·질문에서 차별화 요소가 됩니다.`);
  if (strengths.length) opinion.push(`자사가 경쟁사보다 앞선 항목은 ${strengths.slice(0, 3).map(r => `'${r.label}'`).join(', ')}입니다. 이 강점은 유지하면서 위의 열위 항목을 보완하는 방향이 적절합니다.`);
  const kwBehind = keywords.filter(k => k.behind.length);
  if (kwBehind.length) opinion.push(`등록 키워드 중 ${kwBehind.slice(0, 4).map(k => `'${k.keyword}'`).join(', ')}은(는) 경쟁사가 더 충실한 전용 콘텐츠를 갖추고 있어, 해당 키워드 검색과 관련 AI 질문에서 경쟁사가 먼저 노출될 근거가 더 많습니다.`);

  return {
    ok: true, comparedAt: new Date().toISOString(), commonChecks: keys.length, excluded: [...new Set(excluded)],
    sites: scores, ranked: ranked.map(s => ({ name: s.name, overall: s.overall, own: s.own })), rank, compAvg, diff,
    engines: eng, catGaps, deficits: deficits.slice(0, 12), strengths: strengths.slice(0, 8), commonGaps: commonGaps.slice(0, 8),
    metrics, keywords, opinion,
    competitors: comps.map(c => ({ name: c.name || hostOf(c.url), url: c.url, region: c.region || regionOf(c.url, c.name), ok: c.ok, error: c.error || '', social: (c.social || []).map(s => ({ label: s.label, url: s.url })) })),
    method: {
      note: `경쟁사 사이트를 자사와 같은 진단 엔진, 같은 표본 크기(최대 ${config.CRAWL_MAX_PAGES}개 페이지), 같은 키워드로 진단했습니다. 점수는 모든 사이트에 공통으로 적용되는 ${keys.length}개 항목만으로 다시 계산한 값이라 자사 단독 진단 점수와 다를 수 있습니다.`,
      limits: [
        '경쟁사의 검색 순위, 트래픽, 매출, 광고 집행은 알 수 없으며 이 비교에 포함되지 않습니다.',
        '각 사이트에서 수집한 페이지 표본만 비교합니다. 사이트 전체 규모나 콘텐츠 품질 전체를 대표하지 않을 수 있습니다.',
        '격차 기여도(점수)는 본 플랫폼의 배점 체계로 환산한 값으로, 실제 노출 차이의 크기를 뜻하지 않습니다.'
      ].concat(excluded.length ? [`브랜드명이 없거나 조건이 달라 비교에서 제외한 항목: ${[...new Set(excluded)].join(', ')}`] : [])
    }
  };
}

// 경쟁사 진단을 실행하고 비교 결과를 만든다. ownResult는 자사의 최신 진단 결과(전체).
async function runComparison(site, ownResult, ownSocial, progress) {
  const list = (site.competitorSites || []).filter(c => hostOf(c.url) !== hostOf(site.url)).slice(0, MAX_COMPETITORS);
  const comps = [];
  for (const [i, c] of list.entries()) {
    if (progress) progress(`경쟁사 ${i + 1}/${list.length} (${c.name || hostOf(c.url)}) 진단 중...`);
    try {
      const crawl = await crawlSite(c.url, { maxPages: config.CRAWL_MAX_PAGES });
      const result = runAudit(crawl, { brand: c.name || '', keywords: site.keywords || [] });
      comps.push({ name: c.name, url: c.url, region: c.region || regionOf(c.url, c.name), ok: true, result: compact(result), social: crawl.social.links.map(l => ({ label: l.label, url: l.url, handle: l.handle })) });
    } catch (e) {
      comps.push({ name: c.name, url: c.url, region: c.region || regionOf(c.url, c.name), ok: false, error: e.message });
    }
  }
  const own = { name: site.brand || site.name || hostOf(site.url), url: site.url, result: ownResult, social: ownSocial || [] };
  return buildComparison(site, own, comps);
}

module.exports = { regionOf, parseCompetitors, runComparison, buildComparison, compact, MAX_COMPETITORS };
