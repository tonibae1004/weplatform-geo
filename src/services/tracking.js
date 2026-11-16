// 성과추적: URL의 콘텐츠 인용 추적. 페이지 인용 준비도 + (AI 키가 있으면) 프롬프트 답변 내 인용 여부
const ai = require('../ai');
const { fetchText, parsePage, normalizeUrl } = require('../crawler');
const { pageScore } = require('../engines');

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }

function readiness(p) {
  const items = [];
  const add = (label, ok, tip) => items.push({ label, ok, tip });
  add('제목·메타 설명', !!(p.title && p.description), '타이틀과 메타 설명을 모두 작성하세요.');
  add('본문 300단어 이상', p.text.words >= 300, '본문을 보강하세요.');
  add('텍스트 비율 10% 이상', p.html.textRatio >= 0.1, '핵심 정보를 HTML 텍스트로 제공하세요.');
  add('구조화 데이터', p.jsonldTypes.length > 0, 'JSON-LD를 추가하세요.');
  add('질문형 소제목/FAQ', p.structure.questionHeadings.length > 0 || p.structure.faqSections > 0, '질문-답변 구조를 추가하세요.');
  add('수치·표 근거', p.structure.numericFacts >= 3 || p.structure.tables > 0, '구체적 수치나 비교표를 넣으세요.');
  add('저자/날짜', !!(p.author || p.published), '저자와 게시일을 표시하세요.');
  add('canonical', !!p.canonical, 'canonical을 설정하세요.');
  add('이미지 alt', p.images.total === 0 || p.images.missingAlt / p.images.total < 0.2, 'alt 텍스트를 채우세요.');
  add('색인 허용', !/noindex/i.test(p.robotsMeta), 'noindex를 제거하세요.');
  return { score: Math.round((items.filter(i => i.ok).length / items.length) * 100), items };
}

async function trackUrl(track, site, prompts) {
  const url = normalizeUrl(track.url);
  const r = await fetchText(url, { maxBytes: 1500000 });
  if (!r.ok) return { ok: false, error: r.error || 'HTTP ' + r.status, status: r.status };
  const page = parsePage(r.url || url, r.body, { finalUrl: r.url, status: r.status, ms: r.ms });
  const ready = readiness(page);
  const host = hostOf(url);
  let citations = { available: false, results: [] };
  if (ai.available() && prompts.length) {
    const results = [];
    for (const p of prompts.slice(0, 6)) {
      try {
        const answer = await ai.complete(
          '당신은 출처를 인용하며 답하는 AI 검색 어시스턴트(Perplexity 스타일)입니다. 답변 끝에 참고한 출처 URL 목록을 "출처:" 아래에 적으세요. 한국어로 답하세요.',
          p.text, { maxTokens: 1500, effort: 'low' });
        const lower = answer.toLowerCase();
        const citedUrl = lower.includes(url.toLowerCase()) || lower.includes(url.replace(/^https?:\/\/(www\.)?/, '').toLowerCase().replace(/\/$/, ''));
        const citedDomain = lower.includes(host);
        const mentionsTitle = page.title && lower.includes(page.title.toLowerCase().slice(0, 20));
        results.push({ promptId: p.id, prompt: p.text, citedUrl, citedDomain, mentionsTitle, answer: answer.slice(0, 1500) });
      } catch (e) { results.push({ promptId: p.id, prompt: p.text, error: e.message, citedUrl: false, citedDomain: false }); }
    }
    citations = {
      available: true, results, citedUrlCount: results.filter(x => x.citedUrl).length, citedDomainCount: results.filter(x => x.citedDomain).length,
      method: 'Claude 모델 1종에게 웹 검색 없이 질문해 얻은 답변에 이 URL·도메인 문자열이 들어 있는지 확인한 값입니다. 모델이 학습 지식으로 적은 출처이므로 실제 AI 검색 서비스(ChatGPT·Perplexity·네이버 AI브리핑)의 인용 여부와 다를 수 있고, 모델이 출처를 부정확하게 적을 수 있습니다.'
    };
  }
  return {
    ok: true, status: r.status, ms: r.ms, title: page.title, words: page.text.words, schema: page.jsonldTypes,
    pageScore: pageScore(page), readiness: ready, citations,
    indexable: !/noindex/i.test(page.robotsMeta), checkedAt: new Date().toISOString()
  };
}

module.exports = { trackUrl, readiness };
