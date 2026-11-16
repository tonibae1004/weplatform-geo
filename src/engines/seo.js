// SEO 진단 엔진: 기술적 SEO + 온페이지 SEO
const { check, score, pct } = require('./util');

function run(crawl) {
  const pages = crawl.pages;
  const home = pages[0];
  const n = pages.length;
  const C = [];

  // --- 기술 SEO ---
  C.push(check('https', 'HTTPS 사용', crawl.https ? 'pass' : 'fail', 3,
    crawl.https ? '사이트가 HTTPS로 제공됩니다.' : 'HTTP로 제공되고 있습니다.',
    'SSL 인증서를 적용하고 모든 HTTP 요청을 HTTPS로 301 리다이렉트하세요.'));
  if (crawl.httpRedirectsToHttps !== null) {
    C.push(check('http-redirect', 'HTTP→HTTPS 리다이렉트', crawl.httpRedirectsToHttps ? 'pass' : 'warn', 1,
      crawl.httpRedirectsToHttps ? 'HTTP 접속이 HTTPS로 전환됩니다.' : 'HTTP 접속이 HTTPS로 전환되지 않거나 확인할 수 없습니다.',
      '웹서버 설정에서 http:// 요청을 https://로 영구 리다이렉트하세요.'));
  }
  C.push(check('robots', 'robots.txt 존재', crawl.robots.exists ? 'pass' : 'warn', 2,
    crawl.robots.exists ? 'robots.txt가 있습니다.' : 'robots.txt가 없습니다.',
    '사이트 루트에 robots.txt를 만들고 Sitemap 경로를 선언하세요.'));
  const blockedSearch = Object.entries(crawl.robots.searchBots).filter(([, v]) => v === 'blocked').map(([k]) => k);
  const partialSearch = Object.entries(crawl.robots.searchBots).filter(([, v]) => v === 'partial').map(([k]) => k);
  const bd = crawl.robots.botDetail || {};
  C.push(check('search-bots', '검색엔진 봇 허용', blockedSearch.length ? 'fail' : partialSearch.length ? 'warn' : 'pass', 3,
    blockedSearch.length ? `홈 또는 수집한 모든 페이지가 차단된 봇: ${blockedSearch.join(', ')}`
      : partialSearch.length ? `수집한 페이지 일부가 차단된 봇: ${partialSearch.map(b => `${b}(${(bd[b] || {}).blockedCount || 0}/${(bd[b] || {}).tested || 0}개, 예: ${((bd[b] || {}).blockedPaths || []).slice(0, 2).join(', ')})`).join(' / ')}`
        : `Googlebot, Yeti(네이버), Bingbot, Daum 모두 수집한 ${crawl.robots.testedPaths || n}개 경로에 접근할 수 있습니다.${crawl.robots.exists ? '' : ' (robots.txt가 없어 전체 허용으로 간주)'}`,
    'robots.txt에서 해당 봇에 적용되는 Disallow 규칙이 콘텐츠 페이지를 막지 않도록 수정하세요.'));
  const sm = crawl.sitemap;
  C.push(check('sitemap', 'XML 사이트맵', sm.exists ? 'pass' : 'fail', 3,
    sm.exists ? (sm.type === 'index' ? `사이트맵 인덱스에 하위 사이트맵 ${sm.children}개가 있습니다 (그중 ${sm.childrenFetched}개를 열어 URL ${sm.count}개 확인).` : `사이트맵에 URL ${sm.count}개가 있습니다.`) + ` 위치: ${sm.url}` : '/sitemap.xml과 robots.txt의 Sitemap 선언 어디에서도 사이트맵을 찾지 못했습니다.',
    'sitemap.xml을 생성해 루트에 올리고 Google Search Console·네이버 서치어드바이저에 제출하세요.'));

  const slow = pages.filter(p => p.ms > 2500);
  C.push(check('ttfb', '서버 응답 시간 (크롤러 측정)', slow.length === 0 ? 'pass' : slow.length < n / 2 ? 'warn' : 'fail', 2,
    `진단 서버에서 HTML을 받기까지 평균 ${Math.round(pages.reduce((a, p) => a + p.ms, 0) / n)}ms, 2.5초 초과 페이지 ${slow.length}개. 실제 사용자 체감 속도(Core Web Vitals)와는 다른 값입니다.`,
    '서버 캐싱, CDN으로 HTML 응답 시간을 줄이세요. 사용자 체감 속도는 PageSpeed Insights로 별도 확인하세요.'));
  const heavy = pages.filter(p => p.html.bytes > 1500000);
  C.push(check('html-size', 'HTML 크기', heavy.length ? 'warn' : 'pass', 1,
    heavy.length ? `1.5MB 초과 HTML ${heavy.length}개` : 'HTML 문서 크기가 적정합니다.',
    '인라인 스크립트/스타일을 분리하고 불필요한 마크업을 제거하세요.'));
  const noViewport = pages.filter(p => !p.viewport);
  const mob = crawl.mobile || {};
  const separateMobile = mob.checked && mob.hasViewport && (mob.separateHost || pages.some(p => p.mobileAlternate));
  C.push(check('viewport', '모바일 대응', noViewport.length === 0 || separateMobile ? 'pass' : noViewport.length < n ? 'warn' : 'fail', 2,
    noViewport.length === 0 ? '수집한 모든 페이지에 viewport 메타가 있습니다.'
      : separateMobile ? `데스크톱 HTML에는 viewport가 없지만(${noViewport.length}/${n}), 모바일 기기로 요청하면 별도 모바일 페이지(${mob.finalUrl})가 제공됩니다.`
        : `viewport 메타 누락 ${noViewport.length}/${n}, 모바일 기기로 요청해도 모바일용 페이지가 확인되지 않았습니다.`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">를 추가하거나 반응형 레이아웃을 적용하세요.'));
  const noLang = pages.filter(p => !p.lang);
  C.push(check('lang', 'html lang 속성', noLang.length === 0 ? 'pass' : 'warn', 1,
    noLang.length ? `lang 속성 누락 ${noLang.length}/${n}` : 'lang 속성이 설정되어 있습니다.',
    '<html lang="ko">처럼 콘텐츠 언어를 선언하세요.'));
  const noCanon = pages.filter(p => !p.canonical);
  C.push(check('canonical', 'canonical 태그', noCanon.length === 0 ? 'pass' : noCanon.length < n ? 'warn' : 'fail', 2,
    noCanon.length ? `canonical 누락 ${noCanon.length}/${n}` : '모든 페이지에 canonical이 있습니다.',
    '각 페이지에 <link rel="canonical" href="대표 URL">을 추가해 중복 콘텐츠를 방지하세요.'));
  const noindex = pages.filter(p => /noindex/i.test(p.robotsMeta) || /noindex/i.test((p.headers || {}).xRobotsTag || ''));
  C.push(check('noindex', 'noindex 오설정', noindex.length ? 'fail' : 'pass', 3,
    noindex.length ? `noindex 설정 페이지 ${noindex.length}개: ${noindex.slice(0, 3).map(p => p.url).join(', ')}` : 'noindex로 색인이 차단된 페이지가 없습니다.',
    '색인이 필요한 페이지에서 noindex 메타/헤더를 제거하세요.'));
  C.push(check('favicon', '파비콘', home.favicon ? 'pass' : 'warn', 1, home.favicon ? '파비콘이 설정되어 있습니다.' : '파비콘이 없습니다.', '<link rel="icon">으로 파비콘을 추가하세요.'));

  // --- 온페이지 SEO ---
  const titleIssue = pages.filter(p => !p.title || p.title.length < 10 || p.title.length > 60);
  C.push(check('title', '타이틀 태그 (10~60자)', titleIssue.length === 0 ? 'pass' : titleIssue.length < n / 2 ? 'warn' : 'fail', 3,
    titleIssue.length ? `문제 있는 타이틀 ${titleIssue.length}/${n}` : '모든 타이틀이 적정 길이입니다.',
    '페이지마다 핵심 키워드를 포함한 10~60자의 고유한 타이틀을 작성하세요.', { pages: titleIssue.slice(0, 5).map(p => ({ url: p.url, value: p.title })) }));
  const dupTitles = Object.values(pages.reduce((m, p) => { (m[p.title] = m[p.title] || []).push(p.url); return m; }, {})).filter(a => a.length > 1);
  C.push(check('dup-title', '중복 타이틀', dupTitles.length ? 'warn' : 'pass', 2,
    dupTitles.length ? `${dupTitles.length}개 타이틀이 여러 페이지에서 중복` : '타이틀 중복이 없습니다.', '페이지별로 고유한 타이틀을 설정하세요.'));
  const descIssue = pages.filter(p => !p.description || p.description.length < 50 || p.description.length > 160);
  C.push(check('description', '메타 설명 (50~160자)', descIssue.length === 0 ? 'pass' : descIssue.length < n / 2 ? 'warn' : 'fail', 3,
    descIssue.length ? `누락/부적정 메타 설명 ${descIssue.length}/${n}` : '모든 페이지에 적정 메타 설명이 있습니다.',
    '각 페이지에 핵심 가치와 키워드를 담은 50~160자 메타 설명을 작성하세요.', { pages: descIssue.slice(0, 5).map(p => ({ url: p.url, value: p.description })) }));
  const h1Issue = pages.filter(p => p.h1Count !== 1);
  C.push(check('h1', 'H1 태그 (페이지당 1개)', h1Issue.length === 0 ? 'pass' : h1Issue.length < n / 2 ? 'warn' : 'fail', 2,
    h1Issue.length ? `H1 누락/중복 ${h1Issue.length}/${n}` : '모든 페이지에 H1이 1개씩 있습니다.',
    '페이지 주제를 담은 H1을 하나만 두고 H2/H3로 계층을 구성하세요.', { pages: h1Issue.slice(0, 5).map(p => ({ url: p.url, value: `H1 ${p.h1Count}개` })) }));
  const noH2 = pages.filter(p => p.headings.h2.length === 0 && p.text.words > 200);
  C.push(check('heading-structure', '제목 계층 구조', noH2.length ? 'warn' : 'pass', 1,
    noH2.length ? `H2 없이 긴 본문을 가진 페이지 ${noH2.length}개` : '제목 계층이 구성되어 있습니다.', '본문을 H2/H3 소제목으로 나누세요.'));
  const imgTotal = pages.reduce((a, p) => a + p.images.total, 0);
  const imgMissing = pages.reduce((a, p) => a + p.images.missingAlt, 0);
  C.push(check('img-alt', '이미지 alt 텍스트', imgTotal === 0 ? 'pass' : pct(imgMissing, imgTotal) < 10 ? 'pass' : pct(imgMissing, imgTotal) < 40 ? 'warn' : 'fail', 2,
    imgTotal ? `alt 누락 ${imgMissing}/${imgTotal} (${pct(imgMissing, imgTotal)}%)` : '이미지가 없습니다.',
    '모든 의미 있는 이미지에 내용을 설명하는 alt 텍스트를 넣으세요.'));
  const thin = pages.filter(p => p.text.words < 150);
  C.push(check('thin-content', '빈약한 콘텐츠 (150단어 미만)', thin.length === 0 ? 'pass' : thin.length < n / 2 ? 'warn' : 'fail', 2,
    thin.length ? `본문이 짧은 페이지 ${thin.length}/${n}` : '모든 페이지에 충분한 본문이 있습니다.',
    '핵심 페이지에 300단어 이상의 고유하고 유용한 텍스트를 추가하세요.', { pages: thin.slice(0, 5).map(p => ({ url: p.url, value: `${p.text.words}단어` })) }));
  const og = pages.filter(p => !p.og.title || !p.og.description || !p.og.image);
  C.push(check('og', 'Open Graph 태그', og.length === 0 ? 'pass' : og.length < n ? 'warn' : 'fail', 2,
    og.length ? `OG 태그 불완전 ${og.length}/${n}` : 'OG 태그가 완비되어 있습니다.',
    'og:title, og:description, og:image, og:url을 모든 페이지에 추가하세요.'));
  const lowLinks = pages.filter(p => p.links.internal < 3);
  C.push(check('internal-links', '내부 링크', lowLinks.length === 0 ? 'pass' : 'warn', 1,
    lowLinks.length ? `내부 링크가 3개 미만인 페이지 ${lowLinks.length}개` : '내부 링크가 충분합니다.', '관련 페이지 간 내부 링크를 추가하세요.'));
  const sd = pages.filter(p => p.jsonldTypes.length > 0 && !p.jsonldTypes.includes('__invalid__'));
  C.push(check('schema', '구조화 데이터(JSON-LD)', sd.length === n ? 'pass' : sd.length > 0 ? 'warn' : 'fail', 3,
    sd.length ? `JSON-LD 적용 ${sd.length}/${n} (${[...new Set(pages.flatMap(p => p.jsonldTypes))].slice(0, 6).join(', ')})` : '구조화 데이터가 없습니다.',
    'Organization, WebSite, Product/Article, BreadcrumbList 등 schema.org JSON-LD를 추가하세요.'));
  const broken = crawl.errors.filter(e => e.status >= 400);
  C.push(check('broken', '깨진 내부 링크', broken.length === 0 ? 'pass' : broken.length < 3 ? 'warn' : 'fail', 2,
    broken.length ? `오류 응답 ${broken.length}개: ${broken.slice(0, 3).map(e => e.url + ' (' + e.status + ')').join(', ')}` : '깨진 링크가 없습니다.', '오류 URL을 수정하거나 리다이렉트하세요.'));

  return { name: 'SEO', score: score(C), checks: C };
}

module.exports = { run };
