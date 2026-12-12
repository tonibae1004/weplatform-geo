// 분석 서비스: 브랜드 가시성(AI 답변 시뮬레이션), off-site 언급(검색 결과 표본), 개선 전략 보고서
const cheerio = require('cheerio');
const ai = require('../ai');
const { fetchText } = require('../crawler');

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
const norm = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');

// ---------- 브랜드 가시성 ----------
// 주의: 이 측정은 Claude 모델 1종에게 질문해 얻은 답변(웹 검색 없음, 모델 학습 지식 기반)을 분석한 시뮬레이션이다.
// 실제 ChatGPT·Perplexity·네이버 AI브리핑의 답변을 수집한 것이 아니며, 같은 질문도 실행할 때마다 답이 달라질 수 있다.
const VISIBILITY_METHOD = {
  engine: 'Claude (' + ai.MODEL + ')',
  note: 'Claude 모델 1종에게 웹 검색 없이 질문해 얻은 답변을 분석한 시뮬레이션입니다. 실제 ChatGPT·Perplexity·네이버 AI브리핑 답변을 수집한 값이 아니며, 프롬프트당 1회만 실행하므로 다시 실행하면 결과가 달라질 수 있습니다. 브랜드 언급 여부는 답변 본문에서 브랜드명 문자열을 직접 찾아 판정하고, 순위·감성은 모델 평가값입니다.'
};

async function brandVisibility(site, prompts, opts = {}) {
  if (!ai.available()) return { available: false, reason: 'ANTHROPIC_API_KEY 미설정', results: [] };
  const brand = site.brand || hostOf(site.url);
  const ownHost = hostOf(site.url);
  const competitors = site.competitors || [];
  const results = [];
  const list = prompts.slice(0, opts.max || 10);
  for (const p of list) {
    try {
      const answer = await ai.complete(
        '당신은 사용자의 질문에 답하는 AI 검색 어시스턴트입니다. 알고 있는 범위에서 구체적인 브랜드·제품·서비스를 추천하거나 비교하며 한국어로 답하세요. 추천 항목은 번호 목록으로 제시하세요. 모르는 브랜드를 지어내지 마세요.',
        p.text, { maxTokens: 2000, effort: 'low' }
      );
      // 언급·인용 여부는 모델 평가가 아니라 답변 본문 문자열로 직접 판정한다.
      const mentioned = norm(answer).includes(norm(brand));
      const cited = !!ownHost && answer.toLowerCase().includes(ownHost);
      let evalJson = {};
      try {
        evalJson = await ai.json(
          '당신은 AI 답변에서 브랜드 노출을 평가하는 분석가입니다. 답변에 실제로 적힌 내용만 근거로 삼으세요.',
          `브랜드: ${brand}\n경쟁사: ${competitors.join(', ') || '(없음)'}\n\n질문: ${p.text}\n\nAI 답변:\n${answer}\n\n다음 JSON으로 평가하세요:\n{"position": 브랜드가 추천 목록에서 몇 번째인지(숫자, 언급 없으면 0), "sentiment": "positive|neutral|negative|none", "competitorsMentioned": ["답변에 실제 등장한 경쟁사"], "brandsMentioned": ["답변에 실제 등장한 모든 브랜드명"], "summary": "브랜드 관점 한 줄 평가"}`,
          { maxTokens: 1000, effort: 'low' }
        );
      } catch (e) { evalJson = { summary: '평가 실패: ' + e.message }; }
      results.push({ promptId: p.id, prompt: p.text, category: p.category || '', answer, position: 0, sentiment: 'none', competitorsMentioned: [], brandsMentioned: [], ...evalJson, mentioned, cited, ...(mentioned ? {} : { position: 0, sentiment: 'none' }) });
    } catch (e) {
      results.push({ promptId: p.id, prompt: p.text, category: p.category || '', error: e.message, mentioned: false, position: 0, sentiment: 'none', cited: false, competitorsMentioned: [], brandsMentioned: [] });
    }
  }
  const valid = results.filter(r => !r.error);
  const mentioned = valid.filter(r => r.mentioned).length;
  const cited = valid.filter(r => r.cited).length;
  const compCount = {};
  valid.forEach(r => (r.brandsMentioned || []).forEach(b => { if (b && norm(b) !== norm(brand)) compCount[b] = (compCount[b] || 0) + 1; }));
  const topCompetitors = Object.entries(compCount).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => ({ name, count }));
  const ranked = valid.filter(r => r.mentioned && r.position > 0);
  return {
    available: true, brand, total: results.length, validCount: valid.length, errorCount: results.length - valid.length, method: VISIBILITY_METHOD,
    visibilityRate: valid.length ? Math.round((mentioned / valid.length) * 100) : 0,
    citationRate: valid.length ? Math.round((cited / valid.length) * 100) : 0,
    mentionedCount: mentioned, citedCount: cited,
    avgPosition: ranked.length ? +(ranked.reduce((a, r) => a + r.position, 0) / ranked.length).toFixed(1) : null,
    sentiment: { positive: valid.filter(r => r.sentiment === 'positive').length, neutral: valid.filter(r => r.sentiment === 'neutral').length, negative: valid.filter(r => r.sentiment === 'negative').length },
    topCompetitors, results
  };
}

// ---------- off-site 분석 ----------
function decodeBingUrl(href) {
  const m = (href || '').match(/[?&]u=a1([^&]+)/);
  if (!m) return href;
  try { return Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch (e) { return href; }
}
async function searchBing(query) {
  const r = await fetchText('https://www.bing.com/search?q=' + encodeURIComponent(query) + '&setlang=ko&cc=KR', { maxBytes: 900000, timeout: 12000 });
  if (!r.ok) return { ok: false, error: r.error || 'HTTP ' + r.status, items: [] };
  const $ = cheerio.load(r.body); const items = [];
  $('li.b_algo').each((_, el) => {
    const a = $(el).find('h2 a').first(); const href = decodeBingUrl(a.attr('href') || '');
    const title = a.text().trim(); const snippet = $(el).find('.b_caption p, p').first().text().trim();
    if (/^https?:\/\//.test(href) && title) items.push({ url: href, title, snippet, host: hostOf(href), source: 'bing' });
  });
  return { ok: true, items: items.slice(0, 15) };
}
// 네이버 통합검색 결과 페이지에서 콘텐츠 링크만 수집한다. 광고(ader/adcr), 쇼핑 리다이렉트, 결제, 내부 서비스 링크는 제외한다.
const NAVER_CONTENT_HOSTS = /^(m\.)?(blog|cafe|post|kin|tv|brand|smartstore)\.naver\.com$|^(n\.)?news\.naver\.com$|^in\.naver\.com$/;
async function searchNaver(query) {
  const r = await fetchText('https://search.naver.com/search.naver?query=' + encodeURIComponent(query), { maxBytes: 1500000, timeout: 12000 });
  if (!r.ok) return { ok: false, error: r.error || 'HTTP ' + r.status, items: [] };
  const $ = cheerio.load(r.body); const items = []; const seen = new Set();
  $('a[href^="http"]').each((_, el) => {
    const href = $(el).attr('href'); const title = $(el).text().replace(/\s+/g, ' ').trim(); const host = hostOf(href);
    if (!host) return;
    if (/naver\.(com|net)$/.test(host) && !NAVER_CONTENT_HOSTS.test(host)) return;
    if (title.length < 8 || seen.has(href)) return;
    seen.add(href); items.push({ url: href, title: title.slice(0, 120), snippet: '', host, source: 'naver' });
  });
  return { ok: true, items: items.slice(0, 20) };
}
async function searchDdg(query) {
  const r = await fetchText('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query), { maxBytes: 600000, timeout: 12000 });
  if (!r.ok || r.status === 202) return { ok: false, error: r.error || 'HTTP ' + r.status, items: [] };
  const $ = cheerio.load(r.body); const items = [];
  $('.result').each((_, el) => {
    const a = $(el).find('a.result__a'); let href = a.attr('href') || '';
    const m = href.match(/uddg=([^&]+)/); if (m) href = decodeURIComponent(m[1]);
    const title = a.text().trim(); const snippet = $(el).find('.result__snippet').text().trim();
    if (href && title) items.push({ url: href, title, snippet, host: hostOf(href), source: 'duckduckgo' });
  });
  return { ok: items.length > 0, items: items.slice(0, 15) };
}
// 검색 소스: Bing(주) + 네이버(보조), 둘 다 실패하면 DuckDuckGo
async function searchWeb(query) {
  const [b, n] = await Promise.all([searchBing(query).catch(() => ({ ok: false, items: [] })), searchNaver(query).catch(() => ({ ok: false, items: [] }))]);
  let items = [...b.items, ...n.items];
  if (!b.ok && !n.ok) { const d = await searchDdg(query).catch(() => ({ ok: false, items: [] })); if (!d.ok) return { ok: false, error: 'search sources unavailable', items: [] }; items = d.items; }
  return { ok: true, items };
}

// 플랫폼 분류는 호스트 이름만으로 한다.
const PLATFORM_LABELS = [
  [/(^|\.)blog\.naver\.com$/, '네이버 블로그'], [/(^|\.)cafe\.naver\.com$/, '네이버 카페'], [/(^|\.)kin\.naver\.com$/, '네이버 지식iN'],
  [/(^|\.)news\.naver\.com$/, '네이버 뉴스'], [/(smartstore|brand)\.naver\.com$/, '네이버 스토어'], [/naver\.com$/, '네이버 기타'],
  [/tistory\.com$/, '티스토리'], [/youtube\.com$|youtu\.be$/, '유튜브'], [/instagram\.com$/, '인스타그램'], [/facebook\.com$/, '페이스북'],
  [/wikipedia\.org$/, '위키백과'], [/namu\.wiki$/, '나무위키'], [/coupang\.com$/, '쿠팡'], [/brunch\.co\.kr$/, '브런치'], [/linkedin\.com$/, '링크드인'],
  [/(^|\.)(x|twitter)\.com$/, 'X'], [/reddit\.com$/, '레딧'], [/medium\.com$/, '미디엄'],
  [/(^|\.)news\.|chosun\.com$|joongang\.co\.kr$|donga\.com$|hani\.co\.kr$|khan\.co\.kr$|yna\.co\.kr$|mk\.co\.kr$|hankyung\.com$|sedaily\.com$|etnews\.com$|zdnet\.co\.kr$|newsis\.com$|news1\.kr$|edaily\.co\.kr$|mt\.co\.kr$/, '언론']
];
function platformOf(host) { for (const [re, label] of PLATFORM_LABELS) if (re.test(host)) return label; return '기타 웹'; }

// 브랜드 검색어의 검색 결과 1페이지를 표본으로 수집하고, 제목·요약에 브랜드명이 실제로 들어간 결과만 "언급"으로 집계한다.
async function offsite(site) {
  const brand = (site.brand || '').trim();
  const ownHost = hostOf(site.url);
  if (!brand) {
    return { brand: '', needsBrand: true, scanned: 0, total: 0, ownResults: 0, failedQueries: 0, byPlatform: [], notFoundChannels: [], mentions: [], queries: [], sources: [],
      note: '브랜드명이 등록되지 않아 외부 언급을 판별할 수 없습니다. 프로젝트 설정에서 브랜드명을 입력한 뒤 다시 실행하세요.' };
  }
  const queries = [brand, `${brand} 후기`, `${brand} 리뷰`, ...(site.keywords || []).slice(0, 2).map(k => `${brand} ${k}`)];
  const nb = norm(brand); const ownLabel = ownHost.split('.')[0];
  const seen = new Set(); const mentions = []; let scanned = 0; let failed = 0; let ownResults = 0;
  for (const q of queries) {
    const r = await searchWeb(q);
    if (!r.ok) { failed++; continue; }
    for (const it of r.items) {
      if (!it.host || seen.has(it.url)) continue;
      seen.add(it.url);
      if (it.host === ownHost || it.host.endsWith('.' + ownHost)) { ownResults++; continue; }
      scanned++;
      const inText = norm(it.title + ' ' + it.snippet).includes(nb);
      const inUrl = ownLabel.length >= 4 && it.url.toLowerCase().includes(ownLabel);
      if (!inText && !inUrl) continue; // 브랜드명이 없는 결과는 단순 연관 검색결과이므로 언급으로 세지 않는다.
      mentions.push({ url: it.url, title: it.title, snippet: it.snippet, host: it.host, query: q, source: it.source || 'bing', platform: platformOf(it.host), matched: inText ? '제목·요약에 브랜드명' : 'URL에 도메인명' });
    }
  }
  const byPlatform = {};
  mentions.forEach(m => { byPlatform[m.platform] = (byPlatform[m.platform] || 0) + 1; });
  const present = Object.keys(byPlatform).join(' ');
  const notFoundChannels = ['네이버 블로그', '네이버 카페', '유튜브', '위키백과', '나무위키', '언론', '인스타그램'].filter(c => !present.includes(c));
  return {
    brand, needsBrand: false, scanned, total: mentions.length, ownResults, failedQueries: failed,
    byPlatform: Object.entries(byPlatform).map(([platform, count]) => ({ platform, count })).sort((a, b) => b.count - a.count),
    notFoundChannels, mentions: mentions.slice(0, 50), queries, sources: ['Bing 웹 검색 결과 1페이지', '네이버 통합검색 결과 1페이지'],
    note: `검색어 ${queries.length}개의 검색 결과 1페이지만 확인한 표본입니다. 웹 전체 언급 수가 아니며, 검색 결과는 시점·지역에 따라 달라집니다. 브랜드명이 일반 단어와 같으면 무관한 결과가 섞일 수 있습니다.${failed ? ' 검색 소스 ' + failed + '건이 응답하지 않았습니다.' : ''}`
  };
}

// ---------- 개선 전략 보고서 ----------
function fallbackStrategy(site, audit, visibility, off) {
  const s = audit.summary;
  const top = audit.priorities.slice(0, 10);
  const lines = [];
  lines.push(`# ${site.brand || site.url} AI 검색 최적화 개선 전략`);
  lines.push('');
  lines.push(`> 본 보고서는 진단 시점에 수집한 ${s.pagesCrawled}개 페이지의 서버 HTML과 robots.txt·사이트맵만을 근거로 합니다. 점수와 배점은 자체 기준이며 검색 순위나 AI 인용을 보장하지 않습니다.`);
  lines.push('');
  lines.push('## 1. 진단 요약');
  lines.push(`- 종합 점수 **${s.overall}점 (${s.grade})** — SEO ${s.scores.seo} / GEO ${s.scores.geo} / 네이버 ${s.scores.naver} / AEO ${s.scores.aeo}`);
  lines.push(`- 분석 페이지 ${s.pagesCrawled}개, 사이트맵 ${s.site.sitemap ? '있음' : '없음'}, robots.txt ${s.site.robots ? '있음' : '없음'}, llms.txt ${s.site.llmsTxt ? '있음' : '없음'}`);
  if (visibility && visibility.available) lines.push(`- Claude 모델 시뮬레이션 기준 브랜드 언급 ${visibility.mentionedCount != null ? visibility.mentionedCount : '-'}/${visibility.validCount || visibility.total}건 (${visibility.visibilityRate}%). 실제 AI 검색 서비스의 측정값이 아닙니다.`);
  if (off && !off.needsBrand) lines.push(`- 검색 결과 표본 ${off.scanned}건 중 브랜드 언급 ${off.total}건 (${off.byPlatform.map(p => `${p.platform} ${p.count}`).join(', ') || '없음'})`);
  lines.push('');
  lines.push('## 2. 우선 개선 과제 (감점 폭 순)');
  top.forEach((p, i) => { lines.push(`${i + 1}. **[${p.engine}] ${p.label}** (${p.basisLabel || '자체 기준'}) — ${p.detail}`); lines.push(`   - 조치: ${p.fix}`); });
  lines.push('');
  lines.push('## 3. 콘텐츠 사각지대');
  const gaps = audit.gaps.keywords.filter(g => g.level !== 'covered');
  if (gaps.length) gaps.forEach(g => lines.push(`- "${g.keyword}" (${g.level === 'missing' ? '콘텐츠 없음' : g.level === 'weak' ? '전용 페이지 없음' : 'FAQ 부재'}): ${g.suggestion}`));
  else if (audit.gaps.keywords.length) lines.push('- 등록된 키워드는 수집한 페이지 안에서 모두 전용 콘텐츠가 확인되었습니다.');
  else lines.push('- 키워드가 등록되지 않아 키워드별 분석은 하지 않았습니다.');
  audit.gaps.generic.forEach(g => lines.push(`- ${g.topic}: ${g.why}`));
  lines.push('');
  lines.push('## 4. 실행 순서 제안');
  lines.push('- **1단계 (기술 기반)**: 위 과제 중 robots.txt·사이트맵·canonical·메타·모바일 관련 항목');
  lines.push('- **2단계 (구조화)**: 구조화 데이터(JSON-LD) 보강, 이미지로만 제공되는 상품 정보를 HTML 텍스트로 변환("실행" 메뉴)');
  lines.push('- **3단계 (콘텐츠·외부 신호)**: 사각지대 키워드의 가이드·FAQ 콘텐츠 제작, 외부 채널 노출 확보');
  lines.push('');
  lines.push('## 5. 측정 방법');
  lines.push('- 같은 조건으로 재진단해 점수 변화를 비교하고, 실제 성과는 Google Search Console·네이버 서치어드바이저의 노출·클릭 데이터로 확인하세요.');
  return lines.join('\n');
}

async function strategyReport(site, audit, visibility, off) {
  const base = fallbackStrategy(site, audit, visibility, off);
  if (!ai.available()) return { engine: 'rules', markdown: base };
  try {
    const md = await ai.complete(
      '당신은 한국 시장 SEO/GEO(생성형 엔진 최적화) 컨설턴트입니다. 광고주가 바로 실행할 수 있는 구체적인 개선 전략 보고서를 한국어 마크다운으로 작성합니다. 반드시 지킬 것: (1) 제공된 진단 데이터에 있는 사실만 쓴다. (2) 데이터에 없는 수치(트래픽, 순위, 전환율, 매출, 증가율, 기간별 예상 성과)를 만들어 쓰지 않는다. (3) 예상 효과는 "높음/중간/낮음"의 정성 표현으로만 적고 근거 수준(공식 가이드/업계 관행/자체 기준)을 함께 적는다. (4) 효과가 불확실한 항목은 불확실하다고 밝힌다. (5) 보고서 서두에 "수집한 페이지 표본과 서버 HTML만 본 자동 진단이며 점수는 자체 기준"이라는 한계를 한 줄로 명시한다. (6) 브랜드 가시성 수치는 Claude 모델 시뮬레이션 결과이며 실제 AI 검색 서비스 측정값이 아님을 밝힌다.',
      `아래 자동 진단 데이터와 규칙 기반 초안을 바탕으로 최종 보고서를 작성하세요. 구성: 1) 핵심 요약(3줄) 2) 현재 상태 진단 3) 우선순위 개선 과제 표(과제, 근거 수준, 난이도, 예상 효과) 4) 콘텐츠 사각지대와 제작할 콘텐츠 제목 제안 5) 네이버·구글·AI 검색 채널별 전략 6) 단계별 실행 순서 7) 측정 방법.\n\n사이트: ${site.url}\n브랜드: ${site.brand || ''}\n키워드: ${(site.keywords || []).join(', ')}\n경쟁사: ${(site.competitors || []).join(', ')}\n\n진단 요약 JSON:\n${JSON.stringify({ scores: audit.summary.scores, overall: audit.summary.overall, grade: audit.summary.grade, pagesCrawled: audit.summary.pagesCrawled, site: audit.summary.site, priorities: audit.priorities.slice(0, 15), gaps: audit.gaps, pages: audit.pages.slice(0, 10).map(p => ({ url: p.url, title: p.title, score: p.score, issues: p.issues })) })}\n\n브랜드 가시성(Claude 시뮬레이션): ${visibility && visibility.available ? JSON.stringify({ visibilityRate: visibility.visibilityRate, citationRate: visibility.citationRate, topCompetitors: visibility.topCompetitors, samples: visibility.results.slice(0, 5).map(r => ({ prompt: r.prompt, mentioned: r.mentioned, summary: r.summary })) }) : '미측정'}\n\n외부 언급(검색 결과 표본): ${off && !off.needsBrand ? JSON.stringify({ scanned: off.scanned, brandMentions: off.total, byPlatform: off.byPlatform, notFoundChannels: off.notFoundChannels }) : '미측정'}\n\n규칙 기반 초안:\n${base}`,
      { maxTokens: 12000, effort: 'high' }
    );
    return { engine: 'claude', markdown: md };
  } catch (e) {
    return { engine: 'rules', markdown: base, aiError: e.message };
  }
}

module.exports = { brandVisibility, offsite, strategyReport, searchWeb, platformOf, VISIBILITY_METHOD };
