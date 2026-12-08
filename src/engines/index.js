// 진단 오케스트레이터: 크롤 결과 → SEO/GEO/네이버/AEO 점수, 페이지별 점수, 콘텐츠 사각지대, 우선 개선과제
const seo = require('./seo');
const geo = require('./geo');
const naver = require('./naver');
const aeo = require('./aeo');
const { grade } = require('./util');
const { META, BASIS, WEIGHTS, methodology } = require('./meta');
const { gradeInfo } = require('./grade');

const FACTOR = { pass: 1, warn: 0.5, fail: 0 };
// 항목마다 득점, 근거 수준, 사용 데이터, 판정 기준을 붙인다.
function enrich(engine) {
  let earned = 0; let max = 0;
  for (const c of engine.checks) {
    const m = META[c.id] || { basis: 'heuristic', ref: '', src: '', rule: '' };
    c.max = c.weight; c.earned = +(c.weight * FACTOR[c.status]).toFixed(1);
    c.basis = m.basis; c.basisLabel = (BASIS[m.basis] || {}).label || ''; c.ref = m.ref; c.src = m.src; c.rule = m.rule;
    earned += c.earned; max += c.max;
  }
  engine.earned = +earned.toFixed(1); engine.max = max;
  return engine;
}

function pageScore(p) {
  let s = 0; const max = 12;
  if (p.title && p.title.length >= 10 && p.title.length <= 60) s += 1;
  if (p.description && p.description.length >= 50 && p.description.length <= 160) s += 1;
  if (p.h1Count === 1) s += 1;
  if (p.headings.h2.length) s += 1;
  if (p.text.words >= 300) s += 2; else if (p.text.words >= 150) s += 1;
  if (p.html.textRatio >= 0.08 || p.text.words >= 300) s += 1;
  if (p.jsonldTypes.length && !p.jsonldTypes.includes('__invalid__')) s += 2;
  if (p.structure.questionHeadings.length || p.structure.faqSections) s += 1;
  if (p.structure.numericFacts >= 3 || p.structure.tables) s += 1;
  if (p.images.total === 0 || p.images.missingAlt / p.images.total < 0.2) s += 1;
  return Math.round((s / max) * 100);
}

function pageIssues(p) {
  const out = [];
  if (!p.title) out.push('타이틀 없음'); else if (p.title.length > 60) out.push('타이틀 60자 초과'); else if (p.title.length < 10) out.push('타이틀 너무 짧음');
  if (!p.description) out.push('메타 설명 없음');
  if (p.h1Count === 0) out.push('H1 없음'); else if (p.h1Count > 1) out.push('H1 중복');
  if (p.text.words < 150) out.push('본문 부족');
  if (p.html.textRatio < 0.08 && p.text.words < 300) out.push('HTML 내 텍스트 부족');
  if (!p.jsonldTypes.length) out.push('스키마 없음');
  if (p.images.total && p.images.missingAlt / p.images.total >= 0.3) out.push('alt 누락 다수');
  if (!p.canonical) out.push('canonical 없음');
  if (p.images.total > 8 && p.text.words < 300) out.push('이미지 의존 정보');
  return out;
}

// 콘텐츠 사각지대: 키워드별로 전용 페이지(타이틀/H1에 포함)가 있는지, 본문 언급만 있는지, 전혀 없는지
function contentGaps(crawl, site) {
  const kws = (site.keywords || []).filter(Boolean);
  const pages = crawl.pages;
  const gaps = kws.map(k => {
    const kl = k.toLowerCase();
    const dedicated = pages.filter(p => (p.title + ' ' + p.headings.h1.join(' ')).toLowerCase().includes(kl));
    const mentioned = pages.filter(p => p.text.full.toLowerCase().includes(kl));
    const qa = pages.filter(p => p.structure.questionHeadings.some(h => h.toLowerCase().includes(kl)));
    let level = 'covered';
    if (!dedicated.length && !mentioned.length) level = 'missing';
    else if (!dedicated.length) level = 'weak';
    else if (!qa.length) level = 'partial';
    return {
      keyword: k, level,
      dedicatedPages: dedicated.length, mentionPages: mentioned.length, qaPages: qa.length,
      suggestion: level === 'missing' ? `"${k}"를 주제로 한 가이드 페이지 + FAQ 3개 이상 신규 제작`
        : level === 'weak' ? `"${k}"를 타이틀/H1에 포함한 전용 페이지 제작 (현재 본문 언급만 ${mentioned.length}개)`
          : level === 'partial' ? `전용 페이지에 "${k} 관련 자주 묻는 질문" 섹션과 FAQPage 스키마 추가`
            : '유지 및 최신화(수정일 갱신, 수치 보강)',
      examples: dedicated.slice(0, 3).map(p => p.url)
    };
  });
  // 키워드 외 일반 사각지대
  const generic = [];
  const types = new Set(pages.flatMap(p => p.jsonldTypes.map(String)));
  if (!pages.some(p => /faq|자주\s*묻는|질문/i.test(p.title + p.headings.h1.join(' ') + p.headings.h2.join(' ')))) generic.push({ topic: 'FAQ 페이지', why: 'AI 답변 엔진이 가장 자주 인용하는 질문-답변 형식 페이지가 없습니다.' });
  if (!pages.some(p => /회사\s*소개|about|브랜드\s*스토리|소개/i.test(p.title + p.headings.h1.join(' ')))) generic.push({ topic: '회사/브랜드 소개 페이지', why: 'AI가 브랜드 엔티티(누구인지, 무엇을 하는지)를 학습할 근거 페이지가 없습니다.' });
  if (!pages.some(p => /비교|vs|차이|추천|가이드|선택/i.test(p.title + p.headings.h2.join(' ')))) generic.push({ topic: '비교·선택 가이드 콘텐츠', why: '"A vs B", "~추천" 유형의 질문에 인용될 비교 콘텐츠가 없습니다.' });
  if (!pages.some(p => /후기|리뷰|사례|고객/i.test(p.title + p.headings.h2.join(' '))) && !types.has('Review') && !types.has('AggregateRating')) generic.push({ topic: '고객 사례·리뷰', why: '신뢰 신호(리뷰, 사례, 평점 스키마)가 없어 추천 답변에서 제외되기 쉽습니다.' });
  if (!pages.some(p => /가격|요금|비용|price|pricing/i.test(p.title + p.headings.h2.join(' ') + p.text.sample))) generic.push({ topic: '가격·요금 정보', why: '"얼마인가요?" 질문에 답할 수 있는 명시적 가격 정보가 없습니다.' });
  return { keywords: gaps, generic };
}

function priorities(engines) {
  const all = [];
  for (const [key, eng] of Object.entries(engines)) {
    for (const c of eng.checks) {
      if (c.status === 'pass') continue;
      const impact = c.weight * (c.status === 'fail' ? 1 : 0.5) * (key === 'geo' ? 1.3 : 1);
      all.push({ engine: eng.name, engineKey: key, id: c.id, label: c.label, status: c.status, impact: +impact.toFixed(1), lost: +(c.max - c.earned).toFixed(1), basis: c.basis, basisLabel: c.basisLabel, detail: c.detail, fix: c.fix });
    }
  }
  return all.sort((a, b) => b.impact - a.impact);
}

function runAudit(crawl, site = {}) {
  const engines = { seo: enrich(seo.run(crawl)), geo: enrich(geo.run(crawl, site)), naver: enrich(naver.run(crawl)), aeo: enrich(aeo.run(crawl)) };
  const overall = Math.round(Object.entries(WEIGHTS).reduce((a, [k, w]) => a + engines[k].score * w, 0));
  const breakdown = Object.entries(WEIGHTS).map(([k, w]) => ({ key: k, name: engines[k].name, score: engines[k].score, earned: engines[k].earned, max: engines[k].max, weight: w, contribution: +(engines[k].score * w).toFixed(1) }));
  const pages = crawl.pages.map(p => ({
    url: p.url, title: p.title, status: p.status, ms: p.ms, words: p.text.words, textRatio: p.html.textRatio,
    images: p.images.total, missingAlt: p.images.missingAlt, h1: p.h1Count, schema: p.jsonldTypes.filter(t => t !== '__invalid__'),
    questionHeadings: p.structure.questionHeadings.length, score: pageScore(p), issues: pageIssues(p),
    description: p.description, canonical: p.canonical
  }));
  const summary = {
    overall, grade: grade(overall), breakdown, methodology: methodology(crawl),
    scores: { seo: engines.seo.score, geo: engines.geo.score, naver: engines.naver.score, aeo: engines.aeo.score },
    counts: Object.fromEntries(Object.entries(engines).map(([k, e]) => [k, { pass: e.checks.filter(c => c.status === 'pass').length, warn: e.checks.filter(c => c.status === 'warn').length, fail: e.checks.filter(c => c.status === 'fail').length }])),
    pagesCrawled: crawl.pages.length, errors: crawl.errors.length, durationMs: crawl.durationMs,
    site: { https: crawl.https, robots: crawl.robots.exists, sitemap: crawl.sitemap.exists, sitemapInfo: crawl.sitemap, llmsTxt: crawl.llmsTxt.exists, aiBots: crawl.robots.aiBots, searchBots: crawl.robots.searchBots, mobile: crawl.mobile }
  };
  // 결격 조건(색인 차단, HTTPS 미적용 등)이 있으면 점수 구간과 관계없이 등급 상한을 적용한다.
  const gi = gradeInfo({ summary, engines });
  summary.grade = gi.grade; summary.scoreGrade = gi.scoreGrade; summary.gradeCapped = gi.capped;
  return { summary, engines, pages, gaps: contentGaps(crawl, site), priorities: priorities(engines).slice(0, 25) };
}

module.exports = { runAudit, pageScore, contentGaps };
