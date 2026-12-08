// 보완 방안(콘텐츠 노출·기사 노출)과 검색엔진 최적화(SEO/GEO) 운영 제안.
// 각 항목의 "근거"와 "현재 상태"는 진단·비교·채널·Off-site 데이터에서 가져오고, 데이터가 없으면 "미측정"으로 표시한다.
// 일정·주기·운영 규모는 실무 관행에 따른 제안값이며 성과를 수치로 약속하지 않는다.
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');
const ST = { pass: '양호', warn: '주의', fail: '개선' };
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

function findCheck(audit, id) {
  if (!audit) return null;
  for (const e of Object.values(audit.engines)) { const c = e.checks.find(x => x.id === id); if (c) return c; }
  return null;
}
const stat = (audit, id) => { const c = findCheck(audit, id); return c ? `${ST[c.status]}` : '미측정'; };
const statD = (audit, id) => { const c = findCheck(audit, id); return c ? `${ST[c.status]} (${c.detail})` : '미측정'; };

// ---------- 콘텐츠 노출 실행안 ----------
function contentPlan(site, d) {
  const brand = site.brand || site.name || hostOf(site.url);
  const a = d.audit; const items = [];
  const gaps = a ? a.gaps : { keywords: [], generic: [] };
  const cmpKw = d.compare && d.compare.ok ? Object.fromEntries(d.compare.keywords.map(k => [k.keyword, k])) : {};
  const chans = (d.channels && d.channels.channels) || [];
  const blog = chans.find(c => c.platform === 'naverblog' && c.status === 'collected');
  const yt = chans.find(c => c.platform === 'youtube' && c.recent && c.recent.length);
  const off = d.offsite && !d.offsite.needsBrand && d.offsite.scanned != null ? d.offsite : null;
  const blogChannel = blog ? '네이버 블로그 요약 발행 (원문 링크)' : '네이버 블로그 요약 발행 검토';
  const LVL = { missing: '관련 콘텐츠 없음', weak: '본문 언급만 있음', partial: '전용 페이지는 있으나 질문형 구조 없음' };

  for (const g of gaps.keywords.filter(x => x.level !== 'covered')) {
    const ck = cmpKw[g.keyword]; const compAhead = ck && ck.behind.length ? ck.behind : [];
    const t = g.level === 'missing' ? { title: `${g.keyword} 가이드: 고르는 법·사용법·자주 묻는 질문`, type: '가이드 글 + FAQ' }
      : g.level === 'weak' ? { title: `${g.keyword} 전용 페이지 (타이틀·H1에 "${g.keyword}" 포함)`, type: '전용 랜딩·카테고리 페이지' }
        : { title: `${g.keyword} 자주 묻는 질문 5가지`, type: '기존 페이지에 FAQ 섹션 추가' };
    items.push({ priority: g.level === 'missing' || compAhead.length ? 1 : g.level === 'weak' ? 2 : 3, ...t, target: g.keyword, channel: `자사 사이트 + ${blogChannel}`,
      evidence: `'${g.keyword}': ${LVL[g.level]} (전용 페이지 ${g.dedicatedPages}개, 본문 언급 ${g.mentionPages}개)${compAhead.length ? `. 경쟁사 ${compAhead.join(', ')}는 더 충실한 콘텐츠 보유` : ''}` });
  }
  const kw0 = (site.keywords || [])[0] || '제품';
  const GEN = {
    'FAQ 페이지': { priority: 1, title: `${brand} 자주 묻는 질문 (FAQ)`, type: 'FAQ 페이지 + FAQPage 구조화 데이터' },
    '회사/브랜드 소개 페이지': { priority: 2, title: `${brand} 브랜드 소개: 누가, 무엇을, 왜 만드는가`, type: '브랜드 페이지 + Organization 구조화 데이터' },
    '비교·선택 가이드 콘텐츠': { priority: 2, title: `${kw0} 선택 가이드: 유형별 차이와 비교표`, type: '비교 가이드 (비교표 포함)' },
    '고객 사례·리뷰': { priority: 2, title: `${brand} 고객 후기·사용 사례 모음`, type: '리뷰 페이지 (실제 후기만 게시)' },
    '가격·요금 정보': { priority: 3, title: `${brand} 제품 구성·가격 안내`, type: '가격·구성 안내 페이지' }
  };
  for (const g of gaps.generic) { const t = GEN[g.topic]; if (t) items.push({ ...t, target: g.topic, channel: '자사 사이트', evidence: g.why }); }

  const img = findCheck(a, 'image-only-info');
  if (img && img.status !== 'pass') items.push({ priority: 1, title: '상품 상세 이미지 속 정보를 HTML 텍스트·스펙표로 전환', type: '상세페이지 개선 ("실행" 메뉴의 이미지→HTML 변환 활용)', target: '상품 페이지', channel: '자사 사이트', evidence: img.detail });

  const vis = d.visibility && d.visibility.available ? d.visibility : null;
  const prompts = (d.prompts || []).slice(0, 6);
  for (const p of prompts) {
    const vr = vis ? vis.results.find(r => r.prompt === p) : null;
    items.push({ priority: vr && !vr.mentioned ? 1 : 2, title: `"${p}"에 직접 답하는 FAQ 항목`, type: 'FAQ 항목 (질문 + 2~3문장 답변)', target: p, channel: '자사 FAQ 페이지',
      evidence: vr ? (vr.mentioned ? 'AI 시뮬레이션 답변에서 브랜드가 언급됨 (유지·보강)' : 'AI 시뮬레이션 답변에서 브랜드가 언급되지 않음') : '등록된 AI 검색 질문 (가시성 미측정)' });
  }
  if (yt) {
    const views = yt.recent.map(v => v.views); const med = median(views) || 0;
    [...yt.recent].sort((x, y) => y.views - x.views).filter(v => v.views >= med * 1.5).slice(0, 3)
      .forEach(v => items.push({ priority: 2, title: `영상 "${v.title}" 내용을 글로 재가공`, type: '글 + 영상 임베드 (질문형 소제목)', target: '반응이 검증된 주제', channel: `자사 사이트 + ${blogChannel}`, evidence: `조회 ${fmt(v.views)}회 (최근 영상 중앙값 ${fmt(med)}회)`, url: v.url }));
  }
  items.sort((x, y) => x.priority - y.priority);

  const dist = [{ channel: '자사 사이트', how: '원문을 게시합니다. 질문형 소제목, FAQPage·Article 구조화 데이터, 작성자·작성일을 함께 적용합니다.' }];
  dist.push(blog ? { channel: '네이버 블로그', how: `운영 중인 블로그(${blog.name || blog.handle}, 최근 30일 ${blog.metrics.posts30d}건)에 요약본을 발행하고 자사 원문 링크를 겁니다.` }
    : { channel: '네이버 블로그', how: `${off && off.notFoundChannels.includes('네이버 블로그') ? '브랜드 검색 결과 1페이지에서 브랜드 블로그가 확인되지 않았습니다. ' : ''}네이버 통합검색 노출을 위해 공식 블로그 운영을 검토하고, 요약본에 원문 링크를 겁니다.` });
  if (yt) dist.push({ channel: 'YouTube', how: `관련 영상 설명란 첫 2줄에 해당 글 링크(UTM 포함)를 넣고, 글에는 영상을 임베드합니다.` });
  if (chans.some(c => c.platform === 'instagram')) dist.push({ channel: 'Instagram', how: '핵심 내용을 카드뉴스로 요약하고 프로필 링크(UTM 포함)로 원문을 안내합니다.' });

  const qPct = a && a.pages.length ? Math.round(a.pages.filter(p => p.questionHeadings > 0).length / a.pages.length * 100) : null;
  return {
    goal: '검색어와 AI 질문에 대한 "답"을 자사 사이트와 외부 채널에 배치해 네이버·구글 검색과 AI 답변에 노출될 근거 콘텐츠를 늘립니다.',
    items,
    schedule: [
      { when: '1개월차', what: `우선순위 높음 ${items.filter(i => i.priority === 1).length}건 제작·발행` },
      { when: '2개월차', what: `우선순위 중간 ${items.filter(i => i.priority === 2).length}건 제작·발행, 1개월차 콘텐츠 재진단` },
      { when: '3개월차', what: `나머지 ${items.filter(i => i.priority === 3).length}건과 성과가 좋은 주제의 후속 콘텐츠` }
    ],
    distribution: dist,
    guide: [
      '질문형 소제목(H2)을 쓰고, 바로 다음 문장에서 2~3문장으로 직접 답합니다.',
      '성분·스펙·가격·기간 같은 구체적 수치와 비교표를 넣습니다. 확인 가능한 사실만 씁니다.',
      '목록과 짧은 문단(2~4문장)으로 나눠 AI가 발췌하기 쉽게 만듭니다.',
      '핵심 정보는 이미지가 아닌 HTML 텍스트로 쓰고, 이미지에는 내용을 설명하는 alt를 답니다.',
      '작성자, 작성일, 수정일을 표시합니다.',
      'FAQPage·Article·Product 구조화 데이터를 해당 페이지에 적용합니다.',
      '관련 상품·카테고리 페이지로 내부 링크를 겁니다. 외부 채널 링크에는 UTM을 붙입니다.'
    ],
    kpis: [
      { kpi: '콘텐츠 사각지대 키워드', current: a ? `${gaps.keywords.filter(x => x.level !== 'covered').length}개 / ${gaps.keywords.length}개` : '미측정', target: '0개 (모든 등록 키워드에 전용 콘텐츠)', tool: '재진단' },
      { kpi: '질문형 구조 페이지 비율', current: qPct == null ? '미측정' : `${qPct}%`, target: '30% 이상 (진단 판정 기준)', tool: '재진단' },
      { kpi: '대상 키워드 검색 노출·클릭', current: 'Search Console 연동 후 기준값 설정', target: '기준값 대비 증가 추세', tool: 'Google Search Console, 네이버 서치어드바이저' },
      { kpi: 'AI 답변 브랜드 언급률 (시뮬레이션)', current: vis ? `${vis.visibilityRate}%` : '미측정', target: '측정 시점 대비 증가 추세', tool: '분석 > 브랜드 가시성' }
    ],
    note: '콘텐츠 목록은 진단에서 확인된 공백(키워드, 콘텐츠 유형, 등록 질문, 반응이 좋은 영상 주제)에서 만들었습니다. 일정은 우선순위에 따른 제안이며, 제작 역량에 맞춰 조정하세요.'
  };
}

// ---------- 기사 노출 실행안 ----------
function pressPlan(site, d) {
  const brand = site.brand || site.name || hostOf(site.url);
  const off = d.offsite; const chans = (d.channels && d.channels.channels) || [];
  const yt = chans.find(c => c.platform === 'youtube' && c.status === 'collected');
  let status; let press = [];
  if (!off) status = { measured: false, text: '미측정. 분석 > Off-site 분석을 실행하면 현재 기사 노출 현황이 반영됩니다.' };
  else if (off.needsBrand) status = { measured: false, text: '브랜드명이 등록되지 않아 기사 노출을 확인하지 못했습니다.' };
  else {
    press = off.mentions.filter(m => /언론|뉴스/.test(m.platform));
    status = { measured: true, count: press.length, total: off.total, scanned: off.scanned,
      text: press.length ? `브랜드 검색 결과 표본 ${off.scanned}건 중 브랜드를 다룬 기사·뉴스 페이지 ${press.length}건이 확인되었습니다.` : `브랜드 검색 결과 표본 ${off.scanned}건에서 브랜드를 다룬 기사가 확인되지 않았습니다. 브랜드를 검색했을 때 제3자가 쓴 신뢰 출처가 부족한 상태입니다.` };
  }
  const yTop = yt && yt.recent ? [...yt.recent].sort((x, y) => y.views - x.views).slice(0, 3) : [];
  const kws = (site.keywords || []).slice(0, 3);
  const angles = [
    { angle: '브랜드·원료/기술 스토리', headline: `${brand}, [핵심 원료·기술]로 [고객 문제] 해결 나선다`,
      material: [site.description ? `브랜드 설명: ${site.description.slice(0, 80)}` : '', yTop.length ? `반응이 검증된 주제(유튜브 조회 상위): ${yTop.map(v => `"${v.title.slice(0, 30)}"(${fmt(v.views)}회)`).join(', ')}` : ''].filter(Boolean),
      need: '개발 배경, 원료·기술의 차별점, 근거 자료(시험·인증)', media: '업종 전문지, 온라인 종합 매체' },
    { angle: '신제품·리뉴얼 출시', headline: `${brand}, [제품명] 출시… [확인 가능한 핵심 특징]`,
      material: kws.length ? [`핵심 키워드: ${kws.join(', ')}`] : [], need: '제품 사양, 출시일, 가격, 판매 채널, 제품 이미지', media: '업종 전문지, 경제·산업지 유통면' },
    { angle: '데이터·트렌드 발표', headline: `${brand} [조사 대상 N명] 조사, "[핵심 발견]"`,
      material: [], need: '자사 설문·판매·고객 데이터 (조사 방법과 표본을 함께 공개할 수 있는 것)', media: '경제·산업지, 온라인 종합 매체' },
    { angle: '대표·전문가 인터뷰·기고', headline: `[대표명] ${brand} 대표 "[업계 관점 한 문장]"`,
      material: yt ? [`대표 채널 "${yt.name}" (${yt.metrics.followersText || '구독자 수 미확인'}) 운영 경험을 전문가 코멘트 소재로 활용`] : [], need: '대표·연구 책임자의 경력, 업계 관점, 인터뷰 가능 일정', media: '업종 전문지, 경제지 인터뷰 코너' },
    { angle: '인증·수상·협업·사회공헌', headline: `${brand}, [인증·수상명] 획득 / [기관]과 협업`,
      material: [], need: '인증서·수상 내역·협약서 등 증빙', media: '지역·생활 매체, 업종 전문지' }
  ];
  return {
    goal: '브랜드를 다룬 제3자 기사를 확보해 네이버 뉴스·구글 뉴스 노출, 브랜드 검색 시 신뢰도, 생성형 AI 답변의 근거 출처 후보를 늘립니다.',
    status, press: press.slice(0, 5).map(m => ({ title: m.title, url: m.url, platform: m.platform })),
    angles,
    media: [
      { type: '업종 전문지', purpose: '제품·원료·기술 기사로 전문성 신호 확보' },
      { type: '경제·산업지', purpose: '출시·실적·투자 등 기업 활동 기사로 브랜드 신뢰도 확보' },
      { type: '온라인 종합 매체', purpose: '포털 뉴스 검색 노출 범위 확대' },
      { type: '지역·생활 매체', purpose: '지역 기반 활동·사회공헌 소식 전달' }
    ],
    facts: [
      '네이버 뉴스 검색에는 네이버와 검색 제휴를 맺은 언론사의 기사만 노출됩니다. 배포 전에 매체의 제휴 여부를 확인하세요.',
      '생성형 AI 검색은 답변 근거로 외부 출처를 함께 제시하는 경우가 많아, 브랜드를 다룬 신뢰도 있는 기사가 인용 출처가 될 수 있습니다.'
    ],
    guide: [
      '브랜드 정식 명칭을 국문·영문 모두 일관되게 표기합니다.',
      '공식 사이트 주소와 정확한 제품명을 본문에 넣습니다.',
      '첫 문단에 기사 전체를 요약하는 한 문장과 확인 가능한 핵심 수치를 둡니다.',
      '대표·담당자의 실명과 직함을 밝힌 인용문을 넣어 전문성을 보여줍니다.',
      '제품 이미지에는 제품명이 들어간 캡션을 답니다.'
    ],
    after: [
      '자사 사이트에 "언론 보도" 페이지를 만들어 기사 링크를 모읍니다.',
      '공식 SNS에 기사를 공유하고, 자사 사이트로 가는 링크에는 UTM을 붙입니다.',
      '배포 2~4주 뒤 Off-site 분석을 다시 실행해 브랜드 검색 결과에 기사가 잡히는지 확인합니다.'
    ],
    compliance: [
      '광고비를 지불한 기사형 광고는 광고임을 표시해야 합니다.',
      '업종별 광고 표현 규제(예: 화장품·식품·의료 분야의 효능 표현 제한)는 보도자료에도 똑같이 적용됩니다.',
      '조사·수치는 출처와 방법을 확인할 수 있는 것만 씁니다.'
    ],
    schedule: [
      { when: '1주차', what: '기사 소재 확정, 근거 자료·이미지 수집' },
      { when: '2주차', what: '보도자료 작성, 표현·법무 검토' },
      { when: '3주차', what: '매체 배포 (제휴 매체 포함)' },
      { when: '4주차', what: '게재 확인, 언론 보도 페이지·SNS 연계, Off-site 재수집' }
    ],
    cadence: '월 1건 정기 배포를 기본으로 하고, 출시·수상 같은 이벤트가 있을 때 추가하는 방식을 제안합니다.',
    note: '헤드라인은 틀이며 [ ] 안은 브랜드가 보유한 사실로 채워야 합니다. 확인되지 않은 효능·수치는 쓰지 않습니다.'
  };
}

// ---------- 검색엔진 최적화 실행 (SEO/GEO) 운영 제안 ----------
function operationPlan(site, d) {
  const a = d.audit; const s = a ? a.summary : null;
  const cmp = d.compare && d.compare.ok ? d.compare : null;
  const vis = d.visibility && d.visibility.available ? d.visibility : null;
  const pages = a ? a.pages : []; const n = pages.length;
  const pct = (f) => (n ? Math.round(pages.filter(f).length / n * 100) : 0);
  const imgs = pages.reduce((x, p) => x + p.images, 0); const miss = pages.reduce((x, p) => x + p.missingAlt, 0);
  const kwGaps = a ? a.gaps.keywords.filter(x => x.level !== 'covered') : [];
  const aiBlocked = s ? Object.values(s.site.aiBots || {}).filter(v => v === 'blocked').length : null;
  const sameAs = d.channels && d.channels.checks ? d.channels.checks.find(c => c.id === 'same-as') : null;
  const cmpLine = (ek) => (cmp ? ` · 경쟁사 평균 ${cmp.compAvg.engines[ek]}점` : '');
  const scope = [
    { name: '네이버', targets: '통합검색(웹문서·블로그·뉴스·이미지), AI 브리핑', status: s ? `네이버 진단 ${s.scores.naver}점${cmpLine('naver')} · 소유확인 ${stat(a, 'naver-verify')} · Yeti ${stat(a, 'yeti')} · RSS ${stat(a, 'rss')}` : '미측정', focus: '서치어드바이저 운영(사이트맵·RSS 제출, 수집 현황 점검), 블로그 연계, 한국어 키워드 최적화' },
    { name: '구글', targets: '웹 검색, 이미지 검색, 리치 결과, AI 개요', status: s ? `SEO 진단 ${s.scores.seo}점${cmpLine('seo')} · 사이트맵 ${s.site.sitemap ? '있음' : '없음'} · 구조화 데이터 적용 ${pct(p => p.schema.length)}%` : '미측정', focus: 'Search Console 운영, 기술 SEO, 구조화 데이터, 이미지 SEO' },
    { name: 'GEO (생성형 AI 검색)', targets: 'ChatGPT, Perplexity, Gemini, Claude 등 AI 검색·답변', status: s ? `GEO ${s.scores.geo}점${cmpLine('geo')} · AEO ${s.scores.aeo}점 · AI 크롤러 차단 ${aiBlocked}개 · AI 언급률(시뮬레이션) ${vis ? vis.visibilityRate + '%' : '미측정'}` : '미측정', focus: 'AI 크롤러 접근 관리, 질문형 콘텐츠 구조, 브랜드 엔티티 정보 정비, 외부 신뢰 출처 확보' }
  ];
  const kwBehind = cmp ? cmp.keywords.filter(k => k.behind.length).map(k => k.keyword) : [];
  const tasks = [
    { group: 'SEO', task: '브랜드·제품 키워드 분석', detail: '브랜드·제품·카테고리·문제 해결형 키워드를 검색 의도별로 분류하고 키워드마다 타깃 페이지를 지정합니다. 검색량은 네이버 검색광고 키워드 도구와 Search Console 데이터로 확인합니다.',
      current: a ? `등록 키워드 ${(site.keywords || []).length}개 중 전용 콘텐츠 부족 ${kwGaps.length}개${kwGaps.length ? ` (${kwGaps.slice(0, 3).map(g => g.keyword).join(', ')})` : ''}${kwBehind.length ? ` · 경쟁사가 더 충실한 키워드 ${kwBehind.length}개` : ''}` : '미측정',
      output: '키워드 맵 (키워드-검색 의도-타깃 페이지), 월간 키워드 노출 리포트', cycle: '초기 1회 + 월 1회 갱신' },
    { group: 'SEO', task: '콘텐츠 SEO 진단', detail: '페이지별 타이틀·메타 설명·헤딩 구조·본문 분량·중복 여부를 점검하고 수정안을 작성합니다.',
      current: a ? ['title', 'description', 'h1', 'thin-content', 'dup-title'].map(id => { const c = findCheck(a, id); return c ? `${c.label.replace(/\s*\(.*\)$/, '')} ${ST[c.status]}` : ''; }).filter(Boolean).join(' · ') : '미측정',
      output: '페이지별 수정안 (타이틀·메타 설명·헤딩), 월간 재진단 리포트', cycle: '월 1회' },
    { group: 'SEO', task: '이미지 검색·제품 페이지 최적화', detail: '이미지 alt와 파일명, 상품 상세 이미지 속 정보의 텍스트 전환, Product 구조화 데이터(가격·재고·평점)를 정비합니다.',
      current: a ? `이미지 alt 누락 ${imgs ? Math.round(miss / imgs * 100) + '%' : '이미지 없음'} · 이미지 의존 정보 ${stat(a, 'image-only-info')} · 상품·글 구조화 데이터 ${stat(a, 'schema-content')}` : '미측정',
      output: 'alt 문구안, 상세 정보 HTML(실행 메뉴), Product 구조화 데이터 적용안', cycle: '신규 상품 등록 시 + 분기 점검' },
    { group: 'SEO', task: '자연 검색 순위 개선 전략 제안', detail: 'Search Console의 노출·클릭·평균 순위로 11~20위권 키워드처럼 개선 여지가 큰 페이지를 골라 내부 링크, 콘텐츠 보강, 메타 개선을 진행합니다.',
      current: d.gscConnected ? 'Search Console 연결됨 (연동 관리에서 성과 조회 가능)' : 'Search Console 미연동. 순위 데이터 확보를 위해 연동이 필요합니다.',
      output: '순위 개선 우선순위 목록, 내부 링크 구조안', cycle: '월 1회' },
    { group: 'GEO', task: '생성형 AI 기반 검색 환경 분석', detail: 'AI 크롤러 접근 상태와 llms.txt를 점검하고, 등록한 질문(프롬프트)에 대한 AI 답변에서 브랜드·경쟁사 언급을 정기 측정합니다.',
      current: a ? `AI 크롤러 차단 ${aiBlocked}개 · llms.txt ${s.site.llmsTxt ? '있음' : '없음'} · 등록 질문 ${(d.prompts || []).length}개 · AI 언급률 ${vis ? vis.visibilityRate + '% (시뮬레이션)' : '미측정 (Claude API 키 필요)'}` : '미측정',
      output: 'AI 노출 현황 리포트 (질문별 브랜드·경쟁사 언급)', cycle: '월 1회' },
    { group: 'GEO', task: 'AI Search 노출 최적화 전략 제안', detail: '브랜드 엔티티 정보(Organization·sameAs), 상품·FAQ 구조화 데이터, 근거 수치와 출처, 저자·작성일 표기를 정비하고 외부 신뢰 출처(기사·리뷰) 확보 전략을 세웁니다.',
      current: a ? `Organization ${stat(a, 'schema-org')} · 상품·글 ${stat(a, 'schema-content')} · FAQ ${stat(a, 'schema-faq')} · 수치 근거 ${stat(a, 'facts')} · 저자·날짜 ${stat(a, 'eeat')}${sameAs ? ` · sameAs ${sameAs.status === 'pass' ? '양호' : sameAs.status === 'na' ? '확인 불가' : '미흡'}` : ''}` : '미측정',
      output: 'GEO 최적화 전략서, 구조화 데이터 적용안', cycle: '분기 1회 수립 + 월간 점검' },
    { group: 'GEO', task: '콘텐츠 구조 개선', detail: '질문형 소제목과 바로 뒤의 직접적인 답, 목록·비교표, 짧은 문단, HTML 텍스트 중심 구성으로 기존·신규 콘텐츠를 개편합니다.',
      current: a ? `질문형 구조 페이지 ${pct(p => p.questionHeadings > 0)}% · HTML 텍스트 확보 ${stat(a, 'text-ratio')} · 문단 길이 ${stat(a, 'answer-length')} · 비교표 ${stat(a, 'tables')}` : '미측정',
      output: '페이지별 구조 개편안, 콘텐츠 작성 가이드', cycle: '월 단위로 핵심 페이지부터 순차 개편' }
  ];
  const gi = a ? require('../engines/grade').gradeInfo(a) : null;
  const kpis = [
    { kpi: '종합 진단 점수·등급', current: s ? `${s.overall}점 (${s.grade})` : '미측정', target: gi && gi.next ? `${gi.next.grade}등급 진입 (${gi.next.min}점 이상)` : '현 등급 유지', tool: '본 플랫폼 재진단' },
    { kpi: 'GEO 점수', current: s ? `${s.scores.geo}점` : '미측정', target: cmp && cmp.compAvg.engines.geo > (cmp.sites[0].engines.geo) ? `경쟁사 평균(${cmp.compAvg.engines.geo}점) 이상` : '현 수준 유지·향상', tool: '본 플랫폼 재진단' },
    { kpi: '경쟁사 대비 순위 (공통 항목)', current: cmp ? `${cmp.sites.length}개 중 ${cmp.rank}위` : '미측정 (경쟁사 등록 필요)', target: cmp ? (cmp.rank > 1 ? '1위' : '1위 유지') : '-', tool: '분석 > 경쟁사 비교' },
    { kpi: '구조화 데이터 적용 페이지', current: a ? `${pct(p => p.schema.length)}%` : '미측정', target: '주요 페이지 100%', tool: '재진단' },
    { kpi: '자연검색 노출·클릭', current: d.gscConnected ? 'Search Console에서 조회' : 'Search Console 연동 후 기준값 설정', target: '기준값 대비 증가 추세', tool: 'Google Search Console, 네이버 서치어드바이저' },
    { kpi: '자연검색 세션', current: d.ga4 ? `${fmt((d.ga4.groups.find(g => /organic search/i.test(g.channelGroup)) || {}).sessions)}세션 (최근 ${d.ga4.days}일)` : 'GA4 연동 후 기준값 설정', target: '기준값 대비 증가 추세', tool: 'Google Analytics 4' },
    { kpi: 'AI 답변 브랜드 언급률', current: vis ? `${vis.visibilityRate}% (시뮬레이션)` : '미측정', target: '측정 시점 대비 증가 추세', tool: '분석 > 브랜드 가시성' }
  ];
  return {
    purposes: [
      { title: '자연검색 유입 확대', desc: '네이버·구글에서 브랜드·제품 키워드의 노출과 클릭을 늘립니다.' },
      { title: '브랜드·제품 가시성 향상', desc: '검색결과, 리치 결과, 이미지 검색에서 브랜드와 제품 정보가 정확하게 보이도록 정비합니다.' },
      { title: 'AI 기반 검색 환경 대응', desc: '생성형 AI 검색과 네이버 AI 브리핑에서 브랜드가 인용·추천될 수 있는 구조를 갖춥니다.' },
      { title: '경쟁사 대비 격차 해소', desc: cmp ? `공통 항목 기준 ${cmp.sites.length}개 사이트 중 ${cmp.rank}위인 현재 위치를 끌어올립니다.` : '경쟁사를 등록하면 같은 기준으로 비교해 격차를 추적합니다.' }
    ],
    scope, tasks,
    cycle: [
      { week: '1주차', work: '재진단, 키워드·AI 노출 측정, 전월 성과 리포트' },
      { week: '2주차', work: '기술·구조화 데이터 개선 적용 (개발·퍼블리싱)' },
      { week: '3주차', work: '콘텐츠 발행·개편, 외부 채널·기사 배포' },
      { week: '4주차', work: '적용 결과 점검, 다음 달 우선순위 확정' }
    ],
    kpis,
    note: '운영 범위와 업무는 제안이며, 현재 상태는 이번 진단 데이터입니다. 성과 지표의 목표는 등급 구간과 판정 기준처럼 계산 가능한 값만 숫자로 두고, 유입·노출은 연동 후 기준값 대비 추세로 관리합니다.'
  };
}

function all(site, d) { return { content: contentPlan(site, d), press: pressPlan(site, d), operation: operationPlan(site, d) }; }

module.exports = { all, contentPlan, pressPlan, operationPlan };
