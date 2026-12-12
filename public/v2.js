/* Weplatform GEO V2 - 대시보드 확장, 프롬프트, 분석 탭, 콘텐츠 생성 (app.js의 window.WP 헬퍼를 사용) */
(() => {
  const W = window.WP; if (!W) return;
  const { $, $$, esc, api, toast, waitJob, progressBox, showFail, copyText, fmtDate, state } = W;
  const TECHS = ['AI PLUS', 'EPP', 'EDR', 'XDR', 'SOAR', '보안관제서비스(솔루션)', 'AI보안솔루션'];
  const RG = { kr: '국내', global: '해외', own: '자사' };
  const rgPill = (r) => `<span class="st ${r === 'kr' ? 'info' : r === 'own' ? 'pass' : 'warn'}">${RG[r] || '해외'}</span>`;
  const siteById = (id) => state.sites.find(s => s.id === id) || null;
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
  const heat = (v, mx) => `background:rgba(79,70,229,${(0.07 + 0.5 * (v / Math.max(1, mx))).toFixed(2)});color:${v / Math.max(1, mx) > 0.65 ? '#fff' : 'inherit'}`;
  async function job(path, box, label) { const upd = progressBox(box, label); const j = await api(path, { method: 'POST' }); await waitJob(j.jobId, upd); }

  // ---------- 기술 칩 (대시보드·프롬프트 공용) ----------
  function techChips(el, arr, onChange) {
    const draw = () => {
      const all = [...new Set([...TECHS, ...arr])];
      el.innerHTML = all.map(t => `<button type="button" class="chip ${arr.includes(t) ? 'sel' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('') + `<input type="text" class="tech-add" placeholder="직접 입력 후 Enter" style="max-width:180px;padding:4px 10px">`;
      $$('.chip', el).forEach(c => c.onclick = () => { const t = c.dataset.t, i = arr.indexOf(t); if (i >= 0) arr.splice(i, 1); else arr.push(t); if (onChange) onChange(arr); draw(); });
      $('.tech-add', el).onkeydown = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const v = e.target.value.trim(); if (v && !arr.includes(v)) { arr.push(v); if (onChange) onChange(arr); draw(); } };
    };
    draw();
  }

  // ======================= 대시보드 =======================
  async function dashboard(el) {
    if (!el) return;
    if (!state.sites.length) { el.innerHTML = '<div class="card empty">위에서 URL을 입력해 진단을 시작하면 경쟁사 도출·랜딩페이지 연결·GA4 예시를 사용할 수 있습니다.</div>'; return; }
    el.innerHTML = `<div class="card"><div class="row"><b>대상 사이트</b><select id="v2-site" style="max-width:360px">${state.sites.map(s => `<option value="${s.id}" ${s.id === state.siteId ? 'selected' : ''}>${esc(s.name)} · ${esc(s.advertiserName || '')}</option>`).join('')}</select><span class="small mut">아래 3개 섹션은 선택한 사이트 기준입니다.</span></div></div><div id="v2-dash-body"></div>`;
    $('#v2-site', el).onchange = (e) => { state.siteId = e.target.value; localStorage.setItem('siteId', state.siteId); drawDash(); };
    drawDash();
    async function drawDash() {
      const body = $('#v2-dash-body'); const site = siteById(state.siteId); if (!site) return;
      body.innerHTML = '<div class="progress"><div class="spinner"></div><span>불러오는 중...</span></div>';
      const v = await api(`/sites/${site.id}/v2`);
      if (!document.body.contains(body)) return; // 응답을 기다리는 사이 다른 화면으로 이동한 경우
      body.innerHTML = '<div id="d-comp"></div><div id="d-land"></div><div id="d-ga4"></div>';
      secCompetitors($('#d-comp'), site, v, drawDash); secLanding($('#d-land'), site, v, drawDash); secGa4($('#d-ga4'), site, v);
    }
  }

  // --- 잠재 경쟁사 도출 ---
  function secCompetitors(el, site, v, refresh) {
    const r = v.discover && v.discover.result; const reg = site.competitorSites || [];
    const list = (arr, title) => `<div><b>${title}</b> <span class="small mut">${arr.length}곳</span><table><tbody>${arr.map(c => `<tr><td><b>${esc(c.name)}</b> <span class="st ${c.source === 'ai' ? 'info' : 'off'}">${c.source === 'ai' ? 'AI 제시' : '검색 발견'}</span>${c.url ? `<div class="small"><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(hostOf(c.url))}</a></div>` : '<div class="small mut">주소 미확인</div>'}<div class="small mut">${esc(c.reason)}</div></td><td class="right nowrap"><button class="btn small" data-add='${esc(JSON.stringify({ name: c.name, url: c.url, region: c.region }))}'>${c.url ? '경쟁사 등록' : '이름만 등록'}</button></td></tr>`).join('') || '<tr><td class="mut">후보가 없습니다.</td></tr>'}</tbody></table></div>`;
    el.innerHTML = `<div class="card"><h3>잠재 경쟁사 도출 <span class="sp"><button class="btn primary small" id="disc">${r ? '다시 도출' : '경쟁사 도출 실행'}</button></span></h3>
      <p class="mut small" style="margin-top:0">입력한 키워드·기술(${esc([...(site.techs || []), ...(site.keywords || [])].slice(0, 6).join(', ') || '없음 — 기술/서비스를 선택하거나 프로젝트 설정에 키워드를 입력하세요')})로 검색한 결과와 ${v.aiAvailable ? 'AI 제시 후보' : '(AI 키 연동 시) AI 제시 후보'}를 합쳐 국내·글로벌 후보를 만듭니다.</p>
      <div class="chips" style="margin-bottom:8px"><span class="small mut">등록된 경쟁사</span> ${reg.map(c => `<span class="chip">${rgPill(c.region || 'global')} ${esc(c.name || hostOf(c.url))}</span>`).join('') || '<span class="small mut">없음</span>'}</div><div id="disc-prog"></div>
      ${r ? `<div class="note">${esc(r.method)}${r.aiError ? ' <br><b>AI 오류</b> ' + esc(r.aiError) : ''}${r.failedQueries ? ` <br>검색 ${r.failedQueries}건이 응답하지 않았습니다.` : ''}</div><div class="small mut">도출 ${fmtDate(v.discover.createdAt)}</div><div class="grid g2" style="margin-top:8px">${list(r.kr, '🇰🇷 국내 후보')}${list(r.global, '🌐 해외 후보')}</div>` : ''}</div>`;
    $('#disc', el).onclick = async () => { try { await job(`/sites/${site.id}/discover`, $('#disc-prog', el), '경쟁사 후보 검색 중...'); await refresh(); } catch (e) { showFail($('#disc-prog', el), '도출 실패', e.message); } };
    $$('[data-add]', el).forEach(b => b.onclick = async () => { try { const it = JSON.parse(b.dataset.add); const j = await api(`/sites/${site.id}/competitors/add`, { method: 'POST', body: { items: [it] } }); toast(j.added ? '경쟁사로 등록했습니다.' : '이미 등록되어 있거나 상한(6곳)입니다.'); await W.loadSites(); refresh(); } catch (e) { toast(e.message, true); } });
  }

  // --- 랜딩페이지 허브 ---
  function secLanding(el, site, v, refresh) {
    const r = v.landings && v.landings.result;
    let items = (site.adItems && site.adItems.length ? site.adItems : (site.techs || []).map(t => ({ name: t + ' 광고', keywords: [], landing: '' }))).map(x => ({ ...x }));
    const pages = r ? r.pages : [];
    const urls = [site.url, ...(site.urls || [])];
    const res = (name) => r && r.items.find(x => x.name === name);
    const row = (it, i) => { const m = res(it.name); const chosen = it.landing || (m && m.auto) || ''; const p = pages.find(x => x.url === chosen);
      const sc = m && m.scores.find(x => x.url === chosen);
      return `<tr><td style="min-width:150px"><input type="text" data-an="${i}" value="${esc(it.name)}" placeholder="광고 항목명"><input type="text" data-ak="${i}" value="${esc((it.keywords || []).join(', '))}" placeholder="키워드(선택)" style="margin-top:4px"></td>
        <td><select data-al="${i}"><option value="">${m && m.auto ? '자동: ' + esc(hostOf(m.auto) + new URL(m.auto).pathname) : '자동 (수집 후 결정)'}</option>${urls.map(u => `<option value="${esc(u)}" ${it.landing === u ? 'selected' : ''}>${esc(hostOf(u) + (new URL(u).pathname === '/' ? '' : new URL(u).pathname))}</option>`).join('')}</select></td>
        <td>${m ? (chosen ? `<b>${sc ? sc.score : 0}%</b>${!it.landing && m.auto ? ' <span class="st pass">자동</span>' : it.landing ? ' <span class="st info">수동</span>' : ''}` : '<span class="st fail">일치 랜딩 없음</span>') : '-'}</td>
        <td>${p && p.ok ? `<div>인용 준비도 <b>${p.readiness.score}</b> · 페이지 ${p.pageScore}</div><div class="small">${p.ga4.tag ? '<span class="st pass">GA4 태그</span>' : '<span class="st fail">GA4 태그 없음</span>'} ${p.forms ? `<span class="st info">폼 ${p.forms}</span>` : '<span class="st off">폼 없음</span>'}</div>` : '-'}</td>
        <td class="small">${p && p.ok ? esc(p.readiness.items.filter(x => !x.ok).slice(0, 2).map(x => x.tip).join(' / ')) || '양호' : ''}</td>
        <td><button class="btn small danger" data-ad="${i}">삭제</button></td></tr>`; };
    el.innerHTML = `<div class="card"><h3>랜딩페이지 허브 — 광고 항목별 랜딩 연결·분석 <span class="sp"><button class="btn small" id="l-fromtech">기술에서 광고 항목 가져오기</button> <button class="btn small" id="l-add">+ 광고 항목</button></span></h3>
      <p class="mut small" style="margin-top:0">흩어진 랜딩페이지(대표 URL 포함 최대 5개)를 한 곳에 모읍니다. 광고 항목(예: "EDR 광고")의 이름·키워드가 가장 잘 맞는 랜딩페이지를 자동으로 연결하고 각 랜딩을 진단합니다. 연결은 직접 바꿀 수 있습니다.</p>
      <label>랜딩 URL — 대표 URL은 고정, 추가 랜딩은 줄바꿈으로 입력 (최대 4개)<textarea id="l-urls" style="min-height:64px" placeholder="https://example.com/edr&#10;https://example.com/xdr">${esc((site.urls || []).join('\n'))}</textarea></label>
      <div class="small mut">대표: ${esc(site.url)}</div>
      <div class="tscroll" style="margin-top:10px"><table class="wide-t"><thead><tr><th>광고 항목</th><th>연결 랜딩</th><th>일치도</th><th>랜딩 진단</th><th>개선 제안</th><th></th></tr></thead><tbody>${items.map(row).join('') || '<tr><td colspan="6" class="mut">광고 항목이 없습니다. "기술에서 가져오기" 또는 "+ 광고 항목"을 누르세요.</td></tr>'}</tbody></table></div>
      <div class="row" style="margin-top:10px"><button class="btn primary" id="l-run">랜딩 수집·자동 연결·분석</button><span class="small mut">저장 후 실행합니다. 페이지당 수 초 걸립니다.</span></div><div id="l-prog"></div>
      ${r ? `<div class="note">${esc(r.method)}</div><div class="small mut">분석 ${fmtDate(v.landings.createdAt)}</div>
      <h4 class="mh">수집한 랜딩페이지 (${pages.length})</h4><div class="tscroll"><table class="wide-t"><thead><tr><th>URL · 제목</th><th>인용 준비도</th><th>페이지 점수</th><th>GA4 태그</th><th>폼 항목</th></tr></thead><tbody>${pages.map(p => p.ok ? `<tr><td><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title || p.url)}</a><div class="small mut">${esc(p.url)}</div></td><td>${W.scorePill(p.readiness.score)}</td><td>${W.scorePill(p.pageScore)}</td><td>${p.ga4.tag ? `<span class="st pass">있음</span> <span class="small">${esc(p.ga4.id || p.ga4.gtm || '')}</span>` : '<span class="st fail">없음</span>'}</td><td class="small">${p.fields.length ? esc(p.fields.map(f => f.name).join(', ')) : '-'}</td></tr>` : `<tr><td>${esc(p.url)}</td><td colspan="4"><span class="st fail">수집 실패</span> ${esc(p.error)}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
    const readItems = () => { $$('[data-an]', el).forEach(i => { items[+i.dataset.an].name = i.value.trim(); }); $$('[data-ak]', el).forEach(i => { items[+i.dataset.ak].keywords = i.value.split(/[,\n]/).map(x => x.trim()).filter(Boolean); }); $$('[data-al]', el).forEach(i => { items[+i.dataset.al].landing = i.value; }); };
    const save = async () => { readItems(); await api(`/sites/${site.id}/v2-settings`, { method: 'PUT', body: { adItems: items.filter(x => x.name), landingUrls: $('#l-urls', el).value } }); await W.loadSites(); };
    $('#l-add', el).onclick = async () => { readItems(); items.push({ name: '', keywords: [], landing: '' }); await save().catch(() => {}); refresh(); };
    $('#l-fromtech', el).onclick = async () => { readItems(); const have = new Set(items.map(x => x.name)); (site.techs || []).forEach(t => { if (!have.has(t + ' 광고')) items.push({ name: t + ' 광고', keywords: [], landing: '' }); }); if (!(site.techs || []).length) toast('선택된 기술이 없습니다. 위 입력창에서 기술을 선택하고 진단한 뒤 사용하세요.', true); await save(); refresh(); };
    $$('[data-ad]', el).forEach(b => b.onclick = async () => { readItems(); items.splice(+b.dataset.ad, 1); await save(); refresh(); });
    $$('[data-al]', el).forEach(s => s.onchange = async () => { try { await save(); refresh(); } catch (e) { toast(e.message, true); } });
    $('#l-run', el).onclick = async () => { try { await save(); await job(`/sites/${site.id}/landings`, $('#l-prog', el), '랜딩페이지 수집 중...'); toast('랜딩 분석 완료'); refresh(); } catch (e) { showFail($('#l-prog', el), '랜딩 분석 실패', e.message); } };
  }

  // --- GA4 구현 예시 ---
  const GF = [
    { k: 'email', l: '이메일', rule: 'v=>/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(v)', type: 'text', test: v => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) },
    { k: 'name', l: '이름', rule: 'v=>v.trim().length>=2', type: 'text', test: v => v.trim().length >= 2 },
    { k: 'job', l: '직무', rule: 'v=>v!==""', type: 'sel', opts: ['개발', '보안', '마케팅', '경영/기획', '기타'], test: v => v !== '' },
    { k: 'type', l: '유형', rule: 'v=>v!==""', type: 'sel', opts: ['기업', '기관', '스타트업', '개인'], test: v => v !== '' },
    { k: 'when', l: '시기', rule: 'v=>v!==""', type: 'sel', opts: ['즉시', '1개월 내', '3개월 내', '검토 중'], test: v => v !== '' },
    { k: 'phone', l: '연락처', rule: 'v=>/^[0-9-]{9,13}$/.test(v)', type: 'text', test: v => /^[0-9-]{9,13}$/.test(v) },
    { k: 'company', l: '회사명', rule: 'v=>v.trim().length>=2', type: 'text', test: v => v.trim().length >= 2 }];
  function ga4Code(id, formId, sel) {
    const f = GF.filter(x => sel.includes(x.k));
    return `<!-- 1) GA4 기본 태그 (이미 설치되어 있으면 생략) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>
window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
gtag('js',new Date());gtag('config','${id}');

// 2) 랜딩폼 항목 입력 정확도 트래킹 (입력 값은 전송하지 않음 — 개인정보 보호)
(function(){
  var form=document.querySelector('#${formId}'); if(!form) return;
  var rules={
${f.map(x => `    ${x.k}: ${x.rule}`).join(',\n')}
  };
  var labels={${f.map(x => `${x.k}:'${x.l}'`).join(', ')}};
  function check(n){var el=form.elements[n];return !!(el&&rules[n](el.value));}
  Object.keys(rules).forEach(function(n){
    var el=form.elements[n]; if(!el) return;
    el.addEventListener('blur',function(){
      if(!el.value) return;
      gtag('event', check(n)?'form_field_valid':'form_field_invalid',
        {form_id:'${formId}', field_name:n, field_label:labels[n]});
    });
  });
  form.addEventListener('submit',function(){
    var bad=Object.keys(rules).filter(function(n){return !check(n)}), total=Object.keys(rules).length;
    gtag('event','form_submit_attempt',{form_id:'${formId}',
      fields_valid:(total-bad.length)+'/'+total, fields_invalid:bad.join(',')});
    if(!bad.length) gtag('event','generate_lead',{form_id:'${formId}'});
  });
})();
</script>

<!-- GA4 관리 > 맞춤 정의 > 맞춤 측정기준(이벤트 범위)에 field_name, fields_invalid 를 등록하면 항목별 분석이 가능합니다 -->`;
  }
  function secGa4(el, site, v) {
    const r = v.landings && v.landings.result; const found = r && r.pages.find(p => p.ok && p.ga4.id);
    let sel = ['email', 'name', 'job', 'type', 'when']; let gid = (found && found.ga4.id) || 'G-XXXXXXXXXX';
    el.innerHTML = `<div class="card"><h3>GA4 연동 구현 예시 — 랜딩폼 항목 입력 정확도 트래킹</h3>
      <p class="mut small" style="margin-top:0">폼의 각 항목(이메일·이름·직무·유형·시기 등)을 <b>올바르게 입력했는지</b>를 GA4 이벤트로 보내 어느 항목에서 이탈·오류가 나는지 봅니다. 입력 <u>값</u>은 보내지 않고 유효 여부와 오류 항목명만 보냅니다(개인정보 보호).</p>
      <div class="grid g2"><div><label>GA4 측정 ID ${found ? `<span class="st pass">랜딩에서 ${esc(found.ga4.id)} 발견</span>` : ''}</label><input type="text" id="g-id" value="${esc(gid)}"><label style="margin-top:8px">폼 ID(HTML form의 id)</label><input type="text" id="g-form" value="lead-form">
        <label style="margin-top:8px">추적할 폼 항목</label><div class="chips" id="g-f"></div>
        <table class="small" style="margin-top:8px"><tbody><tr><td><code>form_field_valid / form_field_invalid</code></td><td>항목 입력 후(blur) 유효성</td></tr><tr><td><code>form_submit_attempt</code></td><td>제출 시 유효/무효 항목 수·목록</td></tr><tr><td><code>generate_lead</code></td><td>모든 항목 유효 시 리드 전환</td></tr></tbody></table>
        <pre class="snip" id="g-code" style="max-height:320px;overflow:auto;margin-top:8px"></pre><button class="btn small" id="g-copy">코드 복사</button></div>
        <div><label>동작 예시 (입력해 보세요)</label><div id="g-demo"></div><label style="margin-top:8px">GA4로 전송될 이벤트 (시뮬레이션, 실제 전송 아님)</label><div id="g-log" class="snip" style="height:180px;overflow:auto;background:#0b1226;color:#9fe3b4;border-radius:8px;padding:8px"><span class="mut">입력하면 여기에 이벤트가 쌓입니다…</span></div></div></div>
      <h4 class="mh">실제 수신 현황 (GA4 Data API)</h4><div id="g-live"></div></div>`;
    const redraw = () => { $('#g-code', el).textContent = ga4Code($('#g-id', el).value || 'G-XXXXXXXXXX', $('#g-form', el).value || 'lead-form', sel); };
    const chips = () => { $('#g-f', el).innerHTML = GF.map(x => `<button type="button" class="chip ${sel.includes(x.k) ? 'sel' : ''}" data-k="${x.k}">${x.l}</button>`).join(''); $$('#g-f .chip', el).forEach(c => c.onclick = () => { const k = c.dataset.k; sel = sel.includes(k) ? sel.filter(x => x !== k) : [...sel, k]; chips(); redraw(); demo(); }); };
    const log = (ev, p, bad) => { const l = $('#g-log', el); if (l.querySelector('.mut')) l.innerHTML = ''; const d = document.createElement('div'); if (bad) d.style.color = '#ff9d9d'; d.textContent = `${new Date().toLocaleTimeString('ko-KR')}  gtag('event','${ev}', ${JSON.stringify(p)})`; l.appendChild(d); l.scrollTop = l.scrollHeight; };
    const demo = () => { const f = GF.filter(x => sel.includes(x.k)); $('#g-demo', el).innerHTML = `<form id="g-dform" class="card" style="margin:0;background:#fafbff" novalidate>${f.map(x => `<label>${x.l}</label>${x.type === 'sel' ? `<select name="${x.k}"><option value="">선택</option>${x.opts.map(o => `<option>${o}</option>`).join('')}</select>` : `<input type="text" name="${x.k}" placeholder="${x.l}">`}`).join('')}<button class="btn primary" type="submit" style="margin-top:10px">제출 (데모)</button></form>`;
      const form = $('#g-dform', el); f.forEach(x => { const e = form.elements[x.k]; const h = () => { if (!e.value && x.type !== 'sel') return; const ok = x.test(e.value); log(ok ? 'form_field_valid' : 'form_field_invalid', { field_name: x.k, field_label: x.l }, !ok); }; e.addEventListener('blur', h); if (x.type === 'sel') e.addEventListener('change', h); });
      form.onsubmit = (e) => { e.preventDefault(); const bad = f.filter(x => !x.test(form.elements[x.k].value)); log('form_submit_attempt', { fields_valid: (f.length - bad.length) + '/' + f.length, fields_invalid: bad.map(x => x.k).join(',') }, bad.length > 0); if (!bad.length) log('generate_lead', { form_id: $('#g-form', el).value }); }; };
    $('#g-id', el).oninput = redraw; $('#g-form', el).oninput = redraw; $('#g-copy', el).onclick = (e) => copyText($('#g-code', el).textContent);
    chips(); redraw(); demo();
    const live = $('#g-live', el);
    if (!site.ga4PropertyId) live.innerHTML = '<div class="note">이 사이트에 GA4 속성 ID가 없습니다. <a href="#/settings">프로젝트 설정</a>에 속성 ID를 입력하고 <a href="#/integrations">연동 관리</a>에서 Google 계정을 연결하면, 위 이벤트가 실제로 들어오는지 여기서 확인합니다.</div>';
    else { live.innerHTML = `<div class="row"><span class="small mut">GA4 속성 ${esc(site.ga4PropertyId)} · 최근 28일</span><button class="btn small primary fixed" id="g-load">이벤트 수신 확인</button></div><div id="g-live-body"></div>`;
      $('#g-load', el).onclick = async () => { const b = $('#g-live-body', el); progressBox(b, 'GA4에서 불러오는 중...'); try { const { result: x } = await api(`/sites/${site.id}/ga4/form-events`); b.innerHTML = `<table><thead><tr><th>이벤트</th><th class="right">28일 건수</th></tr></thead><tbody>${Object.entries(x.counts).map(([k, n]) => `<tr><td><code>${k}</code></td><td class="right">${n.toLocaleString('ko-KR')}</td></tr>`).join('')}</tbody></table>${x.total ? '' : '<div class="note warn">수신된 이벤트가 없습니다. 위 코드를 랜딩폼에 적용했는지, 측정 ID가 맞는지 확인하세요(GA4는 반영까지 수 시간 걸릴 수 있습니다).</div>'}${x.byField ? `<b class="small">항목별 (field_name)</b><table><tbody>${x.byField.map(r => `<tr><td><code>${esc(r.eventName)}</code></td><td>${esc(r.field)}</td><td class="right">${r.eventCount}</td></tr>`).join('') || '<tr><td class="mut">데이터 없음</td></tr>'}</tbody></table>` : `<div class="note">${esc(x.byFieldNote)}</div>`}`; } catch (e) { b.innerHTML = `<div class="note warn">${esc(e.message)}</div>`; } }; }
  }

  // ======================= 프롬프트 =======================
  function prompts(el, site, refresh) {
    if (!el) return;
    const sel = [...(site.techs || [])];
    el.innerHTML = `<div class="card"><h3>기술별 프롬프트 자동 생성</h3><p class="mut small" style="margin-top:0">주요 기술/서비스를 선택하면 고객이 AI에게 실제로 물어볼 만한 질문(정의·추천·비교·도입·브랜드)을 기술별로 만듭니다. 선택한 항목만 아래 "등록된 프롬프트"에 추가됩니다.</p>
      <div class="chips" id="pt-chips"></div><div class="row" style="margin-top:10px"><input type="text" id="pt-brand" value="${esc(site.brand || '')}" placeholder="브랜드명 (브랜드 지명 질문에 사용)" style="max-width:260px"><button class="btn primary" id="pt-gen">기술별 프롬프트 생성</button></div><div id="pt-out"></div></div>`;
    techChips($('#pt-chips', el), sel);
    $('#pt-gen', el).onclick = async () => {
      if (!sel.length) return toast('기술/서비스를 하나 이상 선택하세요.', true);
      const out = $('#pt-out', el);
      try {
        const j = await api('/prompts/techs', { method: 'POST', body: { techs: sel, brand: $('#pt-brand', el).value } });
        api(`/sites/${site.id}/v2-settings`, { method: 'PUT', body: { techs: sel } }).then(() => W.loadSites()).catch(() => {});
        const flat = []; j.groups.forEach(g => g.items.forEach(it => flat.push(it)));
        out.innerHTML = `<div style="margin-top:12px">${j.groups.map(g => `<h4 class="mh">${esc(g.tech)} <span class="chip">${g.items.length}개</span></h4><table><tbody>${g.items.map(it => `<tr><td style="width:30px"><input type="checkbox" checked data-i="${flat.indexOf(it)}"></td><td>${esc(it.text)}</td><td><span class="chip">${esc(it.category)}</span></td><td class="right"><button class="btn small" data-cp="${flat.indexOf(it)}">복사</button></td></tr>`).join('')}</tbody></table>`).join('')}
          <div class="row" style="margin-top:10px"><button class="btn primary" id="pt-add">선택 항목 프롬프트로 추가</button><button class="btn" id="pt-copy">전체 복사</button></div></div>`;
        $$('[data-cp]', out).forEach(b => b.onclick = () => copyText(flat[+b.dataset.cp].text));
        $('#pt-copy', out).onclick = () => copyText(flat.map(x => x.text).join('\n'));
        $('#pt-add', out).onclick = async () => { const chosen = $$('input[data-i]:checked', out).map(c => flat[+c.dataset.i]); await api('/prompts/bulk', { method: 'POST', body: { siteId: site.id, items: chosen.map(x => ({ text: x.text, category: x.category })) } }); toast(`${chosen.length}개 추가했습니다.`); refresh(); };
      } catch (e) { toast(e.message, true); }
    };
  }

  // ======================= 분석 =======================
  function regionFilter(list, region) { return list.filter(x => region === 'all' || x.region === 'own' || x.region === region); }
  const regionBar = (cur) => `<div class="chips" style="margin-bottom:10px">${[['all', '전체'], ['kr', '🇰🇷 국내'], ['global', '🌐 해외']].map(([k, l]) => `<button type="button" class="chip ${cur === k ? 'sel' : ''}" data-rg="${k}">${l}</button>`).join('')}</div>`;
  let REG = 'all';

  async function compareRegions(el, site, d) {
    if (!el) return;
    const cmp = d.compare && d.compare.result; const v = await api(`/sites/${site.id}/v2`);
    if (!document.body.contains(el)) return;
    const reg = site.competitorSites || [];
    const regEdit = reg.length ? `<div class="small" style="margin:6px 0">경쟁사 국내/해외 구분(자동 추정, 수정 가능): ${reg.map(c => `<span style="margin-right:10px">${esc(c.name || hostOf(c.url))} <select data-reg="${esc(hostOf(c.url))}" style="width:auto;padding:2px 6px"><option value="kr" ${c.region === 'kr' ? 'selected' : ''}>국내</option><option value="global" ${c.region !== 'kr' ? 'selected' : ''}>해외</option></select></span>`).join('')}</div>` : '';
    const draw = () => {
      if (!cmp || !cmp.ok) { el.innerHTML = `<div class="card" style="background:#fafbff"><h3>국내/해외 경쟁사 현황 트래킹</h3>${regEdit}<div class="note">경쟁사 비교를 실행하면 국내·해외로 나눈 점수 현황과 추이가 여기에 표시됩니다. 비교 후보는 대시보드의 "잠재 경쟁사 도출"에서 등록하세요.</div></div>`; bindReg(); return; }
      const rows = cmp.sites.map(s => ({ ...s, region: s.own ? 'own' : (s.region || 'global') }));
      const shown = regionFilter(rows, REG); const comps = shown.filter(s => !s.own); const own = rows.find(s => s.own);
      const avg = (arr) => arr.length ? Math.round(arr.reduce((a, s) => a + s.overall, 0) / arr.length * 10) / 10 : null;
      const hist = v.compareHistory || [];
      const trend = (name) => { const pts = hist.map(h => (h.sites.find(x => x.name === name) || {}).overall).filter(x => x != null); if (pts.length < 2) return '<span class="mut small">이력 1회</span>'; const w = 90, h = 26, mx = Math.max(100, ...pts); return `<svg width="${w}" height="${h}"><polyline fill="none" stroke="#4f46e5" stroke-width="2" points="${pts.map((p, i) => `${(i / (pts.length - 1)) * (w - 4) + 2},${h - (p / mx) * (h - 4) - 2}`).join(' ')}"/></svg>`; };
      const krA = avg(rows.filter(s => s.region === 'kr')), glA = avg(rows.filter(s => s.region === 'global'));
      el.innerHTML = `<div class="card" style="background:#fafbff"><h3>국내/해외 경쟁사 현황 트래킹 <span class="small mut" style="font-weight:400">공통 항목 기준 점수 · 비교 시점마다 이력이 쌓입니다(최근 5회)</span></h3>${regEdit}${regionBar(REG)}
        <div class="grid g4" style="margin-bottom:10px"><div class="kpi"><b>${own ? own.overall : '-'}</b><span>자사 점수</span></div><div class="kpi"><b>${krA == null ? '-' : krA}</b><span>국내 경쟁사 평균${krA != null && own ? ` (자사 ${own.overall - krA >= 0 ? '+' : ''}${Math.round((own.overall - krA) * 10) / 10})` : ''}</span></div><div class="kpi"><b>${glA == null ? '-' : glA}</b><span>해외 경쟁사 평균${glA != null && own ? ` (자사 ${own.overall - glA >= 0 ? '+' : ''}${Math.round((own.overall - glA) * 10) / 10})` : ''}</span></div><div class="kpi"><b>${comps.length}</b><span>표시 중인 경쟁사</span></div></div>
        <table><thead><tr><th>사이트</th><th>구분</th><th class="right">종합</th><th class="right">SEO</th><th class="right">GEO</th><th class="right">네이버</th><th class="right">AEO</th><th>추이</th></tr></thead><tbody>${shown.sort((a, b) => b.overall - a.overall).map(s => `<tr ${s.own ? 'class="cur"' : ''}><td><b>${esc(s.name)}</b></td><td>${rgPill(s.region)}</td><td class="right"><b>${s.overall}</b></td><td class="right">${s.engines.seo}</td><td class="right">${s.engines.geo}</td><td class="right">${s.engines.naver}</td><td class="right">${s.engines.aeo}</td><td>${trend(s.name)}</td></tr>`).join('')}</tbody></table></div>`;
      $$('[data-rg]', el).forEach(b => b.onclick = () => { REG = b.dataset.rg; draw(); });
      bindReg();
    };
    const bindReg = () => $$('[data-reg]', el).forEach(s => s.onchange = async () => { try { await api(`/sites/${site.id}/v2-settings`, { method: 'PUT', body: { competitorRegions: { [s.dataset.reg]: s.value } } }); toast('구분을 저장했습니다. 다음 비교부터 반영됩니다.'); await W.loadSites(); } catch (e) { toast(e.message, true); } });
    draw();
  }

  async function analysisTab(key, body, site, refresh) {
    body.innerHTML = '<div class="progress"><div class="spinner"></div><span>불러오는 중...</span></div>';
    let v; try { v = await api(`/sites/${site.id}/v2`); } catch (e) { body.innerHTML = `<div class="note warn">${esc(e.message)}</div>`; return; }
    if (!document.body.contains(body)) return;
    const head = (desc, path, label, btnLabel, extra) => `<div class="row" style="margin-bottom:10px"><div class="mut">${desc}</div>${extra || ''}<button class="btn primary fixed" id="v2run">${btnLabel}</button></div><div id="v2prog"></div>`;
    const bindRun = (path, label) => { $('#v2run', body).onclick = async () => { try { await job(path, $('#v2prog', body), label); toast('완료'); refresh(); } catch (e) { showFail($('#v2prog', body), '실행 실패', e.message); } }; };
    const bindRg = (redraw) => $$('[data-rg]', body).forEach(b => b.onclick = () => { REG = b.dataset.rg; redraw(); });

    if (key === 'citations') {
      const r = v.citations && v.citations.result;
      const draw = () => {
        let h = head('브랜드가 <b>뉴스·블로그·카페·웹사이트·체험단</b> 중 어디에서 언급되는지 경쟁사와 비교합니다 (검색 결과 표본 기준).', '', '', r ? '다시 수집' : '인용 채널 수집 실행');
        if (r) {
          const brands = regionFilter(r.brands, REG); const mx = Math.max(1, ...brands.flatMap(b => r.columns.map(c => b.counts[c])));
          const comp = brands.filter(b => !b.own); const own = brands.find(b => b.own);
          const gap = own && comp.length ? r.columns.map(c => [c, own.counts[c] - comp.reduce((a, b) => a + b.counts[c], 0) / comp.length]).sort((a, b) => a[1] - b[1])[0] : null;
          h += `<div class="note"><b>측정 방식과 한계</b> ${esc(r.method)}</div><div class="small mut">수집 ${fmtDate(v.citations.createdAt)}</div>${regionBar(REG)}<div class="tscroll"><table class="wide-t"><thead><tr><th>브랜드</th><th>구분</th>${r.columns.map(c => `<th class="right">${c}</th>`).join('')}<th class="right">합계</th><th class="right">확인한 결과</th></tr></thead><tbody>${brands.map(b => `<tr ${b.own ? 'class="cur"' : ''}><td><b>${esc(b.name)}</b></td><td>${rgPill(b.region)}</td>${r.columns.map(c => `<td class="right" style="${heat(b.counts[c], mx)}">${b.counts[c]}</td>`).join('')}<td class="right"><b>${b.total}</b></td><td class="right">${b.scanned}</td></tr>`).join('')}</tbody></table></div>
            ${gap ? `<p>💡 표시 중인 경쟁사 평균 대비 자사가 가장 약한 채널은 <b>${gap[0]}</b>입니다 (${Math.round(gap[1] * 10) / 10}건 차이).</p>` : ''}
            <details style="margin-top:8px"><summary>브랜드별 확인된 언급 예시</summary>${brands.map(b => `<h4 class="mh">${esc(b.name)}</h4>${b.examples.length ? `<table><tbody>${b.examples.map(x => `<tr><td class="nowrap">${esc(x.channel)}</td><td><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></td></tr>`).join('')}</tbody></table>` : '<div class="mut small">확인된 언급 없음</div>'}`).join('')}</details>`;
        } else h += '<div class="empty">아직 수집하지 않았습니다. 자사와 등록된 경쟁사 각각 검색 3회를 실행하므로 1~2분 걸립니다.</div>';
        body.innerHTML = h; bindRun(`/sites/${site.id}/analysis/citations`, '인용 채널 수집 중... (1~2분)'); bindRg(draw);
      }; draw();
    } else if (key === 'engines') {
      const r = v.engines && v.engines.result; const cit = v.citations && v.citations.result;
      const configured = v.engineStatus.filter(e => e.configured);
      const draw = () => {
        let h = head('같은 질문(등록된 프롬프트)을 <b>ChatGPT·Gemini·Claude·Perplexity·Grok</b>에 보내 자사·경쟁사가 얼마나 언급되는지 비교합니다. 카페·블로그는 검색 결과 표본(인용 채널 탭)에서 가져옵니다.', '', '', r ? '다시 실행' : 'AI 엔진 비교 실행');
        h += `<div class="chips" style="margin-bottom:10px">${v.engineStatus.map(e => `<span class="st ${e.configured ? 'pass' : 'off'}">${esc(e.label)} ${e.configured ? '연동됨' : '키 없음'}</span>`).join(' ')} <a class="small" href="#/integrations">API 키 등록 →</a></div>`;
        if (!configured.length) h += '<div class="note warn">연동된 AI 엔진이 없습니다. 연동 관리에서 최소 1개 엔진의 API 키를 등록하세요.</div>';
        if (r) {
          const brands = regionFilter(r.brands.map(b => ({ name: b, region: b === r.brand ? 'own' : (r.region[b] || 'global') })), REG);
          h += `<div class="note"><b>측정 방식과 한계</b> ${esc(r.method)}${r.skipped.length ? `<br><b>이번에 제외된 엔진(키 없음)</b> ${esc(r.skipped.join(', '))}` : ''}</div><div class="small mut">측정 ${fmtDate(v.engines.createdAt)} · 프롬프트 ${r.promptCount}개</div>${regionBar(REG)}
            <div class="tscroll"><table class="wide-t"><thead><tr><th>브랜드</th><th>구분</th>${r.engines.map(e => `<th class="right">${esc(e.label)}<div class="small mut" style="font-weight:400">${esc(e.model)}</div></th>`).join('')}<th class="right">카페*</th><th class="right">블로그*</th></tr></thead><tbody>${brands.map(b => { const cb = cit && cit.brands.find(x => x.name === b.name); return `<tr ${b.region === 'own' ? 'class="cur"' : ''}><td><b>${esc(b.name)}</b></td><td>${rgPill(b.region)}</td>${r.engines.map(e => { const m = r.matrix[b.name][e.id]; return `<td class="right" style="${m == null ? '' : heat(m, 100)}">${m == null ? '-' : m + '%'}</td>`; }).join('')}<td class="right">${cb ? cb.counts['카페'] : '-'}</td><td class="right">${cb ? cb.counts['블로그'] : '-'}</td></tr>`; }).join('')}</tbody></table></div><div class="small mut">AI 엔진 칸은 답변에 브랜드명이 등장한 질문 비율입니다. *카페·블로그는 검색 결과 표본의 언급 건수이며 AI 인용률이 아닙니다.${cit ? '' : ' (인용 채널 탭을 실행하면 표시됩니다)'}</div>
            <h4 class="mh">${esc(r.brand)}는 어디서·어떻게 언급되나</h4><div class="tscroll"><table class="wide-t"><thead><tr><th>엔진</th><th class="right">언급률</th><th class="right">평균 등장 순서</th><th class="right">도메인·출처 인용</th><th>답변 맥락 예시</th></tr></thead><tbody>${r.engines.map(e => { const o = r.own[e.id]; const ex = (o.forms || []).find(f => f.mentioned); return `<tr><td><b>${esc(e.label)}</b>${o.errors ? `<div class="small" style="color:#b91c1c">오류 ${o.errors}건: ${esc(o.errorMsg)}</div>` : ''}</td><td class="right">${o.rate == null ? '-' : o.rate + '%'}</td><td class="right">${o.avgPosition == null ? '-' : o.avgPosition + '번째'}</td><td class="right">${o.citedCount}/${o.valid}</td><td class="small">${ex ? `"${esc(ex.prompt)}" → …${esc(ex.context)}…` : '언급된 답변 없음'}</td></tr>`; }).join('')}</tbody></table></div>`;
        } else h += '<div class="empty">아직 실행하지 않았습니다. 프롬프트 최대 8개 × 연동된 엔진 수만큼 API를 호출하므로 비용이 발생하고 몇 분 걸릴 수 있습니다.</div>';
        body.innerHTML = h; bindRun(`/sites/${site.id}/analysis/engines`, 'AI 엔진에 질문 중... (수 분)'); bindRg(draw);
      }; draw();
    } else if (key === 'ckw') {
      const r = v.ckeywords && v.ckeywords.result;
      const draw = () => {
        let h = head('경쟁사 사이트가 제목·H1·H2·메타 keywords로 내세우는 문구(예: "해킹 방지 솔루션")를 모아 자사가 쓰고 있는지 비교합니다.', '', '', r ? '다시 수집' : '경쟁사 키워드 수집 실행');
        if (r) {
          const rows = r.keywords.filter(k => REG === 'all' || k.sites.some(s => s.region === REG));
          h += `<div class="note"><b>수집 방식과 한계</b> ${esc(r.method)}</div><div class="chips" style="margin-bottom:8px">${r.competitors.map(c => `<span class="st ${c.ok ? 'pass' : 'fail'}">${esc(c.name)} ${c.ok ? c.pages + '페이지' : '실패'}</span>`).join(' ')}</div>${regionBar(REG)}
            <div class="tscroll"><table class="wide-t"><thead><tr><th>문구</th><th>사용 경쟁사</th><th class="right">사용 수</th><th>자사</th></tr></thead><tbody>${rows.map(k => `<tr><td><b>${esc(k.phrase)}</b></td><td class="small">${k.sites.map(s => `${rgPill(s.region)} ${esc(s.name)}`).join(' ')}</td><td class="right">${k.sites.length}</td><td>${k.ownHas === 'phrase' ? '<span class="st pass">문구 사용</span>' : k.ownHas === 'text' ? '<span class="st warn">본문에만</span>' : '<span class="st fail">미사용 · 기회</span>'}</td></tr>`).join('') || '<tr><td colspan="4" class="mut">해당 지역의 수집된 문구가 없습니다.</td></tr>'}</tbody></table></div>`;
        } else h += '<div class="empty">아직 수집하지 않았습니다. 등록된 경쟁사 사이트가 있어야 합니다(대시보드 > 잠재 경쟁사 도출).</div>';
        body.innerHTML = h; bindRun(`/sites/${site.id}/analysis/ckeywords`, '경쟁사 문구 수집 중... (1~3분)'); bindRg(draw);
      }; draw();
    } else if (key === 'demand') {
      const r = v.demand && v.demand.result; let cur = 0;
      const draw = () => {
        let h = head('자사 주요 키워드(핵심 키워드·선택한 기술)의 <b>업종별 상대 수요</b>를 확인합니다.', '', '', r ? '다시 추정' : '업종별 수요 추정 실행');
        h += `<div class="note warn"><b>AI 추정치입니다.</b> ${r ? esc(r.method) : '실제 검색량 데이터가 아니라 Claude 모델이 일반 지식으로 추정한 상대 수요 지수입니다. 실측하려면 검색량 API(네이버 검색광고/데이터랩, Google Keyword Planner) 연동이 필요합니다.'}${v.aiAvailable ? '' : ' <b>Claude API 키가 필요합니다.</b>'}</div>`;
        if (r && r.keywords.length) {
          const k = r.keywords[Math.min(cur, r.keywords.length - 1)];
          h += `<label>키워드</label><select id="dem-k" style="max-width:360px;margin-bottom:10px">${r.keywords.map((x, i) => `<option value="${i}" ${i === cur ? 'selected' : ''}>${esc(x.keyword)}</option>`).join('')}</select><table><tbody>${k.industries.map(x => `<tr><td style="width:120px">${esc(x.industry)}</td><td><div class="bar"><i style="width:${x.index}%"></i></div></td><td style="width:44px"><b>${x.index}</b></td><td class="small mut">${esc(x.reason)}</td></tr>`).join('')}</tbody></table>${k.industries.length >= 2 ? `<p>💡 <b>${esc(k.keyword)}</b> 수요는 <b>${esc(k.industries[0].industry)}</b>, <b>${esc(k.industries[1].industry)}</b> 업종에서 상대적으로 높다고 추정됩니다.</p>` : ''}<div class="small mut">추정 ${fmtDate(v.demand.createdAt)}</div>`;
        }
        body.innerHTML = h; bindRun(`/sites/${site.id}/analysis/demand`, '업종별 수요 추정 중...');
        const dk = $('#dem-k', body); if (dk) dk.onchange = () => { cur = +dk.value; draw(); };
      }; draw();
    }
  }

  // ======================= 실행: 콘텐츠 자동 생성 =======================
  const loadImg = (f) => new Promise(r => { if (!f) return r(null); const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = URL.createObjectURL(f); });
  const cover = (ctx, img, W_, H, scale = 1) => { const s = Math.max(W_ / img.width, H / img.height) * scale, w = img.width * s, h = img.height * s; ctx.drawImage(img, (W_ - w) / 2, (H - h) / 2, w, h); };
  const wrap = (ctx, text, maxW) => { const out = []; String(text).split('\n').forEach(p => { let l = ''; for (const ch of p) { if (ctx.measureText(l + ch).width > maxW && l) { out.push(l); l = ch; } else l += ch; } out.push(l); }); return out; };
  const lines = (ctx, arr, x, y, lh) => { arr.forEach((l, i) => ctx.fillText(l, x, y + i * lh)); return y + arr.length * lh; };
  const FONT = "'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif";
  const SIZES = { '1:1 (1080×1080)': [1080, 1080], '4:5 (1080×1350)': [1080, 1350], '9:16 (1080×1920)': [1080, 1920], '16:9 (1920×1080)': [1920, 1080] };
  const IM = { t1: '해킹 방지, 이제 AI가 먼저 막습니다', t2: 'EDR·XDR 통합 보안으로 랜섬웨어 걱정 끝', foot: '', size: '1:1 (1080×1080)', img: null, color: '#4f46e5' };
  const VD = { steps: [{ img: null, t: '아직도 백신만 믿고 계신가요?' }, { img: null, t: '랜섬웨어는 백신을 피해 들어옵니다' }, { img: null, t: 'EDR이 의심 행동을 실시간으로 차단' }, { img: null, t: '지금 무료 진단을 신청하세요' }], cta: '', url: null };
  const BL = { topic: '', keyword: '', tech: '', brand: '', tone: '전문적' };

  function content(tab, box, site) {
    if (!site) { box.innerHTML = '<div class="card empty">등록된 사이트가 없습니다. 대시보드에서 URL을 입력해 사이트를 만드세요.</div>'; }
    if (tab === 'img') imageGen(box, site); else if (tab === 'vid') videoGen(box, site); else blogGen(box, site);
  }
  function imageGen(box, site) {
    if (site && !IM.foot) IM.foot = site.brand || '';
    box.innerHTML = `<div class="grid g2"><div class="card"><h3>이미지 생성</h3><p class="mut small" style="margin-top:0">큰 제목·중간 제목·참조 이미지로 광고/콘텐츠용 이미지를 만듭니다. 참조 이미지는 배경으로 쓰입니다.</p>
      <label>큰 제목</label><textarea id="i1" style="min-height:56px">${esc(IM.t1)}</textarea><label style="margin-top:8px">중간 제목</label><textarea id="i2" style="min-height:56px">${esc(IM.t2)}</textarea>
      <label style="margin-top:8px">하단 문구 (브랜드/CTA)</label><input type="text" id="i3" value="${esc(IM.foot)}"><div class="grid g2" style="margin-top:8px"><div><label>사이즈</label><select id="isz">${Object.keys(SIZES).map(s => `<option ${s === IM.size ? 'selected' : ''}>${s}</option>`).join('')}</select></div><div><label>포인트 색상</label><input type="color" id="icol" value="${IM.color}" style="height:38px;padding:2px"></div></div>
      <label style="margin-top:8px">참조 이미지 첨부</label><input type="file" id="iref" accept="image/*"><div class="row" style="margin-top:12px"><button class="btn primary" id="idl">PNG 저장</button><button class="btn" id="irm">참조 이미지 제거</button></div></div>
      <div class="card"><h3>미리보기</h3><canvas id="icv" style="width:100%;border:1px solid #e5e7eb;border-radius:8px"></canvas></div></div>`;
    const draw = () => { const [Wd, H] = SIZES[IM.size], cv = $('#icv', box), ctx = cv.getContext('2d'); cv.width = Wd; cv.height = H;
      if (IM.img) { cover(ctx, IM.img, Wd, H); ctx.fillStyle = 'rgba(8,14,40,.62)'; ctx.fillRect(0, 0, Wd, H); } else { const g = ctx.createLinearGradient(0, 0, Wd, H); g.addColorStop(0, '#0f1b3d'); g.addColorStop(1, IM.color); ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, H); }
      const m = Wd * 0.08, mw = Wd - m * 2, u = Math.min(Wd, H); ctx.textBaseline = 'top'; ctx.fillStyle = IM.color; ctx.fillRect(m, H * 0.18, u * 0.1, u * 0.012);
      ctx.fillStyle = '#fff'; ctx.font = `800 ${u * 0.085}px ${FONT}`; const y = lines(ctx, wrap(ctx, IM.t1, mw), m, H * 0.18 + u * 0.04, u * 0.105);
      ctx.fillStyle = '#dbe4ff'; ctx.font = `500 ${u * 0.042}px ${FONT}`; lines(ctx, wrap(ctx, IM.t2, mw), m, y + u * 0.03, u * 0.06);
      if (IM.foot) { ctx.fillStyle = '#fff'; ctx.font = `700 ${u * 0.034}px ${FONT}`; ctx.fillText(IM.foot, m, H - m - u * 0.034); } };
    const bind = (id, k) => { $(id, box).oninput = (e) => { IM[k] = e.target.value; draw(); }; };
    bind('#i1', 't1'); bind('#i2', 't2'); bind('#i3', 'foot'); bind('#icol', 'color'); $('#isz', box).onchange = (e) => { IM.size = e.target.value; draw(); };
    $('#iref', box).onchange = async (e) => { IM.img = await loadImg(e.target.files[0]); draw(); }; $('#irm', box).onclick = () => { IM.img = null; $('#iref', box).value = ''; draw(); };
    $('#idl', box).onclick = () => $('#icv', box).toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'geo-image.png'; a.click(); });
    draw();
  }
  function videoGen(box, site) {
    if (site && !VD.cta) VD.cta = site.brand ? site.brand + ' | 무료 진단 신청' : '무료 진단 신청';
    box.innerHTML = `<div class="grid g2"><div class="card"><h3>영상 생성 — 15초 숏폼 (9:16)</h3><p class="mut small" style="margin-top:0">1~4단계에 이미지와 대사를 넣으면 단계당 3.75초, 총 15초 세로 영상으로 만듭니다. 이미지가 없으면 배경색 화면에 대사만 표시됩니다.</p>
      ${VD.steps.map((s, i) => `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px"><b>${i + 1}단계</b> <span class="st ${s.img ? 'pass' : 'off'}" id="vs${i}">${s.img ? '이미지 첨부됨' : '이미지 없음'}</span><input type="file" accept="image/*" data-vi="${i}" style="margin:6px 0"><textarea data-vt="${i}" style="min-height:48px" placeholder="대사/자막">${esc(s.t)}</textarea></div>`).join('')}
      <label>마지막 단계 CTA 문구</label><input type="text" id="vcta" value="${esc(VD.cta)}"><div class="row" style="margin-top:12px"><button class="btn" id="vplay">▶ 미리보기</button><button class="btn primary" id="vrec">⏺ 15초 영상 생성 (WebM)</button></div><div id="vmsg" class="small mut" style="margin-top:6px"></div></div>
      <div class="card"><h3>미리보기</h3><canvas id="vcv" width="540" height="960" style="width:100%;max-width:300px;display:block;margin:auto;border-radius:8px"></canvas><div id="vout" style="margin-top:12px"></div></div></div>`;
    const cv = $('#vcv', box), ctx = cv.getContext('2d'), Wd = 540, H = 960, DUR = 15;
    const frame = (t) => { const i = Math.min(3, Math.floor(t / 3.75)), u = (t - i * 3.75) / 3.75, s = VD.steps[i];
      ctx.fillStyle = '#0b1226'; ctx.fillRect(0, 0, Wd, H);
      if (s.img) cover(ctx, s.img, Wd, H, 1 + 0.1 * u); else { const g = ctx.createLinearGradient(0, 0, Wd, H); g.addColorStop(0, '#0f1b3d'); g.addColorStop(1, ['#18285a', '#1d3b8f', '#4f46e5', '#0f1b3d'][i]); ctx.fillStyle = g; ctx.fillRect(0, 0, Wd, H); }
      const gr = ctx.createLinearGradient(0, H * 0.45, 0, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.78)'); ctx.fillStyle = gr; ctx.fillRect(0, H * 0.45, Wd, H * 0.55);
      ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = `700 22px ${FONT}`; ctx.fillText(`${i + 1} / 4`, 32, 40);
      ctx.fillStyle = '#fff'; ctx.font = `800 40px ${FONT}`; const ls = wrap(ctx, s.t, Wd - 64); ctx.globalAlpha = Math.min(1, u * 6); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 8; lines(ctx, ls, 32, H - 170 - ls.length * 54 + 54, 54); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      if (i === 3 && VD.cta) { ctx.fillStyle = '#4f46e5'; ctx.fillRect(32, H - 96, Wd - 64, 56); ctx.fillStyle = '#fff'; ctx.font = `700 24px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(VD.cta, Wd / 2, H - 80); ctx.textAlign = 'left'; }
      ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(0, H - 6, Wd, 6); ctx.fillStyle = '#4f46e5'; ctx.fillRect(0, H - 6, Wd * t / DUR, 6); };
    let raf = 0; const play = (onEnd) => { cancelAnimationFrame(raf); const t0 = performance.now(); const tick = (n) => { const t = (n - t0) / 1000; if (t >= DUR) { frame(DUR - 0.01); if (onEnd) onEnd(); return; } frame(t); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); };
    $$('[data-vi]', box).forEach(f => f.onchange = async (e) => { const i = +f.dataset.vi; VD.steps[i].img = await loadImg(e.target.files[0]); $('#vs' + i, box).textContent = VD.steps[i].img ? '이미지 첨부됨' : '이미지 없음'; $('#vs' + i, box).className = 'st ' + (VD.steps[i].img ? 'pass' : 'off'); frame(0.1 + i * 3.75); });
    $$('[data-vt]', box).forEach(t => t.oninput = () => { VD.steps[+t.dataset.vt].t = t.value; }); $('#vcta', box).oninput = (e) => { VD.cta = e.target.value; };
    $('#vplay', box).onclick = () => play();
    $('#vrec', box).onclick = () => {
      if (!window.MediaRecorder || !cv.captureStream) { $('#vmsg', box).textContent = '이 브라우저는 영상 녹화를 지원하지 않습니다. 최신 Chrome/Edge를 사용하세요.'; return; }
      const mt = ['video/webm;codecs=vp9', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)); const ch = []; let mr;
      try { mr = new MediaRecorder(cv.captureStream(30), { mimeType: mt, videoBitsPerSecond: 4e6 }); } catch (e) { $('#vmsg', box).textContent = '녹화 시작 실패: ' + e.message; return; }
      mr.ondataavailable = (e) => { if (e.data.size) ch.push(e.data); };
      mr.onstop = () => { const b = new Blob(ch, { type: 'video/webm' }); if (VD.url) URL.revokeObjectURL(VD.url); VD.url = URL.createObjectURL(b); $('#vmsg', box).textContent = '완료!'; $('#vout', box).innerHTML = `<video src="${VD.url}" controls style="width:100%;max-width:300px;display:block;margin:auto;border-radius:8px"></video><p class="small mut" style="text-align:center"><a href="${VD.url}" download="geo-shortform.webm">WebM 다운로드</a> · MP4가 필요하면 변환이 필요합니다</p>`; $('#vrec', box).disabled = false; };
      $('#vrec', box).disabled = true; $('#vmsg', box).textContent = '녹화 중… 15초'; mr.start(); play(() => mr.stop());
    };
    frame(0.1);
  }
  function blogGen(box, site) {
    if (site) { if (!BL.brand) BL.brand = site.brand || ''; if (!BL.keyword && (site.keywords || [])[0]) BL.keyword = site.keywords[0]; if (!BL.topic && BL.keyword) BL.topic = BL.keyword + ' 가이드'; }
    box.innerHTML = `<div class="grid g2"><div class="card"><h3>블로그 생성</h3><label>제목/주제</label><input type="text" id="b1" value="${esc(BL.topic)}"><label style="margin-top:8px">핵심 키워드</label><input type="text" id="b2" value="${esc(BL.keyword)}">
      <div class="grid g2" style="margin-top:8px"><div><label>기술/서비스</label><select id="b3"><option value="">(선택 안 함)</option>${[...new Set([...TECHS, ...((site && site.techs) || [])])].map(t => `<option ${t === BL.tech ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div><div><label>톤</label><select id="b5">${['전문적', '친근한', '간결한'].map(t => `<option ${t === BL.tone ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
      <label style="margin-top:8px">브랜드명</label><input type="text" id="b4" value="${esc(BL.brand)}"><button class="btn primary" id="bgo" style="margin-top:12px">블로그 생성</button><div id="bprog"></div>
      <p class="mut small">AI 검색(GEO)에 맞춰 한 줄 요약·목차·비교표·FAQ·FAQ 스키마(JSON-LD)를 갖춘 초안을 만듭니다. Claude API 키가 있으면 AI가 작성하고, 없으면 템플릿 초안을 만듭니다. [ ] 자리표시자는 실제 근거로 채워 넣으세요.</p></div>
      <div class="card"><h3>결과 (Markdown) <span class="sp"><span id="beng" class="st off"></span> <button class="btn small" id="bcp">복사</button></span></h3><textarea id="bout" style="min-height:520px;font-family:ui-monospace,Menlo,monospace;font-size:12px"></textarea></div></div>`;
    $('#bgo', box).onclick = async () => {
      Object.assign(BL, { topic: $('#b1', box).value, keyword: $('#b2', box).value, tech: $('#b3', box).value, brand: $('#b4', box).value, tone: $('#b5', box).value });
      const b = $('#bgo', box); b.disabled = true; progressBox($('#bprog', box), '작성 중...');
      try { const j = await api('/content/blog', { method: 'POST', body: BL }); $('#bout', box).value = j.markdown; $('#beng', box).textContent = j.engine === 'claude' ? 'AI 작성' : '템플릿'; $('#beng', box).className = 'st ' + (j.engine === 'claude' ? 'pass' : 'warn'); $('#bprog', box).innerHTML = j.aiError ? `<div class="note warn">AI 오류로 템플릿을 사용했습니다: ${esc(j.aiError)}</div>` : ''; }
      catch (e) { showFail($('#bprog', box), '생성 실패', e.message); } finally { b.disabled = false; }
    };
    $('#bcp', box).onclick = () => copyText($('#bout', box).value);
  }

  // ======================= 연동 관리: 다중 AI 엔진 =======================
  async function integrations(el) {
    if (!el) return;
    let items = []; try { items = (await api('/integrations/engines')).items; } catch (e) { return; }
    if (!document.body.contains(el)) return;
    el.innerHTML = `<div class="card"><h3>다중 AI 엔진 (분석 &gt; AI 엔진 비교)</h3><p class="mut small" style="margin-top:0">ChatGPT·Gemini·Perplexity·Grok에 같은 질문을 보내 브랜드 언급을 비교합니다. 키가 등록된 엔진만 사용되며 호출마다 각 서비스의 API 요금이 발생합니다. 모델명은 기본값이며 서비스 정책에 따라 바뀔 수 있으니 필요하면 직접 수정하세요. (Claude는 위 카드의 키를 사용)</p>
      <div class="grid g2">${items.filter(e => e.id !== 'claude').map(e => `<form data-eng="${e.id}" class="card" style="margin:0;background:#fafbff"><b>${esc(e.label)}</b> ${e.configured ? '<span class="st pass">연동됨' + (e.source === 'env' ? ' (환경변수)' : '') + '</span>' : '<span class="st off">미연동</span>'}<label style="margin-top:8px">API 키</label><input type="password" name="apiKey" placeholder="${e.configured ? '변경하려면 새 키 입력' : '키 입력'}" autocomplete="off"><label style="margin-top:6px">모델</label><input type="text" name="model" value="${esc(e.model)}"><div class="row" style="margin-top:8px"><button class="btn small primary" type="submit">저장</button>${e.source === 'settings' ? `<button class="btn small danger" type="button" data-del="${e.id}">키 삭제</button>` : ''}</div></form>`).join('')}</div></div>`;
    $$('form[data-eng]', el).forEach(f => f.onsubmit = async (e) => { e.preventDefault(); const body = { model: f.model.value.trim() }; if (f.apiKey.value.trim()) body.apiKey = f.apiKey.value.trim(); try { await api('/integrations/engines/' + f.dataset.eng, { method: 'POST', body }); toast('저장했습니다.'); integrations(el); } catch (err) { toast(err.message, true); } });
    $$('[data-del]', el).forEach(b => b.onclick = async () => { await api('/integrations/engines/' + b.dataset.del, { method: 'POST', body: { apiKey: '' } }); integrations(el); });
  }

  W.v2 = { techChips, dashboard, prompts, compareRegions, analysisTab, content, integrations };
})();
