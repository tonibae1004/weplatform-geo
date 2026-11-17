// 사이트 크롤러: robots.txt / sitemap.xml / llms.txt 확인 후 동일 도메인 페이지를 수집하고 구조를 파싱한다.
// 주의: JavaScript는 실행하지 않는다(서버가 내려준 HTML만 분석). 진단 목적상 robots.txt의 크롤링 제한은 따르지 않는다.
const cheerio = require('cheerio');
const { CRAWL_MAX_PAGES, CRAWL_TIMEOUT_MS, USER_AGENT } = require('./config');
const platforms = require('./platforms');

const AI_BOTS = ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'anthropic-ai', 'Claude-Web', 'PerplexityBot', 'Google-Extended', 'CCBot', 'Bytespider', 'Applebot-Extended', 'Amazonbot', 'cohere-ai', 'Meta-ExternalAgent'];
const SEARCH_BOTS = ['Googlebot', 'Yeti', 'Bingbot', 'Daum'];
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

async function fetchText(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeout || CRAWL_TIMEOUT_MS);
  const started = Date.now();
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': opts.userAgent || USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml,application/xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8'
      }
    });
    const ct = res.headers.get('content-type') || '';
    let body = '';
    if (opts.maxBytes) {
      const buf = Buffer.from(await res.arrayBuffer());
      body = buf.subarray(0, opts.maxBytes).toString('utf8');
    } else body = await res.text();
    return { ok: res.ok, status: res.status, url: res.url, contentType: ct, body, ms: Date.now() - started, headers: Object.fromEntries(res.headers.entries()) };
  } catch (e) {
    return { ok: false, status: 0, url, contentType: '', body: '', ms: Date.now() - started, error: e.name === 'AbortError' ? 'timeout' : (e.cause && e.cause.code) || e.message };
  } finally { clearTimeout(t); }
}

function normalizeUrl(u) {
  let s = String(u || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const x = new URL(s); x.hash = ''; return x.toString(); } catch (e) { return null; }
}

// robots.txt 해석 (RFC 9309 / Google 파서 방식)
// - user-agent 줄이 연속되면 한 그룹이고, 다른 지시어(crawl-delay, sitemap 포함)가 나오면 agent 목록이 닫힌다.
// - 봇 이름과 정확히 일치하는 그룹(여러 개면 병합)을 쓰고, 없으면 * 그룹을 쓴다.
// - 가장 긴 패턴이 이기고 길이가 같으면 allow가 이긴다. *와 $ 와일드카드를 지원한다. 빈 Disallow는 "제한 없음"이다.
function parseRobots(txt) {
  const groups = []; let cur = null; let agentRun = false;
  const sitemaps = [];
  for (const raw of (txt || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') {
      if (!cur || !agentRun) { cur = { agents: [], rules: [] }; groups.push(cur); agentRun = true; }
      cur.agents.push(v.toLowerCase());
    } else {
      agentRun = false;
      if ((k === 'disallow' || k === 'allow') && cur) cur.rules.push({ type: k, path: v });
      else if (k === 'sitemap') sitemaps.push(v);
    }
  }
  function rulesFor(agent) {
    const a = agent.toLowerCase();
    let gs = groups.filter(g => g.agents.includes(a));
    if (!gs.length) gs = groups.filter(g => g.agents.includes('*'));
    return gs.flatMap(g => g.rules);
  }
  function toRegex(pattern) {
    const anchored = pattern.endsWith('$');
    const body = (anchored ? pattern.slice(0, -1) : pattern).split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp('^' + body + (anchored ? '$' : ''));
  }
  function isAllowed(rules, path) {
    let best = null;
    for (const r of rules) {
      if (!r.path) continue;
      let ok = false; try { ok = toRegex(r.path).test(path); } catch (e) { ok = false; }
      if (!ok) continue;
      if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.type === 'allow')) best = r;
    }
    return !best || best.type === 'allow';
  }
  // paths(홈 + 실제 수집한 페이지 경로)에 대해 판정: 홈 차단 또는 전부 차단=blocked, 일부 차단=partial, 없음=allowed
  function evaluate(agent, paths) {
    const rules = rulesFor(agent);
    const blocked = paths.filter(p => !isAllowed(rules, p));
    const status = blocked.length === 0 ? 'allowed' : (blocked.length === paths.length || !isAllowed(rules, '/')) ? 'blocked' : 'partial';
    return { status, tested: paths.length, blockedPaths: blocked.slice(0, 5), blockedCount: blocked.length };
  }
  return { groups, sitemaps, evaluate };
}

function extractJsonLd($) {
  const out = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).contents().text());
      const items = Array.isArray(data) ? data : (data['@graph'] ? data['@graph'] : [data]);
      items.forEach(it => { if (it && typeof it === 'object') out.push(it); });
    } catch (e) { out.push({ '@type': '__invalid__' }); }
  });
  return out;
}

function parsePage(url, html, meta = {}) {
  const $ = cheerio.load(html);
  // JSON-LD는 script 제거 전에 먼저 읽는다.
  const jsonld = extractJsonLd($);
  $('script, style, noscript, svg').remove();
  const text = $('body').text().replace(/\s+/g, ' ').trim();
  const origin = new URL(url).origin;
  const links = new Set(); const internal = []; const external = [];
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href');
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript):/i.test(href)) return;
    try {
      const abs = new URL(href, url); abs.hash = '';
      const s = abs.toString();
      if (abs.origin === origin) { if (!links.has(s)) { links.add(s); internal.push(s); } }
      else external.push(s);
    } catch (e) { /* ignore */ }
  });
  const images = $('img').toArray().map(img => ({ src: $(img).attr('src') || $(img).attr('data-src') || '', alt: ($(img).attr('alt') || '').trim() }));
  const headings = {};
  ['h1', 'h2', 'h3', 'h4'].forEach(h => { headings[h] = $(h).toArray().map(e => $(e).text().replace(/\s+/g, ' ').trim()).filter(Boolean); });
  const metaTag = (sel) => ($(sel).attr('content') || '').trim();
  const words = text.split(/\s+/).filter(Boolean);
  const questionHeadings = [...headings.h2, ...headings.h3].filter(h => /\?|어떻게|무엇|왜|방법|언제|어디|누가|how|what|why|when|where|which/i.test(h));
  const lists = $('ul, ol').length; const tables = $('table').length;
  const paragraphs = $('p').toArray().map(p => $(p).text().replace(/\s+/g, ' ').trim()).filter(t => t.length > 20);
  const numbers = (text.match(/\d+(?:[.,]\d+)?\s*(%|원|달러|명|개|년|월|일|kg|g|ml|mm|cm|회|배|시간|분)/g) || []).length;
  return {
    url, finalUrl: meta.finalUrl || url, status: meta.status, ms: meta.ms,
    title: ($('title').first().text() || '').trim(),
    description: metaTag('meta[name="description"]'),
    keywordsMeta: metaTag('meta[name="keywords"]'),
    robotsMeta: metaTag('meta[name="robots"]'),
    canonical: ($('link[rel="canonical"]').attr('href') || '').trim(),
    lang: ($('html').attr('lang') || '').trim(),
    viewport: metaTag('meta[name="viewport"]'),
    mobileAlternate: ($('link[rel="alternate"][media]').attr('href') || '').trim(),
    charset: ($('meta[charset]').attr('charset') || '').trim(),
    og: { title: metaTag('meta[property="og:title"]'), description: metaTag('meta[property="og:description"]'), image: metaTag('meta[property="og:image"]'), type: metaTag('meta[property="og:type"]'), url: metaTag('meta[property="og:url"]') },
    twitter: { card: metaTag('meta[name="twitter:card"]'), title: metaTag('meta[name="twitter:title"]') },
    naverVerification: metaTag('meta[name="naver-site-verification"]'),
    googleVerification: metaTag('meta[name="google-site-verification"]'),
    hreflang: $('link[rel="alternate"][hreflang]').length,
    rss: ($('link[type="application/rss+xml"], link[type="application/atom+xml"]').attr('href') || '').trim(),
    favicon: !!$('link[rel~="icon"]').length,
    author: metaTag('meta[name="author"]') || (jsonld.find(j => j.author) ? 'jsonld' : ''),
    published: metaTag('meta[property="article:published_time"]') || (jsonld.find(j => j.datePublished) || {}).datePublished || '',
    headings,
    jsonld: jsonld.slice(0, 20),
    jsonldTypes: jsonld.map(j => j['@type']).flat().filter(Boolean),
    images: { total: images.length, missingAlt: images.filter(i => !i.alt).length, samples: images.filter(i => !i.alt).slice(0, 5).map(i => i.src) },
    links: { internal: internal.length, external: external.length, internalUrls: internal },
    // SNS·채널 프로필로 가는 링크와 JSON-LD sameAs (채널 연결 점검용)
    socialLinks: [...new Map(external.map(u => platforms.detect(u)).filter(Boolean).map(d => [d.key, d])).values()],
    sameAs: jsonld.flatMap(j => (j && j.sameAs ? (Array.isArray(j.sameAs) ? j.sameAs : [j.sameAs]) : [])).filter(x => typeof x === 'string'),
    text: { chars: text.length, words: words.length, sample: text.slice(0, 1500), full: text.slice(0, 20000) },
    html: { bytes: Buffer.byteLength(html), textRatio: html.length ? +(text.length / html.length).toFixed(3) : 0 },
    structure: {
      paragraphs: paragraphs.length,
      avgParagraphLen: paragraphs.length ? Math.round(paragraphs.reduce((a, b) => a + b.length, 0) / paragraphs.length) : 0,
      lists, tables, questionHeadings,
      faqSections: $('[class*="faq" i], [id*="faq" i]').length,
      numericFacts: numbers
    },
    forms: $('form').length, iframes: $('iframe').length,
    hasH1: headings.h1.length > 0, h1Count: headings.h1.length
  };
}

const LOC_RE = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi;
const locs = (xml) => [...xml.matchAll(LOC_RE)].map(m => m[1].replace(/&amp;/g, '&'));

// 사이트맵: urlset이면 URL 수, sitemapindex면 하위 사이트맵 수와 (최대 3개 하위 파일의) URL 수를 구분해 기록한다.
async function readSitemap(candidates) {
  for (const url of candidates) {
    const r = await fetchText(url, { maxBytes: 800000 });
    if (!r.ok) continue;
    if (/<sitemapindex/i.test(r.body)) {
      const children = locs(r.body); const urls = []; let fetched = 0;
      for (const c of children.slice(0, 3)) {
        const cr = await fetchText(c, { maxBytes: 800000 });
        if (cr.ok && /<urlset/i.test(cr.body)) { fetched++; urls.push(...locs(cr.body)); }
      }
      return { exists: true, url, type: 'index', children: children.length, childrenFetched: fetched, count: urls.length, urls };
    }
    if (/<urlset/i.test(r.body)) { const urls = locs(r.body); return { exists: true, url, type: 'urlset', children: 0, childrenFetched: 0, count: urls.length, urls }; }
  }
  return { exists: false, url: '', type: '', children: 0, childrenFetched: 0, count: 0, urls: [] };
}

async function crawlSite(startUrl, opts = {}) {
  const maxPages = Math.min(opts.maxPages || CRAWL_MAX_PAGES, 40);
  const root = normalizeUrl(startUrl);
  if (!root) throw new Error('올바른 URL이 아닙니다.');
  const origin = new URL(root).origin;
  const log = [];
  const started = Date.now();

  // 1) 사이트 레벨 파일 + 모바일 UA 응답
  const [robotsRes, llmsRes, httpRes, mobileRes] = await Promise.all([
    fetchText(origin + '/robots.txt', { maxBytes: 200000 }),
    fetchText(origin + '/llms.txt', { maxBytes: 200000 }),
    origin.startsWith('https://') ? fetchText(origin.replace('https://', 'http://'), { maxBytes: 2000, timeout: 6000 }) : Promise.resolve(null),
    fetchText(root, { maxBytes: 300000, userAgent: MOBILE_UA })
  ]);
  const robots = robotsRes.ok && !/<html/i.test(robotsRes.body) ? parseRobots(robotsRes.body) : null;
  const llmsOk = llmsRes.ok && !/<html/i.test(llmsRes.body.slice(0, 500)) && llmsRes.body.trim().length > 20;
  const sitemapCandidates = [...(robots ? robots.sitemaps : []), origin + '/sitemap.xml'].filter((v, i, a) => a.indexOf(v) === i).slice(0, 3);
  const sitemap = await readSitemap(sitemapCandidates);
  const sitemapUrls = sitemap.urls; delete sitemap.urls;
  log.push(`robots.txt: ${robots ? '있음' : '없음'} / sitemap: ${sitemap.exists ? (sitemap.type === 'index' ? '인덱스(하위 ' + sitemap.children + '개)' : sitemap.count + '개 URL') : '없음'} / llms.txt: ${llmsOk ? '있음' : '없음'}`);
  let mobile = { checked: false };
  if (mobileRes.ok) {
    let mHost = ''; try { mHost = new URL(mobileRes.url).host; } catch (e) { /* ignore */ }
    mobile = { checked: true, finalUrl: mobileRes.url, separateHost: !!mHost && mHost !== new URL(root).host, hasViewport: /<meta[^>]+name=["']viewport["']/i.test(mobileRes.body) };
  }

  // 2) 페이지 크롤링 (BFS, 동일 출처만)
  const queue = [root]; const seen = new Set([root]); const pages = []; const errors = [];
  const sameHost = (u) => { try { return new URL(u).origin === origin; } catch (e) { return false; } };
  const skip = (u) => /\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|mp4|mp3|css|js|ico|woff2?|xml)(\?|$)/i.test(u) || /\/(wp-admin|cart|checkout|login|logout|account|basket|order|member|myshop)\b/i.test(u);
  for (const s of sitemapUrls.filter(sameHost).slice(0, maxPages)) if (!seen.has(s) && !skip(s)) { seen.add(s); queue.push(s); }

  while (queue.length && pages.length < maxPages) {
    const batch = queue.splice(0, Math.min(4, maxPages - pages.length));
    const results = await Promise.all(batch.map(async u => ({ u, r: await fetchText(u, { maxBytes: 1500000 }) })));
    for (const { u, r } of results) {
      if (!r.ok || !/html/i.test(r.contentType)) { errors.push({ url: u, status: r.status, error: r.error || r.contentType }); continue; }
      const page = parsePage(r.url || u, r.body, { finalUrl: r.url, status: r.status, ms: r.ms });
      page.headers = { server: r.headers.server || '', cacheControl: r.headers['cache-control'] || '', contentEncoding: r.headers['content-encoding'] || '', xRobotsTag: r.headers['x-robots-tag'] || '' };
      pages.push(page);
      for (const l of page.links.internalUrls) {
        if (pages.length + queue.length >= maxPages * 2) break;
        if (!seen.has(l) && !skip(l)) { seen.add(l); queue.push(l); }
      }
    }
  }
  if (!pages.length) {
    const first = errors[0] || {};
    throw new Error(`사이트에 접속할 수 없습니다 (${first.error || 'HTTP ' + first.status}).`);
  }
  pages.forEach(p => { delete p.links.internalUrls; });

  // 3) robots.txt 판정: 홈 + 실제 수집한 페이지 경로가 각 봇에게 허용되는지 평가
  const testPaths = [...new Set(['/', ...pages.map(p => { try { const u = new URL(p.url); return u.pathname + u.search; } catch (e) { return '/'; } })])];
  const evalBots = (list) => {
    const status = {}; const detail = {};
    for (const b of list) {
      const ev = robots ? robots.evaluate(b, testPaths) : { status: 'allowed', tested: testPaths.length, blockedPaths: [], blockedCount: 0 };
      status[b] = ev.status; detail[b] = ev;
    }
    return { status, detail };
  };
  const ai = evalBots(AI_BOTS); const sb = evalBots(SEARCH_BOTS);

  // 4) 사이트에 걸린 SNS·채널 링크 집계 (몇 개 페이지에서 발견됐는지 포함)
  const socialMap = new Map();
  for (const p of pages) for (const d of p.socialLinks || []) { const cur = socialMap.get(d.key) || { ...d, pages: 0 }; cur.pages++; socialMap.set(d.key, cur); }
  const sameAs = [...new Set(pages.flatMap(p => p.sameAs || []))];
  const social = { links: [...socialMap.values()].sort((x, y) => y.pages - x.pages), sameAs, sameAsChannels: [...new Map(sameAs.map(u => platforms.detect(u)).filter(Boolean).map(d => [d.key, d])).values()], pagesChecked: pages.length };
  return {
    social,
    root, origin, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started,
    crawler: { userAgent: USER_AGENT, maxPages, jsRendered: false, respectsRobots: false },
    https: origin.startsWith('https://'),
    httpRedirectsToHttps: httpRes ? String(httpRes.url || '').startsWith('https://') : null,
    mobile,
    robots: { exists: !!robots, sitemaps: robots ? robots.sitemaps : [], aiBots: ai.status, searchBots: sb.status, botDetail: { ...ai.detail, ...sb.detail }, testedPaths: testPaths.length, raw: robots ? robotsRes.body.slice(0, 6000) : '' },
    llmsTxt: { exists: llmsOk, raw: llmsOk ? llmsRes.body.slice(0, 4000) : '' },
    sitemap,
    pages, errors, log
  };
}

module.exports = { crawlSite, fetchText, parsePage, parseRobots, normalizeUrl, AI_BOTS, SEARCH_BOTS };
