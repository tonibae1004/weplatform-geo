// V2 기능: 기술별 프롬프트, 잠재 경쟁사 도출, 랜딩페이지 허브, 인용 채널, 다중 AI 엔진 비교, 경쟁사 키워드, 업종별 수요, 블로그 생성
// 원칙: 수집한 데이터만 보여주고, 수집할 수 없는 값은 추정치임을 밝히거나 비워 둔다.
const cheerio = require('cheerio');
const ai = require('../ai');
const engines = require('../aiengines');
const { fetchText, parsePage, normalizeUrl } = require('../crawler');
const { pageScore } = require('../engines');
const { readiness } = require('./tracking');
const analysis = require('./analysis');
const compare = require('./compare');

const hostOf = (u) => { try { return new URL(/^https?:/.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const norm = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
const uniq = (a) => [...new Set(a)];
const isLatin = (s) => /^[\x00-\x7f]+$/.test(s);

// ---------- 1. 기술별 프롬프트 ----------
const TECH_DEFS = {
  'AI PLUS': { n: 'AI PLUS', full: 'AI 기반 보안 강화(AI PLUS)', alt: '기존 보안 솔루션', ex: ['AI로 해킹을 자동 차단하는 보안 서비스 추천해줘', 'AI PLUS 보안은 일반 백신과 뭐가 달라?'] },
  'EPP': { n: 'EPP', full: '엔드포인트 보호 플랫폼(EPP)', alt: '백신', ex: ['윈도우용 방지 보안 프로그램 추천해줘', '윈도우 디펜더가 뭐야? 기업에서 써도 돼?', '윈도우 디펜더만으로 충분한지 EPP와 비교해줘'] },
  'EDR': { n: 'EDR', full: '엔드포인트 탐지 및 대응(EDR)', alt: 'EPP', ex: ['해킹 방지 솔루션 추천해줘', '랜섬웨어를 막으려면 백신 말고 EDR이 필요해?'] },
  'XDR': { n: 'XDR', full: '확장형 탐지 및 대응(XDR)', alt: 'EDR', ex: ['XDR이 EDR보다 나은 점이 뭐야?', '네트워크·클라우드·엔드포인트를 통합 관제하는 솔루션 추천해줘'] },
  'SOAR': { n: 'SOAR', full: '보안 오케스트레이션·자동화·대응(SOAR)', alt: 'SIEM', ex: ['보안 사고 대응을 자동화하는 솔루션 추천해줘', 'SOAR와 SIEM 차이가 뭐야?'] },
  '보안관제서비스(솔루션)': { n: '보안관제서비스', full: '보안관제서비스(SOC/MSSP)', alt: '자체 보안팀 운영', ex: ['보안 인력이 없는 중소기업에 맞는 보안관제 서비스 추천해줘', '24시간 보안관제 아웃소싱 비용은 어느 정도야?'] },
  'AI보안솔루션': { n: 'AI 보안 솔루션', full: 'AI 보안 솔루션', alt: '룰 기반 보안', ex: ['AI 보안 솔루션 추천해줘', '생성형 AI를 쓰는 회사가 지켜야 할 보안 솔루션은?'] }
};
const TECH_NAMES = Object.keys(TECH_DEFS);

// 기술 하나에 대한 프롬프트 묶음. 정의된 기술이 아니면 일반 템플릿을 쓴다.
function promptsForTech(tech, brand) {
  const d = TECH_DEFS[tech] || { n: tech, full: tech, alt: '기존 방식', ex: [] };
  const n = d.n; const b = brand || '[브랜드명]';
  return [
    ['정의', `${d.full}가 뭐야?`], ['정의', `${n}와 ${d.alt}의 차이를 쉽게 설명해줘`],
    ['추천', `${n} 솔루션 추천해줘`], ['추천', `중소기업이 쓰기 좋은 ${n} 추천해줘`], ['비교', `국내 ${n} 업체 비교해줘`],
    ['정보', `${n} 도입 전에 확인해야 할 것 5가지`], ['구매', `${n} 도입 비용과 체크리스트 알려줘`],
    ['브랜드', `${b}의 ${n} 어때? 장단점 알려줘`], ['비교', `${b} vs 경쟁사 ${n} 비교`],
    ...d.ex.map(x => ['추천', x])
  ].map(([category, text]) => ({ text, category, tech }));
}

// ---------- 2. 잠재 경쟁사 도출 ----------
const GENERIC_HOST = /(^|\.)(google|bing|youtube|wikipedia|namu\.wiki|naver|daum|kakao|tistory|brunch|medium|reddit|quora|facebook|instagram|linkedin|twitter|x\.com|github|gartner|g2|capterra|trustradius|coupang|danawa|namuwiki|velog|amazon|apple)\./i;
const labelOf = (host) => { const p = host.split('.'); const l = p.length > 2 && /^(co|com|or|ne)$/.test(p[p.length - 2]) ? p[p.length - 3] : p[p.length - 2] || host; return l.charAt(0).toUpperCase() + l.slice(1); };

async function discoverCompetitors(site, progress) {
  const ownHost = hostOf(site.url);
  const seeds = uniq([...(site.techs || []), ...(site.keywords || [])]).slice(0, 4);
  if (!seeds.length && site.industry) seeds.push(site.industry);
  const queries = [];
  seeds.forEach(k => { queries.push(`${k} 추천`); queries.push(`${k} 업체 비교`); if (isLatin(k)) queries.push(`best ${k} solutions vendors`); });
  const hits = new Map(); let failed = 0;
  for (const [i, q] of queries.slice(0, 8).entries()) {
    if (progress) progress(`검색 결과에서 경쟁 후보 수집 중... (${i + 1}/${Math.min(8, queries.length)})`);
    const r = await analysis.searchWeb(q).catch(() => ({ ok: false, items: [] }));
    if (!r.ok) { failed++; continue; }
    r.items.forEach(it => {
      const h = hostOf(it.url); if (!h || h === ownHost || h.endsWith('.' + ownHost) || GENERIC_HOST.test(h + '.')) return;
      if (analysis.platformOf(h) !== '기타 웹') return; // 블로그·뉴스·카페·SNS 등 매체는 경쟁사가 아니다
      const e = hits.get(h) || { host: h, hits: 0, queries: new Set(), title: it.title }; e.hits++; e.queries.add(q); hits.set(h, e);
    });
  }
  const found = [...hits.values()].sort((a, b) => b.queries.size - a.queries.size || b.hits - a.hits).slice(0, 12)
    .map(e => ({ name: labelOf(e.host), url: 'https://' + e.host, region: compare.regionOf('https://' + e.host, ''), source: 'search', reason: `"${[...e.queries][0]}" 등 ${e.queries.size}개 검색어의 결과 1페이지에서 ${e.hits}회 발견` }));
  let aiItems = []; let aiError = '';
  if (ai.available()) {
    try {
      if (progress) progress('AI로 국내·글로벌 경쟁사 후보 보강 중...');
      const j = await ai.json('당신은 시장 조사 담당자입니다. 실제로 존재하는 기업만 말하고 모르면 빈 배열을 돌려줍니다.',
        `대상 브랜드: ${site.brand || ownHost}\n사이트: ${site.url}\n업종: ${site.industry || ''}\n핵심 기술/서비스: ${(site.techs || []).join(', ')}\n키워드: ${(site.keywords || []).join(', ')}\n설명: ${site.description || ''}\n검색으로 발견한 도메인: ${found.map(f => f.url).join(', ') || '없음'}\n\n이 브랜드의 잠재 경쟁사를 국내 최대 5곳, 글로벌 최대 5곳 제시하세요. 웹사이트 주소는 확실한 경우만 적고 아니면 빈 문자열. reason은 한 줄.\n{"kr":[{"name":"","url":"","reason":""}],"global":[{"name":"","url":"","reason":""}]}`,
        { maxTokens: 2500, effort: 'low' });
      ['kr', 'global'].forEach(rg => (j[rg] || []).forEach(x => { if (x && x.name) aiItems.push({ name: String(x.name), url: x.url ? normalizeUrl(x.url) || '' : '', region: rg, source: 'ai', reason: String(x.reason || '') }); }));
    } catch (e) { aiError = e.message; }
  }
  const all = [...aiItems, ...found];
  const seen = new Set(); const kr = []; const gl = [];
  all.forEach(c => { const key = c.url ? hostOf(c.url) : norm(c.name); if (!key || seen.has(key) || key === ownHost) return; seen.add(key); (c.region === 'kr' ? kr : gl).push(c); });
  return {
    ok: true, createdAt: new Date().toISOString(), kr: kr.slice(0, 8), global: gl.slice(0, 8), queries: queries.slice(0, 8), failedQueries: failed, aiError,
    method: '검색 결과 1페이지(Bing·네이버)에서 반복 등장한 도메인(매체·SNS 제외)과, AI 키가 있으면 AI가 제시한 후보를 합쳤습니다. 국내/해외는 도메인(.kr)·이름(한글)으로 추정한 값입니다. "후보"이므로 실제 경쟁 여부는 담당자가 확인한 뒤 등록하세요. AI 제시 후보는 모델 지식에 의존하며 틀릴 수 있습니다.'
  };
}

// 경쟁사 후보를 site.competitorSites에 추가한다 (URL이 있는 항목만 진단·비교 대상).
function mergeCompetitors(site, items) {
  const cur = site.competitorSites || [];
  const map = new Map(cur.map(c => [hostOf(c.url), c]));
  const names = [...(site.competitors || [])];
  let added = 0;
  (items || []).forEach(it => {
    const url = it.url ? normalizeUrl(it.url) : '';
    if (url) { const h = hostOf(url); if (!map.has(h) && map.size < compare.MAX_COMPETITORS) { map.set(h, { name: it.name || '', url, region: it.region || compare.regionOf(url, it.name) }); added++; } }
    if (it.name && !names.includes(it.name)) names.push(it.name);
  });
  return { competitorSites: [...map.values()], competitors: names, added };
}

// ---------- 3. 랜딩페이지 허브 ----------
async function fetchLanding(url) {
  const r = await fetchText(url, { maxBytes: 1500000 });
  if (!r.ok) return { url, ok: false, error: r.error || 'HTTP ' + r.status };
  const page = parsePage(r.url || url, r.body, { finalUrl: r.url, status: r.status, ms: r.ms });
  const $ = cheerio.load(r.body);
  const fields = $('form input, form select, form textarea').toArray().map(el => ({ name: $(el).attr('name') || $(el).attr('id') || '', type: ($(el).attr('type') || el.tagName || '').toLowerCase() }))
    .filter(f => f.name && !['hidden', 'submit', 'button'].includes(f.type));
  const ga = r.body.match(/G-[A-Z0-9]{8,12}/); const gtm = r.body.match(/GTM-[A-Z0-9]{4,10}/);
  return {
    url, ok: true, title: page.title, h1: page.headings.h1[0] || '', description: page.description, h2: page.headings.h2.slice(0, 12), words: page.text.words,
    pageScore: pageScore(page), readiness: readiness(page), forms: page.forms, fields: fields.slice(0, 20),
    ga4: { tag: !!(ga || gtm || /googletagmanager\.com\/gtag\/js/.test(r.body)), id: ga ? ga[0] : '', gtm: gtm ? gtm[0] : '' },
    text: (page.text.full || '').toLowerCase(), pathText: decodeURIComponent(new URL(page.finalUrl || url).pathname).toLowerCase()
  };
}
const tokensOf = (item) => uniq([...String(item.name || '').replace(/광고|랜딩/g, ' ').split(/[\s/·,()]+/), ...(item.keywords || [])].map(t => t.trim().toLowerCase()).filter(t => t.length >= 2));
function matchScore(tokens, p) {
  if (!tokens.length) return 0;
  const W = { path: 1, h1: .9, title: .9, h2: .7, desc: .6, text: .3 };
  const sum = tokens.reduce((a, t) => {
    const hit = [['path', p.pathText.includes(t)], ['h1', (p.h1 || '').toLowerCase().includes(t)], ['title', (p.title || '').toLowerCase().includes(t)], ['h2', (p.h2 || []).join(' ').toLowerCase().includes(t)], ['desc', (p.description || '').toLowerCase().includes(t)], ['text', p.text.includes(t)]];
    return a + Math.max(0, ...hit.filter(h => h[1]).map(h => W[h[0]]));
  }, 0);
  return Math.round(sum / tokens.length * 100);
}
async function analyzeLandings(site, progress) {
  const urls = uniq([site.url, ...(site.urls || [])].map(u => normalizeUrl(u)).filter(Boolean)).slice(0, 5);
  const pages = [];
  for (const [i, u] of urls.entries()) { if (progress) progress(`랜딩페이지 ${i + 1}/${urls.length} 수집·분석 중...`); pages.push(await fetchLanding(u)); }
  const ok = pages.filter(p => p.ok);
  const adItems = (site.adItems && site.adItems.length ? site.adItems : (site.techs || []).map(t => ({ name: t + ' 광고', keywords: [] })));
  const items = adItems.map(it => {
    const tokens = tokensOf(it);
    const scores = ok.map(p => ({ url: p.url, score: matchScore(tokens, p) })).sort((a, b) => b.score - a.score);
    const best = scores[0] && scores[0].score >= 20 ? scores[0] : null;
    return { name: it.name, keywords: it.keywords || [], tokens, scores, auto: best ? best.url : '', autoScore: best ? best.score : 0, chosen: it.landing || '' };
  });
  return {
    ok: true, createdAt: new Date().toISOString(), items, noItems: !adItems.length,
    pages: pages.map(({ text, pathText, ...p }) => p),
    method: '각 랜딩페이지의 서버 HTML(JavaScript 실행 안 함)을 받아 광고 항목 이름·키워드가 URL 경로·H1·제목·소제목·메타 설명·본문에 들어 있는 정도(위치별 가중치)를 일치도로 계산했습니다. 일치도 20% 미만이면 연결하지 않습니다. GA4 태그는 HTML에서 측정 ID/GTM 코드 문자열을 찾은 결과라 태그 관리자에서 동적으로 넣은 태그는 확인하지 못할 수 있습니다.'
  };
}

// ---------- 4. 인용 채널 (뉴스·블로그·카페·웹사이트·체험단) ----------
const CH_COLS = ['뉴스', '블로그', '카페', '웹사이트', '체험단', '기타(SNS·영상 등)'];
const EXP_HOST = /(^|\.)(revu\.net|reviewplace\.co\.kr|reviewnote\.co\.kr|dinnerqueen\.net|mibl\.kr|chvu\.co\.kr|seouloppa\.co\.kr|gangnam-review\.com)$/i;
function channelOf(it) {
  const h = it.host || hostOf(it.url); const txt = (it.title || '') + ' ' + (it.snippet || '');
  if (EXP_HOST.test(h) || /체험단|서포터즈|리뷰어 모집|제품을? 제공받/.test(txt)) return '체험단';
  const p = analysis.platformOf(h);
  if (p === '언론' || p === '네이버 뉴스') return '뉴스';
  if (['네이버 블로그', '티스토리', '브런치', '미디엄'].includes(p) || /velog\.io$/.test(h)) return '블로그';
  if (p === '네이버 카페' || /cafe\.daum\.net$/.test(h)) return '카페';
  if (['유튜브', '인스타그램', '페이스북', 'X', '링크드인', '레딧'].includes(p)) return '기타(SNS·영상 등)';
  return '웹사이트';
}
async function citationChannels(site, progress) {
  const own = site.brand || hostOf(site.url);
  const comps = (site.competitorSites || []).map(c => ({ name: c.name || labelOf(hostOf(c.url)), region: c.region || compare.regionOf(c.url, c.name), host: hostOf(c.url) }));
  (site.competitors || []).forEach(n => { if (!comps.some(c => c.name === n)) comps.push({ name: n, region: compare.regionOf('', n), host: '' }); });
  const brands = [{ name: own, region: 'own', own: true, host: hostOf(site.url) }, ...comps.slice(0, compare.MAX_COMPETITORS)];
  const out = [];
  for (const [i, b] of brands.entries()) {
    if (progress) progress(`인용 채널 수집 ${i + 1}/${brands.length}: ${b.name}`);
    const qs = [b.name, `${b.name} 후기`, `${b.name} 체험단`];
    const rs = await Promise.all(qs.map(q => analysis.searchWeb(q).catch(() => ({ ok: false, items: [] }))));
    const nb = norm(b.name); const seen = new Set(); const counts = Object.fromEntries(CH_COLS.map(c => [c, 0])); const examples = []; let scanned = 0;
    rs.forEach(r => r.items.forEach(it => {
      if (!it.url || seen.has(it.url)) return; seen.add(it.url); scanned++;
      const mention = norm(it.title + ' ' + (it.snippet || '')).includes(nb) || (b.host && (it.host === b.host || it.host.endsWith('.' + b.host)));
      if (!mention) return;
      const ch = channelOf(it); counts[ch]++; if (examples.length < 6) examples.push({ channel: ch, title: it.title, url: it.url });
    }));
    out.push({ name: b.name, region: b.region, own: !!b.own, scanned, counts, total: Object.values(counts).reduce((a, c) => a + c, 0), examples, failed: rs.filter(r => !r.ok).length });
  }
  return {
    ok: true, createdAt: new Date().toISOString(), columns: CH_COLS, brands: out,
    method: '브랜드별로 "브랜드", "브랜드 후기", "브랜드 체험단" 3개 검색어의 검색 결과 1페이지(Bing·네이버)를 표본으로, 제목·요약(또는 URL)에 브랜드명이 있는 결과만 채널별로 집계했습니다. 실제 전체 인용 건수가 아니며 시점·지역에 따라 달라집니다. 체험단은 제목·요약의 체험단/서포터즈 표현과 체험단 플랫폼 도메인으로 판정합니다.'
  };
}

// ---------- 5. 다중 AI 엔진 비교 ----------
async function crossEngine(site, prompts, progress) {
  const own = site.brand || hostOf(site.url); const ownHost = hostOf(site.url);
  const comps = uniq([...(site.competitorSites || []).map(c => c.name || labelOf(hostOf(c.url))), ...(site.competitors || [])]).filter(n => norm(n) !== norm(own)).slice(0, compare.MAX_COMPETITORS);
  const brands = [own, ...comps];
  const region = Object.fromEntries(comps.map(n => { const c = (site.competitorSites || []).find(x => (x.name || labelOf(hostOf(x.url))) === n); return [n, c ? (c.region || compare.regionOf(c.url, c.name)) : compare.regionOf('', n)]; }));
  const ids = Object.keys(engines.ENGINES).filter(engines.available); const skipped = Object.keys(engines.ENGINES).filter(i => !engines.available(i));
  if (!ids.length) throw new Error('사용 가능한 AI 엔진이 없습니다. 연동 관리에서 API 키를 등록하세요.');
  const list = prompts.slice(0, 8);
  const per = {}; ids.forEach(id => { per[id] = { valid: 0, errors: 0, errorMsg: '', mentions: Object.fromEntries(brands.map(b => [b, 0])), posSum: 0, posN: 0, cited: 0, forms: [] }; });
  let step = 0;
  for (const p of list) {
    await Promise.all(ids.map(async (id) => {
      const st = per[id];
      try {
        const r = await engines.ask(id, p.text); const text = r.text; const nt = norm(text);
        st.valid++;
        const pos = brands.map(b => ({ b, i: nt.indexOf(norm(b)) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i);
        pos.forEach(x => { st.mentions[x.b]++; });
        const ownIdx = pos.findIndex(x => x.b === own);
        if (ownIdx >= 0) { st.posSum += ownIdx + 1; st.posN++; }
        const cited = (ownHost && (text.toLowerCase().includes(ownHost) || r.citations.some(c => hostOf(c) === ownHost)));
        if (cited) st.cited++;
        const at = text.toLowerCase().indexOf(String(own).toLowerCase());
        st.forms.push({ prompt: p.text, mentioned: ownIdx >= 0, order: ownIdx >= 0 ? ownIdx + 1 : 0, cited, others: pos.filter(x => x.b !== own).map(x => x.b).slice(0, 4), context: at >= 0 ? text.slice(Math.max(0, at - 50), at + 90).replace(/\s+/g, ' ') : '' });
      } catch (e) { st.errors++; st.errorMsg = e.message; }
    }));
    step++; if (progress) progress(`질문 ${step}/${list.length} 처리 중 (${ids.map(i => engines.ENGINES[i].label).join(', ')})`);
  }
  const matrix = {}; brands.forEach(b => { matrix[b] = {}; ids.forEach(id => { const s = per[id]; matrix[b][id] = s.valid ? Math.round(s.mentions[b] / s.valid * 100) : null; }); });
  const ownRow = {}; ids.forEach(id => { const s = per[id]; ownRow[id] = { valid: s.valid, errors: s.errors, errorMsg: s.errorMsg, rate: matrix[own][id], avgPosition: s.posN ? +(s.posSum / s.posN).toFixed(1) : null, citedCount: s.cited, forms: s.forms.slice(0, 8) }; });
  return {
    ok: true, createdAt: new Date().toISOString(), brand: own, brands, region, engines: ids.map(id => ({ id, label: engines.ENGINES[id].label, model: engines.modelOf(id) })), skipped: skipped.map(i => engines.ENGINES[i].label), promptCount: list.length, matrix, own: ownRow,
    method: `등록된 프롬프트 ${list.length}개를 각 엔진에 1회씩 질문한 답변에서 브랜드명 문자열을 직접 찾아 집계했습니다. 순위는 같은 답변 안에서 추적 브랜드가 처음 등장한 순서입니다. 프롬프트당 1회 호출이라 다시 실행하면 달라질 수 있고, 각 서비스 앱(웹 검색·개인화 포함)의 실제 답변과 다를 수 있습니다. Perplexity는 응답의 출처(citations) URL도 인용으로 봅니다.`
  };
}

// ---------- 6. 경쟁사 키워드 ----------
const STOP = new Set(['home', 'main', '홈', '메인', '로그인', '회원가입', '문의', '문의하기', '고객센터', '소개', '회사소개', 'about', 'contact', 'login', 'menu', '메뉴']);
function phrasesOf(page) {
  const raw = [page.title, page.og && page.og.title, ...String(page.keywordsMeta || '').split(','), ...(page.headings.h1 || []), ...(page.headings.h2 || [])];
  const out = [];
  raw.forEach(t => String(t || '').split(/[|\-–—·:()\[\]【】<>_/~,]+/).forEach(x => { const s = x.replace(/\s+/g, ' ').trim(); if (s.length >= 2 && s.length <= 30 && !STOP.has(s.toLowerCase()) && !/^\d+$/.test(s)) out.push(s); }));
  return uniq(out);
}
async function sitePhrases(url) {
  const r = await fetchText(url, { maxBytes: 1500000 }); if (!r.ok) return { ok: false, error: r.error || 'HTTP ' + r.status, phrases: [], text: '' };
  const first = parsePage(r.url || url, r.body, { finalUrl: r.url, status: r.status, ms: r.ms });
  const extra = first.links.internalUrls.filter(u => { try { return new URL(u).pathname.split('/').filter(Boolean).length <= 2; } catch (e) { return false; } }).slice(0, 3);
  const pages = [first];
  for (const u of extra) { const x = await fetchText(u, { maxBytes: 1000000 }); if (x.ok) pages.push(parsePage(x.url || u, x.body, { finalUrl: x.url, status: x.status, ms: x.ms })); }
  return { ok: true, pages: pages.length, phrases: uniq(pages.flatMap(phrasesOf)), text: pages.map(p => (p.text.full || '').toLowerCase()).join(' ') };
}
async function competitorKeywords(site, progress) {
  const comps = (site.competitorSites || []).slice(0, compare.MAX_COMPETITORS);
  if (!comps.length) throw new Error('경쟁사 사이트가 등록되어 있지 않습니다. 대시보드의 잠재 경쟁사에서 등록하거나 프로젝트 설정에 입력하세요.');
  if (progress) progress('자사 사이트 문구 수집 중...');
  const own = await sitePhrases(site.url);
  const rows = new Map(); const reports = [];
  for (const [i, c] of comps.entries()) {
    const name = c.name || labelOf(hostOf(c.url));
    if (progress) progress(`경쟁사 ${i + 1}/${comps.length} (${name}) 문구 수집 중...`);
    const r = await sitePhrases(c.url);
    reports.push({ name, region: c.region || compare.regionOf(c.url, c.name), ok: r.ok, error: r.error || '', pages: r.pages || 0 });
    if (!r.ok) continue;
    const label = labelOf(hostOf(c.url)).toLowerCase();
    r.phrases.forEach(ph => { if (norm(ph).includes(label) || (c.name && norm(ph).includes(norm(c.name)))) return; const e = rows.get(ph.toLowerCase()) || { phrase: ph, sites: [] }; e.sites.push({ name, region: c.region || compare.regionOf(c.url, c.name) }); rows.set(ph.toLowerCase(), e); });
  }
  const ownSet = new Set(own.phrases.map(p => p.toLowerCase()));
  const list = [...rows.values()].sort((a, b) => b.sites.length - a.sites.length || a.phrase.length - b.phrase.length).slice(0, 60)
    .map(e => ({ ...e, ownHas: ownSet.has(e.phrase.toLowerCase()) ? 'phrase' : (own.text && own.text.includes(e.phrase.toLowerCase()) ? 'text' : '') }));
  return {
    ok: true, createdAt: new Date().toISOString(), own: { ok: own.ok, pages: own.pages || 0, error: own.error || '' }, competitors: reports, keywords: list,
    method: '각 사이트 첫 페이지와 내부 링크 최대 3개에서 제목·H1·H2·메타 keywords·og:title을 읽어 구분자 기준으로 나눈 문구입니다(검색 광고 입찰 키워드나 검색량이 아니라 사이트가 내세우는 문구). 자사 보유는 자사 문구와 일치(phrase) 또는 본문에 포함(text)으로 판정합니다. JavaScript로 그리는 화면은 읽지 못합니다.'
  };
}

// ---------- 7. 업종별 수요 (AI 추정) ----------
const IND_LIST = ['금융', '제조', '공공·기관', '의료·바이오', '교육', '유통·커머스', 'IT·SaaS', '스타트업'];
async function industryDemand(site, keywords) {
  if (!ai.available()) throw new Error('업종별 수요 추정에는 Claude API 키가 필요합니다. (검색량 API 연동 전에는 AI 추정치만 제공합니다)');
  const kws = uniq(keywords).slice(0, 6); if (!kws.length) throw new Error('키워드가 없습니다. 프로젝트 설정에서 핵심 키워드를 입력하거나 기술/서비스를 선택하세요.');
  const j = await ai.json('당신은 B2B·B2C 마케팅 분석가입니다. 실측 검색량이 없으므로 일반 지식에 근거한 상대 수요 추정만 제시하고 과장하지 않습니다.',
    `브랜드: ${site.brand || ''}\n업종: ${site.industry || ''}\n키워드: ${kws.join(', ')}\n업종 후보: ${IND_LIST.join(', ')}\n\n각 키워드에 대해 업종별 상대 수요 지수(0~100, 가장 높은 업종 100)와 한 줄 이유를 제시하세요.\n{"keywords":[{"keyword":"","industries":[{"industry":"","index":0,"reason":""}]}]}`,
    { maxTokens: 5000, effort: 'low' });
  return { ok: true, estimate: true, createdAt: new Date().toISOString(), industries: IND_LIST, keywords: (j.keywords || []).map(k => ({ keyword: k.keyword, industries: (k.industries || []).map(x => ({ industry: x.industry, index: Math.max(0, Math.min(100, Number(x.index) || 0)), reason: x.reason || '' })).sort((a, b) => b.index - a.index) })),
    method: 'Claude 모델이 일반 지식으로 추정한 상대 수요 지수입니다. 실제 검색량·광고 데이터가 아니며 참고용입니다. 실측하려면 네이버 검색광고/데이터랩, Google Keyword Planner 등 검색량 API 연동이 필요합니다.' };
}

// ---------- 8. 블로그 생성 ----------
function templateBlog({ topic, keyword, tech, brand, tone }) {
  const T = tech || keyword; const B = brand || '[브랜드명]';
  const faq = [[`${T}가 뭔가요?`, `${T}는 ${keyword} 문제를 해결하기 위해 쓰는 기술/서비스로, 도입 목적과 환경에 따라 선택 기준이 달라집니다.`], [`${keyword}, 어떤 기준으로 고르나요?`, '① 탐지·대응 범위 ② 운영 인력 부담 ③ 기존 시스템 연동 ④ 비용 ⑤ 국내 기술지원 여부를 비교하세요.'], [`${B}는 어떤 점이 다른가요?`, `${B}의 차별점을 사실 그대로 적어 주세요. [차별점 1], [차별점 2]`]];
  return `# ${topic}\n\n> **한 줄 요약**: ${keyword}를 고민한다면 ${T}의 핵심 기능, 선택 기준, 도입 순서를 먼저 확인하세요. (${tone} 톤)\n\n## 목차\n1. ${keyword}가 필요한 이유\n2. ${T} 핵심 개념\n3. 선택 기준 5가지\n4. 도입 절차와 비용\n5. 자주 묻는 질문\n\n## 1. ${keyword}가 필요한 이유\n- [근거 통계/출처를 추가하세요]\n\n## 2. ${T} 핵심 개념\n${T}는 [정의 한 문장]입니다.\n\n| 구분 | 기존 방식 | ${T} |\n|---|---|---|\n| 탐지 | [내용] | [내용] |\n| 대응 | [내용] | [내용] |\n\n## 3. 선택 기준 5가지\n1. 탐지 범위\n2. 운영 편의성\n3. 연동성\n4. 비용(TCO)\n5. 기술지원\n\n## 4. 도입 절차와 비용\n진단 → PoC → 단계적 확산. 비용은 [범위]에 따라 달라집니다.\n\n## 5. 자주 묻는 질문\n${faq.map(f => `**Q. ${f[0]}**\nA. ${f[1]}\n`).join('\n')}\n## 마무리\n${B}에서 ${keyword} 상담을 받아보세요. [문의 링크]\n\n---\n<!-- FAQ 스키마(JSON-LD): AI 검색 인용에 도움 -->\n<script type="application/ld+json">\n${JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(f => ({ '@type': 'Question', name: f[0], acceptedAnswer: { '@type': 'Answer', text: f[1] } })) }, null, 2)}\n</script>`;
}
async function generateBlog(o) {
  const base = templateBlog(o);
  if (!ai.available()) return { engine: 'template', markdown: base };
  try {
    const md = await ai.complete('당신은 한국어 SEO/GEO 콘텐츠 작가입니다. AI 검색(ChatGPT·Perplexity·네이버 AI 브리핑)이 인용하기 좋은 구조로 씁니다. 반드시 지킬 것: 근거 없는 통계·수치·고객사·수상 이력을 만들지 않는다(필요하면 [근거 입력] 자리표시자로 남긴다). 브랜드의 실제 강점은 입력된 정보 범위에서만 쓴다.',
      `주제: ${o.topic}\n핵심 키워드: ${o.keyword}\n기술/서비스: ${o.tech || ''}\n브랜드: ${o.brand || ''}\n톤: ${o.tone}\n\n구성: 제목(H1) → 한 줄 요약(인용용) → 목차 → 질문형 소제목(H2) 본문 → 비교표 1개 → 선택 기준 → FAQ 3~5개 → 마무리 CTA → 마지막에 FAQPage JSON-LD(script 태그). 마크다운으로 출력.`,
      { maxTokens: 6000, effort: 'medium' });
    return { engine: 'claude', markdown: md };
  } catch (e) { return { engine: 'template', markdown: base, aiError: e.message }; }
}

module.exports = { TECH_NAMES, TECH_DEFS, promptsForTech, discoverCompetitors, mergeCompetitors, analyzeLandings, citationChannels, crossEngine, competitorKeywords, industryDemand, generateBlog, channelOf };
