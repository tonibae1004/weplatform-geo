// 채널·유입 경로 분석: 등록한 SNS 채널의 공개 데이터를 수집하고, 사이트와 채널이 서로 연결되어 있는지 점검한다.
// 원칙: 로그인 없이 공개된 데이터만 쓴다. 수집할 수 없는 값은 비워 두고 "수집 불가"로 표시하며 추정치로 채우지 않는다.
// 실제 유입량(세션 수)은 이 모듈이 아니라 GA4 연동(src/ga4.js)에서만 나온다.
const { fetchText } = require('../crawler');
const { PLATFORMS } = require('../platforms');

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const BASIS_LABEL = { official: '공식 가이드', practice: '업계 관행', heuristic: '자체 기준' };

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } }
function decodeEntities(s) { return String(s || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'); }
const cdata = (s) => String(s || '').replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '').trim();
const daysAgo = (d) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
const median = (arr) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

// "3.8만", "4670만", "1.2천", "1,234", "1.2K", "3.4M" → 숫자 (표시값이 반올림돼 있으므로 근사치)
function parseCount(text) {
  const t = String(text || '').replace(/[\s,‎‏⁦-⁩]/g, '');
  const m = t.match(/^([\d.]+)(천|만|억|K|M|B)?$/i);
  if (!m) return null;
  const mult = { '천': 1e3, '만': 1e4, '억': 1e8, k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1;
  return Math.round(parseFloat(m[1]) * mult);
}

// ---------- YouTube ----------
async function collectYoutube(ch, siteHost) {
  const r = await fetchText(ch.url, { maxBytes: 3500000, userAgent: BROWSER_UA });
  if (/consent\.(youtube|google)\.com/.test(r.url || '')) return { status: 'unavailable', statusNote: '쿠키 동의 화면으로 이동되어 채널 페이지를 읽지 못했습니다.' };
  if (!r.ok) return { status: 'error', statusNote: r.status === 404 ? '채널을 찾을 수 없습니다 (404). URL을 확인하세요.' : `채널 페이지 응답 오류 (${r.status || r.error})` };
  const body = r.body.replace(/[‎‏⁦-⁩]/g, '');
  const channelId = (body.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) || body.match(/"externalId":"(UC[\w-]{22})"/) || body.match(/"channelId":"(UC[\w-]{22})"/) || [])[1] || '';
  const vanity = (body.match(/"canonicalBaseUrl":"\/(@[^"]+)"/) || body.match(/"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"]+)"/) || [])[1] || '';
  const name = decodeEntities((body.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || '');
  const description = decodeEntities((body.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '');
  const subText = (body.match(/구독자\s*([\d.,]+\s*[천만억]?)\s*명/) || body.match(/([\d.,]+\s*[KMB]?)\s*subscribers/i) || [])[1] || '';
  const out = {
    status: 'collected', statusNote: '', name, description: description.slice(0, 300),
    aliases: [channelId && 'youtube:' + channelId.toLowerCase(), vanity && 'youtube:' + decodeURIComponent(vanity).toLowerCase()].filter(Boolean),
    metrics: { followers: parseCount(subText), followersText: subText ? `구독자 ${subText.trim()}명` : '', followersNote: subText ? '채널 페이지 표시값(반올림)' : '채널 페이지에서 구독자 수를 찾지 못함' },
    linksToSite: siteHost ? body.toLowerCase().includes(siteHost) : null,
    linksToSiteNote: '채널 페이지 HTML(프로필 링크·설명·영상 설명 일부)에 사이트 도메인이 있는지 확인',
    recent: []
  };
  if (!channelId) { out.status = 'partial'; out.statusNote = '채널 ID를 찾지 못해 최근 영상 목록은 수집하지 못했습니다.'; return out; }
  const f = await fetchText('https://www.youtube.com/feeds/videos.xml?channel_id=' + channelId, { maxBytes: 900000 });
  if (!f.ok) { out.status = 'partial'; out.statusNote = `영상 피드 응답 오류 (${f.status || f.error})`; return out; }
  const esc = siteHost.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const linkRe = siteHost ? new RegExp('https?://[^\\s<"]*' + esc + '[^\\s<"]*', 'gi') : null;
  for (const e of f.body.match(/<entry>[\s\S]*?<\/entry>/g) || []) {
    const desc = decodeEntities((e.match(/<media:description>([\s\S]*?)<\/media:description>/) || [])[1] || '');
    const links = linkRe ? (desc.match(linkRe) || []) : [];
    const bare = siteHost ? desc.toLowerCase().includes(siteHost) : false;
    out.recent.push({
      title: decodeEntities((e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''),
      url: 'https://www.youtube.com/watch?v=' + ((e.match(/<yt:videoId>([^<]+)</) || [])[1] || ''),
      published: (e.match(/<published>([^<]+)</) || [])[1] || '',
      views: Number((e.match(/<media:statistics views="(\d+)"/) || [])[1] || 0),
      hasSiteLink: bare, hasUtm: links.some(l => /[?&]utm_(source|medium|campaign)=/i.test(l))
    });
  }
  const views = out.recent.map(v => v.views);
  Object.assign(out.metrics, {
    recentCount: out.recent.length, posts30d: out.recent.filter(v => daysAgo(v.published) <= 30).length,
    lastPublished: out.recent[0] ? out.recent[0].published : '', avgViews: views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : null, medianViews: median(views),
    siteLinkVideos: out.recent.filter(v => v.hasSiteLink).length, utmVideos: out.recent.filter(v => v.hasUtm).length
  });
  return out;
}

// ---------- 네이버 블로그 (RSS) ----------
async function collectNaverBlog(ch, siteHost) {
  const f = await fetchText(`https://rss.blog.naver.com/${encodeURIComponent(ch.handle)}.xml`, { maxBytes: 1200000 });
  if (!f.ok || !/<channel>/i.test(f.body)) return { status: 'error', statusNote: `블로그 RSS를 읽지 못했습니다 (${f.status || f.error}). 블로그 ID를 확인하세요.` };
  const items = (f.body.match(/<item>[\s\S]*?<\/item>/g) || []).map(it => ({
    title: decodeEntities(cdata((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1])),
    url: cdata((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1]).replace(/\?fromRss=true.*$/, ''),
    published: (() => { const d = new Date(cdata((it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1])); return isNaN(d) ? '' : d.toISOString(); })(),
    hasSiteLink: siteHost ? it.toLowerCase().includes(siteHost) : false
  })).filter(x => x.published);
  const head = f.body.split(/<item>/)[0];
  return {
    status: 'collected', statusNote: '', name: decodeEntities(cdata((head.match(/<title>([\s\S]*?)<\/title>/) || [])[1])), aliases: [],
    metrics: { followers: null, followersText: '', followersNote: '이웃 수·조회수는 공개되지 않음', recentCount: items.length, posts30d: items.filter(v => daysAgo(v.published) <= 30).length, lastPublished: items[0] ? items[0].published : '', avgViews: null, medianViews: null },
    linksToSite: null, linksToSiteNote: 'RSS에는 글 요약만 있어 본문 링크를 확인할 수 없음',
    recent: items.slice(0, 15)
  };
}

// ---------- 존재 확인만 가능한 플랫폼 ----------
async function collectTiktok(ch) {
  const r = await fetchText('https://www.tiktok.com/oembed?url=' + encodeURIComponent(ch.url), { maxBytes: 100000, userAgent: BROWSER_UA });
  let name = '';
  try { name = JSON.parse(r.body).author_name || ''; } catch (e) { /* ignore */ }
  if (!r.ok || !name) return { status: 'unavailable', statusNote: '계정 정보를 확인하지 못했습니다. TikTok이 자동 요청을 차단합니다.', aliases: [], metrics: {}, linksToSite: null, recent: [] };
  return { status: 'partial', statusNote: '계정 존재만 확인했습니다. 팔로워·조회수는 TikTok의 봇 차단으로 수집할 수 없습니다.', name, aliases: [], metrics: { followers: null, followersNote: '수집 불가' }, linksToSite: null, linksToSiteNote: '프로필 링크 확인 불가', recent: [] };
}
async function collectKakao(ch) {
  const r = await fetchText(ch.url, { maxBytes: 300000, userAgent: BROWSER_UA });
  const name = decodeEntities((r.body.match(/property="og:title" content="([^"]*)"/) || [])[1] || '');
  if (!r.ok || !name) return { status: 'unavailable', statusNote: '채널 페이지를 읽지 못했습니다.', aliases: [], metrics: {}, linksToSite: null, recent: [] };
  return { status: 'partial', statusNote: '채널명만 확인했습니다. 친구 수는 공개되지 않습니다.', name, aliases: [], metrics: { followers: null, followersNote: '비공개' }, linksToSite: null, linksToSiteNote: '확인 불가', recent: [] };
}

async function collect(ch, siteHost) {
  try {
    if (ch.platform === 'youtube') return await collectYoutube(ch, siteHost);
    if (ch.platform === 'naverblog') return await collectNaverBlog(ch, siteHost);
    if (ch.platform === 'tiktok') return await collectTiktok(ch);
    if (ch.platform === 'kakao') return await collectKakao(ch);
    return { status: 'unavailable', statusNote: (PLATFORMS[ch.platform] || {}).collects || '수집 불가', aliases: [], metrics: {}, linksToSite: null, linksToSiteNote: '확인 불가', recent: [] };
  } catch (e) {
    return { status: 'error', statusNote: '수집 중 오류: ' + e.message, aliases: [], metrics: {}, linksToSite: null, recent: [] };
  }
}

// ---------- 유입 경로 점검 ----------
function mk(id, label, status, weight, detail, fix, basis, ref, src, rule) {
  const factor = { pass: 1, warn: 0.5, fail: 0 }[status];
  return { id, label, status, weight, max: status === 'na' ? 0 : weight, earned: status === 'na' ? 0 : +(weight * factor).toFixed(1), detail, fix, basis, basisLabel: BASIS_LABEL[basis], ref, src, rule };
}
const ratio = (ok, total) => (total === 0 ? 'na' : ok === total ? 'pass' : ok > 0 ? 'warn' : 'fail');

function buildChecks(channels, siteSocial, siteHost) {
  const C = []; const n = channels.length;
  const names = (list) => list.map(c => c.label + (c.name ? `(${c.name})` : '')).join(', ');
  if (!siteSocial) {
    C.push(mk('site-to-channel', '사이트 → 채널 링크', 'na', 3, '사이트 진단 데이터가 없어 확인하지 못했습니다. 사이트 진단을 먼저 실행하세요.', '', 'practice', '', '', ''));
  } else {
    const linked = channels.filter(c => c.linkedFromSite);
    C.push(mk('site-to-channel', '사이트 → 채널 링크', ratio(linked.length, n), 3,
      `등록 채널 ${n}개 중 ${linked.length}개가 사이트의 수집 페이지 ${siteSocial.pagesChecked}개 안에서 링크되어 있습니다.${linked.length < n ? ' 링크 없음: ' + names(channels.filter(c => !c.linkedFromSite)) : ''}`,
      '사이트 하단(푸터)이나 헤더에 모든 공식 채널 링크를 넣으세요.', 'practice', '방문자가 채널로 이동하는 경로. 검색엔진이 채널과 사이트의 관계를 파악하는 단서',
      '수집한 페이지 HTML의 외부 링크', '전부 링크 양호, 일부 주의, 없음 개선'));
    const same = channels.filter(c => c.inSameAs);
    C.push(mk('same-as', '구조화 데이터 sameAs에 채널 명시', ratio(same.length, n), 2,
      `등록 채널 ${n}개 중 ${same.length}개가 JSON-LD sameAs에 있습니다. (사이트에서 발견된 sameAs ${siteSocial.sameAs.length}개)`,
      'Organization JSON-LD의 sameAs 배열에 공식 채널 URL을 모두 넣으세요.', 'official', 'Google 조직(Organization) 구조화 데이터 문서의 sameAs 권장. AI 인용에 미치는 효과는 공식 확인되지 않음',
      '수집한 페이지의 JSON-LD sameAs', '전부 포함 양호, 일부 주의, 없음 개선'));
  }
  const measurable = channels.filter(c => c.linksToSite !== null && c.linksToSite !== undefined);
  const back = measurable.filter(c => c.linksToSite);
  C.push(mk('channel-to-site', '채널 → 사이트 링크', measurable.length ? ratio(back.length, measurable.length) : 'na', 3,
    measurable.length ? `확인 가능한 채널 ${measurable.length}개 중 ${back.length}개의 채널 페이지에 사이트 도메인(${siteHost})이 있습니다.${n > measurable.length ? ` 나머지 ${n - measurable.length}개 채널은 프로필을 읽을 수 없어 제외했습니다.` : ''}` : '프로필을 읽을 수 있는 채널(YouTube)이 등록되지 않아 확인하지 못했습니다.',
    '각 채널의 프로필 링크·소개란에 사이트 URL을 넣으세요.', 'practice', '채널에서 사이트로 넘어오는 기본 유입 경로', '채널 페이지 HTML (현재 YouTube만 확인 가능)', '확인 가능한 채널 전부 양호, 일부 주의, 없음 개선. 확인 불가 채널은 제외'));
  const yts = channels.filter(c => c.platform === 'youtube' && c.recent && c.recent.length);
  if (yts.length) {
    const total = yts.reduce((a, c) => a + c.recent.length, 0); const withLink = yts.reduce((a, c) => a + c.metrics.siteLinkVideos, 0); const withUtm = yts.reduce((a, c) => a + c.metrics.utmVideos, 0);
    C.push(mk('video-links', 'YouTube 영상 설명의 사이트 링크', withLink / total >= 0.5 ? 'pass' : withLink > 0 ? 'warn' : 'fail', 2,
      `최근 영상 ${total}개 중 ${withLink}개의 설명란에 사이트 도메인이 있습니다. 단축 URL(bit.ly 등)이나 링크 모음 서비스를 쓴 경우는 인식하지 못합니다.`,
      '영상 설명란 첫 2줄 안에 관련 상품·콘텐츠 페이지 링크를 넣으세요.', 'heuristic', '50%는 자체 임계값', 'YouTube 공개 피드의 영상 설명 (최근 15개)', '절반 이상 양호, 1개 이상 주의, 없음 개선'));
    C.push(mk('utm', '유입 추적용 UTM 파라미터', withLink === 0 ? 'na' : withUtm / withLink >= 0.5 ? 'pass' : withUtm > 0 ? 'warn' : 'fail', 2,
      withLink === 0 ? '사이트 링크가 있는 영상이 없어 확인하지 못했습니다.' : `사이트 링크가 있는 영상 ${withLink}개 중 ${withUtm}개가 utm_source 등 UTM 파라미터를 사용합니다.`,
      '채널에서 거는 링크에 ?utm_source=youtube&utm_medium=social&utm_campaign=… 을 붙이면 GA4에서 채널별 유입을 정확히 구분할 수 있습니다.', 'official', 'Google 애널리틱스 캠페인 URL(UTM) 가이드', 'YouTube 공개 피드의 영상 설명 속 사이트 URL', '링크 있는 영상의 절반 이상 양호, 1개 이상 주의, 없음 개선. 링크가 없으면 제외'));
  }
  const active = channels.filter(c => c.metrics && c.metrics.lastPublished);
  if (active.length) {
    const fresh = active.filter(c => daysAgo(c.metrics.lastPublished) <= 30); const stale = active.filter(c => daysAgo(c.metrics.lastPublished) > 90);
    C.push(mk('activity', '채널 활동성 (최근 게시)', fresh.length === active.length ? 'pass' : stale.length === active.length ? 'fail' : 'warn', 2,
      active.map(c => `${c.label}: 마지막 게시 ${daysAgo(c.metrics.lastPublished)}일 전, 최근 30일 ${c.metrics.posts30d}건`).join(' / '),
      '게시가 멈춘 채널은 주기를 정해 재개하거나 프로필에서 운영 중인 채널로 안내하세요.', 'heuristic', '30일·90일은 자체 임계값', 'YouTube 공개 피드, 네이버 블로그 RSS의 게시일', '모든 채널이 30일 이내 게시 양호, 모두 90일 초과 개선, 그 외 주의'));
  }
  return C;
}

async function analyzeChannels(site, siteSocial) {
  const siteHost = hostOf(site.url);
  const registered = site.channels || [];
  const collected = await Promise.all(registered.map(ch => collect(ch, siteHost)));
  const siteKeys = new Map((siteSocial ? siteSocial.links : []).map(l => [l.key, l]));
  const sameKeys = new Set((siteSocial ? siteSocial.sameAsChannels : []).map(l => l.key));
  const matched = new Set();
  const channels = registered.map((ch, i) => {
    const d = collected[i];
    const keys = [ch.key, ...(d.aliases || [])];
    const hit = keys.map(k => siteKeys.get(k)).find(Boolean);
    keys.forEach(k => matched.add(k));
    return {
      platform: ch.platform, label: ch.label, url: ch.url, handle: ch.handle, capability: (PLATFORMS[ch.platform] || {}).capability || 'none',
      status: d.status, statusNote: d.statusNote || '', name: d.name || '', description: d.description || '', metrics: d.metrics || {},
      linksToSite: d.linksToSite === undefined ? null : d.linksToSite, linksToSiteNote: d.linksToSiteNote || '',
      linkedFromSite: siteSocial ? !!hit : null, linkedPages: hit ? hit.pages : 0, inSameAs: siteSocial ? keys.some(k => sameKeys.has(k)) : null,
      recent: d.recent || []
    };
  });
  const discovered = (siteSocial ? siteSocial.links : []).filter(l => !matched.has(l.key)).map(l => ({ platform: l.platform, label: l.label, url: l.url, handle: l.handle, pages: l.pages }));
  const checks = registered.length ? buildChecks(channels, siteSocial, siteHost) : [];
  const max = checks.reduce((a, c) => a + c.max, 0); const earned = checks.reduce((a, c) => a + c.earned, 0);
  return {
    collectedAt: new Date().toISOString(), siteHost, registered: registered.length,
    counts: { collected: channels.filter(c => c.status === 'collected').length, partial: channels.filter(c => c.status === 'partial').length, unavailable: channels.filter(c => c.status === 'unavailable' || c.status === 'error').length },
    channels, discovered, checks,
    score: max ? Math.round((earned / max) * 100) : null, earned: +earned.toFixed(1), max,
    hasSiteData: !!siteSocial,
    method: {
      note: '각 플랫폼이 로그인 없이 공개하는 데이터만 수집합니다. 수집할 수 없는 값은 비워 두며 추정하지 않습니다. 이 점검은 "유입 경로가 연결되어 있는지"를 보는 것이고, 채널에서 실제로 몇 명이 유입됐는지는 GA4 연동 데이터로만 확인할 수 있습니다.',
      scoreNote: '채널 연결 점수는 확인 가능한 항목만으로 계산하며(확인 불가 항목 제외) 종합 진단 점수에는 포함하지 않습니다. 배점과 임계값은 자체 기준입니다.',
      sources: Object.entries(PLATFORMS).map(([k, v]) => ({ platform: k, label: v.label, capability: v.capability, collects: v.collects })),
      limits: [
        'Instagram·Facebook·X·TikTok은 플랫폼 정책상 팔로워·게시물 데이터를 자동 수집할 수 없습니다. 해당 수치는 각 플랫폼의 인사이트 화면에서 직접 확인해야 합니다.',
        'YouTube 구독자 수는 채널 페이지에 표시된 반올림 값입니다. 영상은 공개 피드가 제공하는 최근 15개만 봅니다.',
        '영상 설명의 사이트 링크는 도메인 문자열로 찾습니다. 단축 URL이나 링크 모음 서비스를 거친 링크는 인식하지 못합니다.',
        '사이트 → 채널 링크는 진단 때 수집한 페이지 표본 안에서만 확인합니다.'
      ]
    }
  };
}

module.exports = { analyzeChannels, parseCount };
