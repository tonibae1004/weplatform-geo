// GEO(Generative Engine Optimization) 진단 엔진: AI 검색엔진(ChatGPT, Claude, Perplexity, Gemini, 네이버 AI브리핑)이
// 사이트를 읽고 인용·추천할 수 있는지 평가한다.
const { check, score, pct } = require('./util');

const KEY_AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'CCBot'];

function run(crawl, site = {}) {
  const pages = crawl.pages; const n = pages.length;
  const C = [];
  const brand = (site.brand || '').trim();
  const keywords = (site.keywords || []).map(k => k.toLowerCase()).filter(Boolean);

  // --- AI 접근성 ---
  const blocked = KEY_AI_BOTS.filter(b => crawl.robots.aiBots[b] === 'blocked');
  const partial = KEY_AI_BOTS.filter(b => crawl.robots.aiBots[b] === 'partial');
  C.push(check('ai-bots', 'AI 크롤러 허용 (GPTBot, ClaudeBot, PerplexityBot 등)', blocked.length === 0 ? (partial.length ? 'warn' : 'pass') : blocked.length < 3 ? 'warn' : 'fail', 4,
    blocked.length ? `홈 또는 수집한 모든 페이지가 차단된 AI 봇: ${blocked.join(', ')}${partial.length ? ' / 일부 페이지 차단: ' + partial.join(', ') : ''}`
      : partial.length ? `수집한 페이지 일부가 차단된 AI 봇: ${partial.join(', ')}`
        : `주요 AI 크롤러 6종(${KEY_AI_BOTS.join(', ')})이 수집한 ${crawl.robots.testedPaths || n}개 경로에 모두 접근할 수 있습니다.${crawl.robots.exists ? '' : ' (robots.txt가 없어 전체 허용으로 간주)'}`,
    'robots.txt에서 AI 봇 차단을 해제하세요. 학습만 거부하려면 GPTBot/CCBot만 제한하고 검색용 OAI-SearchBot·PerplexityBot·ClaudeBot은 허용하는 것이 좋습니다.',
    { bots: crawl.robots.aiBots }));
  C.push(check('llms-txt', 'llms.txt 제공 (제안 표준)', crawl.llmsTxt.exists ? 'pass' : 'warn', 1,
    crawl.llmsTxt.exists ? '/llms.txt가 있습니다. 다만 주요 AI 검색엔진이 이 파일을 실제로 사용한다고 공식 확인된 바는 없습니다.' : '/llms.txt가 없습니다. 제안 단계 표준이라 필수는 아닙니다.',
    '사이트 루트에 /llms.txt를 만들어 브랜드 소개, 핵심 페이지 목록, 제품/서비스 요약을 마크다운으로 제공하세요.'));

  // --- 콘텐츠 기계가독성 ---
  const lowRatio = pages.filter(p => p.html.textRatio < 0.08 && p.text.words < 300);
  C.push(check('text-ratio', 'HTML 내 텍스트 확보 (JS·이미지 의존도)', lowRatio.length === 0 ? 'pass' : lowRatio.length < n / 2 ? 'warn' : 'fail', 2,
    lowRatio.length ? `서버가 내려준 HTML에서 텍스트 비율 8% 미만이면서 본문 300어절 미만인 페이지 ${lowRatio.length}/${n}` : '수집한 페이지 모두 HTML 안에 읽을 수 있는 본문 텍스트가 있습니다.',
    '핵심 정보를 이미지나 JS 렌더링이 아닌 HTML 텍스트로 제공하세요. SSR 또는 정적 HTML을 권장합니다.',
    { pages: lowRatio.slice(0, 5).map(p => ({ url: p.url, value: `${Math.round(p.html.textRatio * 100)}%` })) }));
  const imgHeavy = pages.filter(p => p.images.total > 8 && p.text.words < 300);
  C.push(check('image-only-info', '이미지 의존 정보', imgHeavy.length === 0 ? 'pass' : imgHeavy.length < n / 2 ? 'warn' : 'fail', 4,
    imgHeavy.length ? `이미지는 많지만 텍스트가 적은 페이지 ${imgHeavy.length}개 — AI는 이미지 속 상품 정보를 읽지 못합니다.` : '이미지에만 의존한 정보 페이지가 적습니다.',
    '상품 상세 이미지의 스펙·특징·가격 정보를 HTML 텍스트(표, 목록)로 함께 제공하세요. "실행" 메뉴의 이미지→HTML 변환 기능을 활용하세요.',
    { pages: imgHeavy.slice(0, 5).map(p => ({ url: p.url, value: `이미지 ${p.images.total}개 / ${p.text.words}단어` })) }));
  const noAlt = pages.reduce((a, p) => a + p.images.missingAlt, 0); const imgTotal = pages.reduce((a, p) => a + p.images.total, 0);
  C.push(check('alt-geo', '이미지 대체 텍스트 (AI 이해용)', imgTotal === 0 || pct(noAlt, imgTotal) < 15 ? 'pass' : pct(noAlt, imgTotal) < 50 ? 'warn' : 'fail', 2,
    imgTotal ? `alt 누락 ${pct(noAlt, imgTotal)}%` : '이미지 없음', '상품/서비스 이미지에 구체적인 설명(제품명, 특징)을 alt로 넣으세요.'));

  // --- 구조화 데이터 (AI 인용의 핵심) ---
  const allTypes = new Set(pages.flatMap(p => p.jsonldTypes));
  const has = (t) => [...allTypes].some(x => String(x).toLowerCase() === t.toLowerCase());
  C.push(check('schema-org', 'Organization/WebSite 스키마', has('Organization') || has('LocalBusiness') || has('Corporation') ? 'pass' : has('WebSite') ? 'warn' : 'fail', 3,
    allTypes.size ? `발견된 스키마: ${[...allTypes].slice(0, 8).join(', ')}` : '스키마가 없습니다.',
    'Organization(또는 LocalBusiness) JSON-LD에 name, url, logo, sameAs(SNS·네이버 플레이스), contactPoint를 넣어 브랜드 엔티티를 명확히 하세요.'));
  C.push(check('schema-content', 'Product/Article/Service 스키마', has('Product') || has('Article') || has('BlogPosting') || has('Service') || has('NewsArticle') ? 'pass' : 'fail', 3,
    has('Product') || has('Article') || has('Service') ? '콘텐츠 유형 스키마가 있습니다.' : '상품/글/서비스 스키마가 없습니다.',
    '상품 페이지에 Product(name, description, offers, brand, aggregateRating), 글에는 Article(author, datePublished)을 추가하세요.'));
  C.push(check('schema-faq', 'FAQ/HowTo 스키마', has('FAQPage') || has('HowTo') || has('QAPage') ? 'pass' : 'fail', 3,
    has('FAQPage') ? 'FAQPage 스키마가 있습니다.' : 'FAQ 스키마가 없습니다.',
    '자주 묻는 질문 섹션을 만들고 FAQPage JSON-LD를 적용하세요. AI 답변에 직접 인용되기 가장 쉬운 형식입니다.'));
  const invalid = pages.filter(p => p.jsonldTypes.includes('__invalid__'));
  if (invalid.length) C.push(check('schema-invalid', 'JSON-LD 문법 오류', 'fail', 2, `파싱 실패 페이지 ${invalid.length}개`, 'JSON-LD 문법 오류를 수정하세요 (Rich Results Test로 검증).'));

  // --- 인용 가능성 (Citability) ---
  const qPages = pages.filter(p => p.structure.questionHeadings.length > 0 || p.structure.faqSections > 0);
  C.push(check('qa-format', '질문형 소제목 / FAQ 섹션', qPages.length >= Math.max(1, n * 0.3) ? 'pass' : qPages.length ? 'warn' : 'fail', 3,
    `질문형 구조 페이지 ${qPages.length}/${n}`,
    '사용자가 AI에 물을 법한 질문("~은 어떻게 하나요?")을 H2로 두고 바로 아래 2~3문장으로 직접 답하세요.'));
  const longPara = pages.filter(p => p.structure.avgParagraphLen > 500);
  C.push(check('paragraph-len', '문단 길이 (요약 가능성)', longPara.length === 0 ? 'pass' : 'warn', 1,
    longPara.length ? `평균 문단 500자 초과 페이지 ${longPara.length}개` : '문단이 적정 길이입니다.', '문단을 2~4문장으로 짧게 나누고 핵심 문장을 먼저 쓰세요.'));
  const factual = pages.filter(p => p.structure.numericFacts >= 3 || p.structure.tables > 0);
  C.push(check('facts', '구체적 수치·표 (근거 데이터)', factual.length >= n * 0.4 ? 'pass' : factual.length ? 'warn' : 'fail', 3,
    `수치/표 포함 페이지 ${factual.length}/${n}`,
    'AI는 통계·수치·비교표를 인용합니다. 제품 스펙, 가격, 성과 지표를 표와 숫자로 명시하세요.'));
  const listy = pages.filter(p => p.structure.lists > 0);
  C.push(check('lists', '목록(리스트) 구조', listy.length >= n * 0.5 ? 'pass' : 'warn', 1, `목록 포함 페이지 ${listy.length}/${n}`, '특징·장점·단계를 불릿/번호 목록으로 정리하세요.'));
  const eeat = pages.filter(p => p.author || p.published);
  C.push(check('eeat', '저자·게시일 정보 (E-E-A-T)', eeat.length >= n * 0.3 ? 'pass' : eeat.length ? 'warn' : 'fail', 2,
    `저자/날짜 명시 페이지 ${eeat.length}/${n}`, '글마다 저자, 작성일, 수정일을 표시하고 회사 소개·연락처 페이지를 두세요.'));

  // --- 브랜드·키워드 일관성 ---
  if (brand) {
    const bl = brand.toLowerCase();
    const brandPages = pages.filter(p => (p.title + ' ' + p.description + ' ' + p.text.sample).toLowerCase().includes(bl));
    C.push(check('brand-mention', `브랜드명 "${brand}" 노출`, brandPages.length >= n * 0.7 ? 'pass' : brandPages.length ? 'warn' : 'fail', 3,
      `브랜드명 포함 페이지 ${brandPages.length}/${n}`, '타이틀·본문·스키마(Organization.name)에 브랜드명을 일관되게 표기해 AI가 브랜드 엔티티를 학습하게 하세요.'));
    const inTitle = pages.filter(p => p.title.toLowerCase().includes(bl));
    C.push(check('brand-title', '타이틀 내 브랜드명', inTitle.length >= n * 0.5 ? 'pass' : 'warn', 1, `타이틀에 브랜드 포함 ${inTitle.length}/${n}`, '타이틀 끝에 " | 브랜드명" 형식으로 브랜드를 붙이세요.'));
  }
  if (keywords.length) {
    const cover = keywords.map(k => ({ keyword: k, pages: pages.filter(p => (p.title + ' ' + p.description + ' ' + p.text.full).toLowerCase().includes(k)).length }));
    const missing = cover.filter(c => c.pages === 0);
    C.push(check('keyword-coverage', '핵심 키워드 커버리지', missing.length === 0 ? 'pass' : missing.length < keywords.length / 2 ? 'warn' : 'fail', 3,
      missing.length ? `본문에 없는 키워드: ${missing.map(m => m.keyword).join(', ')}` : '모든 핵심 키워드가 콘텐츠에 등장합니다.',
      '누락된 키워드를 주제로 한 전용 페이지(가이드/FAQ)를 만드세요.', { coverage: cover }));
  }

  return { name: 'GEO', score: score(C), checks: C };
}

module.exports = { run, KEY_AI_BOTS };
