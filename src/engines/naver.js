// 네이버 검색 최적화 진단 엔진 (서치어드바이저 가이드 기반)
const { check, score } = require('./util');

function run(crawl) {
  const pages = crawl.pages; const n = pages.length; const home = pages[0];
  const C = [];

  C.push(check('naver-verify', '네이버 사이트 소유확인 메타', home.naverVerification ? 'pass' : 'fail', 3,
    home.naverVerification ? 'naver-site-verification 메타가 있습니다.' : '네이버 서치어드바이저 소유확인 메타가 없습니다.',
    '네이버 서치어드바이저(searchadvisor.naver.com)에 사이트를 등록하고 소유확인 메타태그를 <head>에 추가하세요.'));
  C.push(check('yeti', 'Yeti(네이버 봇) 허용', crawl.robots.searchBots.Yeti === 'blocked' ? 'fail' : crawl.robots.searchBots.Yeti === 'partial' ? 'warn' : 'pass', 3,
    `robots.txt 상태: ${crawl.robots.searchBots.Yeti}`, 'robots.txt에 "User-agent: Yeti / Allow: /"를 명시하세요.'));
  C.push(check('naver-sitemap', '사이트맵 제출 준비', crawl.sitemap.exists ? 'pass' : 'fail', 2,
    crawl.sitemap.exists ? 'sitemap.xml이 있어 서치어드바이저에 제출할 수 있습니다.' : 'sitemap.xml이 없습니다.', '사이트맵을 생성하고 서치어드바이저 > 요청 > 사이트맵 제출에서 등록하세요.'));
  C.push(check('rss', 'RSS 피드', home.rss ? 'pass' : 'warn', 2,
    home.rss ? `RSS: ${home.rss}` : 'RSS 피드가 없습니다.', '블로그/뉴스 섹션이 있다면 RSS를 제공하고 서치어드바이저에 제출하면 수집이 빨라집니다.'));
  const noOg = pages.filter(p => !p.og.title || !p.og.image || !p.og.description);
  C.push(check('naver-og', 'OG 태그 (네이버 검색 미리보기)', noOg.length === 0 ? 'pass' : noOg.length < n ? 'warn' : 'fail', 2,
    noOg.length ? `OG 불완전 ${noOg.length}/${n}` : 'OG 태그가 완비되어 네이버 검색 결과 미리보기가 정상 표시됩니다.', 'og:title, og:description, og:image를 모든 페이지에 넣으세요.'));
  const koLang = pages.filter(p => /^ko/i.test(p.lang));
  C.push(check('ko-lang', '한국어 lang 선언', koLang.length === n ? 'pass' : koLang.length ? 'warn' : 'fail', 1,
    `lang="ko" 페이지 ${koLang.length}/${n}`, '<html lang="ko">를 선언하세요.'));
  const badCharset = pages.filter(p => p.charset && !/utf-?8/i.test(p.charset));
  C.push(check('charset', 'UTF-8 인코딩', badCharset.length ? 'fail' : 'pass', 1,
    badCharset.length ? `UTF-8이 아닌 페이지 ${badCharset.length}개` : 'UTF-8 인코딩입니다.', '<meta charset="UTF-8">로 통일하세요.'));
  const noViewport = pages.filter(p => !p.viewport);
  C.push(check('naver-mobile', '모바일 최적화', noViewport.length === 0 ? 'pass' : 'warn', 2,
    noViewport.length ? `viewport 누락 ${noViewport.length}/${n}` : '모바일 viewport가 설정되어 있습니다.', '네이버는 모바일 검색 비중이 높습니다. 반응형 레이아웃을 적용하세요.'));
  const titleKo = pages.filter(p => /[가-힣]/.test(p.title));
  C.push(check('ko-title', '한국어 타이틀', titleKo.length >= n * 0.5 ? 'pass' : 'warn', 1,
    `한글 타이틀 ${titleKo.length}/${n}`, '네이버 이용자의 검색어에 맞춰 한국어 키워드를 타이틀에 포함하세요.'));
  const descKo = pages.filter(p => p.description && /[가-힣]/.test(p.description));
  C.push(check('ko-desc', '한국어 메타 설명', descKo.length >= n * 0.5 ? 'pass' : 'warn', 1,
    `한글 메타 설명 ${descKo.length}/${n}`, '검색 결과 스니펫에 노출되는 한국어 메타 설명을 작성하세요.'));
  const iframes = pages.filter(p => p.iframes > 2);
  C.push(check('iframe', 'iframe 과다 사용', iframes.length ? 'warn' : 'pass', 1,
    iframes.length ? `iframe 3개 이상 페이지 ${iframes.length}개` : 'iframe 사용이 적습니다.', '네이버 봇은 iframe 내부 콘텐츠를 본문으로 보지 않습니다. 핵심 콘텐츠는 직접 마크업하세요.'));
  const thin = pages.filter(p => p.text.chars < 300);
  C.push(check('naver-content', '본문 텍스트 충분성', thin.length === 0 ? 'pass' : thin.length < n / 2 ? 'warn' : 'fail', 2,
    thin.length ? `본문 300자 미만 ${thin.length}/${n}` : '본문 텍스트가 충분합니다.', '네이버는 텍스트 본문 기준으로 품질을 판단합니다. 이미지 설명을 텍스트로 보완하세요.'));
  const hasSchema = pages.some(p => p.jsonldTypes.length);
  C.push(check('naver-schema', '구조화 데이터', hasSchema ? 'pass' : 'warn', 1,
    hasSchema ? 'JSON-LD가 있어 네이버 AI브리핑·통합검색에 유리합니다.' : '구조화 데이터가 없습니다.', 'Organization/Product/Article 스키마를 추가하세요.'));

  return { name: '네이버', score: score(C), checks: C };
}

module.exports = { run };
