// 실무 개선안(실행 계획) 생성: 진단·채널·GA4 데이터에서 확인된 사실만을 근거로 "누가, 무엇을, 어떻게" 할지 정리한다.
// - 근거(evidence)는 수집된 데이터의 실제 수치·항목만 쓴다. 기대 효과를 수치로 약속하지 않는다.
// - 담당·난이도·시기는 일반적인 실무 기준으로 붙인 참고값이다(자체 판단).
const WHEN = { now: { key: 'now', label: '즉시 (1주 이내)', order: 0 }, short: { key: 'short', label: '단기 (1개월 이내)', order: 1 }, mid: { key: 'mid', label: '중기 (분기 내)', order: 2 } };
const EFFORT_LABEL = { low: '낮음', mid: '중간', high: '높음' };
const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const ym = () => new Date().toISOString().slice(0, 7).replace('-', '');

// 채널별 UTM 규칙 (소문자 고정, medium=social이면 GA4 기본 채널 그룹에서 Organic Social로 분류된다)
const UTM = {
  instagram: { source: 'instagram', medium: 'social' }, youtube: { source: 'youtube', medium: 'social' }, tiktok: { source: 'tiktok', medium: 'social' },
  facebook: { source: 'facebook', medium: 'social' }, x: { source: 'x', medium: 'social' }, threads: { source: 'threads', medium: 'social' }, linkedin: { source: 'linkedin', medium: 'social' },
  naverblog: { source: 'naver_blog', medium: 'blog' }, kakao: { source: 'kakao_channel', medium: 'message' }, naverstore: { source: 'naver_store', medium: 'referral' }
};
function utmUrl(siteUrl, platform, campaign) {
  const u = UTM[platform] || { source: platform, medium: 'social' };
  const base = String(siteUrl || '').replace(/\/$/, '');
  return `${base}/?utm_source=${u.source}&utm_medium=${u.medium}&utm_campaign=${campaign}`;
}

function item(when, area, title, evidence, steps, owner, effort, extra = {}) {
  return { when: WHEN[when].key, whenLabel: WHEN[when].label, order: WHEN[when].order, area, title, evidence, steps, owner, effort, effortLabel: EFFORT_LABEL[effort], ...extra };
}

// ---------- 채널·유입 개선안 ----------
function channelActions(site, ch, ga, auditResult) {
  const out = [];
  if (!ch || !ch.registered) return out;
  const check = (id) => ch.checks.find(c => c.id === id);
  const chans = ch.channels;
  const yts = chans.filter(c => c.platform === 'youtube' && c.recent && c.recent.length);
  const siteUrl = site.url; const brand = site.brand || hostOf(site.url);

  // 1) sameAs 스니펫
  const sa = check('same-as');
  if (sa && sa.status !== 'pass' && sa.status !== 'na') {
    const missing = chans.filter(c => !c.inSameAs);
    const hasOrg = auditResult && auditResult.pages.some(p => (p.schema || []).some(t => /^(Organization|LocalBusiness|Corporation)$/i.test(String(t))));
    const snippet = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: brand, url: siteUrl, sameAs: chans.map(c => c.url) }, null, 2);
    out.push(item('now', '채널 연결', '구조화 데이터 sameAs에 공식 채널 추가',
      `등록 채널 ${chans.length}개 중 ${missing.length}개(${missing.map(c => c.label).join(', ')})가 사이트의 JSON-LD sameAs에 없습니다.`,
      [hasOrg ? '사이트에 이미 Organization JSON-LD가 있으므로 그 안에 아래 sameAs 배열만 추가합니다.' : '사이트 공통 영역(head 또는 푸터)에 아래 JSON-LD를 넣습니다.', '적용 후 Google 리치 결과 테스트로 문법 오류가 없는지 확인합니다.', '재진단해 "sameAs에 채널 명시" 항목이 양호로 바뀌는지 확인합니다.'],
      '개발·퍼블리싱', 'low', { snippet: `<script type="application/ld+json">\n${snippet}\n</script>`, snippetLabel: '붙여넣을 코드' }));
  }

  // 2) 사이트 → 채널 링크
  const s2c = check('site-to-channel');
  if (s2c && s2c.status !== 'pass' && s2c.status !== 'na') {
    const missing = chans.filter(c => c.linkedFromSite === false);
    out.push(item('now', '채널 연결', '사이트 공통 영역에 누락된 채널 링크 추가',
      `수집한 페이지 안에서 링크를 찾지 못한 채널: ${missing.map(c => `${c.label}(${c.handle})`).join(', ')}`,
      ['푸터의 SNS 아이콘 영역에 누락된 채널을 추가합니다. 모든 페이지에 공통으로 노출되는 위치가 좋습니다.', '링크는 새 창으로 열고 rel="noopener"를 붙입니다.', '운영하지 않는 채널이라면 등록 목록에서 빼서 분석 대상을 정리합니다.'],
      '개발·퍼블리싱', 'low', { snippet: missing.map(c => `<a href="${c.url}" target="_blank" rel="noopener">${c.label}</a>`).join('\n'), snippetLabel: '링크 마크업 예시' }));
  }

  // 3) 채널 → 사이트 링크 (확인 가능한 채널 중 없는 곳)
  const noBack = chans.filter(c => c.linksToSite === false);
  if (noBack.length) {
    out.push(item('now', '유입 경로', '채널 프로필에 사이트 링크 등록',
      `채널 페이지에서 사이트 도메인을 찾지 못한 채널: ${noBack.map(c => c.label).join(', ')}`,
      noBack.map(c => `${c.label} 채널 설정의 링크 항목에 UTM이 붙은 주소를 등록합니다: ${utmUrl(siteUrl, c.platform, 'profile')}`),
      '마케팅', 'low'));
  }

  // 4) 프로필을 읽을 수 없는 채널: 프로필 링크 UTM 표준화
  const blind = chans.filter(c => c.linksToSite === null && ['instagram', 'tiktok', 'facebook', 'x', 'threads', 'kakao', 'naverblog'].includes(c.platform));
  if (blind.length) {
    out.push(item('now', '유입 측정', '자동 수집이 안 되는 채널의 프로필 링크에 UTM 적용',
      `${blind.map(c => c.label).join(', ')}은(는) 프로필을 자동으로 읽을 수 없어 링크 상태를 확인하지 못했습니다. UTM을 붙여 두면 GA4에서 채널별 유입을 직접 측정할 수 있습니다.`,
      ['각 채널의 프로필 링크(소개란·채널 홈 버튼)를 아래 주소로 교체합니다.', '링크 모음 서비스를 쓴다면 그 안의 사이트 링크에도 같은 규칙을 적용합니다.', '팔로워 수·도달 등 채널 자체 지표는 각 플랫폼의 인사이트 화면에서 월 1회 기록합니다.'],
      '마케팅', 'low', { snippet: blind.map(c => `${c.label}: ${utmUrl(siteUrl, c.platform, 'profile')}`).join('\n'), snippetLabel: '채널별 프로필 링크' }));
  }

  // 5) YouTube 영상 설명: UTM 없는 링크, 링크 없는 영상 (조회수 높은 순)
  if (yts.length) {
    const vids = yts.flatMap(c => c.recent);
    const noUtm = vids.filter(v => v.hasSiteLink && !v.hasUtm).sort((a, b) => b.views - a.views);
    const noLink = vids.filter(v => !v.hasSiteLink).sort((a, b) => b.views - a.views);
    if (noUtm.length) {
      out.push(item('now', '유입 측정', 'YouTube 영상 설명의 사이트 링크에 UTM 추가',
        `사이트 링크가 있는 영상 ${vids.filter(v => v.hasSiteLink).length}개 중 ${noUtm.length}개에 UTM이 없어 GA4에서 영상별 유입을 구분할 수 없습니다.`,
        ['조회수가 높은 영상부터 설명란 링크를 UTM이 붙은 주소로 교체합니다.', `형식: ${utmUrl(siteUrl, 'youtube', 'video_' + ym())} (utm_campaign에 영상 주제나 게시 월을 넣어 구분)`, '앞으로 올리는 영상은 같은 규칙을 설명란 템플릿으로 고정합니다.'],
        '마케팅', 'low', { list: noUtm.slice(0, 5).map(v => ({ text: `${v.title}`, meta: `조회 ${fmt(v.views)}회`, url: v.url })), listLabel: '우선 교체할 영상 (조회수 순)' }));
    }
    if (noLink.length) {
      out.push(item('short', '유입 경로', '사이트 링크가 없는 영상에 관련 페이지 링크 추가',
        `최근 영상 ${vids.length}개 중 ${noLink.length}개의 설명란에 사이트 링크가 없습니다. (단축 URL을 쓴 영상은 이 집계에서 누락될 수 있음)`,
        ['영상 주제와 가장 가까운 상품·콘텐츠 페이지를 골라 설명란 첫 2줄 안에 링크합니다. 홈 주소보다 해당 페이지 주소가 좋습니다.', '고정 댓글에도 같은 링크를 답니다.', '링크에는 UTM을 붙입니다.'],
        '마케팅', 'low', { list: noLink.slice(0, 5).map(v => ({ text: v.title, meta: `조회 ${fmt(v.views)}회`, url: v.url })), listLabel: '링크를 추가할 영상 (조회수 순)' }));
    }
    // 6) 반응이 좋은 영상 주제를 사이트 콘텐츠로
    const top = [...vids].sort((a, b) => b.views - a.views).slice(0, 3);
    const med = yts[0].metrics.medianViews;
    if (top.length && med != null && top[0].views >= med * 2) {
      out.push(item('mid', '콘텐츠', '조회수 상위 영상 주제를 사이트 콘텐츠로 재가공',
        `최근 영상 조회수 중앙값은 ${fmt(med)}회인데 상위 영상은 ${fmt(top[0].views)}회입니다. 이미 반응이 확인된 주제입니다.`,
        ['아래 영상의 핵심 내용을 질문-답변 형식의 글(FAQ·가이드)로 정리해 사이트에 게시합니다.', '글에 영상을 임베드하고, 영상 설명란에는 해당 글 링크를 답니다.', '검색과 AI 답변은 텍스트를 읽으므로 영상 내용을 글로도 남겨야 인용될 수 있습니다.'],
        '콘텐츠', 'high', { list: top.map(v => ({ text: v.title, meta: `조회 ${fmt(v.views)}회`, url: v.url })), listLabel: '재가공 후보 영상' }));
    }
  }

  // 7) 활동이 멈춘 채널
  const stale = chans.filter(c => c.metrics && c.metrics.lastPublished && (Date.now() - new Date(c.metrics.lastPublished).getTime()) / 86400000 > 30);
  if (stale.length) {
    out.push(item('short', '채널 운영', '게시가 뜸한 채널의 운영 주기 정하기',
      stale.map(c => `${c.label}: 마지막 게시 ${Math.floor((Date.now() - new Date(c.metrics.lastPublished).getTime()) / 86400000)}일 전, 최근 30일 ${c.metrics.posts30d}건`).join(' / '),
      ['채널별 최소 게시 주기(예: 주 1회)를 정하고 담당자를 지정합니다.', '유지하기 어려운 채널은 프로필에 주력 채널 안내를 남기고 운영 채널을 줄입니다.'],
      '마케팅', 'mid'));
  }

  // 8) 미등록 채널
  if (ch.discovered && ch.discovered.length) {
    out.push(item('now', '채널 연결', '사이트에서 발견된 채널을 분석 대상에 등록',
      `사이트에 링크되어 있지만 등록하지 않은 채널: ${ch.discovered.map(d => `${d.label}(${d.handle})`).join(', ')}`,
      ['채널·유입 분석 탭의 "모두 등록" 버튼으로 추가한 뒤 다시 분석합니다.'], '마케팅', 'low'));
  }

  // 9) 실제 유입 측정 (GA4)
  if (!ga) {
    out.push(item('now', '유입 측정', 'GA4를 연동해 채널별 실제 유입 측정 시작',
      '현재는 유입 경로가 연결되어 있는지만 확인했고, 채널에서 실제로 몇 명이 들어오는지는 측정하지 못하고 있습니다.',
      ['연동 관리에서 Google 계정을 연결하고 프로젝트 설정에 GA4 속성 ID를 입력합니다.', '위 UTM 규칙을 먼저 적용해 두면 연동 직후부터 채널별 세션이 구분되어 쌓입니다.', '월 1회 채널별 세션과 참여 세션을 기록해 변화를 봅니다.'],
      '마케팅·개발', 'low'));
  } else {
    const total = ga.totalSessions || 0;
    const direct = ga.groups.find(g => /^direct$/i.test(g.channelGroup));
    if (direct && total && direct.sessions / total >= 0.4) {
      out.push(item('short', '유입 측정', 'Direct 비중 점검: 출처가 누락된 링크 찾기',
        `최근 ${ga.days}일 세션 ${fmt(total)}건 중 Direct가 ${fmt(direct.sessions)}건(${Math.round(direct.sessions / total * 100)}%)입니다. 앱 안에서 열리는 SNS·메신저 링크는 UTM이 없으면 Direct로 잡힙니다. (40%는 자체 점검 기준)`,
        ['채널 프로필, 게시물, 메신저·문자·이메일로 보내는 링크에 UTM이 붙어 있는지 점검합니다.', 'UTM 적용 후 다음 달 Direct 비중과 채널별 세션 변화를 비교합니다.'],
        '마케팅', 'mid'));
    }
    const seen = new Set(ga.byPlatform.map(p => p.platform));
    const zero = chans.filter(c => !seen.has(c.platform));
    if (zero.length) {
      out.push(item('short', '유입 측정', '유입이 잡히지 않는 채널의 링크 점검',
        `등록 채널 중 GA4 상위 소스에 나타나지 않는 채널: ${zero.map(c => c.label).join(', ')} (최근 ${ga.days}일, 상위 100개 소스 기준)`,
        ['해당 채널 프로필과 최근 게시물에 사이트 링크가 실제로 걸려 있는지 확인합니다.', 'UTM을 붙여 다음 조회 때 구분되어 잡히는지 확인합니다.'],
        '마케팅', 'low'));
    }
  }
  return out;
}

// ---------- 사이트 진단 개선안 (감점이 큰 과제를 실행 단위로) ----------
const DEV = new Set(['https', 'http-redirect', 'robots', 'search-bots', 'sitemap', 'ttfb', 'html-size', 'viewport', 'lang', 'canonical', 'noindex', 'favicon', 'og', 'schema', 'broken', 'ai-bots', 'llms-txt', 'schema-org', 'schema-content', 'schema-faq', 'schema-invalid', 'naver-verify', 'yeti', 'naver-sitemap', 'rss', 'naver-og', 'ko-lang', 'charset', 'naver-mobile', 'iframe', 'naver-schema', 'faq-schema', 'breadcrumb', 'img-alt', 'alt-geo']);
const HIGH = new Set(['thin-content', 'qa-format', 'facts', 'keyword-coverage', 'question-headings', 'image-only-info', 'naver-content', 'text-ratio', 'ttfb', 'answer-length']);
const MID = new Set(['schema', 'schema-org', 'schema-content', 'schema-faq', 'faq-schema', 'naver-schema', 'breadcrumb', 'img-alt', 'alt-geo', 'h1', 'heading-structure', 'title', 'description', 'dup-title', 'viewport', 'naver-mobile', 'eeat']);
function siteActions(auditResult, limit = 6) {
  if (!auditResult) return [];
  const seen = new Set(); const out = [];
  for (const p of auditResult.priorities) {
    // 같은 조치가 영역마다 중복되는 항목은 한 번만 낸다
    const dedupe = p.id.replace(/^(naver-|alt-)/, '').replace(/^faq-schema$/, 'schema-faq').replace(/^geo$/, 'img-alt').replace(/^question-headings$/, 'qa-format').replace(/^mobile$/, 'viewport');
    if (seen.has(dedupe)) continue; seen.add(dedupe);
    const effort = HIGH.has(p.id) ? 'high' : MID.has(p.id) ? 'mid' : 'low';
    out.push(item(effort === 'low' ? 'now' : effort === 'mid' ? 'short' : 'mid', `사이트 (${p.engine})`, p.label, p.detail, [p.fix],
      DEV.has(p.id) ? '개발·퍼블리싱' : '콘텐츠', effort, { basisLabel: p.basisLabel || '', lost: p.lost }));
    if (out.length >= limit) break;
  }
  return out;
}

function plan(site, data = {}) {
  const channel = channelActions(site, data.channels, data.ga4, data.audit);
  const siteItems = siteActions(data.audit);
  const items = [...channel, ...siteItems].sort((a, b) => a.order - b.order);
  return {
    items, channelItems: channel.sort((a, b) => a.order - b.order), siteItems,
    counts: { now: items.filter(i => i.when === 'now').length, short: items.filter(i => i.when === 'short').length, mid: items.filter(i => i.when === 'mid').length },
    note: '수집된 데이터에서 확인된 사실만을 근거로 만든 실행 목록입니다. 담당·난이도·시기는 일반적인 실무 기준으로 붙인 참고값이며, 기대 효과를 수치로 보장하지 않습니다. 적용 후 재진단과 GA4 데이터로 변화를 확인하세요.'
  };
}

module.exports = { plan, channelActions, siteActions, utmUrl };
