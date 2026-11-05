// AEO(Answer Engine Optimization) 진단: 질문에 대한 직접 답변 구조가 있는지
const { check, score } = require('./util');

function run(crawl) {
  const pages = crawl.pages; const n = pages.length;
  const C = [];
  const types = new Set(pages.flatMap(p => p.jsonldTypes.map(t => String(t).toLowerCase())));
  const q = pages.filter(p => p.structure.questionHeadings.length);
  C.push(check('question-headings', '질문형 제목', q.length >= n * 0.3 ? 'pass' : q.length ? 'warn' : 'fail', 3,
    `질문형 H2/H3 보유 페이지 ${q.length}/${n}`, '검색 의도에 맞는 질문을 제목으로 쓰고 첫 문단에서 40~60단어로 바로 답하세요.'));
  C.push(check('faq-schema', 'FAQPage 스키마', types.has('faqpage') ? 'pass' : 'fail', 3, types.has('faqpage') ? 'FAQPage가 있습니다.' : 'FAQPage 스키마가 없습니다.', 'FAQ 섹션에 FAQPage JSON-LD를 적용하세요.'));
  C.push(check('howto-schema', 'HowTo 스키마', types.has('howto') ? 'pass' : 'warn', 1, types.has('howto') ? 'HowTo가 있습니다.' : 'HowTo 스키마가 없습니다.', '절차형 콘텐츠에 HowTo 스키마를 적용하세요.'));
  const direct = pages.filter(p => p.structure.paragraphs > 0 && p.structure.avgParagraphLen >= 80 && p.structure.avgParagraphLen <= 400);
  C.push(check('answer-length', '답변 문단 길이 (80~400자)', direct.length >= n * 0.5 ? 'pass' : direct.length ? 'warn' : 'fail', 2,
    `적정 문단 페이지 ${direct.length}/${n}`, '한 문단에 하나의 답을 담고 핵심 결론을 첫 문장에 쓰세요.'));
  const tables = pages.filter(p => p.structure.tables > 0);
  C.push(check('tables', '비교표·스펙표', tables.length ? 'pass' : 'warn', 2, `표 포함 페이지 ${tables.length}/${n}`, '가격·스펙·비교 정보를 HTML 표로 제공하면 AI가 그대로 인용합니다.'));
  const desc = pages.filter(p => p.description && p.description.length >= 50);
  C.push(check('summary-meta', '요약 메타 설명', desc.length >= n * 0.7 ? 'pass' : 'warn', 1, `요약 설명 보유 ${desc.length}/${n}`, '페이지 핵심을 한 문장으로 요약한 메타 설명을 작성하세요.'));
  const breadcrumbs = types.has('breadcrumblist');
  C.push(check('breadcrumb', 'BreadcrumbList', breadcrumbs ? 'pass' : 'warn', 1, breadcrumbs ? '브레드크럼 스키마가 있습니다.' : '브레드크럼 스키마가 없습니다.', '페이지 계층을 BreadcrumbList로 표현하세요.'));
  return { name: 'AEO', score: score(C), checks: C };
}

module.exports = { run };
