// 분석 서비스: 브랜드 가시성(AI 답변 내 노출), off-site 언급, 개선 전략 보고서
const cheerio = require('cheerio');
const ai = require('../ai');
const { fetchText } = require('../crawler');

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }

// ---------- 브랜드 가시성 ----------
// 각 프롬프트에 대해 AI 검색 어시스턴트처럼 답변을 생성하고, 브랜드/경쟁사 언급 여부·순위·감성을 평가한다.
async function brandVisibility(site, prompts, opts = {}) {
  if (!ai.available()) return { available: false, reason: 'ANTHROPIC_API_KEY 미설정', results: [] };
  const brand = site.brand || hostOf(site.url);
  const competitors = site.competitors || [];
  const results = [];
  const list = prompts.slice(0, opts.max || 10);
  for (const p of list) {
    try {
      const answer = await ai.complete(
        '당신은 사용자의 질문에 답하는 AI 검색 어시스턴트입니다. 실제 서비스(ChatGPT, Perplexity, 네이버 AI브리핑)가 하듯 구체적인 브랜드·제품·서비스를 추천하거나 비교하며 한국어로 답하세요. 추천 항목은 번호 목록으로 제시하세요.',
        p.text, { maxTokens: 2000, effort: 'low' }
      );
      const evalJson = await ai.json(
        '당신은 AI 답변에서 브랜드 노출을 평가하는 분석가입니다.',
        `브랜드: ${brand}\n경쟁사: ${competitors.join(', ') || '(없음)'}\n사이트: ${site.url}\n\n질문: ${p.text}\n\nAI 답변:\n${answer}\n\n다음 JSON으로 평가하세요:\n{"mentioned": true/false, "position": 언급 순위(숫자, 없으면 0), "sentiment": "positive|neutral|negative|none", "cited": 사이트 URL/도메인 인용 여부, "competitorsMentioned": ["언급된 경쟁사"], "brandsMentioned": ["답변에 등장한 모든 브랜드"], "summary": "브랜드 관점 한 줄 평가"}`,
        { maxTokens: 1000, effort: 'low' }
      );
      results.push({ promptId: p.id, prompt: p.text, category: p.category || '', answer, ...evalJson });
    } catch (e) {
      results.push({ promptId: p.id, prompt: p.text, category: p.category || '', error: e.message, mentioned: false, position: 0, sentiment: 'none', cited: false, competitorsMentioned: [], brandsMentioned: [] });
    }
  }
  const valid = results.filter(r => !r.error);
  const mentioned = valid.filter(r => r.mentioned).length;
  const cited = valid.filter(r => r.cited).length;
  const compCount = {};
  valid.forEach(r => (r.brandsMentioned || []).forEach(b => { if (b && b.toLowerCase() !== String(brand).toLowerCase()) compCount[b] = (compCount[b] || 0) + 1; }));
  const topCompetitors = Object.entries(compCount).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => ({ name, count }));
  return {
    available: true, brand, total: results.length,
    visibilityRate: valid.length ? Math.round((mentioned / valid.length) * 100) : 0,
    citationRate: valid.length ? Math.round((cited / valid.length) * 100) : 0,
    avgPosition: mentioned ? +(valid.filter(r => r.mentioned).reduce((a, r) => a + (r.position || 0), 0) / mentioned).toFixed(1) : null,
    sentiment: { positive: valid.filter(r => r.sentiment === 'positive').length, neutral: valid.filter(r => r.sentiment === 'neutral').length, negative: valid.filter(r => r.sentiment === 'negative').length },
    topCompetitors, results
  };
}

// ---------- off-site 분석 ----------
// 공개 검색(DuckDuckGo HTML)에서 브랜드/키워드 관련 외부 언급 페이지를 수집한다. 차단되면 빈 결과를 반환한다.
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
    if (/^https?:\/\//.test(href) && title) items.push({ url: href, title, snippet, host: hostOf(href) });
  });
  return { ok: true, items: items.slice(0, 15) };
}
async function searchNaver(query) {
  const r = await fetchText('https://search.naver.com/search.naver?query=' + encodeURIComponent(query), { maxBytes: 1500000, timeout: 12000 });
  if (!r.ok) return { ok: false, error: r.error || 'HTTP ' + r.status, items: [] };
  const $ = cheerio.load(r.body); const items = []; const seen = new Set();
  $('a[href^="http"]').each((_, el) => {
    const href = $(el).attr('href'); const title = $(el).text().replace(/\s+/g, ' ').trim(); const host = hostOf(href);
    if (!host || /^(search|m|www)?\.?naver\.com$|^naver\.com$|help\.naver|nid\.naver|ad\.naver|searchad|keep\.naver|weather\.naver|dict\.naver|map\.naver/.test(host)) return;
    if (/\/(search|login|policy)\b/.test(href)) return;
    if (title.length < 8 || seen.has(href)) return;
    seen.add(href); items.push({ url: href, title: title.slice(0, 120), snippet: '', host });
  });
  return { ok: true, items: items.slice(0, 15) };
}
async function searchDdg(query) {
  const r = await fetchText('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query), { maxBytes: 600000, timeout: 12000 });
  if (!r.ok || r.status === 202) return { ok: false, error: r.error || 'HTTP ' + r.status, items: [] };
  const $ = cheerio.load(r.body); const items = [];
  $('.result').each((_, el) => {
    const a = $(el).find('a.result__a'); let href = a.attr('href') || '';
    const m = href.match(/uddg=([^&]+)/); if (m) href = decodeURIComponent(m[1]);
    const title = a.text().trim(); const snippet = $(el).find('.result__snippet').text().trim();
    if (href && title) items.push({ url: href, title, snippet, host: hostOf(href) });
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

const PLATFORM_LABELS = [
  [/naver\.com/, '네이버'], [/tistory\.com/, '티스토리'], [/youtube\.com|youtu\.be/, '유튜브'], [/instagram\.com/, '인스타그램'],
  [/facebook\.com/, '페이스북'], [/wikipedia\.org/, '위키백과'], [/namu\.wiki/, '나무위키'], [/coupang\.com/, '쿠팡'],
  [/smartstore/, '스마트스토어'], [/brunch\.co\.kr/, '브런치'], [/linkedin\.com/, '링크드인'], [/x\.com|twitter\.com/, 'X'],
  [/reddit\.com/, '레딧'], [/medium\.com/, '미디엄'], [/news|press|뉴스/, '언론']
];
function platformOf(host, url) { const s = host + url; for (const [re, label] of PLATFORM_LABELS) if (re.test(s)) return label; return '기타 웹'; }

async function offsite(site) {
  const brand = site.brand || hostOf(site.url);
  const ownHost = hostOf(site.url);
  const queries = [brand, `${brand} 후기`, `${brand} 리뷰`, ...(site.keywords || []).slice(0, 2).map(k => `${brand} ${k}`)];
  const seen = new Set(); const mentions = []; let blocked = false;
  for (const q of queries) {
    const r = await searchWeb(q);
    if (!r.ok) { blocked = true; continue; }
    for (const it of r.items) {
      if (!it.host || it.host.endsWith(ownHost) || seen.has(it.url)) continue;
      seen.add(it.url);
      mentions.push({ ...it, query: q, platform: platformOf(it.host, it.url), mentionsBrand: (it.title + it.snippet).toLowerCase().includes(String(brand).toLowerCase()) });
    }
  }
  const byPlatform = {};
  mentions.forEach(m => { byPlatform[m.platform] = (byPlatform[m.platform] || 0) + 1; });
  const present = Object.keys(byPlatform);
  const recommendedChannels = ['네이버', '유튜브', '위키백과', '나무위키', '언론', '인스타그램'].filter(c => !present.includes(c));
  return {
    brand, blocked, total: mentions.length, brandMentions: mentions.filter(m => m.mentionsBrand).length,
    byPlatform: Object.entries(byPlatform).map(([platform, count]) => ({ platform, count })).sort((a, b) => b.count - a.count),
    recommendedChannels, mentions: mentions.slice(0, 40),
    note: blocked ? '외부 검색 소스가 일부 응답하지 않아 결과가 제한적입니다.' : ''
  };
}

// ---------- 개선 전략 보고서 ----------
function fallbackStrategy(site, audit, visibility, off) {
  const s = audit.summary;
  const top = audit.priorities.slice(0, 10);
  const lines = [];
  lines.push(`# ${site.brand || site.url} AI 검색 최적화 개선 전략`);
  lines.push('');
  lines.push(`## 1. 진단 요약`);
  lines.push(`- 종합 점수 **${s.overall}점 (${s.grade})** — SEO ${s.scores.seo} / GEO ${s.scores.geo} / 네이버 ${s.scores.naver} / AEO ${s.scores.aeo}`);
  lines.push(`- 분석 페이지 ${s.pagesCrawled}개, llms.txt ${s.site.llmsTxt ? '있음' : '없음'}, 사이트맵 ${s.site.sitemap ? '있음' : '없음'}, robots.txt ${s.site.robots ? '있음' : '없음'}`);
  if (visibility && visibility.available) lines.push(`- AI 답변 내 브랜드 노출률 **${visibility.visibilityRate}%**, 인용률 ${visibility.citationRate}% (프롬프트 ${visibility.total}개 기준)`);
  if (off) lines.push(`- 외부 언급 ${off.total}건 (${off.byPlatform.map(p => `${p.platform} ${p.count}`).join(', ') || '없음'})`);
  lines.push('');
  lines.push('## 2. 우선 개선 과제 (영향도 순)');
  top.forEach((p, i) => { lines.push(`${i + 1}. **[${p.engine}] ${p.label}** — ${p.detail}`); lines.push(`   - 조치: ${p.fix}`); });
  lines.push('');
  lines.push('## 3. 콘텐츠 사각지대');
  const gaps = audit.gaps.keywords.filter(g => g.level !== 'covered');
  if (gaps.length) gaps.forEach(g => lines.push(`- "${g.keyword}" (${g.level === 'missing' ? '콘텐츠 없음' : g.level === 'weak' ? '전용 페이지 없음' : 'FAQ 부재'}): ${g.suggestion}`));
  else lines.push('- 등록된 키워드 모두 전용 콘텐츠가 있습니다.');
  audit.gaps.generic.forEach(g => lines.push(`- ${g.topic}: ${g.why}`));
  lines.push('');
  lines.push('## 4. 실행 로드맵');
  lines.push('- **1~2주 (기술 기반)**: robots.txt AI 봇 허용, llms.txt 작성, sitemap 제출(구글·네이버), canonical/OG/메타 정비');
  lines.push('- **3~6주 (구조화)**: Organization·Product·FAQPage JSON-LD 적용, 이미지 상품정보 → HTML 텍스트 변환("실행" 메뉴), 스펙표 추가');
  lines.push('- **7~12주 (콘텐츠·외부 신호)**: 키워드별 가이드/FAQ 페이지 제작, 네이버 블로그·유튜브·언론 노출 확보, 리뷰 수집 및 AggregateRating 적용');
  lines.push('');
  lines.push('## 5. 측정 지표');
  lines.push('- 매월 재진단 종합 점수, 프롬프트별 AI 노출률·인용률, 서치콘솔 노출/클릭, 성과추적 메뉴의 URL 인용 추적 결과');
  return lines.join('\n');
}

async function strategyReport(site, audit, visibility, off) {
  const base = fallbackStrategy(site, audit, visibility, off);
  if (!ai.available()) return { engine: 'rules', markdown: base };
  try {
    const md = await ai.complete(
      '당신은 한국 시장 SEO/GEO(생성형 엔진 최적화) 컨설턴트입니다. 광고주가 바로 실행할 수 있는 구체적이고 근거 있는 개선 전략 보고서를 한국어 마크다운으로 작성합니다. 과장하지 말고 진단 데이터에 근거하세요.',
      `아래는 자동 진단 데이터와 규칙 기반 초안입니다. 이를 바탕으로 광고주에게 보낼 최종 보고서를 작성하세요. 구성: 1) 핵심 요약(3줄) 2) 현재 상태 진단 3) 우선순위 개선 과제(영향도·난이도·예상 효과 포함, 표 형식) 4) 콘텐츠 사각지대와 제작할 콘텐츠 제목 10개 5) 네이버·구글·AI 검색 채널별 전략 6) 12주 실행 로드맵 7) 측정 지표.\n\n사이트: ${site.url}\n브랜드: ${site.brand || ''}\n키워드: ${(site.keywords || []).join(', ')}\n경쟁사: ${(site.competitors || []).join(', ')}\n\n진단 요약 JSON:\n${JSON.stringify({ summary: audit.summary, priorities: audit.priorities.slice(0, 15), gaps: audit.gaps, pages: audit.pages.slice(0, 10).map(p => ({ url: p.url, title: p.title, score: p.score, issues: p.issues })) })}\n\n브랜드 가시성: ${visibility && visibility.available ? JSON.stringify({ visibilityRate: visibility.visibilityRate, citationRate: visibility.citationRate, topCompetitors: visibility.topCompetitors, samples: visibility.results.slice(0, 5).map(r => ({ prompt: r.prompt, mentioned: r.mentioned, summary: r.summary })) }) : '미측정'}\n\n외부 언급: ${off ? JSON.stringify({ total: off.total, byPlatform: off.byPlatform, recommendedChannels: off.recommendedChannels }) : '미측정'}\n\n규칙 기반 초안:\n${base}`,
      { maxTokens: 12000, effort: 'high' }
    );
    return { engine: 'claude', markdown: md };
  } catch (e) {
    return { engine: 'rules', markdown: base, aiError: e.message };
  }
}

module.exports = { brandVisibility, offsite, strategyReport, searchWeb };
