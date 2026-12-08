// 진단 항목별 산정 근거: 근거 수준(basis), 참고 기준(ref), 사용 데이터(src), 판정 기준(rule)
// 근거 수준은 "이 항목이 실제 검색·AI 노출에 영향을 준다는 근거가 얼마나 확실한가"를 뜻한다.
const BASIS = {
  official: { label: '공식 가이드', desc: '검색엔진·AI 사업자의 공식 문서가 직접 권장하거나 요구하는 항목' },
  practice: { label: '업계 관행', desc: '널리 쓰이는 권장 사항이지만 공식 순위 요소로 확인되지는 않은 항목' },
  research: { label: '연구 근거', desc: '공개된 연구에서 효과가 보고된 항목 (조건에 따라 결과가 다를 수 있음)' },
  heuristic: { label: '자체 기준', desc: '본 플랫폼이 정한 경험칙. 임계값은 임의로 정한 값이며 외부 표준이 아님' },
  proposed: { label: '제안 표준', desc: '아직 주요 사업자의 채택이 공식 확인되지 않은 제안 단계 항목' }
};

const HOME = '홈 HTML';
const PAGES = '수집한 페이지 HTML';
const ROBOTS = 'robots.txt';

const META = {
  // ---------------- SEO ----------------
  'https': { basis: 'official', ref: 'Google 검색 센터: HTTPS는 순위 신호', src: '입력 URL의 프로토콜', rule: 'https면 양호, http면 개선' },
  'http-redirect': { basis: 'practice', ref: 'HTTPS 이전 권장 절차', src: 'http:// 주소로 요청한 뒤 최종 도착 URL', rule: '최종 URL이 https면 양호, 아니면 주의' },
  'robots': { basis: 'official', ref: 'Google·네이버 robots.txt 가이드', src: ROBOTS + ' 요청 결과', rule: '파일이 있으면 양호, 없으면 주의 (없어도 크롤링은 허용됨)' },
  'search-bots': { basis: 'official', ref: 'RFC 9309, Google robots.txt 해석 규칙', src: ROBOTS + ' 규칙을 홈과 수집한 페이지 경로에 적용', rule: 'Googlebot·Yeti·Bingbot·Daum 중 홈 또는 전체가 차단된 봇이 있으면 개선, 일부 페이지만 차단이면 주의, 없으면 양호' },
  'sitemap': { basis: 'official', ref: 'Google·네이버 사이트맵 가이드', src: 'robots.txt의 Sitemap 선언과 /sitemap.xml', rule: '사이트맵(또는 인덱스)을 찾으면 양호, 못 찾으면 개선' },
  'ttfb': { basis: 'heuristic', ref: '참고용 지표. Core Web Vitals가 아님', src: '진단 서버가 각 페이지 HTML을 받는 데 걸린 시간', rule: '2.5초 초과 페이지 0개 양호, 절반 미만 주의, 절반 이상 개선' },
  'html-size': { basis: 'heuristic', ref: '참고용 지표', src: PAGES + ' 용량', rule: '1.5MB 초과 페이지가 있으면 주의' },
  'viewport': { basis: 'official', ref: 'Google 모바일 우선 색인 가이드', src: PAGES + '의 viewport 메타, 모바일 기기 UA로 홈을 요청한 응답', rule: '전 페이지에 viewport가 있거나 모바일 요청 시 모바일 페이지가 제공되면 양호, 일부 누락 주의, 전부 누락 개선' },
  'lang': { basis: 'practice', ref: 'HTML 표준, 접근성 권장', src: PAGES + '의 html lang 속성', rule: '전 페이지에 있으면 양호, 누락이 있으면 주의' },
  'canonical': { basis: 'official', ref: 'Google 표준 URL(canonical) 가이드', src: PAGES + '의 link rel=canonical', rule: '전 페이지 양호, 일부 누락 주의, 전부 누락 개선' },
  'noindex': { basis: 'official', ref: 'Google robots 메타 태그 문서', src: PAGES + '의 robots 메타와 X-Robots-Tag 헤더', rule: 'noindex 페이지가 있으면 개선. 의도적으로 제외한 페이지라면 오탐일 수 있음' },
  'favicon': { basis: 'practice', ref: 'Google 검색결과 파비콘 가이드', src: HOME + '의 link rel=icon', rule: '있으면 양호, 없으면 주의' },
  'title': { basis: 'practice', ref: 'Google은 글자 수 제한을 공식화하지 않음. 60자는 검색결과 잘림을 피하는 통용 기준', src: PAGES + '의 title', rule: '10~60자를 벗어난 페이지 0개 양호, 절반 미만 주의, 절반 이상 개선' },
  'dup-title': { basis: 'official', ref: 'Google 제목 링크 가이드: 페이지별 고유 제목', src: PAGES + '의 title 비교', rule: '같은 제목이 2개 이상 페이지에서 쓰이면 주의' },
  'description': { basis: 'practice', ref: 'Google 스니펫 가이드. 메타 설명은 순위 요소가 아니며 길이 기준은 통용 값', src: PAGES + '의 meta description', rule: '없거나 50~160자를 벗어난 페이지 0개 양호, 절반 미만 주의, 절반 이상 개선' },
  'h1': { basis: 'practice', ref: 'Google은 H1 개수를 제한하지 않음. 1개 권장은 통용 관행', src: PAGES + '의 h1 개수', rule: 'H1이 정확히 1개가 아닌 페이지 0개 양호, 절반 미만 주의, 절반 이상 개선' },
  'heading-structure': { basis: 'heuristic', ref: '가독성 경험칙', src: PAGES + '의 h2와 본문 어절 수', rule: '본문 200어절 초과인데 H2가 없는 페이지가 있으면 주의' },
  'img-alt': { basis: 'official', ref: 'Google 이미지 SEO 가이드 (임계값은 자체 기준)', src: PAGES + '의 img alt', rule: 'alt 누락 10% 미만 양호, 40% 미만 주의, 그 이상 개선' },
  'thin-content': { basis: 'heuristic', ref: '150어절은 자체 임계값. Google은 최소 분량을 정하지 않음', src: PAGES + '의 본문 어절 수', rule: '150어절 미만 페이지 0개 양호, 절반 미만 주의, 절반 이상 개선' },
  'og': { basis: 'practice', ref: 'Open Graph 프로토콜 (공유 미리보기용, 순위 요소 아님)', src: PAGES + '의 og:title·description·image', rule: '전 페이지 완비 양호, 일부 주의, 전부 불완전 개선' },
  'internal-links': { basis: 'heuristic', ref: '3개는 자체 임계값', src: PAGES + '의 동일 도메인 링크 수', rule: '내부 링크 3개 미만 페이지가 있으면 주의' },
  'schema': { basis: 'official', ref: 'Google 구조화 데이터 가이드', src: PAGES + '의 JSON-LD (Microdata·RDFa는 미분석)', rule: '전 페이지 적용 양호, 일부 주의, 없음 개선' },
  'broken': { basis: 'official', ref: 'Google 크롤링 오류 가이드', src: '크롤링 중 400 이상 응답을 받은 내부 URL', rule: '0개 양호, 1~2개 주의, 3개 이상 개선' },

  // ---------------- GEO ----------------
  'ai-bots': { basis: 'official', ref: 'OpenAI·Anthropic·Perplexity·Google·Common Crawl의 크롤러 문서', src: ROBOTS + ' 규칙을 홈과 수집한 페이지 경로에 적용 (방화벽·CDN 차단은 미확인)', rule: '6개 봇 중 차단 0개이고 부분 차단도 없으면 양호, 차단 1~2개 또는 부분 차단 주의, 3개 이상 개선' },
  'llms-txt': { basis: 'proposed', ref: 'llmstxt.org 제안. 주요 AI 검색엔진의 사용이 공식 확인되지 않음', src: '/llms.txt 요청 결과', rule: '있으면 양호, 없으면 주의. 영향이 불확실해 배점을 1로 낮게 둠' },
  'text-ratio': { basis: 'heuristic', ref: '8%·300어절은 자체 임계값', src: PAGES + '의 텍스트 길이/HTML 길이, 본문 어절 수 (JS 미실행)', rule: '텍스트 비율 8% 미만이면서 본문 300어절 미만인 페이지 0개 양호, 절반 미만 주의, 절반 이상 개선' },
  'image-only-info': { basis: 'heuristic', ref: '이미지 8개·300어절은 자체 임계값. 이미지 속 글자는 분석하지 않음', src: PAGES + '의 img 개수와 본문 어절 수', rule: '이미지 8개 초과이면서 본문 300어절 미만인 페이지 0개 양호, 절반 미만 주의, 절반 이상 개선' },
  'alt-geo': { basis: 'practice', ref: '이미지 대체 텍스트 권장 (임계값은 자체 기준)', src: PAGES + '의 img alt', rule: 'alt 누락 15% 미만 양호, 50% 미만 주의, 그 이상 개선' },
  'schema-org': { basis: 'practice', ref: 'schema.org, Google 조직 구조화 데이터. AI 인용에 미치는 효과는 공식 확인되지 않음', src: PAGES + '의 JSON-LD @type', rule: 'Organization·LocalBusiness·Corporation이 있으면 양호, WebSite만 있으면 주의, 없으면 개선' },
  'schema-content': { basis: 'practice', ref: 'schema.org, Google 상품·기사 구조화 데이터', src: PAGES + '의 JSON-LD @type (수집 표본에 상품·글 페이지가 없으면 누락으로 나올 수 있음)', rule: 'Product·Article·BlogPosting·NewsArticle·Service 중 하나라도 있으면 양호, 없으면 개선' },
  'schema-faq': { basis: 'practice', ref: 'schema.org FAQPage. Google은 2023년부터 FAQ 리치 결과를 일부 사이트로 제한', src: PAGES + '의 JSON-LD @type', rule: 'FAQPage·HowTo·QAPage 중 하나라도 있으면 양호, 없으면 개선' },
  'schema-invalid': { basis: 'official', ref: 'JSON 문법', src: PAGES + '의 JSON-LD 파싱 결과', rule: '파싱에 실패한 JSON-LD가 있으면 개선 (있을 때만 표시되는 항목)' },
  'qa-format': { basis: 'heuristic', ref: '질문-답변 구조 권장 경험칙. 30%는 자체 임계값', src: PAGES + '의 H2·H3 문구(물음표·의문사 포함 여부), faq 클래스', rule: '질문형 구조 페이지가 30% 이상 양호, 1개 이상 주의, 없음 개선' },
  'paragraph-len': { basis: 'heuristic', ref: '500자는 자체 임계값', src: PAGES + '의 p 태그 평균 길이', rule: '평균 문단 500자 초과 페이지가 있으면 주의' },
  'facts': { basis: 'research', ref: 'Aggarwal 외, "GEO: Generative Engine Optimization"(2024): 통계·인용 추가가 생성형 답변 내 노출을 높였다고 보고', src: PAGES + ' 본문의 숫자+단위 표현 수, table 태그', rule: '수치 3개 이상 또는 표가 있는 페이지가 40% 이상 양호, 1개 이상 주의, 없음 개선' },
  'lists': { basis: 'heuristic', ref: '가독성 경험칙', src: PAGES + '의 ul·ol 태그 (메뉴 목록도 포함되어 과대 집계될 수 있음)', rule: '목록 포함 페이지 50% 이상 양호, 미만 주의' },
  'eeat': { basis: 'practice', ref: 'Google 품질 평가 가이드라인의 E-E-A-T 개념 (직접 순위 요소는 아님)', src: PAGES + '의 author 메타, 게시일 메타, JSON-LD author·datePublished', rule: '저자 또는 날짜가 명시된 페이지 30% 이상 양호, 1개 이상 주의, 없음 개선' },
  'brand-mention': { basis: 'heuristic', ref: '자체 기준', src: PAGES + '의 title·description·본문 앞 1,500자에서 브랜드명 문자열 검색', rule: '브랜드명 포함 페이지 70% 이상 양호, 1개 이상 주의, 없음 개선 (브랜드명을 등록한 경우만 평가)' },
  'brand-title': { basis: 'heuristic', ref: '자체 기준', src: PAGES + '의 title', rule: '타이틀에 브랜드명이 있는 페이지 50% 이상 양호, 미만 주의' },
  'keyword-coverage': { basis: 'heuristic', ref: '자체 기준. 단순 문자열 일치이며 유의어·띄어쓰기 변형은 인식하지 못함', src: PAGES + '의 title·description·본문에서 등록 키워드 검색', rule: '본문에 없는 키워드 0개 양호, 절반 미만 주의, 절반 이상 개선 (키워드를 등록한 경우만 평가)' },

  // ---------------- 네이버 ----------------
  'naver-verify': { basis: 'official', ref: '네이버 서치어드바이저 사이트 소유확인', src: HOME + '의 naver-site-verification 메타', rule: '메타가 있으면 양호, 없으면 주의. HTML 파일 업로드 방식 인증은 외부에서 확인할 수 없어 개선이 아닌 주의로 판정' },
  'yeti': { basis: 'official', ref: '네이버 서치어드바이저 robots.txt 가이드', src: ROBOTS + ' 규칙을 홈과 수집한 페이지 경로에 적용', rule: '전부 허용 양호, 일부 차단 주의, 홈 또는 전체 차단 개선' },
  'naver-sitemap': { basis: 'official', ref: '네이버 서치어드바이저 사이트맵 제출', src: '사이트맵 파일 존재 여부 (실제 제출 여부는 확인 불가)', rule: '파일이 있으면 양호, 없으면 개선' },
  'rss': { basis: 'official', ref: '네이버 서치어드바이저 RSS 제출', src: HOME + '의 RSS·Atom link 태그', rule: '있으면 양호, 없으면 주의' },
  'naver-og': { basis: 'official', ref: '네이버 서치어드바이저 마크업 가이드(Open Graph 권장)', src: PAGES + '의 og 태그', rule: '전 페이지 완비 양호, 일부 주의, 전부 불완전 개선' },
  'ko-lang': { basis: 'practice', ref: 'HTML 표준', src: PAGES + '의 html lang', rule: '전 페이지 ko 양호, 일부 주의, 없음 개선. 외국어 사이트에는 해당하지 않는 항목' },
  'charset': { basis: 'practice', ref: '네이버 권장 인코딩', src: PAGES + '의 meta charset', rule: 'UTF-8이 아닌 페이지가 있으면 개선' },
  'naver-mobile': { basis: 'official', ref: '네이버 모바일 검색 가이드', src: PAGES + '의 viewport, 모바일 기기 UA 응답', rule: '전 페이지 viewport 또는 모바일 페이지 제공 시 양호, 아니면 주의' },
  'ko-title': { basis: 'heuristic', ref: '자체 기준', src: PAGES + '의 title', rule: '한글이 포함된 타이틀 50% 이상 양호, 미만 주의' },
  'ko-desc': { basis: 'heuristic', ref: '자체 기준', src: PAGES + '의 meta description', rule: '한글 메타 설명 50% 이상 양호, 미만 주의' },
  'iframe': { basis: 'official', ref: '네이버 서치어드바이저: frame·iframe 내부 콘텐츠는 수집이 어려움 (3개는 자체 임계값)', src: PAGES + '의 iframe 수', rule: 'iframe 3개 이상 페이지가 있으면 주의' },
  'naver-content': { basis: 'heuristic', ref: '300자는 자체 임계값', src: PAGES + '의 본문 글자 수', rule: '300자 미만 페이지 0개 양호, 절반 미만 주의, 절반 이상 개선' },
  'naver-schema': { basis: 'official', ref: '네이버 서치어드바이저 구조화 데이터 가이드', src: PAGES + '의 JSON-LD', rule: '하나라도 있으면 양호, 없으면 주의' },

  // ---------------- AEO ----------------
  'question-headings': { basis: 'heuristic', ref: '답변 엔진 최적화 경험칙. 30%는 자체 임계값', src: PAGES + '의 H2·H3 문구', rule: '질문형 제목 페이지 30% 이상 양호, 1개 이상 주의, 없음 개선' },
  'faq-schema': { basis: 'practice', ref: 'schema.org FAQPage. Google FAQ 리치 결과는 2023년부터 일부 사이트로 제한', src: PAGES + '의 JSON-LD @type', rule: 'FAQPage가 있으면 양호, 없으면 개선' },
  'answer-length': { basis: 'heuristic', ref: '80~400자는 자체 임계값', src: PAGES + '의 p 태그 평균 길이', rule: '평균 문단 80~400자 페이지 50% 이상 양호, 1개 이상 주의, 없음 개선' },
  'tables': { basis: 'heuristic', ref: '자체 기준', src: PAGES + '의 table 태그 (레이아웃용 표도 포함될 수 있음)', rule: '표가 있는 페이지가 1개 이상이면 양호, 없으면 주의' },
  'summary-meta': { basis: 'practice', ref: 'Google 스니펫 가이드', src: PAGES + '의 meta description', rule: '50자 이상 메타 설명 보유 70% 이상 양호, 미만 주의' },
  'breadcrumb': { basis: 'official', ref: 'Google 탐색경로(BreadcrumbList) 구조화 데이터', src: PAGES + '의 JSON-LD @type', rule: 'BreadcrumbList가 있으면 양호, 없으면 주의' }
};

const WEIGHTS = { seo: 0.3, geo: 0.4, naver: 0.15, aeo: 0.15 };
const GRADES = [
  { grade: 'A', min: 90, max: 100 }, { grade: 'B', min: 75, max: 89 }, { grade: 'C', min: 60, max: 74 }, { grade: 'D', min: 40, max: 59 }, { grade: 'F', min: 0, max: 39 }
];

function methodology(crawl) {
  return {
    version: '2026-11-16',
    formula: {
      check: '항목 득점 = 배점 × (양호 1.0, 주의 0.5, 개선 0)',
      engine: '영역 점수 = 항목 득점 합계 ÷ 배점 합계 × 100 (반올림)',
      overall: '종합 점수 = SEO×0.30 + GEO×0.40 + 네이버×0.15 + AEO×0.15 (반올림)',
      page: '페이지 점수 = 12점 만점 체크리스트(타이틀·메타 설명·H1·H2·본문 분량 2점·텍스트 비율·스키마 2점·질문형 구조·수치/표·alt) ÷ 12 × 100'
    },
    weights: WEIGHTS,
    weightNote: '영역 가중치와 항목 배점(1~4)은 본 플랫폼이 정한 값입니다. 업계 표준이나 검색엔진이 공개한 수치가 아니며, 점수는 실제 검색 순위나 AI 인용 여부를 보장하지 않습니다.',
    grades: GRADES,
    gradeNote: '등급 구간도 자체 기준입니다. 같은 사이트의 시점 간 비교나 사이트 간 상대 비교용으로만 쓰세요. 색인 차단·HTTPS 미적용 같은 결격 항목이 있으면 점수와 관계없이 등급 상한이 적용됩니다.',
    basisLevels: BASIS,
    dataSources: [
      { name: '사이트 직접 수집', detail: `진단 시점에 대상 사이트에 직접 요청해 받은 응답만 사용합니다: robots.txt, 사이트맵, llms.txt, 홈에서 링크·사이트맵을 따라간 동일 도메인 HTML 최대 ${crawl.crawler.maxPages}개, 모바일 기기 UA로 요청한 홈 1회.` },
      { name: '사용하지 않는 데이터', detail: '검색 순위, 검색량, 트래픽, 백링크, 실제 색인 여부, Search Console·서치어드바이저 내부 데이터는 진단 점수에 쓰지 않습니다. 추정치나 예시 데이터를 채워 넣지 않습니다.' },
      { name: '수집기', detail: `User-Agent: ${crawl.crawler.userAgent}. JavaScript는 실행하지 않으며, 진단 목적상 robots.txt의 크롤링 제한은 따르지 않습니다.` }
    ],
    limitations: [
      `표본 한계: 최대 ${crawl.crawler.maxPages}개 페이지만 봅니다. 이번 진단은 ${crawl.pages.length}개를 분석했으며 사이트 전체를 대표하지 않을 수 있습니다.`,
      'JavaScript 미실행: 브라우저에서 스크립트로 그려지는 콘텐츠·스키마는 "없음"으로 나옵니다. SPA 사이트는 실제보다 낮게 평가될 수 있습니다.',
      '중복 반영: 사이트맵, OG 태그, 구조화 데이터, FAQ 스키마, 모바일 대응은 여러 영역에서 각각 채점됩니다. 한 가지 누락이 종합 점수를 여러 번 낮춥니다.',
      '문자열 일치: 브랜드·키워드는 단순 포함 여부로 판단합니다. 유의어, 띄어쓰기 변형, 이미지 속 글자는 인식하지 못합니다.',
      '외부에서 확인 불가: 서치어드바이저·Search Console 등록과 사이트맵 제출 여부, 방화벽·CDN의 봇 차단, 실제 색인 상태는 알 수 없습니다.',
      'robots.txt 판정 범위: 홈과 이번에 수집한 페이지 경로에 대해서만 허용 여부를 계산합니다.'
    ],
    crawl: { startedAt: crawl.startedAt, pages: crawl.pages.length, maxPages: crawl.crawler.maxPages, errors: crawl.errors.length, durationMs: crawl.durationMs, jsRendered: false }
  };
}

module.exports = { META, BASIS, WEIGHTS, GRADES, methodology };
