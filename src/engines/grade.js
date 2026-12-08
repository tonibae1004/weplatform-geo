// 등급 산정: 점수 구간 + 결격 조건(상한) + 다음 등급까지 필요한 개선 항목 계산
const { WEIGHTS, GRADES } = require('./meta');

// 등급별 정의. 점수는 "배점 기준 충족률"(양호 1.0, 주의 0.5, 개선 0)이므로 구간도 충족률로 해석한다.
const DETAIL = {
  A: {
    label: '우수',
    condition: '배점 기준 충족률 90% 이상, 결격 항목 없음',
    meaning: '검색엔진과 AI가 사이트를 수집·이해·인용하는 데 필요한 요건이 거의 모두 갖춰진 상태입니다. 남은 과제는 "주의" 수준의 미세 조정입니다.',
    typical: '기술 기반, 구조화 데이터(Organization·Product·FAQ), 질문형 콘텐츠 구조가 모두 적용되어 있습니다.',
    action: '현 수준을 유지하면서 신규 콘텐츠 확장과 외부 신뢰 출처(기사·리뷰) 확보에 집중합니다.'
  },
  B: {
    label: '양호',
    condition: '배점 기준 충족률 75~89%, 결격 항목 없음',
    meaning: '색인과 기본 노출 요건은 갖췄고, 일부 구조화 데이터나 콘텐츠 형식에서 보완 여지가 있는 상태입니다.',
    typical: '기술 항목은 대부분 양호하지만 상품·FAQ 구조화 데이터 일부 누락, 질문형 구조 부족 같은 과제가 2~5개 남아 있습니다.',
    action: '감점이 큰 항목 몇 개를 정비하면 A등급 구간에 들어갈 수 있습니다. 아래 "다음 등급까지"를 참고하세요.'
  },
  C: {
    label: '보통',
    condition: '배점 기준 충족률 60~74% (또는 HTTPS·AI 봇 결격으로 상한 적용)',
    meaning: '검색엔진 색인과 기본 노출은 가능하지만, AI 검색이 인용하기 좋은 구조(구조화 데이터, 질문형 콘텐츠, 수치 근거)에 공백이 여러 개 있는 상태입니다.',
    typical: '기술 기반은 갖췄으나 검색·AI 최적화 작업이 체계적으로 적용되지 않았습니다. 개선 판정 항목이 여러 영역에 걸쳐 있습니다.',
    action: '구조화 데이터와 콘텐츠 구조 개선을 우선 진행하고, 기술 항목의 주의 판정을 정리합니다.'
  },
  D: {
    label: '미흡',
    condition: '배점 기준 충족률 40~59% (또는 색인 결격으로 상한 적용)',
    meaning: '기술 기반이나 핵심 메타 요소에 결함이 있어 검색·AI 노출 경쟁에서 불리한 상태입니다.',
    typical: '사이트맵·메타 설명·구조화 데이터 등 기본 요건이 다수 빠져 있거나, 일부 페이지가 검색에서 제외되어 있습니다.',
    action: '결격 항목과 기술 결함을 즉시 정비한 뒤 콘텐츠 구조 개선으로 넘어갑니다.'
  },
  F: {
    label: '위험',
    condition: '배점 기준 충족률 40% 미만',
    meaning: '수집·이해에 필요한 요건 대부분이 없어 검색과 AI 답변에 노출되기 어려운 상태입니다.',
    typical: '대부분의 항목이 개선 판정입니다. 스크립트로만 그려지는 사이트이거나 검색 노출을 고려하지 않고 제작된 경우가 많습니다.',
    action: '개별 항목 수정보다 사이트 구조 재정비(서버 렌더링, 기본 메타, 구조화 데이터 일괄 적용)를 검토합니다.'
  }
};

// 구간을 이렇게 나눈 이유
const CUTOFF_REASONS = [
  '점수는 배점 기준 충족률입니다. 모든 항목이 "양호"면 100점, 모두 "주의"면 50점, 모두 "개선"이면 0점입니다.',
  '90점(A): 배점의 10% 이하만 미충족인 수준으로, 개선 판정 항목이 사실상 남지 않은 상태를 뜻합니다.',
  '75점(B): 요건 4개 중 3개를 충족한 수준으로, 노출의 기본기가 완성된 상태로 봅니다.',
  '60점(C): 과반을 넉넉히 넘겨 기본 노출은 가능하지만 최적화 공백이 남은 상태입니다.',
  '40점(D/F 경계): 모든 항목이 "주의"일 때(50점)보다도 낮은 점수로, 다수 항목이 "개선" 판정이라는 뜻입니다.',
  '구간 값은 해석을 돕기 위해 본 플랫폼이 정한 기준입니다. 업계 공통 표준이 아니므로 같은 사이트의 시점 간 비교와 경쟁사 비교에 쓰는 것이 적절합니다.'
];

// 결격 조건: 점수와 관계없이 등급 상한을 둔다. 노출의 전제 조건이 깨져 있으면 다른 항목 점수가 높아도 의미가 없기 때문이다.
const GATES = [
  { id: 'noindex', engine: 'seo', cap: 'D', label: '색인 제외(noindex) 페이지 존재', reason: 'noindex가 설정된 페이지는 검색결과와 AI 답변 후보에서 빠집니다. 다른 항목을 개선해도 해당 페이지는 노출로 이어지지 않으므로 최대 D등급으로 제한합니다.' },
  { id: 'search-bots', engine: 'seo', cap: 'D', label: '검색 봇 차단 (홈 또는 전체)', reason: 'Googlebot·Yeti 등 검색 봇이 홈이나 수집 페이지 전체에서 차단되면 검색 노출의 전제 조건이 충족되지 않으므로 최대 D등급으로 제한합니다.' },
  { id: 'https', engine: 'seo', cap: 'C', label: 'HTTPS 미적용', reason: '보안 연결이 없으면 브라우저 경고와 신뢰도 저하가 발생해 상위 등급의 전제가 되지 않으므로 최대 C등급으로 제한합니다.' },
  { id: 'ai-bots', engine: 'geo', cap: 'C', label: '주요 AI 크롤러 3개 이상 차단', reason: 'AI 검색 대응이 구조적으로 막혀 있어 다른 GEO 항목이 양호해도 효과가 제한되므로 최대 C등급으로 제한합니다.' }
];

const ORDER = ['A', 'B', 'C', 'D', 'F'];
const worse = (a, b) => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);
const scoreGrade = (s) => (GRADES.find(g => s >= g.min) || GRADES[GRADES.length - 1]).grade;

// 결과(result: { summary.overall, engines })로 등급 판정 근거를 만든다. 예전 진단 결과에도 그대로 쓸 수 있다.
function gradeInfo(result) {
  const overall = result.summary.overall;
  const engines = result.engines;
  const byScore = scoreGrade(overall);
  const gates = GATES.map(g => {
    const c = ((engines[g.engine] || {}).checks || []).find(x => x.id === g.id);
    return { ...g, triggered: !!(c && c.status === 'fail'), detail: c ? c.detail : '' };
  });
  let grade = byScore;
  gates.filter(g => g.triggered).forEach(g => { grade = worse(grade, g.cap); });
  const band = GRADES.find(g => g.grade === byScore);
  const capped = grade !== byScore;

  // 다음 등급까지: 감점 항목을 "양호"로 바꿨을 때 종합 점수가 계산상 얼마나 오르는지 (실제 노출 효과 예측이 아님)
  let next = null;
  const idx = ORDER.indexOf(byScore);
  if (idx > 0) {
    const target = GRADES.find(g => g.grade === ORDER[idx - 1]);
    const state = Object.fromEntries(Object.entries(engines).map(([k, e]) => [k, { earned: e.earned != null ? e.earned : e.checks.reduce((a, c) => a + (c.earned || 0), 0), max: e.max || e.checks.reduce((a, c) => a + (c.max || c.weight), 0) }]));
    const calc = () => Math.round(Object.entries(WEIGHTS).reduce((a, [k, w]) => a + Math.round(state[k].earned / state[k].max * 100) * w, 0));
    const cands = [];
    for (const [k, e] of Object.entries(engines)) for (const c of e.checks) if (c.status !== 'pass') cands.push({ engine: k, engineName: e.name, id: c.id, label: c.label, status: c.status, delta: (c.max != null ? c.max : c.weight) - (c.earned || 0), basisLabel: c.basisLabel || '' });
    cands.forEach(c => { c.gain = WEIGHTS[c.engine] * c.delta / state[c.engine].max * 100; });
    cands.sort((x, y) => y.gain - x.gain);
    const steps = [];
    for (const c of cands) {
      if (calc() >= target.min || steps.length >= 10) break;
      state[c.engine].earned += c.delta;
      steps.push({ ...c, gain: +c.gain.toFixed(1), after: calc() });
    }
    next = { grade: target.grade, min: target.min, need: Math.max(0, target.min - overall), reachable: calc() >= target.min, steps };
  }
  return {
    overall, grade, scoreGrade: byScore, capped, label: DETAIL[grade].label, band: { min: band.min, max: band.max },
    summary: `${overall}점은 ${band.min}~${band.max}점 구간(${byScore}, ${DETAIL[byScore].label})으로, 배점 기준 요건의 약 ${overall}%를 충족했습니다.${capped ? ` 다만 결격 항목 때문에 등급 상한 ${grade}가 적용되었습니다.` : ''}`,
    meaning: DETAIL[grade].meaning, action: DETAIL[grade].action,
    gates, next,
    criteria: GRADES.map(g => ({ ...g, ...DETAIL[g.grade] })), cutoffReasons: CUTOFF_REASONS
  };
}

module.exports = { gradeInfo, GATES, DETAIL, CUTOFF_REASONS, scoreGrade };
