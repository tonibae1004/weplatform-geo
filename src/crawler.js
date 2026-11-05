// 사이트 크롤러: robots.txt / sitemap.xml / llms.txt 확인 후 동일 도메인 페이지를 수집하고 구조를 파싱한다.
const cheerio = require('cheerio');
const { CRAWL_MAX_PAGES, CRAWL_TIMEOUT_MS, USER_AGENT } = require('./config');

const AI_BOTS = ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'anthropic-ai', 'Claude-Web', 'PerplexityBot', 'Google-Extended', 'CCBot', 'Bytespider', 'Applebot-Extended', 'Amazonbot', 'cohere-ai', 'Meta-ExternalAgent'];
const SEARCH_BOTS = ['Googlebot', 'Yeti', 'Bingbot', 'Daum'];

async function fetchText(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeout || CRAWL_TIMEOUT_MS);
  const started = Date.now();
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': USER_AGENT,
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

function parseRobots(txt) {
  const groups = []; let cur = null;
  const sitemaps = [];
  for (const raw of (txt || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase());
    } else if ((k === 'disallow' || k === 'allow') && cur) cur.rules.push({ type: k, path: v });
    else if (k === 'sitemap') sitemaps.push(v);
  }
  function statusFor(agent) {
    const a = agent.toLowerCase();
    const g = groups.find(x => x.agents.includes(a)) || groups.find(x => x.agents.includes('*'));
    if (!g) return 'allowed';
    const dis = g.rules.filter(r => r.type === 'disallow');
    if (dis.some(r => r.path === '/')) return 'blocked';
    if (dis.some(r => r.path)) return 'partial';
    return 'allowed';
  }
  return { groups, sitemaps, statusFor };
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
  const jsonld = extractJsonLd($);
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

async function crawlSite(startUrl, opts = {}) {
  const maxPages = Math.min(opts.maxPages || CRAWL_MAX_PAGES, 40);
  const root = normalizeUrl(startUrl);
  if (!root) throw new Error('올바른 URL이 아닙니다.');
  const origin = new URL(root).origin;
  const log = [];
  const started = Date.now();

  // 1) 사이트 레벨 파일
  const [robotsRes, llmsRes, sitemapRes, httpRes] = await Promise.all([
    fetchText(origin + '/robots.txt', { maxBytes: 200000 }),
    fetchText(origin + '/llms.txt', { maxBytes: 200000 }),
    fetchText(origin + '/sitemap.xml', { maxBytes: 500000 }),
    origin.startsWith('https://') ? fetchText(origin.replace('https://', 'http://'), { maxBytes: 2000, timeout: 6000 }) : Promise.resolve(null)
  ]);
  const robots = robotsRes.ok && !/<html/i.test(robotsRes.body) ? parseRobots(robotsRes.body) : null;
  const llmsOk = llmsRes.ok && !/<html/i.test(llmsRes.body.slice(0, 500)) && llmsRes.body.trim().length > 20;
  let sitemapUrls = [];
  let sitemapOk = sitemapRes.ok && /<(urlset|sitemapindex)/i.test(sitemapRes.body);
  if (sitemapOk) sitemapUrls = [...sitemapRes.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1]);
  if (!sitemapOk && robots && robots.sitemaps.length) {
    const alt = await fetchText(robots.sitemaps[0], { maxBytes: 500000 });
    if (alt.ok && /<(urlset|sitemapindex)/i.test(alt.body)) {
      sitemapOk = true;
      sitemapUrls = [...alt.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1]);
    }
  }
  log.push(`robots.txt: ${robots ? '있음' : '없음'} / sitemap.xml: ${sitemapOk ? sitemapUrls.length + '개 URL' : '없음'} / llms.txt: ${llmsOk ? '있음' : '없음'}`);

  // 2) 페이지 크롤링 (BFS, 동일 출처만)
  const queue = [root]; const seen = new Set([root]); const pages = []; const errors = [];
  const sameHost = (u) => { try { return new URL(u).origin === origin; } catch (e) { return false; } };
  const skip = (u) => /\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|mp4|mp3|css|js|ico|woff2?)(\?|$)/i.test(u) || /\/(wp-admin|cart|checkout|login|logout|account)\b/i.test(u);
  for (const s of sitemapUrls.filter(sameHost).slice(0, maxPages)) if (!seen.has(s) && !skip(s)) { seen.add(s); queue.push(s); }

  while (queue.length && pages.length < maxPages) {
    const batch = queue.splice(0, 4);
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
  const emptyBots = (list) => Object.fromEntries(list.map(b => [b, 'allowed']));
  return {
    root, origin, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started,
    https: origin.startsWith('https://'),
    httpRedirectsToHttps: httpRes ? String(httpRes.url || '').startsWith('https://') : null,
    robots: robots
      ? { exists: true, sitemaps: robots.sitemaps, aiBots: Object.fromEntries(AI_BOTS.map(b => [b, robots.statusFor(b)])), searchBots: Object.fromEntries(SEARCH_BOTS.map(b => [b, robots.statusFor(b)])), raw: robotsRes.body.slice(0, 4000) }
      : { exists: false, sitemaps: [], aiBots: emptyBots(AI_BOTS), searchBots: emptyBots(SEARCH_BOTS), raw: '' },
    llmsTxt: { exists: llmsOk, raw: llmsOk ? llmsRes.body.slice(0, 4000) : '' },
    sitemap: { exists: sitemapOk, count: sitemapUrls.length },
    pages, errors, log
  };
}

module.exports = { crawlSite, fetchText, parsePage, normalizeUrl, AI_BOTS, SEARCH_BOTS };
