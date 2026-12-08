// 등급 근거·경쟁사 비교·보완 방안·운영 제안의 HTML 조각. 분석 화면과 공유 리포트(PDF)가 같은 내용을 쓴다.
// 바깥 카드·제목은 호출하는 쪽이 감싼다. 모든 텍스트는 esc로 이스케이프한다.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ST = { pass: ['pass', '양호'], warn: ['warn', '주의'], fail: ['fail', '개선'] };
const st = (s) => `<span class="st ${(ST[s] || ['off'])[0]}">${(ST[s] || [0, '-'])[1]}</span>`;
const list = (arr, cls = 'steps') => (arr && arr.length ? `<ul class="${cls}">${arr.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
const PRI = { 1: ['now', '높음'], 2: ['short', '중간'], 3: ['mid', '낮음'] };

// ---------- 등급 판정 근거 ----------
function grade(gi) {
  if (!gi) return '<div class="note">진단 결과가 없습니다.</div>';
  const triggered = gi.gates.filter(g => g.triggered);
  let h = `<div class="gradebox"><div class="gb g-${esc(gi.grade)}">${esc(gi.grade)}</div><div><div class="lbl">${esc(gi.label)} · 종합 ${gi.overall}점</div><p>${esc(gi.summary)}</p><p class="dt">${esc(gi.meaning)}</p><p class="fx">권장 대응: ${esc(gi.action)}</p></div></div>`;
  if (triggered.length) h += `<div class="note warn"><b>등급 상한 적용</b> ${triggered.map(g => `${esc(g.label)} → 최대 ${esc(g.cap)}등급. ${esc(g.reason)}`).join(' ')}</div>`;
  h += `<h4 class="mh">등급별 판정 기준</h4><table class="gtable"><thead><tr><th>등급 (점수 구간)</th><th>판정 조건</th><th>상태 의미 · 전형적 모습</th><th>권장 대응</th></tr></thead><tbody>${gi.criteria.map(c => `<tr class="${c.grade === gi.grade ? 'cur' : ''}"><td class="nowrap"><b>${esc(c.grade)} ${esc(c.label)}</b><div class="dt">${c.min}~${c.max}점</div>${c.grade === gi.grade ? '<div class="dt"><b>현재 등급</b></div>' : ''}</td><td>${esc(c.condition)}</td><td>${esc(c.meaning)}<div class="dt">${esc(c.typical)}</div></td><td>${esc(c.action)}</td></tr>`).join('')}</tbody></table>`;
  h += `<h4 class="mh">구간을 이렇게 나눈 이유</h4>${list(gi.cutoffReasons)}`;
  h += `<h4 class="mh">결격 조건 (점수와 관계없는 등급 상한)</h4><p class="dt">노출의 전제 조건이 깨져 있으면 다른 항목 점수가 높아도 실제 노출로 이어지지 않기 때문에 등급 상한을 둡니다.</p><table><thead><tr><th>조건</th><th>상한</th><th>이유</th><th>이번 진단</th></tr></thead><tbody>${gi.gates.map(g => `<tr><td>${esc(g.label)}</td><td class="nowrap">${esc(g.cap)}등급</td><td class="dt">${esc(g.reason)}</td><td class="nowrap">${g.triggered ? '<span class="st fail">해당</span>' : '<span class="st pass">해당 없음</span>'}</td></tr>`).join('')}</tbody></table>`;
  if (gi.next) {
    h += `<h4 class="mh">다음 등급(${esc(gi.next.grade)})까지</h4><p>${gi.next.grade}등급 구간은 ${gi.next.min}점부터이며 현재 ${gi.next.need}점이 부족합니다. ${gi.next.reachable ? '아래 항목을 순서대로 "양호"로 개선하면 계산상 다음 등급 구간에 들어갑니다.' : '아래 항목을 모두 개선해도 이번 진단 항목만으로는 다음 등급에 이르지 못합니다.'}</p>
<table><thead><tr><th>순서</th><th>개선 항목</th><th>영역</th><th>현재</th><th class="right">종합 점수 상승</th><th class="right">누적 종합 점수</th></tr></thead><tbody>${gi.next.steps.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.label)}</td><td class="nowrap">${esc(x.engineName)}</td><td>${st(x.status)}</td><td class="right">+${x.gain}</td><td class="right"><b>${x.after}</b></td></tr>`).join('')}</tbody></table><p class="meta">점수 계산식에 따른 변화이며, 실제 검색 노출 효과의 크기를 뜻하지 않습니다.${triggered.length ? ' 결격 항목을 먼저 해소해야 상한이 풀립니다.' : ''}</p>`;
  } else h += '<p class="meta">최고 등급 구간입니다.</p>';
  return h;
}

// ---------- 경쟁사 비교 ----------
function compare(cmp, site) {
  if (!cmp) return `<div class="note">등록된 경쟁사가 없거나 아직 비교하지 않았습니다. 프로젝트 설정 또는 대시보드에서 경쟁사 사이트 주소를 입력하면 자사와 같은 기준으로 진단해 비교합니다.</div>`;
  if (!cmp.ok) return `<div class="note warn">${esc(cmp.note)} ${(cmp.competitors || []).filter(c => !c.ok).map(c => `${esc(c.name)}: ${esc(c.error)}`).join(' / ')}</div>`;
  const own = cmp.sites[0]; const E = [['seo', 'SEO'], ['geo', 'GEO'], ['naver', '네이버'], ['aeo', 'AEO']];
  const sign = (v) => (v > 0 ? '+' : '') + v;
  let h = `<div class="note">${esc(cmp.method.note)}</div>`;
  h += `<div class="kgrid"><div class="kc"><b>${cmp.rank} / ${cmp.sites.length}</b><span>자사 순위 (공통 항목 기준)</span></div><div class="kc"><b>${own.overall}</b><span>자사 종합</span></div><div class="kc"><b>${cmp.compAvg.overall}</b><span>경쟁사 평균</span></div><div class="kc"><b class="${cmp.diff < 0 ? 'neg' : 'pos'}">${sign(cmp.diff)}</b><span>경쟁사 평균 대비</span></div></div>`;
  h += `<table class="scores"><thead><tr><th>사이트</th><th class="right">종합</th>${E.map(([, l]) => `<th class="right">${l}</th>`).join('')}<th class="right">단독 진단 등급</th></tr></thead><tbody>${cmp.sites.map(s => `<tr class="${s.own ? 'cur' : ''}"><td><b>${esc(s.name)}</b>${s.own ? ' <span class="st info">자사</span>' : ''}<div class="dt">${esc(s.url)}</div></td><td class="right"><b>${s.overall}</b></td>${E.map(([k]) => `<td class="right">${s.engines[k]}</td>`).join('')}<td class="right">${esc(s.grade)}</td></tr>`).join('')}<tr><td class="dt">경쟁사 평균</td><td class="right">${cmp.compAvg.overall}</td>${E.map(([k]) => `<td class="right">${cmp.compAvg.engines[k]}</td>`).join('')}<td></td></tr></tbody></table>`;
  h += `<h4 class="mh">종합 진단 의견</h4><ol class="opinion">${cmp.opinion.map(o => `<li>${esc(o)}</li>`).join('')}</ol>`;
  const maxGap = Math.max(1, ...cmp.catGaps.map(c => Math.abs(c.gap)));
  h += `<h4 class="mh">격차 원인 영역</h4><p class="dt">경쟁사 평균과의 종합 점수 차이를 영역별로 나눈 값입니다. 양수는 경쟁사가 앞선 만큼, 음수는 자사가 앞선 만큼입니다.</p><table><tbody>${cmp.catGaps.map(c => `<tr><td>${esc(c.label)}</td><td style="width:45%"><div class="gapbar"><i class="${c.gap > 0 ? 'neg' : 'pos'}" style="width:${Math.round(Math.abs(c.gap) / maxGap * 100)}%"></i></div></td><td class="right nowrap ${c.gap > 0 ? 'neg' : 'pos'}">${c.gap > 0 ? `경쟁사 +${c.gap}` : c.gap < 0 ? `자사 +${Math.abs(c.gap)}` : '차이 없음'}</td></tr>`).join('')}</tbody></table>`;
  if (cmp.deficits.length) {
    h += `<h4 class="mh">경쟁사 대비 부족한 항목 (영향이 큰 순)</h4>`;
    h += cmp.deficits.map((r, i) => `<div class="cmp-item"><div class="ci-head"><span class="ci-no">${i + 1}</span><b>${esc(r.label)}</b> <span class="dt">${esc(r.engineName)}</span>${r.basisLabel ? ` <span class="bz ${esc(r.basis)}">${esc(r.basisLabel)}</span>` : ''}<span class="ci-gap">종합 점수 영향 ${r.contrib > 0 ? '-' + r.contrib : r.contrib}점</span></div>
<div class="ci-grid"><div><div class="ci-k">자사 현황</div>${st(r.own.status)} <span class="dt">${esc(r.own.detail)}</span></div><div><div class="ci-k">경쟁사 현황</div>${r.comps.map(c => `<div>${st(c.status)} <b>${esc(c.name)}</b> <span class="dt">${esc(c.detail)}</span></div>`).join('')}</div></div>
<div class="ci-k">왜 중요한가</div><p>${esc(r.impact)} 경쟁사 ${r.ahead.length}곳(${esc(r.ahead.join(', '))})이 자사보다 앞서 있어, 같은 검색어·질문에서 이 요소를 근거로 경쟁사가 먼저 노출·인용될 여지가 있습니다.</p>
<div class="ci-k">권장 조치</div><p class="fx">${esc(r.fix)}</p></div>`).join('');
  } else h += '<div class="note">공통 비교 항목에서 경쟁사가 자사보다 앞선 항목이 없습니다.</div>';
  if (cmp.commonGaps.length) h += `<h4 class="mh">선점 기회: 경쟁사도 갖추지 못한 항목</h4><table><tbody>${cmp.commonGaps.map(r => `<tr><td class="nowrap">${st(r.own.status)}</td><td><b>${esc(r.label)}</b> <span class="dt">${esc(r.engineName)}</span><div class="dt">${esc(r.impact)}</div><div class="fx">조치: ${esc(r.fix)}</div></td></tr>`).join('')}</tbody></table>`;
  if (cmp.strengths.length) h += `<h4 class="mh">자사가 앞선 항목</h4><table><tbody>${cmp.strengths.map(r => `<tr><td class="nowrap">${st(r.own.status)}</td><td><b>${esc(r.label)}</b> <span class="dt">${esc(r.engineName)}</span><div class="dt">경쟁사: ${r.comps.map(c => `${esc(c.name)} ${(ST[c.status] || [0, '-'])[1]}`).join(', ')}</div></td></tr>`).join('')}</tbody></table>`;
  const names = cmp.sites.slice(1).map(s => s.name);
  h += `<h4 class="mh">현황 지표 비교</h4><div class="tscroll"><table class="mtable"><thead><tr><th>지표</th><th>자사</th>${names.map(n => `<th>${esc(n)}</th>`).join('')}<th>해석</th></tr></thead><tbody>${cmp.metrics.map(m => `<tr><td><b>${esc(m.label)}</b><div class="dt">${esc(m.why)}</div></td><td><b>${esc(m.own)}</b></td>${m.comps.map(c => `<td>${esc(c.value)}</td>`).join('')}<td class="dt">${esc(m.insight)}</td></tr>`).join('')}</tbody></table></div>`;
  if (cmp.keywords.length) h += `<h4 class="mh">키워드별 콘텐츠 보유 비교</h4><table><thead><tr><th>키워드</th><th>자사</th>${names.map(n => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${cmp.keywords.map(k => `<tr class="${k.behind.length ? 'warnrow' : ''}"><td><b>${esc(k.keyword)}</b></td><td>${esc(k.own)}</td>${k.comps.map(c => `<td>${esc(c.value)}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="meta">같은 판정 규칙(타이틀·H1·본문·질문형 소제목에 키워드 포함 여부)으로 각 사이트의 수집 페이지를 확인한 결과입니다.</p>`;
  const failed = cmp.competitors.filter(c => !c.ok);
  h += `<ul class="meta">${cmp.method.limits.map(x => `<li>${esc(x)}</li>`).join('')}${failed.map(c => `<li>진단 실패로 제외: ${esc(c.name)} (${esc(c.error)})</li>`).join('')}<li>비교 시각: ${esc(String(cmp.comparedAt).replace('T', ' ').slice(0, 16))} UTC</li></ul>`;
  return h;
}

// ---------- 보완 방안: 콘텐츠 노출 실행안 ----------
function content(cp) {
  let h = `<p>${esc(cp.goal)}</p><div class="note">${esc(cp.note)}</div>`;
  h += cp.items.length ? `<table class="plan"><thead><tr><th>우선순위</th><th>콘텐츠 (제목안) · 유형</th><th>근거</th><th>게시 채널</th></tr></thead><tbody>${cp.items.map(it => `<tr><td class="nowrap"><span class="wh ${PRI[it.priority][0]}">${PRI[it.priority][1]}</span></td><td><b>${esc(it.title)}</b><div class="dt">${esc(it.type)}</div>${it.url ? `<div class="dt"><a href="${esc(it.url)}" target="_blank" rel="noopener">원본 영상</a></div>` : ''}</td><td class="dt">${esc(it.evidence)}</td><td class="dt">${esc(it.channel)}</td></tr>`).join('')}</tbody></table>` : '<div class="note">진단에서 확인된 콘텐츠 공백이 없습니다. 키워드와 질문(프롬프트)을 등록하면 기획안이 만들어집니다.</div>';
  h += `<h4 class="mh">발행 일정 (제안)</h4><table><tbody>${cp.schedule.map(s => `<tr><td class="nowrap"><b>${esc(s.when)}</b></td><td>${esc(s.what)}</td></tr>`).join('')}</tbody></table>`;
  h += `<h4 class="mh">채널별 배포 방법</h4><table><tbody>${cp.distribution.map(x => `<tr><td class="nowrap"><b>${esc(x.channel)}</b></td><td>${esc(x.how)}</td></tr>`).join('')}</tbody></table>`;
  h += `<h4 class="mh">검색·AI 노출을 위한 작성 기준</h4>${list(cp.guide)}`;
  h += `<h4 class="mh">성과 지표</h4>${kpiTable(cp.kpis)}`;
  return h;
}

// ---------- 보완 방안: 기사 노출 실행안 ----------
function press(pp) {
  let h = `<p>${esc(pp.goal)}</p>`;
  h += `<div class="note ${pp.status.measured && !pp.status.count ? 'warn' : ''}"><b>현재 기사 노출</b> ${esc(pp.status.text)}</div>`;
  if (pp.press.length) h += `<ul class="steps">${pp.press.map(p => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a> <span class="dt">(${esc(p.platform)})</span></li>`).join('')}</ul>`;
  h += `<h4 class="mh">기사 소재안</h4><table class="plan"><thead><tr><th>보도 앵글</th><th>헤드라인 틀</th><th>활용 가능한 소재 (진단 데이터)</th><th>준비할 자료 · 적합 매체</th></tr></thead><tbody>${pp.angles.map(a => `<tr><td class="nowrap"><b>${esc(a.angle)}</b></td><td>${esc(a.headline)}</td><td class="dt">${a.material.length ? a.material.map(esc).join('<br>') : '-'}</td><td class="dt">${esc(a.need)}<div><b>매체</b> ${esc(a.media)}</div></td></tr>`).join('')}</tbody></table><p class="meta">${esc(pp.note)}</p>`;
  h += `<h4 class="mh">매체 전략</h4><table><tbody>${pp.media.map(m => `<tr><td class="nowrap"><b>${esc(m.type)}</b></td><td>${esc(m.purpose)}</td></tr>`).join('')}</tbody></table>${list(pp.facts, 'steps dt')}`;
  h += `<h4 class="mh">검색·AI 인용을 고려한 기사 작성 기준</h4>${list(pp.guide)}`;
  h += `<h4 class="mh">배포 후 연계</h4>${list(pp.after)}`;
  h += `<h4 class="mh">진행 일정 (제안)</h4><table><tbody>${pp.schedule.map(s => `<tr><td class="nowrap"><b>${esc(s.when)}</b></td><td>${esc(s.what)}</td></tr>`).join('')}</tbody></table><p class="dt">${esc(pp.cadence)}</p>`;
  h += `<h4 class="mh">준수 사항</h4>${list(pp.compliance)}`;
  return h;
}

// ---------- 검색엔진 최적화 실행 (SEO/GEO) 운영 제안 ----------
function operation(op) {
  let h = `<h4 class="mh" style="margin-top:0">운영 목적</h4><div class="kgrid">${op.purposes.map(p => `<div class="kc"><b class="sm">${esc(p.title)}</b><span>${esc(p.desc)}</span></div>`).join('')}</div>`;
  h += `<h4 class="mh">운영 범위</h4><table><thead><tr><th>범위</th><th>대상</th><th>현재 상태 (이번 진단)</th><th>운영 초점</th></tr></thead><tbody>${op.scope.map(s => `<tr><td class="nowrap"><b>${esc(s.name)}</b></td><td class="dt">${esc(s.targets)}</td><td>${esc(s.status)}</td><td class="dt">${esc(s.focus)}</td></tr>`).join('')}</tbody></table>`;
  for (const [g, label] of [['SEO', '① SEO'], ['GEO', '② GEO']]) {
    h += `<h4 class="mh">주요 업무 ${label}</h4><table class="plan"><thead><tr><th>업무</th><th>세부 내용</th><th>현재 진단 결과</th><th>산출물 · 주기</th></tr></thead><tbody>${op.tasks.filter(t => t.group === g).map(t => `<tr><td><b>${esc(t.task)}</b></td><td class="dt">${esc(t.detail)}</td><td>${esc(t.current)}</td><td class="dt">${esc(t.output)}<div><b>주기</b> ${esc(t.cycle)}</div></td></tr>`).join('')}</tbody></table>`;
  }
  h += `<h4 class="mh">월간 운영 사이클</h4><table><tbody>${op.cycle.map(c => `<tr><td class="nowrap"><b>${esc(c.week)}</b></td><td>${esc(c.work)}</td></tr>`).join('')}</tbody></table>`;
  h += `<h4 class="mh">성과 지표 (KPI)</h4>${kpiTable(op.kpis)}<p class="meta">${esc(op.note)}</p>`;
  return h;
}

function kpiTable(kpis) {
  return `<table><thead><tr><th>지표</th><th>현재</th><th>목표</th><th>측정 도구</th></tr></thead><tbody>${kpis.map(k => `<tr><td><b>${esc(k.kpi)}</b></td><td>${esc(k.current)}</td><td>${esc(k.target)}</td><td class="dt">${esc(k.tool)}</td></tr>`).join('')}</tbody></table>`;
}

// 두 화면이 같이 쓰는 스타일 (리포트는 <style>에, 앱은 styles.css에 같은 규칙을 둔다)
const CSS = `
.gradebox{display:flex;gap:16px;align-items:flex-start;margin-bottom:10px}.gradebox p{margin:4px 0}
.gb{flex:0 0 64px;height:64px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:800;color:#fff;background:#6b7280}
.gb.g-A{background:#16a34a}.gb.g-B{background:#65a30d}.gb.g-C{background:#d97706}.gb.g-D{background:#ea580c}.gb.g-F{background:#dc2626}
tr.cur td{background:#eef2ff}tr.warnrow td{background:#fffbeb}
.kgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:10px 0}.kc{background:#f8fafc;border:1px solid #e5e7eb;border-radius:10px;padding:12px}
.kc b{display:block;font-size:24px;line-height:1.2}.kc b.sm{font-size:14px;margin-bottom:4px}.kc span{color:#6b7280;font-size:12.5px}
.neg{color:#b91c1c}.pos{color:#15803d}
.gapbar{height:10px;background:#f1f5f9;border-radius:999px;overflow:hidden}.gapbar i{display:block;height:100%}.gapbar i.neg{background:#f87171}.gapbar i.pos{background:#4ade80}
.cmp-item{border:1px solid #e5e7eb;border-left:4px solid #f87171;border-radius:10px;padding:12px 14px;margin:10px 0}.cmp-item p{margin:2px 0 8px}
.ci-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px}.ci-no{background:#111827;color:#fff;border-radius:999px;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;font-size:12px}
.ci-gap{margin-left:auto;font-size:12px;font-weight:700;color:#b91c1c}
.ci-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:8px}.ci-grid>div{background:#f8fafc;border-radius:8px;padding:8px 10px}
.ci-k{font-size:11.5px;font-weight:700;color:#475569;margin-bottom:3px}
.opinion li{margin:6px 0;line-height:1.6}
.bz{display:inline-block;font-size:11px;font-weight:600;padding:1px 7px;border-radius:5px;vertical-align:middle}.bz.official{background:#dcfce7;color:#166534}.bz.practice{background:#e0e7ff;color:#3730a3}.bz.research{background:#cffafe;color:#155e75}.bz.heuristic{background:#fef3c7;color:#92400e}.bz.proposed{background:#f3e8ff;color:#6b21a8}
.st.info{background:#e0e7ff;color:#3730a3}
.tscroll{overflow-x:auto}.right{text-align:right}.nowrap{white-space:nowrap}
@media(max-width:700px){.ci-grid{grid-template-columns:1fr}}
@media print{.cmp-item,.gradebox,.kc{break-inside:avoid}.tscroll{overflow:visible}}
`;

module.exports = { esc, grade, compare, content, press, operation, CSS };
