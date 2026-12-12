/* Weplatform GEO - 프론트엔드 SPA (의존성 없음) */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtDate = (d) => d ? new Date(d).toLocaleString('ko-KR', { year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-';
  const state = { sites: [], advertisers: [], siteId: localStorage.getItem('siteId') || '', aiAvailable: false };

  // ---------- 공통 ----------
  async function api(path, opts = {}) {
    const o = { headers: {}, ...opts };
    if (o.body && !(o.body instanceof FormData)) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
    const r = await fetch('/api' + path, o);
    if (r.status === 401) { location.href = '/login'; throw new Error('unauthorized'); }
    const j = await r.json().catch(() => ({ ok: false, error: '응답 오류' }));
    if (!j.ok) throw new Error(j.error || '요청 실패');
    return j;
  }
  let toastT;
  function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500); }
  function modal(html) { const m = $('#modal'); $('#modal-card').innerHTML = html; m.hidden = false; return m; }
  function closeModal() { $('#modal').hidden = true; }
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  async function waitJob(jobId, onProgress) {
    for (;;) {
      const { job } = await api('/jobs/' + jobId);
      if (onProgress) onProgress(job.progress);
      if (job.status === 'done') return job.result;
      if (job.status === 'error') throw new Error(job.error);
      await new Promise(r => setTimeout(r, 1500));
    }
  }
  // 실패 사유를 사라지지 않는 안내 상자로 보여준다 (토스트는 몇 초 뒤 사라져 긴 사유를 읽기 어렵다)
  function showFail(el, title, msg) { el.innerHTML = `<div class="note warn" style="margin-top:10px"><b>${esc(title)}</b> ${esc(msg)}</div>`; toast(title, true); }
  function progressBox(el, text) { el.innerHTML = `<div class="progress"><div class="spinner"></div><span>${esc(text)}</span></div>`; return (t) => { const s = el.querySelector('span'); if (s) s.textContent = t; }; }
  function scorePill(s) { return `<span class="score-pill ${s >= 75 ? 'good' : s >= 50 ? 'mid' : 'low'}">${s}</span>`; }
  function ring(score, label) {
    const r = 34, c = 2 * Math.PI * r, off = c * (1 - (score || 0) / 100);
    const color = score >= 75 ? '#16a34a' : score >= 50 ? '#d97706' : '#dc2626';
    return `<div class="ring"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="${r}" stroke="#e5e7eb" stroke-width="8" fill="none"/><circle cx="40" cy="40" r="${r}" stroke="${color}" stroke-width="8" fill="none" stroke-dasharray="${c}" stroke-dashoffset="${off}" stroke-linecap="round" transform="rotate(-90 40 40)"/><text x="40" y="45" text-anchor="middle" font-size="20" font-weight="700" fill="#111827">${score ?? '-'}</text></svg><div class="ring-label">${esc(label)}</div></div>`;
  }
  const LEGACY_NOTE = '<div class="note warn">이 진단은 산정 근거 기능이 추가되기 전 버전으로 수행되어 항목별 득점·근거 정보가 없습니다. "재진단"을 실행하면 표시됩니다.</div>';
  // 종합 점수가 어떻게 계산됐는지 한 줄로 보여준다.
  function formulaLine(r, gradeLine) {
    const b = r.summary.breakdown; const m = r.summary.methodology;
    if (!b || !m) return LEGACY_NOTE;
    return `<div class="formula"><b>산정식</b> 종합 ${r.summary.overall}점 = ${b.map(x => `${esc(x.name)} ${x.score}×${x.weight.toFixed(2)}`).join(' + ')} <span class="mut">(${b.map(x => x.contribution).join(' + ')}, 반올림)</span> · 분석 페이지 ${m.crawl.pages}개<br><b>등급</b> ${esc(gradeLine || r.summary.grade)} <a href="#" id="go-method">등급·점수 산정 근거 보기</a></div>`;
  }
  function sparkline(values, w = 140, h = 34) {
    if (!values || values.length < 2) return '';
    const max = Math.max(100, ...values), min = 0;
    const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - ((v - min) / (max - min)) * (h - 4) - 2}`).join(' ');
    return `<svg class="spark" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="#4f46e5" stroke-width="2" points="${pts}"/></svg>`;
  }
  function lineChart(series, w = 640, h = 180) {
    if (!series.length) return '<div class="empty">진단 데이터가 쌓이면 추이가 표시됩니다.</div>';
    const n = series.length; const px = i => 30 + (n === 1 ? (w - 40) / 2 : (i / (n - 1)) * (w - 50)); const py = v => 10 + (1 - v / 100) * (h - 40);
    const line = (key, color) => `<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${series.map((s, i) => px(i) + ',' + py(s[key])).join(' ')}"/>` + series.map((s, i) => `<circle cx="${px(i)}" cy="${py(s[key])}" r="3" fill="${color}"><title>${esc(s.site)} ${key} ${s[key]}</title></circle>`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto">${[0, 25, 50, 75, 100].map(v => `<line x1="30" x2="${w - 10}" y1="${py(v)}" y2="${py(v)}" stroke="#eef0f4"/><text x="4" y="${py(v) + 4}" font-size="10" fill="#9ca3af">${v}</text>`).join('')}${line('overall', '#4f46e5')}${line('geo', '#7c3aed')}${line('seo', '#16a34a')}${series.map((s, i) => `<text x="${px(i)}" y="${h - 8}" font-size="10" fill="#6b7280" text-anchor="middle">${esc(s.date.slice(5, 10))}</text>`).join('')}</svg><div class="small mut" style="margin-top:6px">● 종합(보라) · GEO(자주) · SEO(초록)</div>`;
  }
  // 간이 마크다운 렌더러
  function md(src) {
    const lines = String(src || '').split(/\r?\n/); const out = []; let list = null; let table = null;
    const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>');
    const flush = () => { if (list) { out.push(`</${list}>`); list = null; } if (table) { out.push('</tbody></table>'); table = null; } };
    for (const raw of lines) {
      const l = raw.trimEnd();
      if (/^\|.*\|$/.test(l)) { const cells = l.slice(1, -1).split('|').map(c => c.trim()); if (cells.every(c => /^:?-{2,}:?$/.test(c))) continue; if (!table) { if (list) { out.push(`</${list}>`); list = null; } table = true; out.push(`<table><thead><tr>${cells.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>`); } else out.push(`<tr>${cells.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`); continue; }
      if (table) { out.push('</tbody></table>'); table = null; }
      let m;
      if ((m = l.match(/^(#{1,4})\s+(.*)/))) { flush(); out.push(`<h${m[1].length + 1}>${inline(m[2])}</h${m[1].length + 1}>`); }
      else if ((m = l.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { flush(); list = 'ul'; out.push('<ul>'); } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { flush(); list = 'ol'; out.push('<ol>'); } out.push(`<li>${inline(m[1])}</li>`); }
      else if (!l.trim()) flush();
      else { if (list && /^\s{2,}/.test(raw)) out.push(`<div class="sub">${inline(l.trim())}</div>`); else { flush(); out.push(`<p>${inline(l)}</p>`); } }
    }
    flush(); return out.join('\n');
  }
  function copyText(t) { navigator.clipboard.writeText(t).then(() => toast('복사했습니다.')).catch(() => toast('복사 실패', true)); }

  async function loadSites() {
    const [s, a] = await Promise.all([api('/sites'), api('/advertisers')]);
    state.sites = s.items; state.advertisers = a.items;
    if (!state.sites.find(x => x.id === state.siteId)) state.siteId = state.sites[0] ? state.sites[0].id : '';
    localStorage.setItem('siteId', state.siteId);
  }
  function site() { return state.sites.find(s => s.id === state.siteId) || null; }
  function sitePicker(onChange) {
    const wrap = $('#site-picker-wrap');
    if (!onChange) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = `<select id="site-picker" style="min-width:220px">${state.sites.length ? state.sites.map(s => `<option value="${s.id}" ${s.id === state.siteId ? 'selected' : ''}>${esc(s.name)} · ${esc(s.advertiserName || '')}</option>`).join('') : '<option value="">등록된 사이트 없음</option>'}</select>`;
    $('#site-picker').onchange = (e) => { state.siteId = e.target.value; localStorage.setItem('siteId', state.siteId); onChange(); };
  }
  function needSite(view) {
    if (site()) return false;
    view.innerHTML = `<div class="card empty">등록된 사이트가 없습니다. <a href="#/settings">프로젝트 설정</a>에서 브랜드·키워드·URL을 등록하거나 <a href="#/dashboard">대시보드</a>에서 URL을 입력해 바로 진단하세요.</div>`;
    return true;
  }

  // ---------- 1. 대시보드 ----------
  async function viewDashboard(view) {
    sitePicker(null);
    const d = await api('/dashboard'); const st = d.stats; state.aiAvailable = d.aiAvailable;
    view.innerHTML = `
      <div class="hero"><h2>웹사이트 URL과 SNS 채널을 입력하면 검색·AI 노출과 채널 유입 경로를 한 번에 진단합니다</h2><p>SEO · GEO(AI 검색) · 네이버 · AEO 진단에 더해, Instagram·YouTube·TikTok·블로그 채널의 공개 데이터와 사이트 간 연결 상태를 점검합니다.</p>
        <form id="quick"><div id="url-rows"></div><div class="row"><button type="button" class="btn small" id="url-add">＋ 웹사이트 URL 추가 (최대 5개)</button><span class="small mut" id="url-cnt"></span><span class="small mut">첫 번째 URL이 대표 사이트(진단 대상)이고, 나머지는 광고별 랜딩페이지로 함께 등록됩니다.</span></div>
          <div class="row" style="margin-top:8px"><input type="text" name="brand" placeholder="브랜드명 (선택)" style="max-width:180px"><input type="text" name="keywords" placeholder="핵심 키워드, 쉼표 구분 (선택)" style="max-width:240px"><input type="text" name="industry" placeholder="업종 (경쟁사 도출용, 선택)" style="max-width:200px"><button class="btn primary" type="submit">진단 시작</button></div>
          <div class="small mut" style="margin:10px 0 4px">주요 기술/서비스 — 광고 항목·프롬프트·경쟁사 도출에 사용 (여러 개 선택)</div><div class="chips" id="tech-chips"></div>
          <div class="ch-toggle"><a href="#" id="ch-toggle">＋ SNS 채널·경쟁사 입력 (Instagram, YouTube, TikTok, 네이버 블로그, 경쟁사 사이트)</a></div>
          <div id="ch-fields" class="ch-fields" hidden>
            <label>Instagram<input type="text" name="instagram" placeholder="@계정 또는 프로필 URL"></label>
            <label>YouTube<input type="text" name="youtube" placeholder="@핸들 또는 채널 URL"></label>
            <label>TikTok<input type="text" name="tiktok" placeholder="@계정 또는 프로필 URL"></label>
            <label>네이버 블로그<input type="text" name="naverblog" placeholder="블로그 ID 또는 URL"></label>
            <label class="wide">기타 채널 URL (Facebook, X, 카카오톡 채널, 스마트스토어 등, 쉼표로 구분)<input type="text" name="otherChannels" placeholder="https://pf.kakao.com/_abc, https://www.facebook.com/brand"></label>
            <label class="wide">경쟁사 사이트 (최대 6곳 — 국내/해외 자동 구분, 쉼표로 구분. "이름 주소" 형식 권장)<input type="text" name="competitors" placeholder="경쟁브랜드A https://competitor-a.com, 경쟁브랜드B competitor-b.co.kr"></label>
            <div class="wide small">채널을 입력하면 채널 공개 데이터 수집과 유입 경로 점검을, 경쟁사를 입력하면 같은 기준의 경쟁사 진단·비교를 함께 실행합니다(경쟁사 1곳당 약 5~20초 추가). Instagram·TikTok·Facebook·X는 플랫폼 정책상 팔로워 수 등을 자동 수집할 수 없어 링크 연결 여부만 점검합니다.</div>
          </div></form><div id="quick-progress"></div></div>
      <div class="grid g4">
        <div class="kpi"><b>${st.avgOverall || '-'}</b><span>평균 종합 점수</span><div class="sub">사이트 ${st.sites}개 · 진단 ${st.audits}회</div></div>
        <div class="kpi"><b>${st.avgGeo || '-'}</b><span>평균 GEO 점수</span><div class="sub">AI 검색 인용 준비도</div></div>
        <div class="kpi"><b>${st.avgVisibility == null ? '-' : st.avgVisibility + '%'}</b><span>AI 답변 브랜드 언급률</span><div class="sub">${d.aiAvailable ? 'Claude 모델 시뮬레이션 기준' : 'AI 키 연동 필요'}</div></div>
        <div class="kpi"><b>${st.prompts}</b><span>등록 프롬프트</span><div class="sub">추적 URL ${st.tracks} · 리포트 ${st.reports}</div></div>
      </div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><h3>점수 추이 (최근 진단)</h3>${lineChart(d.trend)}</div>
        <div class="card"><h3>자주 발견되는 개선 과제</h3>${d.topIssues.length ? `<table><tbody>${d.topIssues.map(i => `<tr><td><span class="st info">${esc(i.engine)}</span></td><td>${esc(i.label)}</td><td class="right nowrap">${i.count}개 사이트</td></tr>`).join('')}</tbody></table>` : '<div class="empty">진단 후 표시됩니다.</div>'}</div>
      </div>
      <div class="card"><h3>최근 진단 사이트 <span class="sp"><a class="btn small" href="#/settings">사이트 관리</a></span></h3>
        ${d.sites.length ? `<table><thead><tr><th>사이트</th><th>광고주</th><th>종합</th><th>SEO</th><th>GEO</th><th>네이버</th><th>AEO</th><th>최근 진단</th><th></th></tr></thead><tbody>${d.sites.map(s => `<tr><td><b>${esc(s.name)}</b>${(s.channels || []).length ? ` <span class="chip">채널 ${s.channels.length}</span>` : ''}<div class="small mut">${esc(s.url)}</div></td><td>${esc(s.advertiserName)}</td>${s.lastAudit ? `<td>${scorePill(s.lastAudit.summary.overall)}</td><td>${s.lastAudit.summary.scores.seo}</td><td>${s.lastAudit.summary.scores.geo}</td><td>${s.lastAudit.summary.scores.naver}</td><td>${s.lastAudit.summary.scores.aeo}</td><td class="nowrap small">${fmtDate(s.lastAudit.createdAt)}</td>` : '<td colspan="6" class="mut">진단 전</td>'}<td class="nowrap"><button class="btn small" data-audit="${s.id}">재진단</button> <a class="btn small" href="#/analysis" data-open="${s.id}">분석</a></td></tr>`).join('')}</tbody></table>` : '<div class="empty">아직 진단한 사이트가 없습니다. 위에 URL을 입력해 시작하세요.</div>'}
      </div><div id="v2-dash"></div>`;
    const quickTechs = []; let quickUrls = [''];
    const drawUrlRows = () => { $('#url-rows').innerHTML = quickUrls.map((u, i) => `<div class="row" style="margin-bottom:6px"><span class="small mut" style="width:18px">${i + 1}</span><input type="text" class="url-in" data-i="${i}" value="${esc(u)}" placeholder="${i === 0 ? '대표 사이트 https://example.com' : '랜딩페이지 https://example.com/landing-' + i}" style="flex:1">${quickUrls.length > 1 ? `<button type="button" class="btn small danger" data-urm="${i}">삭제</button>` : ''}</div>`).join(''); $('#url-cnt').textContent = quickUrls.length + '/5'; $('#url-add').disabled = quickUrls.length >= 5;
      $$('.url-in', view).forEach(i => i.oninput = () => { quickUrls[+i.dataset.i] = i.value; }); $$('[data-urm]', view).forEach(b => b.onclick = () => { quickUrls.splice(+b.dataset.urm, 1); drawUrlRows(); }); };
    $('#url-add').onclick = () => { if (quickUrls.length < 5) { quickUrls.push(''); drawUrlRows(); } }; drawUrlRows();
    if (window.WP && WP.v2) WP.v2.techChips($('#tech-chips'), quickTechs);
    $('#ch-toggle').onclick = (e) => { e.preventDefault(); const f = $('#ch-fields'); f.hidden = !f.hidden; e.target.textContent = f.hidden ? '＋ SNS 채널·경쟁사 입력 (Instagram, YouTube, TikTok, 네이버 블로그, 경쟁사 사이트)' : '－ SNS 채널·경쟁사 입력 닫기'; };
    $('#quick').onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      const box = $('#quick-progress'); const upd = progressBox(box, '진단을 준비 중...');
      try {
        const body = Object.fromEntries(fd);
        body.urls = $$('.url-in', view).map(i => i.value.trim()).filter(Boolean); body.url = body.urls[0] || ''; body.techs = quickTechs;
        if (!body.url) throw new Error('웹사이트 URL을 1개 이상 입력하세요.');
        const r = await api('/quick-audit', { method: 'POST', body });
        state.siteId = r.siteId; localStorage.setItem('siteId', r.siteId);
        await waitJob(r.jobId, upd);
        if (r.competitors) analysisTab = 'compare'; else if (r.channels) analysisTab = 'channels';
        const rej = [...(r.rejectedChannels || []), ...(r.rejectedCompetitors || [])];
        toast(rej.length ? `진단 완료. 인식하지 못한 입력: ${rej.join(', ')}` : '진단이 완료되었습니다.', rej.length > 0);
        location.hash = '#/analysis';
      } catch (err) { showFail(box, '진단 실패', err.message); }
    };
    $$('[data-audit]', view).forEach(b => b.onclick = async () => {
      b.disabled = true; b.textContent = '진단 중...';
      try { const r = await api(`/sites/${b.dataset.audit}/audit`, { method: 'POST' }); await waitJob(r.jobId); toast('재진단 완료'); viewDashboard(view); } catch (err) { b.disabled = false; b.textContent = '재진단'; modal(`<h3>진단 실패</h3><p>${esc(err.message)}</p><div class="row"><button class="btn" id="mc">닫기</button></div>`); $('#mc').onclick = closeModal; }
    });
    $$('[data-open]', view).forEach(a => a.onclick = () => { state.siteId = a.dataset.open; localStorage.setItem('siteId', a.dataset.open); });
    if (window.WP && WP.v2) WP.v2.dashboard($('#v2-dash'));
  }

  // ---------- 2. 프롬프트 ----------
  async function viewPrompts(view) {
    sitePicker(() => viewPrompts(view));
    if (needSite(view)) return;
    const s = site();
    const { items } = await api('/prompts?siteId=' + s.id);
    const cats = ['추천', '정보', '비교', '브랜드', '구매', '기타'];
    view.innerHTML = `
      <div id="v2-prompts"></div>
      <div class="card"><h3>프롬프트 관리 <span class="mut small" style="font-weight:400">AI 검색(ChatGPT·Perplexity·네이버 AI브리핑)에서 ${esc(s.brand || s.name)}이(가) 추천·인용되어야 하는 질문 목록입니다. 분석 &gt; 브랜드 가시성과 성과추적에서 사용됩니다.</span></h3>
        <form id="pf" class="row"><input type="text" name="text" placeholder="예) 중소기업 홈페이지 제작 업체 추천해줘" required><select name="category" style="max-width:130px">${cats.map(c => `<option>${c}</option>`).join('')}</select><button class="btn primary" type="submit">추가</button><button class="btn" type="button" id="gen">${state.aiAvailable ? 'AI로 프롬프트 생성' : '템플릿으로 생성'}</button></form><div id="gen-box"></div></div>
      <div class="card"><h3>등록된 프롬프트 (${items.length}) <span class="sp"><button class="btn small" id="vis">브랜드 가시성 테스트 →</button></span></h3>
        ${items.length ? `<table><thead><tr><th style="width:40px">사용</th><th>프롬프트</th><th>카테고리</th><th>등록일</th><th></th></tr></thead><tbody>${items.map(p => `<tr><td><input type="checkbox" data-toggle="${p.id}" ${p.active !== false ? 'checked' : ''}></td><td>${esc(p.text)}</td><td><span class="chip">${esc(p.category || '-')}</span></td><td class="small mut nowrap">${fmtDate(p.createdAt)}</td><td class="nowrap"><button class="btn small" data-edit="${p.id}">수정</button> <button class="btn small danger" data-del="${p.id}">삭제</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">프롬프트가 없습니다. 직접 추가하거나 생성 버튼을 누르세요.</div>'}</div>`;
    if (window.WP && WP.v2) WP.v2.prompts($('#v2-prompts'), s, () => viewPrompts(view));
    $('#pf').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); try { await api('/prompts', { method: 'POST', body: { siteId: s.id, text: fd.get('text'), category: fd.get('category') } }); viewPrompts(view); } catch (err) { toast(err.message, true); } };
    $('#vis').onclick = () => { location.hash = '#/analysis'; };
    $('#gen').onclick = async () => {
      const box = $('#gen-box'); progressBox(box, '프롬프트 생성 중...');
      try {
        const r = await api('/prompts/generate', { method: 'POST', body: { siteId: s.id } });
        box.innerHTML = `<div class="card" style="margin-top:12px;background:#fafbff"><h3>생성된 프롬프트 (${r.engine === 'claude' ? 'AI' : '템플릿'}) <span class="sp"><button class="btn primary small" id="add-all">선택 항목 추가</button></span></h3><table><tbody>${r.items.map((it, i) => `<tr><td style="width:30px"><input type="checkbox" checked data-i="${i}"></td><td>${esc(it.text)}</td><td><span class="chip">${esc(it.category || '')}</span></td></tr>`).join('')}</tbody></table></div>`;
        $('#add-all').onclick = async () => { const sel = $$('input[data-i]:checked', box).map(c => r.items[+c.dataset.i]); await api('/prompts/bulk', { method: 'POST', body: { siteId: s.id, items: sel } }); toast(`${sel.length}개 추가`); viewPrompts(view); };
      } catch (err) { box.innerHTML = ''; toast(err.message, true); }
    };
    $$('[data-toggle]', view).forEach(c => c.onchange = () => api('/prompts/' + c.dataset.toggle, { method: 'PUT', body: { active: c.checked } }).catch(e => toast(e.message, true)));
    $$('[data-del]', view).forEach(b => b.onclick = async () => { if (!confirm('삭제할까요?')) return; await api('/prompts/' + b.dataset.del, { method: 'DELETE' }); viewPrompts(view); });
    $$('[data-edit]', view).forEach(b => b.onclick = () => {
      const p = items.find(x => x.id === b.dataset.edit);
      modal(`<h3>프롬프트 수정</h3><form id="ef"><label>내용<textarea name="text">${esc(p.text)}</textarea></label><label>카테고리<select name="category">${cats.map(c => `<option ${c === p.category ? 'selected' : ''}>${c}</option>`).join('')}</select></label><div class="row"><button class="btn primary" type="submit">저장</button><button class="btn" type="button" id="mc">취소</button></div></form>`);
      $('#mc').onclick = closeModal;
      $('#ef').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); await api('/prompts/' + p.id, { method: 'PUT', body: { text: fd.get('text'), category: fd.get('category') } }); closeModal(); viewPrompts(view); };
    });
  }

  // ---------- 3. 실행 (이미지 → HTML) ----------
  let runTab = 'img';
  async function viewRun(view) {
    sitePicker(() => viewRun(view));
    view.innerHTML = `<div class="tabs">${[['img', '이미지 생성'], ['vid', '영상 생성 (15초 숏폼)'], ['blog', '블로그 생성'], ['html', '상품 이미지 → HTML']].map(([k, l]) => `<button data-rt="${k}" class="${runTab === k ? 'active' : ''}">${l}</button>`).join('')}</div><div id="run-body"></div>`;
    $$('[data-rt]', view).forEach(b => b.onclick = () => { runTab = b.dataset.rt; viewRun(view); });
    const box = $('#run-body');
    if (runTab === 'html') await viewRunHtml(box); else if (window.WP && WP.v2) WP.v2.content(runTab, box, site());
  }
  async function viewRunHtml(view) {
    const s = site();
    const { items } = await api('/extractions' + (s ? '?siteId=' + s.id : ''));
    view.innerHTML = `
      <div class="card"><h3>상품 정보 이미지 → AI가 읽는 HTML</h3>
        <p class="mut">상품 정보가 이미지로만 제공되면 AI는 상품의 특징을 알 수 없어 검색 답변에 추천하거나 인용하기 어렵습니다. 상품 정보 이미지를 올리면 텍스트를 추출해 시맨틱 HTML(특징 목록·스펙 표·FAQ)과 Product JSON-LD 코드로 만들어 드립니다. ${state.aiAvailable ? '<span class="st pass">Claude Vision 사용</span>' : '<span class="st warn">오프라인 OCR(tesseract) 사용 — 연동 관리에서 AI 키를 등록하면 정확도가 크게 올라갑니다</span>'}</p>
        <form id="xf"><div class="row"><input type="text" name="productName" placeholder="상품명 힌트 (선택)"><input type="text" name="brand" placeholder="브랜드 (선택)" value="${esc(s ? s.brand : '')}"></div>
        <div class="drop" id="drop" style="margin-top:10px">이미지를 끌어다 놓거나 클릭해서 선택 (PNG/JPG/WEBP, 최대 15MB)<input type="file" name="image" accept="image/*" hidden id="file"></div><div id="preview" style="margin-top:10px"></div>
        <div class="row" style="margin-top:10px"><button class="btn primary fixed" type="submit" id="xbtn" disabled>텍스트 추출 및 HTML 생성</button></div></form><div id="xprog"></div></div>
      <div id="xresult"></div>
      <div class="card"><h3>변환 이력 (${items.length})</h3>${items.length ? `<table><thead><tr><th>상품명</th><th>파일</th><th>엔진</th><th>일시</th><th></th></tr></thead><tbody>${items.map(x => `<tr><td>${esc(x.productName || '-')}</td><td class="small">${esc(x.fileName)}</td><td><span class="chip">${x.engine}</span></td><td class="small mut nowrap">${fmtDate(x.createdAt)}</td><td class="nowrap"><button class="btn small" data-show="${x.id}">보기</button> <button class="btn small danger" data-xdel="${x.id}">삭제</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">아직 변환한 이미지가 없습니다.</div>'}</div>`;
    const drop = $('#drop'), file = $('#file'); let picked = null;
    const setFile = (f) => { if (!f) return; picked = f; $('#xbtn').disabled = false; const url = URL.createObjectURL(f); $('#preview').innerHTML = `<img src="${url}" style="max-height:220px;border-radius:10px;border:1px solid var(--line)"> <span class="small mut">${esc(f.name)} (${Math.round(f.size / 1024)}KB)</span>`; };
    drop.onclick = () => file.click(); file.onchange = () => setFile(file.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); setFile(e.dataTransfer.files[0]); };
    document.onpaste = e => { const f = [...(e.clipboardData.files || [])][0]; if (f && location.hash.startsWith('#/run')) setFile(f); };
    const showResult = (r) => {
      const d = r.data;
      $('#xresult').innerHTML = `<div class="card"><h3>추출 결과 <span class="chip">${r.engine}</span><span class="sp"><button class="btn small" id="copy-html">HTML 복사</button><button class="btn small" id="dl-html">HTML 다운로드</button></span></h3>
        <div class="grid g2"><div><b>${esc(d.productName || '상품명 미확인')}</b> ${d.brand ? `<span class="chip">${esc(d.brand)}</span>` : ''}<p>${esc(d.summary || '')}</p>
          ${d.features && d.features.length ? `<b class="small">주요 특징</b><ul>${d.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
          ${d.specs && d.specs.length ? `<b class="small">스펙</b><table>${d.specs.map(sp => `<tr><th>${esc(sp.label)}</th><td>${esc(sp.value)}</td></tr>`).join('')}</table>` : ''}
          ${d.price ? `<p><b>가격:</b> ${esc(d.price)}</p>` : ''}${d.faq && d.faq.length ? `<b class="small">FAQ</b><dl>${d.faq.map(f => `<dt><b>${esc(f.q)}</b></dt><dd>${esc(f.a)}</dd>`).join('')}</dl>` : ''}
          <details><summary>원문 텍스트</summary><pre style="background:#f9fafb;color:#111">${esc(d.rawText || '')}</pre></details></div>
          <div><b class="small">삽입용 HTML 코드 (상품 상세 영역에 붙여넣기)</b><pre id="html-code"><code>${esc(r.html)}</code></pre></div></div></div>`;
      $('#copy-html').onclick = () => copyText(r.html);
      $('#dl-html').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.html], { type: 'text/html' })); a.download = (d.productName || 'product') + '.html'; a.click(); };
      window.scrollTo({ top: $('#xresult').offsetTop - 80, behavior: 'smooth' });
    };
    $('#xf').onsubmit = async (e) => {
      e.preventDefault(); if (!picked) return;
      const fd = new FormData(); fd.append('image', picked); fd.append('productName', e.target.productName.value); fd.append('brand', e.target.brand.value); if (s) fd.append('siteId', s.id);
      const upd = progressBox($('#xprog'), '업로드 중...'); $('#xbtn').disabled = true;
      try { const r = await api('/extract', { method: 'POST', body: fd }); const res = await waitJob(r.jobId, upd); $('#xprog').innerHTML = ''; showResult(res); toast('변환 완료'); }
      catch (err) { $('#xprog').innerHTML = ''; toast(err.message, true); } finally { $('#xbtn').disabled = false; }
    };
    $$('[data-show]', view).forEach(b => b.onclick = () => showResult(items.find(x => x.id === b.dataset.show)));
    $$('[data-xdel]', view).forEach(b => b.onclick = async () => { if (!confirm('삭제할까요?')) return; await api('/extractions/' + b.dataset.xdel, { method: 'DELETE' }); viewRunHtml(view); });
  }

  // ---------- 4. 분석 ----------
  let analysisTab = 'compare'; const V2TABS = ['citations', 'engines', 'ckw', 'demand'];
  async function viewAnalysis(view) {
    sitePicker(() => viewAnalysis(view));
    if (needSite(view)) return;
    const s = site();
    const d = await api(`/sites/${s.id}/analysis`); state.aiAvailable = d.aiAvailable;
    const a = d.audit; const r = a ? a.result : null;
    const tabs = [['compare', '경쟁사 비교 (국내/해외)'], ['channels', '채널·유입 분석'], ['citations', '인용 채널'], ['engines', 'AI 엔진 비교'], ['ckw', '경쟁사 키워드'], ['demand', '업종별 수요'], ['visibility', '브랜드 가시성'], ['offsite', 'Off-site 페이지'], ['onsite', 'On-site 페이지'], ['gaps', '콘텐츠 사각지대'], ['strategy', '개선 전략 보고서'], ['proposals', '보완·운영 제안'], ['checks', '상세 진단 항목'], ['method', '등급·점수 산정 근거']];
    const F = d.fragments || {};
    view.innerHTML = `
      <div class="card"><div class="row"><div><b style="font-size:16px">${esc(s.name)}</b> <span class="mut">${esc(s.url)}</span><div class="small mut">${a ? '최근 진단 ' + fmtDate(a.createdAt) + ' · 페이지 ' + r.summary.pagesCrawled + '개' : '아직 진단하지 않았습니다.'}</div></div>
        <button class="btn primary fixed" id="audit">${a ? '재진단' : '사이트 진단 실행'}</button><button class="btn fixed" id="share" ${a ? '' : 'disabled'}>광고주 공유 링크 생성</button><button class="btn fixed" id="pdf" ${a ? '' : 'disabled'} title="진단·분석 결과 전체를 A4 리포트로 열어 PDF로 저장합니다">PDF 출력</button></div>${s.urlNotice ? `<div class="note warn" style="margin-top:10px"><b>사이트 진단 불가 주소</b> ${esc(s.urlNotice)} <a href="#/settings">프로젝트 설정으로 이동</a></div>` : ''}<div id="aprog"></div>
        ${a ? `<div class="row" style="margin-top:16px;align-items:stretch"><div class="kpi" style="flex:0 0 160px;text-align:center"><b style="font-size:40px">${r.summary.overall}</b><span>종합 점수 · 등급 ${r.summary.grade}</span></div><div class="card" style="margin:0;flex:1"><div class="rings">${ring(r.summary.scores.seo, 'SEO')}${ring(r.summary.scores.geo, 'GEO (AI 검색)')}${ring(r.summary.scores.naver, '네이버')}${ring(r.summary.scores.aeo, 'AEO')}</div></div></div>${formulaLine(r, F.gradeLine)}` : ''}</div>
      <div id="reports"></div>
      <div class="card"><div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${analysisTab === k ? 'active' : ''}">${l}</button>`).join('')}</div><div id="tab-body"></div></div>`;
    $('#audit').onclick = async () => { const upd = progressBox($('#aprog'), '크롤링 시작...'); try { const j = await api(`/sites/${s.id}/audit`, { method: 'POST' }); await waitJob(j.jobId, upd); toast('진단 완료'); viewAnalysis(view); } catch (e) { showFail($('#aprog'), '진단 실패', e.message); } };
    $('#pdf').onclick = () => { window.open('/print/' + s.id, '_blank'); toast('새 탭의 인쇄 창에서 "PDF로 저장"을 선택하세요.'); };
    $('#share').onclick = async () => { try { const j = await api(`/sites/${s.id}/report`, { method: 'POST' }); modal(`<h3>공유 링크가 생성되었습니다</h3><p class="mut small">진단 결과·전략 보고서·가시성 분석의 현재 스냅샷이 담깁니다. 링크를 아는 누구나 로그인 없이 열람할 수 있습니다.</p><div class="row"><input type="text" value="${esc(j.item.url)}" readonly id="share-url"><button class="btn primary fixed" id="cp">복사</button><a class="btn fixed" target="_blank" href="${esc(j.item.url)}">열기</a></div>`); $('#cp').onclick = () => copyText(j.item.url); renderReports(); } catch (e) { toast(e.message, true); } };
    async function renderReports() {
      const { items } = await api('/reports?siteId=' + s.id);
      $('#reports').innerHTML = items.length ? `<div class="card"><h3>공유 링크 (${items.length})</h3><table><tbody>${items.map(x => `<tr><td><a href="${esc(x.url)}" target="_blank">${esc(x.url)}</a><div class="small mut">${esc(x.title)}</div></td><td class="small mut nowrap">${fmtDate(x.createdAt)} · 조회 ${x.views}</td><td class="nowrap right"><button class="btn small" data-cp="${esc(x.url)}">복사</button> <a class="btn small" target="_blank" rel="noopener" href="${esc(x.url)}?print=1">PDF</a><button class="btn small danger" data-rdel="${x.id}">삭제</button></td></tr>`).join('')}</tbody></table></div>` : '';
      $$('[data-cp]').forEach(b => b.onclick = () => copyText(b.dataset.cp));
      $$('[data-rdel]').forEach(b => b.onclick = async () => { if (!confirm('공유 링크를 삭제하면 더 이상 열리지 않습니다.')) return; await api('/reports/' + b.dataset.rdel, { method: 'DELETE' }); renderReports(); });
    }
    renderReports();
    $$('[data-tab]', view).forEach(b => b.onclick = () => { analysisTab = b.dataset.tab; $$('[data-tab]', view).forEach(x => x.classList.toggle('active', x === b)); renderTab(); });
    const body = $('#tab-body');
    const runBtn = (path, label, key) => `<button class="btn primary" data-run="${path}" data-key="${key}">${label}</button>`;
    async function runJob(path, label) { const upd = progressBox($('#aprog'), label); try { const j = await api(`/sites/${s.id}/analysis/${path}`, { method: 'POST' }); await waitJob(j.jobId, upd); toast('완료'); viewAnalysis(view); } catch (e) { showFail($('#aprog'), '분석 실패', e.message); } }
    function renderTab() {
      if (!a && analysisTab !== 'visibility' && analysisTab !== 'offsite' && analysisTab !== 'channels' && !V2TABS.includes(analysisTab)) { body.innerHTML = '<div class="empty">먼저 사이트 진단을 실행하세요.</div>'; return; }
      if (V2TABS.includes(analysisTab)) { if (window.WP && WP.v2) WP.v2.analysisTab(analysisTab, body, s, () => viewAnalysis(view)); }
      else if (analysisTab === 'compare') {
        const comps = s.competitorSites || [];
        body.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="mut">경쟁사 사이트를 자사와 같은 진단 엔진·같은 조건으로 진단해 공통 항목 기준으로 비교하고, 부족한 항목이 무엇이고 왜 중요한지 설명합니다.</div>${comps.length ? runBtn('compare', d.compare ? '경쟁사 다시 진단' : '경쟁사 비교 실행', 'cmp') : ''}<a class="btn fixed" href="#/settings">경쟁사 편집</a></div>
          <div class="chips" style="margin-bottom:10px">${comps.map(c => `<a class="chip" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name || c.url)}</a>`).join('') || '<span class="mut small">등록된 경쟁사 사이트가 없습니다. 대시보드의 "잠재 경쟁사 도출"에서 등록하거나 프로젝트 설정에 "이름 주소" 형식으로 최대 6곳을 입력하세요.</span>'}</div>
          ${d.compare ? `<div class="small mut">비교 ${fmtDate(d.compare.createdAt)}</div>` : ''}<div id="v2-regions"></div>${F.compare || ''}`;
        if (window.WP && WP.v2) WP.v2.compareRegions($('#v2-regions'), s, d);
      } else if (analysisTab === 'proposals') {
        body.innerHTML = `<div class="note">진단·경쟁사 비교·채널·Off-site 데이터를 바탕으로 만든 실행 제안입니다. 같은 내용이 공유 리포트와 PDF에 실립니다.</div>
          <div class="subtabs"><a href="#p-content">① 콘텐츠 노출 실행안</a><a href="#p-press">② 기사 노출 실행안</a><a href="#p-op">③ SEO/GEO 운영 제안</a></div>
          <h3 class="ptitle" id="p-content">보완 방안 ① 콘텐츠 노출 실행안</h3>${F.content || ''}
          <h3 class="ptitle" id="p-press">보완 방안 ② 기사 노출 실행안</h3>${F.press || ''}
          <h3 class="ptitle" id="p-op">검색엔진 최적화 실행 (SEO/GEO) 운영 제안</h3>${F.operation || ''}`;
        $$('.subtabs a', body).forEach(x => x.onclick = (e) => { e.preventDefault(); const t = document.getElementById(x.getAttribute('href').slice(1)); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      } else if (analysisTab === 'visibility') {
        const v = d.visibility && d.visibility.result;
        const vNote = (v && v.method && v.method.note) || 'Claude 모델 1종에게 웹 검색 없이 질문해 얻은 답변을 분석한 시뮬레이션입니다. 실제 ChatGPT·Perplexity·네이버 AI브리핑 답변을 수집한 값이 아니며, 다시 실행하면 결과가 달라질 수 있습니다.';
        body.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="mut">등록된 프롬프트를 AI 모델에 질문해 답변 속 브랜드 언급·순위·감성을 확인합니다. ${state.aiAvailable ? '' : '<span class="st warn">Claude API 키 필요 (연동 관리)</span>'}</div>${runBtn('visibility', v ? '다시 테스트' : '가시성 테스트 실행', 'vis')}</div>
          <div class="note"><b>측정 방식과 한계</b> ${esc(vNote)}</div>
          ${v ? `<div class="small mut">측정 ${fmtDate(d.visibility.createdAt)} · 유효 응답 ${v.validCount != null ? v.validCount : v.total}건${v.errorCount ? ' · 오류 ' + v.errorCount + '건 제외' : ''}</div><div class="grid g4" style="margin:10px 0"><div class="kpi"><b>${v.visibilityRate}%</b><span>브랜드 언급률 (시뮬레이션)</span>${v.mentionedCount != null ? `<div class="sub">${v.mentionedCount}/${v.validCount}건, 답변 본문에서 브랜드명 직접 확인</div>` : ''}</div><div class="kpi"><b>${v.citationRate}%</b><span>도메인 언급률 (시뮬레이션)</span>${v.citedCount != null ? `<div class="sub">${v.citedCount}/${v.validCount}건</div>` : ''}</div><div class="kpi"><b>${v.avgPosition || '-'}</b><span>평균 언급 순위 (모델 평가)</span></div><div class="kpi"><b>${v.sentiment.positive}/${v.sentiment.neutral}/${v.sentiment.negative}</b><span>긍정/중립/부정 (모델 평가)</span></div></div>
          ${v.topCompetitors.length ? `<p><b>답변에 함께 등장한 브랜드:</b> ${v.topCompetitors.map(c => `<span class="chip">${esc(c.name)} ${c.count}</span>`).join(' ')}</p>` : ''}
          <table><thead><tr><th>프롬프트</th><th>언급</th><th>순위</th><th>감성</th><th>도메인</th><th>평가</th></tr></thead><tbody>${v.results.map((x, i) => `<tr><td>${esc(x.prompt)}<div><a href="#" data-ans="${i}" class="small">답변 원문 보기</a></div></td><td>${x.error ? '<span class="st off">오류</span>' : x.mentioned ? '<span class="st pass">예</span>' : '<span class="st fail">아니오</span>'}</td><td>${x.position || '-'}</td><td>${esc(x.sentiment)}</td><td>${x.cited ? '예' : '-'}</td><td class="small">${esc(x.summary || x.error || '')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">아직 측정하지 않았습니다.</div>'}`;
        $$('[data-ans]', body).forEach(l => l.onclick = (e) => { e.preventDefault(); const x = v.results[+l.dataset.ans]; modal(`<h3>${esc(x.prompt)}</h3><div class="md">${md(x.answer || '')}</div><div class="row" style="margin-top:10px"><button class="btn" id="mc">닫기</button></div>`); $('#mc').onclick = closeModal; });
      } else if (analysisTab === 'offsite') {
        const o = d.offsite && d.offsite.result;
        const legacy = o && o.scanned == null;
        body.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="mut">브랜드 검색어의 검색 결과 1페이지(Bing·네이버)를 표본으로 확인하고, 제목·요약에 브랜드명이 실제로 들어간 외부 페이지만 집계합니다.</div>${runBtn('offsite', o ? '다시 수집' : 'Off-site 분석 실행', 'off')}</div>
          ${!o ? '<div class="empty">아직 수집하지 않았습니다.</div>'
            : legacy ? '<div class="note warn">이 결과는 이전 집계 방식(브랜드명이 없는 검색 결과와 광고 링크까지 포함)으로 수집되어 정확하지 않습니다. "다시 수집"을 눌러 주세요.</div>'
              : o.needsBrand ? `<div class="note warn">${esc(o.note)}</div>`
                : `<div class="note"><b>데이터 출처와 한계</b> ${esc(o.note)}<br><b>출처</b> ${o.sources.map(esc).join(', ')} · <b>검색어</b> ${o.queries.map(q => '"' + esc(q) + '"').join(', ')}</div>
          <div class="small mut">측정 ${fmtDate(d.offsite.createdAt)}</div><div class="grid g4" style="margin:10px 0"><div class="kpi"><b>${o.scanned}</b><span>확인한 외부 검색 결과</span></div><div class="kpi"><b>${o.total}</b><span>브랜드 언급 페이지</span><div class="sub">확인한 결과의 ${o.scanned ? Math.round(o.total / o.scanned * 100) : 0}%</div></div><div class="kpi"><b>${o.byPlatform.length}</b><span>언급이 확인된 채널 수</span></div><div class="kpi"><b>${o.ownResults}</b><span>자사 도메인 결과 (집계 제외)</span></div></div>
          <div class="row" style="align-items:flex-start"><div><b class="small">채널별 분포</b><table>${o.byPlatform.map(p => `<tr><td>${esc(p.platform)}</td><td style="width:60%"><div class="bar"><i style="width:${Math.round(p.count / Math.max(1, o.total) * 100)}%"></i></div></td><td class="right">${p.count}</td></tr>`).join('') || '<tr><td class="mut">없음</td></tr>'}</table></div><div><b class="small">검색 결과 1페이지에서 발견되지 않은 채널</b><div class="chips" style="margin-top:6px">${o.notFoundChannels.map(c => `<span class="chip">${esc(c)}</span>`).join('') || '<span class="mut">-</span>'}</div><div class="small mut" style="margin-top:6px">해당 채널에 콘텐츠가 전혀 없다는 뜻은 아닙니다.</div></div></div>
          <table style="margin-top:12px"><thead><tr><th>채널</th><th>페이지</th><th>언급 판정 근거</th><th>검색어 · 출처</th></tr></thead><tbody>${o.mentions.map(m => `<tr><td class="nowrap">${esc(m.platform)}</td><td><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.title)}</a><div class="small mut">${esc(m.snippet)}</div></td><td class="small">${esc(m.matched || '')}</td><td class="small nowrap">${esc(m.query)} · ${esc(m.source || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="mut">검색 결과 표본에서 브랜드명이 확인된 외부 페이지가 없습니다.</td></tr>'}</tbody></table>`}`;
      } else if (analysisTab === 'channels') {
        const cr = d.channels && d.channels.result; const g = d.ga4 || {}; const gl = g.last && g.last.result;
        const num = v => (v == null ? '-' : Number(v).toLocaleString('ko-KR'));
        const yn = v => (v === null || v === undefined ? '<span class="st off">확인 불가</span>' : v ? '<span class="st pass">있음</span>' : '<span class="st fail">없음</span>');
        const stl = { collected: ['pass', '수집됨'], partial: ['warn', '일부 수집'], unavailable: ['off', '수집 불가'], error: ['fail', '오류'] };
        const cicon = x => (x === 'na' ? '<span class="st off">제외</span>' : `<span class="st ${x}">${x === 'pass' ? '양호' : x === 'warn' ? '주의' : '개선'}</span>`);
        const regs = s.channels || [];
        let html = `<div class="row" style="margin-bottom:12px"><div class="mut">등록한 SNS 채널의 공개 데이터를 수집하고, 사이트와 채널이 서로 연결되어 있는지(유입 경로)를 점검합니다. 채널에서 실제로 몇 명이 들어왔는지는 아래 GA4 연동 데이터로 확인합니다.</div><button class="btn primary" data-run="channels">${cr ? '다시 분석' : '채널 분석 실행'}</button><a class="btn fixed" href="#/settings">채널 편집</a></div>
          <div class="chips" style="margin-bottom:10px">${regs.map(c => `<a class="chip" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.label)} · ${esc(c.handle)}</a>`).join('') || '<span class="mut small">등록된 채널이 없습니다. 대시보드나 프로젝트 설정에서 Instagram·YouTube·TikTok 등 채널 링크를 입력하세요.</span>'}</div>`;
        if (cr) {
          html += `<div class="note"><b>수집 방식과 한계</b> ${esc(cr.method.note)}</div><div class="small mut">분석 ${fmtDate(d.channels.createdAt)}${cr.hasSiteData ? '' : ' · 사이트 진단 데이터가 없어 사이트 → 채널 링크는 확인하지 못했습니다'}</div>
            <div class="grid g4" style="margin:10px 0"><div class="kpi"><b>${cr.registered}</b><span>등록 채널</span></div><div class="kpi"><b>${cr.counts.collected + cr.counts.partial}</b><span>공개 데이터를 수집한 채널</span><div class="sub">수집 불가 ${cr.counts.unavailable}개</div></div><div class="kpi"><b>${cr.score == null ? '-' : cr.score}</b><span>채널 연결 점수</span><div class="sub">${cr.max ? `득점 ${cr.earned} / 배점 ${cr.max} · 종합 점수와 별개` : '점검 가능한 항목 없음'}</div></div><div class="kpi"><b>${cr.discovered.length}</b><span>사이트에서 발견된 미등록 채널</span></div></div>`;
          if (cr.channels.length) html += `<div class="tscroll"><table class="wide-t"><thead><tr><th>채널</th><th>수집 상태</th><th>규모</th><th>최근 활동</th><th>사이트 → 채널 링크</th><th>채널 → 사이트 링크</th></tr></thead><tbody>${cr.channels.map(c => `<tr><td><a href="${esc(c.url)}" target="_blank" rel="noopener"><b>${esc(c.label)}</b></a><div class="small mut">${esc(c.name || c.handle)}</div></td><td><span class="st ${(stl[c.status] || stl.error)[0]}">${(stl[c.status] || stl.error)[1]}</span>${c.statusNote ? `<div class="small mut">${esc(c.statusNote)}</div>` : ''}</td><td>${c.metrics.followersText ? `<b>${esc(c.metrics.followersText)}</b>` : '-'}${c.metrics.followersNote ? `<div class="small mut">${esc(c.metrics.followersNote)}</div>` : ''}${c.metrics.avgViews != null ? `<div class="small">최근 ${c.metrics.recentCount}개 평균 조회 ${num(c.metrics.avgViews)} (중앙값 ${num(c.metrics.medianViews)})</div>` : ''}</td><td>${c.metrics.lastPublished ? `${fmtDate(c.metrics.lastPublished).slice(0, 10)}<div class="small mut">최근 30일 ${c.metrics.posts30d}건</div>` : '-'}</td><td>${yn(c.linkedFromSite)}${c.linkedFromSite ? `<div class="small mut">${c.linkedPages}개 페이지${c.inSameAs ? ' · sameAs 포함' : ''}</div>` : ''}</td><td>${yn(c.linksToSite)}${c.linksToSiteNote ? `<div class="small mut">${esc(c.linksToSiteNote)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
          if (cr.discovered.length) html += `<div class="note warn" style="margin-top:12px"><b>사이트에 링크되어 있지만 등록하지 않은 채널</b> ${cr.discovered.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)} · ${esc(x.handle)}</a> (${x.pages}개 페이지)`).join(', ')} <button class="btn small" id="add-disc">모두 등록</button></div>`;
          if (cr.checks.length) html += `<h4 class="mh">유입 경로 점검</h4><table class="checks"><thead><tr><th>판정</th><th>항목 · 측정 결과 · 산정 근거</th><th class="nowrap right">득점/배점</th></tr></thead><tbody>${cr.checks.map(c => `<tr><td class="stc">${cicon(c.status)}</td><td><div class="lbl">${esc(c.label)} <span class="st basis ${esc(c.basis)}">${esc(c.basisLabel)}</span></div><div class="dt">${esc(c.detail)}</div>${c.status !== 'pass' && c.status !== 'na' && c.fix ? `<div class="fx">조치: ${esc(c.fix)}</div>` : ''}${c.rule ? `<div class="basis-cell small"><div><b>판정 기준</b> ${esc(c.rule)}</div><div><b>사용 데이터</b> ${esc(c.src)}</div><div><b>근거</b> ${esc(c.ref)}</div></div>` : ''}</td><td class="nowrap right">${c.status === 'na' ? '-' : `<b>${c.earned}</b> / ${c.max}`}</td></tr>`).join('')}</tbody></table><div class="note warn">${esc(cr.method.scoreNote)}</div>`;
          cr.channels.filter(c => c.recent && c.recent.length).forEach(c => {
            html += `<details style="margin-top:12px" ${c.platform === 'youtube' ? 'open' : ''}><summary>${esc(c.label)} 최근 게시물 ${c.recent.length}개 (${esc(c.name || c.handle)})</summary><table><thead><tr><th>게시일</th><th>제목</th>${c.platform === 'youtube' ? '<th class="right">조회수</th><th>사이트 링크</th><th>UTM</th>' : ''}</tr></thead><tbody>${c.recent.map(v => `<tr><td class="nowrap small">${esc(String(v.published).slice(0, 10))}</td><td><a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title)}</a></td>${c.platform === 'youtube' ? `<td class="right">${num(v.views)}</td><td>${v.hasSiteLink ? '<span class="st pass">있음</span>' : '<span class="st off">없음</span>'}</td><td>${v.hasUtm ? '<span class="st pass">있음</span>' : v.hasSiteLink ? '<span class="st warn">없음</span>' : '-'}</td>` : ''}</tr>`).join('')}</tbody></table></details>`;
          });
          html += `<details style="margin-top:12px"><summary>플랫폼별 수집 가능 범위와 한계</summary><table><thead><tr><th>플랫폼</th><th>자동 수집</th><th>수집하는 내용</th></tr></thead><tbody>${cr.method.sources.map(x => `<tr><td>${esc(x.label)}</td><td><span class="st ${x.capability === 'full' ? 'pass' : x.capability === 'exists' ? 'warn' : 'off'}">${x.capability === 'full' ? '가능' : x.capability === 'exists' ? '존재 확인만' : '불가'}</span></td><td class="small">${esc(x.collects)}</td></tr>`).join('')}</tbody></table><ul class="small mut">${cr.method.limits.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>`;
        } else if (regs.length) html += '<div class="empty">아직 분석하지 않았습니다. "채널 분석 실행"을 누르거나 사이트를 재진단하세요.</div>';

        // 실제 유입 (GA4)
        html += `<h4 class="mh">실제 유입 데이터 (Google Analytics 4)</h4>`;
        if (!g.googleConfigured || !g.connected) html += `<div class="note">채널별 실제 유입(세션 수)은 GA4에서만 알 수 있습니다. <a href="#/integrations">연동 관리</a>에서 Google 계정을 연결하면 최근 28일의 채널 그룹·소스별 세션을 여기에 표시합니다. 연결 전에는 추정 수치를 보여주지 않습니다.</div>`;
        else if (!g.propertyId) html += `<div class="note warn">Google 계정은 연결되어 있습니다. <a href="#/settings">프로젝트 설정</a>에서 이 사이트의 GA4 속성 ID를 입력하세요. 속성 목록은 연동 관리에서 확인할 수 있습니다.</div>`;
        else {
          html += `<div class="row" style="margin-bottom:8px"><div class="small mut">GA4 속성 ${esc(g.propertyId)}${g.last ? ' · 조회 ' + fmtDate(g.last.createdAt) : ''}</div><button class="btn primary fixed" id="ga4-load">${gl ? '다시 불러오기' : 'GA4 유입 데이터 불러오기'}</button></div><div id="ga4-prog"></div>`;
          if (gl) {
            const byP = Object.fromEntries(gl.byPlatform.map(x => [x.platform, x]));
            html += `<div class="note">${esc(gl.note)}</div><div class="grid g2"><div><b class="small">채널 그룹별 세션 (총 ${num(gl.totalSessions)})</b><table><thead><tr><th>채널 그룹</th><th class="right">세션</th><th style="width:34%">비중</th><th class="right">참여 세션</th></tr></thead><tbody>${gl.groups.map(x => `<tr><td>${esc(x.channelGroup)}</td><td class="right">${num(x.sessions)}</td><td><div class="row" style="gap:6px"><div class="bar" style="flex:1"><i style="width:${gl.totalSessions ? Math.round(x.sessions / gl.totalSessions * 100) : 0}%"></i></div><span class="fixed small">${gl.totalSessions ? Math.round(x.sessions / gl.totalSessions * 100) : 0}%</span></div></td><td class="right">${num(x.engagedSessions)}</td></tr>`).join('')}</tbody></table></div>
              <div><b class="small">등록 채널별 실제 유입</b><table><thead><tr><th>채널</th><th class="right">세션</th><th class="right">사용자</th><th>GA4 소스</th></tr></thead><tbody>${regs.map(c => { const p = byP[c.platform]; return `<tr><td>${esc(c.label)}</td><td class="right">${p ? num(p.sessions) : '0'}</td><td class="right">${p ? num(p.totalUsers) : '0'}</td><td class="small mut">${p ? esc(p.sources.slice(0, 3).join(', ')) : '해당 소스 없음'}</td></tr>`; }).join('') || '<tr><td colspan="4" class="mut">등록된 채널이 없습니다.</td></tr>'}</tbody></table><div class="small mut">같은 플랫폼의 소스를 합산한 값입니다. 0은 상위 100개 소스 안에 해당 플랫폼이 없다는 뜻입니다.</div></div></div>
              <details style="margin-top:10px"><summary>소스 / 매체 상위 ${gl.sources.length}개</summary><table><thead><tr><th>소스 / 매체</th><th class="right">세션</th><th class="right">사용자</th><th class="right">참여 세션</th></tr></thead><tbody>${gl.sources.map(x => `<tr><td>${esc(x.source)} / ${esc(x.medium)}</td><td class="right">${num(x.sessions)}</td><td class="right">${num(x.totalUsers)}</td><td class="right">${num(x.engagedSessions)}</td></tr>`).join('')}</tbody></table></details>`;
          }
        }
        // 실무 개선안 (채널·유입): 수집된 데이터에서 도출한 실행 목록
        const plan = d.actionPlan ? d.actionPlan.channelItems : [];
        if (plan.length) {
          html += `<h4 class="mh">실무 개선안 (채널·유입 실행 계획)</h4><div class="note">${esc(d.actionPlan.note)} 사이트 진단 과제까지 합친 전체 실행 계획은 PDF 출력과 공유 리포트의 마지막에 실립니다.</div>
            <table class="plan"><thead><tr><th>시기 · 영역</th><th>과제 · 근거 · 실행 방법</th><th>담당 · 난이도</th></tr></thead><tbody>${plan.map((it, i) => `<tr><td class="pw"><span class="st wh ${it.when}">${esc(it.whenLabel)}</span><div class="small mut">${esc(it.area)}</div></td><td><div class="lbl">${esc(it.title)}</div><div class="dt"><b>근거</b> ${esc(it.evidence)}</div><ol class="steps">${it.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>${it.list ? `<div class="small"><b>${esc(it.listLabel)}</b><ul class="steps">${it.list.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)}</a> <span class="mut">(${esc(l.meta)})</span></li>`).join('')}</ul></div>` : ''}${it.snippet ? `<div class="small" style="margin-top:6px"><b>${esc(it.snippetLabel)}</b> <button class="btn small" data-snip="${i}">복사</button></div><pre class="snip">${esc(it.snippet)}</pre>` : ''}</td><td class="pw">${esc(it.owner)}<div class="small mut">난이도 ${esc(it.effortLabel)}</div></td></tr>`).join('')}</tbody></table>`;
        } else if (cr && cr.registered) html += '<h4 class="mh">실무 개선안 (채널·유입 실행 계획)</h4><div class="note">현재 데이터에서 도출된 채널·유입 개선 과제가 없습니다.</div>';
        body.innerHTML = html;
        $$('[data-snip]', body).forEach(b => b.onclick = () => copyText(plan[+b.dataset.snip].snippet));
        const ad = $('#add-disc'); if (ad) ad.onclick = async () => { try { await api(`/sites/${s.id}/channels`, { method: 'POST', body: { urls: cr.discovered.map(x => x.url) } }); toast('채널을 등록했습니다. 다시 분석합니다.'); await loadSites(); const j = await api(`/sites/${s.id}/analysis/channels`, { method: 'POST' }); await waitJob(j.jobId); viewAnalysis(view); } catch (e) { toast(e.message, true); } };
        const gb = $('#ga4-load'); if (gb) gb.onclick = async () => { progressBox($('#ga4-prog'), 'GA4에서 유입 데이터를 불러오는 중...'); try { await api(`/sites/${s.id}/ga4`); toast('불러왔습니다.'); viewAnalysis(view); } catch (e) { $('#ga4-prog').innerHTML = `<div class="note warn">${esc(e.message)}</div>`; } };
      } else if (analysisTab === 'onsite') {
        body.innerHTML = `<p class="mut">크롤링한 페이지별 AI 인용 준비도 점수와 이슈입니다.</p><table><thead><tr><th>페이지</th><th>점수</th><th>단어</th><th>텍스트비율</th><th>이미지(alt누락)</th><th>스키마</th><th>Q&A</th><th>이슈</th></tr></thead><tbody>${r.pages.map(p => `<tr><td><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title || '(제목 없음)')}</a><div class="small mut">${esc(p.url)}</div></td><td>${scorePill(p.score)}</td><td>${p.words}</td><td>${Math.round(p.textRatio * 100)}%</td><td>${p.images} (${p.missingAlt})</td><td class="small">${esc(p.schema.join(', ') || '-')}</td><td>${p.questionHeadings}</td><td class="small">${p.issues.map(i => `<span class="st warn" style="margin:1px">${esc(i)}</span>`).join(' ') || '<span class="st pass">양호</span>'}</td></tr>`).join('')}</tbody></table>
          ${a.crawlMeta && a.crawlMeta.errors.length ? `<details style="margin-top:10px"><summary>접근 실패 URL ${a.crawlMeta.errors.length}개</summary><table>${a.crawlMeta.errors.map(e => `<tr><td class="small">${esc(e.url)}</td><td class="small">${esc(e.error || e.status)}</td></tr>`).join('')}</table></details>` : ''}`;
      } else if (analysisTab === 'gaps') {
        const g = r.gaps;
        body.innerHTML = `<p class="mut">프로젝트 설정의 키워드별로 전용 콘텐츠가 있는지, 질문-답변 구조가 있는지 확인합니다.</p>
          ${g.keywords.length ? `<table><thead><tr><th>키워드</th><th>상태</th><th>전용 페이지</th><th>본문 언급</th><th>Q&A</th><th>제안</th></tr></thead><tbody>${g.keywords.map(x => `<tr><td><b>${esc(x.keyword)}</b></td><td><span class="st gap ${x.level}">${x.level === 'missing' ? '콘텐츠 없음' : x.level === 'weak' ? '전용 페이지 없음' : x.level === 'partial' ? 'FAQ 부재' : '충분'}</span></td><td>${x.dedicatedPages}</td><td>${x.mentionPages}</td><td>${x.qaPages}</td><td class="small">${esc(x.suggestion)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">프로젝트 설정에서 키워드를 등록하면 키워드별 사각지대를 분석합니다.</div>'}
          <h3 style="margin-top:18px">누락된 콘텐츠 유형</h3>${g.generic.length ? `<ul>${g.generic.map(x => `<li><b>${esc(x.topic)}</b> — ${esc(x.why)}</li>`).join('')}</ul>` : '<p class="mut">주요 콘텐츠 유형이 모두 있습니다.</p>'}`;
      } else if (analysisTab === 'strategy') {
        const st = d.strategy && d.strategy.result;
        body.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="mut">진단·가시성·외부 언급 결과를 종합해 광고주에게 보낼 개선 전략 보고서를 작성합니다. ${state.aiAvailable ? '<span class="st pass">AI 작성</span>' : '<span class="st info">규칙 기반 작성 (AI 키 등록 시 심층 보고서)</span>'}</div>${runBtn('strategy', st ? '보고서 다시 작성' : '전략 보고서 작성', 'st')}${st ? '<button class="btn fixed" id="copy-md">마크다운 복사</button>' : ''}</div>
          ${st ? `<div class="small mut">작성 ${fmtDate(d.strategy.createdAt)} · ${st.engine === 'claude' ? 'AI' : '규칙 기반'}${st.aiError ? ' · AI 오류: ' + esc(st.aiError) : ''}</div><div class="md" style="margin-top:10px">${md(st.markdown)}</div>` : `<h4>우선 개선 과제 (진단 기반)</h4><ol>${r.priorities.slice(0, 10).map(p => `<li><span class="st info">${esc(p.engine)}</span> <b>${esc(p.label)}</b> — ${esc(p.detail)}<div class="fx">조치: ${esc(p.fix)}</div></li>`).join('')}</ol>`}`;
        if (st) $('#copy-md').onclick = () => copyText(st.markdown);
      } else if (analysisTab === 'checks') {
        const icon = x => `<span class="st ${x}">${x === 'pass' ? '양호' : x === 'warn' ? '주의' : '개선'}</span>`;
        body.innerHTML = (r.summary.breakdown ? '' : LEGACY_NOTE) + `<p class="mut">항목마다 판정, 득점/배점, 근거 수준, 사용한 데이터, 판정 기준을 함께 표시합니다. 득점은 양호 100%, 주의 50%, 개선 0%로 계산합니다.</p>` +
          Object.values(r.engines).map(e => `<h4 style="margin:18px 0 6px">${esc(e.name)} <span class="chip">${e.score}점</span>${e.max ? ` <span class="small mut" style="font-weight:400">= 득점 ${e.earned} ÷ 배점 ${e.max} × 100</span>` : ''}</h4><table class="checks"><thead><tr><th>판정</th><th>항목 · 측정 결과 · 산정 근거</th><th class="nowrap right">득점/배점</th></tr></thead><tbody>${e.checks.map(c => `<tr><td class="stc">${icon(c.status)}</td><td><div class="lbl">${esc(c.label)}${c.basisLabel ? ` <span class="st basis ${esc(c.basis)}">${esc(c.basisLabel)}</span>` : ''}</div><div class="dt">${esc(c.detail)}</div>${c.status !== 'pass' ? `<div class="fx">조치: ${esc(c.fix)}</div>` : ''}${c.pages && c.pages.length ? `<div class="small mut">${c.pages.map(p => esc(p.url) + (p.value ? ' → ' + esc(p.value) : '')).join('<br>')}</div>` : ''}${c.rule ? `<div class="basis-cell small"><div><b>판정 기준</b> ${esc(c.rule)}</div><div><b>사용 데이터</b> ${esc(c.src)}</div><div><b>근거</b> ${esc(c.ref)}</div></div>` : ''}</td><td class="nowrap right">${c.max != null ? `<b>${c.earned}</b> / ${c.max}` : '-'}</td></tr>`).join('')}</tbody></table>`).join('') +
          (a.crawlMeta ? `<details style="margin-top:14px"><summary>robots.txt / llms.txt 원문 (판정에 사용한 원본)</summary><pre>${esc(a.crawlMeta.robotsRaw || '(robots.txt 없음)')}\n\n--- llms.txt ---\n${esc(a.crawlMeta.llmsRaw || '(llms.txt 없음)')}</pre></details>` : '');
      } else if (analysisTab === 'method') {
        const m = r.summary.methodology; const b = r.summary.breakdown;
        if (!m || !b) { body.innerHTML = LEGACY_NOTE; }
        else {
          const all = Object.values(r.engines).flatMap(e => e.checks);
          const totalW = all.reduce((x, c) => x + c.max, 0) || 1;
          const share = Object.entries(m.basisLevels).map(([k, v]) => { const cs = all.filter(c => c.basis === k); const w = cs.reduce((x, c) => x + c.max, 0); return { k, label: v.label, desc: v.desc, count: cs.length, w, pct: Math.round(w / totalW * 100) }; });
          body.innerHTML = `
            <h4 class="mh">1. 점수 계산식</h4>
            <ul><li>${esc(m.formula.check)}</li><li>${esc(m.formula.engine)}</li><li>${esc(m.formula.overall)}</li><li>${esc(m.formula.page)}</li></ul>
            <table><thead><tr><th>영역</th><th class="right">득점 / 배점</th><th class="right">영역 점수</th><th class="right">가중치</th><th class="right">종합 기여</th></tr></thead><tbody>${b.map(x => `<tr><td>${esc(x.name)}</td><td class="right">${x.earned} / ${x.max}</td><td class="right">${x.score}</td><td class="right">${Math.round(x.weight * 100)}%</td><td class="right">${x.contribution}</td></tr>`).join('')}<tr><td colspan="4" class="right"><b>합계 (반올림)</b></td><td class="right"><b>${r.summary.overall}</b></td></tr></tbody></table>
            <div class="note warn">${esc(m.weightNote)}</div>
            <h4 class="mh">2. 등급 산정 기준과 판정 근거</h4>
            ${F.grade || ''}
            <div class="note warn">${esc(m.gradeNote)}</div>
            <h4 class="mh">3. 항목별 근거 수준</h4>
            <p class="mut">각 항목이 실제 검색·AI 노출에 영향을 준다는 근거가 얼마나 확실한지 구분했습니다. 이번 진단에 적용된 ${all.length}개 항목 기준입니다.</p>
            <table><thead><tr><th>근거 수준</th><th>의미</th><th class="right">항목 수</th><th style="width:26%">전체 배점 중 비중</th></tr></thead><tbody>${share.map(x => `<tr><td><span class="st basis ${x.k}">${esc(x.label)}</span></td><td class="small">${esc(x.desc)}</td><td class="right">${x.count}</td><td><div class="row" style="gap:8px"><div class="bar" style="flex:1"><i style="width:${x.pct}%"></i></div><span class="fixed small">${x.pct}%</span></div></td></tr>`).join('')}</tbody></table>
            <h4 class="mh">4. 사용한 데이터</h4>
            <ul>${m.dataSources.map(x => `<li><b>${esc(x.name)}</b> — ${esc(x.detail)}</li>`).join('')}</ul>
            <h4 class="mh">5. 한계와 해석 시 주의</h4>
            <ul>${m.limitations.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
            <h4 class="mh">6. 이번 진단의 수집 정보</h4>
            <p class="small">수집 시각 ${fmtDate(m.crawl.startedAt)} · 분석 페이지 ${m.crawl.pages}개 (최대 ${m.crawl.maxPages}개) · 접근 실패 ${m.crawl.errors}건 · 소요 ${(m.crawl.durationMs / 1000).toFixed(1)}초 · JavaScript 실행 안 함 · 산정 기준 버전 ${esc(m.version)}</p>`;
        }
      }
      $$('[data-run]', body).forEach(b => b.onclick = () => runJob(b.dataset.run, '분석 실행 중... (수 분 소요될 수 있습니다)'));
    }
    renderTab();
    const gm = $('#go-method');
    if (gm) gm.onclick = (e) => { e.preventDefault(); analysisTab = 'method'; $$('[data-tab]', view).forEach(x => x.classList.toggle('active', x.dataset.tab === 'method')); renderTab(); $('#tab-body').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  }

  // ---------- 5. 성과추적 ----------
  async function viewTracking(view) {
    sitePicker(() => viewTracking(view));
    const s = site();
    const { items } = await api('/tracks' + (s ? '?siteId=' + s.id : ''));
    view.innerHTML = `
      <div class="card"><h3>콘텐츠 인용 추적</h3><p class="mut">URL을 등록하면 해당 페이지의 AI 인용 준비도를 점검하고, ${state.aiAvailable ? '등록된 프롬프트에 대한 AI 답변에서 이 URL/도메인이 인용되는지 추적합니다.' : 'AI 키를 등록하면 프롬프트 답변 내 인용 여부까지 추적합니다.'} 주기적으로 실행해 변화를 확인하세요.</p>
        <form id="tf" class="row"><input type="text" name="url" placeholder="https://example.com/blog/post" required><input type="text" name="label" placeholder="메모 (선택)" style="max-width:200px"><button class="btn primary" type="submit">추적 URL 추가</button>${items.length ? '<button class="btn" type="button" id="run-all">전체 실행</button>' : ''}</form><div id="tprog"></div></div>
      <div class="card"><h3>추적 중인 URL (${items.length})</h3>${items.length ? `<table><thead><tr><th>URL</th><th>페이지 점수</th><th>인용 준비도</th><th>AI 인용 (시뮬레이션)</th><th>추이</th><th>최근 실행</th><th></th></tr></thead><tbody>${items.map(t => { const l = t.lastRun && t.lastRun.result; return `<tr><td><a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(l && l.title ? l.title : t.url)}</a><div class="small mut">${esc(t.url)}${t.label ? ' · ' + esc(t.label) : ''}</div></td><td>${l && l.ok ? scorePill(l.pageScore) : '-'}</td><td>${l && l.ok ? scorePill(l.readiness.score) : l && !l.ok ? '<span class="st fail">접속 실패</span>' : '-'}</td><td>${l && l.ok && l.citations.available ? `${l.citations.citedUrlCount}/${l.citations.results.length} URL · ${l.citations.citedDomainCount} 도메인` : '<span class="mut">-</span>'}</td><td>${sparkline(t.history.filter(h => h.ok).map(h => h.readiness))}</td><td class="small mut nowrap">${t.lastRun ? fmtDate(t.lastRun.createdAt) : '-'} (${t.runCount}회)</td><td class="nowrap"><button class="btn small" data-trun="${t.id}">실행</button> <button class="btn small" data-tshow="${t.id}" ${l ? '' : 'disabled'}>상세</button> <button class="btn small danger" data-tdel="${t.id}">삭제</button></td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">추적 중인 URL이 없습니다.</div>'}</div>`;
    $('#tf').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); try { await api('/tracks', { method: 'POST', body: { siteId: s ? s.id : '', url: fd.get('url'), label: fd.get('label') } }); viewTracking(view); } catch (err) { toast(err.message, true); } };
    const run = async (id) => { const upd = progressBox($('#tprog'), '추적 실행 중...'); const j = await api(`/tracks/${id}/run`, { method: 'POST' }); await waitJob(j.jobId, upd); };
    $$('[data-trun]', view).forEach(b => b.onclick = async () => { try { await run(b.dataset.trun); toast('완료'); viewTracking(view); } catch (e) { $('#tprog').innerHTML = ''; toast(e.message, true); } });
    const ra = $('#run-all'); if (ra) ra.onclick = async () => { try { for (const t of items) await run(t.id); toast('전체 완료'); viewTracking(view); } catch (e) { $('#tprog').innerHTML = ''; toast(e.message, true); } };
    $$('[data-tdel]', view).forEach(b => b.onclick = async () => { if (!confirm('삭제할까요?')) return; await api('/tracks/' + b.dataset.tdel, { method: 'DELETE' }); viewTracking(view); });
    $$('[data-tshow]', view).forEach(b => b.onclick = () => {
      const t = items.find(x => x.id === b.dataset.tshow); const l = t.lastRun.result;
      modal(`<h3>${esc(l.title || t.url)}</h3><div class="small mut">${fmtDate(t.lastRun.createdAt)} · HTTP ${l.status} · ${l.words}단어 · 스키마 ${esc((l.schema || []).join(', ') || '없음')}</div>
        ${l.ok ? `<h4>인용 준비도 ${l.readiness.score}점</h4><div class="small mut">아래 ${l.readiness.items.length}개 항목 중 충족한 비율입니다 (항목당 동일 배점, 자체 기준). 해당 URL의 서버 HTML을 직접 받아 확인한 값입니다.</div><table>${l.readiness.items.map(i => `<tr><td>${i.ok ? '<span class="st pass">양호</span>' : '<span class="st fail">개선</span>'}</td><td>${esc(i.label)}${i.ok ? '' : `<div class="fx">${esc(i.tip)}</div>`}</td></tr>`).join('')}</table>
        ${l.citations.available ? `<h4>프롬프트별 AI 인용 (시뮬레이션)</h4><div class="note">${esc(l.citations.method || 'Claude 모델에게 웹 검색 없이 질문한 답변 기준이며 실제 AI 검색 서비스의 인용 여부와 다를 수 있습니다.')}</div><table>${l.citations.results.map(c => `<tr><td>${esc(c.prompt)}</td><td class="nowrap">${c.citedUrl ? '<span class="st pass">URL 인용</span>' : c.citedDomain ? '<span class="st info">도메인 언급</span>' : '<span class="st off">미인용</span>'}</td></tr>`).join('')}</table>` : ''}` : `<p class="err">${esc(l.error)}</p>`}
        <div class="row" style="margin-top:10px"><button class="btn" id="mc">닫기</button></div>`);
      $('#mc').onclick = closeModal;
    });
  }

  // ---------- 6. 프로젝트 설정 ----------
  async function viewSettings(view) {
    sitePicker(null);
    await loadSites();
    const chVal = (s, platform) => (s.channels || []).filter(c => c.platform === platform).map(c => c.url).join(', ');
    const siteForm = (s = {}) => `<form id="sf"><input type="hidden" name="id" value="${esc(s.id || '')}">
      <div class="grid g2"><label>광고주<select name="advertiserId">${state.advertisers.map(a => `<option value="${a.id}" ${a.id === s.advertiserId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label><label>프로젝트명<input type="text" name="name" value="${esc(s.name || '')}" placeholder="예) 위플랫폼 홈페이지"></label></div>
      <div class="grid g2"><label>내 브랜드명 *<input type="text" name="brand" value="${esc(s.brand || '')}" placeholder="AI 답변에서 찾을 브랜드명" required></label><label>대표 URL *<input type="text" name="url" value="${esc(s.url || '')}" placeholder="https://" required></label></div>
      <div class="grid g2"><label>업종<input type="text" name="industry" value="${esc(s.industry || '')}" placeholder="예) 홈페이지 제작, 화장품"></label><label>&nbsp;<span class="small mut" style="font-weight:400">경쟁사는 아래 칸에 입력하세요.</span></label></div>
      <label>경쟁사 (한 줄에 하나, "이름 주소" 형식. 주소가 있는 최대 3곳을 같은 기준으로 진단·비교)<textarea name="competitors" style="min-height:70px" placeholder="경쟁브랜드A https://competitor-a.com&#10;경쟁브랜드B competitor-b.co.kr">${esc([...(s.competitorSites || []).map(c => `${c.name ? c.name + ' ' : ''}${c.url}`), ...(s.competitors || []).filter(n => !(s.competitorSites || []).some(c => (c.name || '') === n || c.url.includes(n)))].join('\n'))}</textarea></label>
      <label>핵심 키워드 (쉼표 또는 줄바꿈 구분) *<textarea name="keywords" placeholder="예) 홈페이지 제작, 반응형 웹, 쇼핑몰 구축" required>${esc((s.keywords || []).join(', '))}</textarea></label>
      <label>추가 추적 URL (줄바꿈 구분)<textarea name="urls" placeholder="https://example.com/product/1">${esc((s.urls || []).join('\n'))}</textarea></label>
      <h4 style="margin:14px 0 8px">SNS·채널 (유입 분석용)</h4>
      <div class="grid g2"><label>Instagram<input type="text" name="instagram" value="${esc(chVal(s, 'instagram'))}" placeholder="@계정 또는 프로필 URL"></label><label>YouTube<input type="text" name="youtube" value="${esc(chVal(s, 'youtube'))}" placeholder="@핸들 또는 채널 URL"></label></div>
      <div class="grid g2"><label>TikTok<input type="text" name="tiktok" value="${esc(chVal(s, 'tiktok'))}" placeholder="@계정 또는 프로필 URL"></label><label>네이버 블로그<input type="text" name="naverblog" value="${esc(chVal(s, 'naverblog'))}" placeholder="블로그 ID 또는 URL"></label></div>
      <label>기타 채널 URL (Facebook, X, 카카오톡 채널, 스마트스토어 등, 줄바꿈 또는 쉼표 구분)<textarea name="otherChannels" style="min-height:60px">${esc((s.channels || []).filter(c => !['instagram', 'youtube', 'tiktok', 'naverblog'].includes(c.platform)).map(c => c.url).join('\n'))}</textarea></label>
      <label>GA4 속성 ID (숫자, 선택. 실제 채널별 유입 수치 조회에 사용)<input type="text" name="ga4PropertyId" value="${esc(s.ga4PropertyId || '')}" placeholder="예) 123456789"></label>
      <label>브랜드 설명 (프롬프트 생성·보고서에 활용)<textarea name="description">${esc(s.description || '')}</textarea></label>
      <div class="row"><button class="btn primary" type="submit">${s.id ? '저장' : '프로젝트 추가'}</button><button class="btn" type="button" id="mc">취소</button></div></form>`;
    view.innerHTML = `
      <div class="card"><h3>광고주 <span class="sp"><button class="btn small primary" id="add-adv">광고주 추가</button></span></h3>
        ${state.advertisers.length ? `<table><thead><tr><th>광고주</th><th>담당/연락처</th><th>메모</th><th>사이트</th><th></th></tr></thead><tbody>${state.advertisers.map(a => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.contact || '-')}</td><td class="small">${esc(a.memo || '')}</td><td>${a.siteCount}</td><td class="nowrap right"><button class="btn small" data-aedit="${a.id}">수정</button> <button class="btn small danger" data-adel="${a.id}">삭제</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">광고주를 추가하세요.</div>'}</div>
      <div class="card"><h3>프로젝트(사이트) <span class="sp"><button class="btn small primary" id="add-site">프로젝트 추가</button></span></h3>
        ${state.sites.length ? `<table><thead><tr><th>프로젝트</th><th>광고주</th><th>브랜드</th><th>키워드</th><th>경쟁사</th><th>진단</th><th></th></tr></thead><tbody>${state.sites.map(s => `<tr><td><b>${esc(s.name)}</b><div class="small mut">${esc(s.url)}</div></td><td>${esc(s.advertiserName)}</td><td>${esc(s.brand || '-')}</td><td><div class="chips">${(s.keywords || []).slice(0, 5).map(k => `<span class="chip">${esc(k)}</span>`).join('')}${s.keywords && s.keywords.length > 5 ? `<span class="chip">+${s.keywords.length - 5}</span>` : ''}</div></td><td class="small">${esc((s.competitors || []).join(', ') || '-')}</td><td>${s.lastAudit ? scorePill(s.lastAudit.summary.overall) + `<div class="small mut">${s.auditCount}회</div>` : '<span class="mut">-</span>'}</td><td class="nowrap right"><button class="btn small" data-sedit="${s.id}">수정</button> <button class="btn small danger" data-sdel="${s.id}">삭제</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">프로젝트를 추가하세요.</div>'}</div>`;
    const advForm = (a = {}) => { modal(`<h3>${a.id ? '광고주 수정' : '광고주 추가'}</h3><form id="af"><label>광고주명 *<input type="text" name="name" value="${esc(a.name || '')}" required></label><label>담당자/연락처<input type="text" name="contact" value="${esc(a.contact || '')}"></label><label>메모<textarea name="memo">${esc(a.memo || '')}</textarea></label><div class="row"><button class="btn primary" type="submit">저장</button><button class="btn" type="button" id="mc">취소</button></div></form>`); $('#mc').onclick = closeModal; $('#af').onsubmit = async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); try { await api(a.id ? '/advertisers/' + a.id : '/advertisers', { method: a.id ? 'PUT' : 'POST', body: fd }); closeModal(); viewSettings(view); } catch (err) { toast(err.message, true); } }; };
    $('#add-adv').onclick = () => advForm();
    $$('[data-aedit]').forEach(b => b.onclick = () => advForm(state.advertisers.find(a => a.id === b.dataset.aedit)));
    $$('[data-adel]').forEach(b => b.onclick = async () => { if (!confirm('광고주와 소속 사이트·데이터가 모두 삭제됩니다. 계속할까요?')) return; await api('/advertisers/' + b.dataset.adel, { method: 'DELETE' }); viewSettings(view); });
    const openSite = (s) => { if (!state.advertisers.length) { toast('먼저 광고주를 추가하세요.', true); return; } modal(`<h3>${s && s.id ? '프로젝트 수정' : '프로젝트 추가'}</h3>${siteForm(s || {})}`); $('#mc').onclick = closeModal; $('#sf').onsubmit = async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); const id = fd.id; delete fd.id; try { const r = await api(id ? '/sites/' + id : '/sites', { method: id ? 'PUT' : 'POST', body: fd }); state.siteId = r.item.id; localStorage.setItem('siteId', r.item.id); closeModal(); const rej = [...(r.rejectedChannels || []), ...(r.rejectedCompetitors || [])]; toast(rej.length ? `저장했습니다. 인식하지 못한 입력: ${rej.join(', ')}` : '저장되었습니다.', rej.length > 0); viewSettings(view); } catch (err) { toast(err.message, true); } }; };
    $('#add-site').onclick = () => openSite();
    $$('[data-sedit]').forEach(b => b.onclick = () => openSite(state.sites.find(s => s.id === b.dataset.sedit)));
    $$('[data-sdel]').forEach(b => b.onclick = async () => { if (!confirm('프로젝트와 진단·프롬프트·리포트가 모두 삭제됩니다. 계속할까요?')) return; await api('/sites/' + b.dataset.sdel, { method: 'DELETE' }); viewSettings(view); });
  }

  // ---------- 7. 연동 관리 ----------
  async function viewIntegrations(view) {
    sitePicker(null);
    const d = await api('/integrations'); state.aiAvailable = d.anthropic.configured; updateAiBadge();
    const q = new URLSearchParams(location.hash.split('?')[1] || '');
    if (q.get('gsc') === 'connected') toast('구글 서치 콘솔이 연결되었습니다.'); if (q.get('gsc') === 'error') toast('연결 실패: ' + (q.get('msg') || ''), true);
    view.innerHTML = `
      <div class="grid g2">
        <div class="card"><h3>Claude API (AI 엔진) ${d.anthropic.configured ? '<span class="st pass">연동됨</span>' : '<span class="st warn">미연동</span>'}</h3>
          <p class="mut small">브랜드 가시성 테스트, AI 전략 보고서, 프롬프트 자동 생성, 이미지 텍스트 추출(Vision)에 사용됩니다. 모델: <code>${esc(d.anthropic.model)}</code>${d.anthropic.source === 'env' ? ' · 환경변수 ANTHROPIC_API_KEY 사용 중' : ''}</p>
          <form id="akf"><label>API 키<input type="password" name="apiKey" placeholder="sk-ant-..." autocomplete="off"></label><div class="row"><button class="btn primary" type="submit">저장</button>${d.anthropic.source === 'settings' ? '<button class="btn danger" type="button" id="ak-del">키 삭제</button>' : ''}</div></form></div>
        <div class="card"><h3>Google Search Console · Analytics ${d.google.connected ? '<span class="st pass">연결됨</span>' : d.google.configured ? '<span class="st info">인증 필요</span>' : '<span class="st warn">미설정</span>'}</h3>
          <p class="mut small">Google Cloud Console에서 OAuth 클라이언트(웹 애플리케이션)를 만들고 승인된 리디렉션 URI에 아래 주소를 등록하세요.<br><code>${esc(d.google.redirectUri)}</code></p>
          <form id="gf"><div class="grid g2"><label>Client ID<input type="text" name="clientId" placeholder="xxxx.apps.googleusercontent.com"></label><label>Client Secret<input type="password" name="clientSecret" autocomplete="off"></label></div><div class="row"><button class="btn" type="submit">저장</button>${d.google.configured ? `<a class="btn primary" href="/api/integrations/gsc/auth">${d.google.connected ? '다시 연결' : 'Google 계정 연결'}</a>` : ''}${d.google.connected ? '<button class="btn danger" type="button" id="gsc-dc">연결 해제</button>' : ''}</div></form></div>
      </div>
      ${d.google.connected ? `<div class="card"><h3>서치 콘솔 성과 (최근 28일)</h3><div class="row"><select id="gsc-site" style="max-width:360px"></select><select id="gsc-dim" style="max-width:160px"><option value="query">검색어</option><option value="page">페이지</option><option value="device">기기</option></select><button class="btn primary fixed" id="gsc-load">불러오기</button></div><div id="gsc-body" style="margin-top:12px"></div></div>` : ''}
      ${d.google.connected ? `<div class="card"><h3>Google Analytics 4 (실제 유입 데이터)</h3><p class="mut small">분석 &gt; 채널·유입 분석에서 채널 그룹·소스별 세션을 조회하는 데 사용합니다. 아래에서 속성 ID를 확인해 프로젝트 설정의 "GA4 속성 ID"에 입력하세요. 이전에 연결한 계정이라면 애널리틱스 읽기 권한이 없을 수 있으니 "다시 연결"을 한 번 눌러 주세요.</p><button class="btn" id="ga4-props">내 GA4 속성 목록 불러오기</button><div id="ga4-props-body" style="margin-top:10px"></div></div>` : ''}
      <div class="card"><h3>네이버 서치어드바이저</h3><p class="mut small">${esc(d.naver.note)} 진단 결과의 "네이버" 항목(소유확인 메타, Yeti 허용, 사이트맵·RSS 제출)을 따라 <a href="${d.naver.url}" target="_blank" rel="noopener">서치어드바이저</a>에서 설정하세요.</p></div>
      <div class="card"><h3>데이터 저장소 ${d.storage && d.storage.type === 'postgres' ? (d.storage.ok ? '<span class="st pass">Postgres 연결됨</span>' : '<span class="st fail">저장 오류</span>') : '<span class="st warn">서버 파일</span>'}</h3>
        <p class="mut small">${d.storage && d.storage.type === 'postgres' ? `프로젝트·진단 결과를 ${esc(d.storage.detail)}에 저장합니다. 재배포·재시작해도 데이터가 유지됩니다.${d.storage.lastSavedAt ? ' 마지막 저장 ' + fmtDate(d.storage.lastSavedAt) + '.' : ''}${d.storage.lastError ? ' 최근 오류: ' + esc(d.storage.lastError) : ''}` : '데이터를 서버 파일에 저장하고 있습니다. Render 무료 플랜에서는 재배포할 때 데이터가 초기화됩니다. Render 서비스의 Environment에 DATABASE_URL(예: Neon 무료 Postgres 연결 문자열)을 등록하면 영구 저장됩니다.'} 오래된 진단 이력은 사이트별 최근 10건, 분석 결과는 종류별 최근 5건만 보관하며 공유 링크는 정리하지 않습니다.</p></div>
      <div id="v2-int"></div>
      <div class="card"><h3>공개 주소</h3><p class="mut small">광고주 공유 링크는 <code>${esc(d.publicBaseUrl)}/r/…</code> 형식으로 생성됩니다. 도메인을 바꾸려면 환경변수 PUBLIC_BASE_URL을 설정하세요.</p></div>`;
    if (window.WP && WP.v2) WP.v2.integrations($('#v2-int'));
    $('#akf').onsubmit = async (e) => { e.preventDefault(); const key = e.target.apiKey.value.trim(); if (!key) return toast('키를 입력하세요.', true); await api('/integrations/anthropic', { method: 'POST', body: { apiKey: key } }); toast('저장되었습니다.'); viewIntegrations(view); };
    const akd = $('#ak-del'); if (akd) akd.onclick = async () => { await api('/integrations/anthropic', { method: 'POST', body: { apiKey: '' } }); viewIntegrations(view); };
    $('#gf').onsubmit = async (e) => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); if (!fd.clientId || !fd.clientSecret) return toast('Client ID와 Secret을 모두 입력하세요.', true); await api('/integrations/google', { method: 'POST', body: fd }); toast('저장되었습니다. Google 계정 연결을 진행하세요.'); viewIntegrations(view); };
    const gp = $('#ga4-props'); if (gp) gp.onclick = async () => { const b = $('#ga4-props-body'); progressBox(b, '불러오는 중...'); try { const { items } = await api('/integrations/ga4/properties'); b.innerHTML = items.length ? `<table><thead><tr><th>속성 ID</th><th>속성 이름</th><th>계정</th></tr></thead><tbody>${items.map(p => `<tr><td><code>${esc(p.id)}</code></td><td>${esc(p.name)}</td><td>${esc(p.account)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">접근 가능한 GA4 속성이 없습니다.</div>'; } catch (e) { b.innerHTML = `<div class="note warn">${esc(e.message)}</div>`; } };
    const dc = $('#gsc-dc'); if (dc) dc.onclick = async () => { await api('/integrations/gsc/disconnect', { method: 'POST' }); viewIntegrations(view); };
    if (d.google.connected) {
      try { const { items } = await api('/integrations/gsc/sites'); $('#gsc-site').innerHTML = items.map(i => `<option value="${esc(i.siteUrl)}">${esc(i.siteUrl)} (${esc(i.permission)})</option>`).join('') || '<option value="">등록된 속성 없음</option>'; } catch (e) { $('#gsc-body').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
      $('#gsc-load').onclick = async () => { const b = $('#gsc-body'); progressBox(b, '불러오는 중...'); try { const { rows } = await api(`/integrations/gsc/performance?siteUrl=${encodeURIComponent($('#gsc-site').value)}&dimension=${$('#gsc-dim').value}`); b.innerHTML = rows.length ? `<table><thead><tr><th>${$('#gsc-dim').selectedOptions[0].text}</th><th class="right">클릭</th><th class="right">노출</th><th class="right">CTR</th><th class="right">평균 순위</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.key)}</td><td class="right">${r.clicks}</td><td class="right">${r.impressions}</td><td class="right">${r.ctr}%</td><td class="right">${r.position}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">데이터가 없습니다.</div>'; } catch (e) { b.innerHTML = `<p class="err">${esc(e.message)}</p>`; } };
    }
  }

  window.WP = { $, $$, esc, api, toast, modal, closeModal, waitJob, progressBox, showFail, copyText, fmtDate, scorePill, md, state, site, loadSites, sitePicker };

  // ---------- 라우터 ----------
  const routes = { dashboard: ['대시보드', viewDashboard], prompts: ['프롬프트', viewPrompts], run: ['실행', viewRun], analysis: ['분석', viewAnalysis], tracking: ['성과추적', viewTracking], settings: ['프로젝트 설정', viewSettings], integrations: ['연동 관리', viewIntegrations] };
  function updateAiBadge() { const b = $('#ai-badge'); b.textContent = state.aiAvailable ? 'AI 연동됨' : 'AI 미연동'; b.classList.toggle('on', state.aiAvailable); }
  async function render() {
    const key = (location.hash.replace(/^#\//, '').split('?')[0]) || 'dashboard';
    const route = routes[key] || routes.dashboard;
    $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === key));
    $('#page-title').textContent = route[0];
    $('#sidebar').classList.remove('open');
    const view = $('#view'); view.innerHTML = '<div class="progress"><div class="spinner"></div><span>불러오는 중...</span></div>';
    try { await loadSites(); await route[1](view); } catch (e) { if (e.message !== 'unauthorized') view.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
    updateAiBadge();
  }
  window.addEventListener('hashchange', render);
  $('#logout').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/login'; };
  $('#menu-toggle').onclick = () => $('#sidebar').classList.toggle('open');
  api('/me').then(j => { if (!j.user) location.href = '/login'; else { api('/integrations').then(d => { state.aiAvailable = d.anthropic.configured; updateAiBadge(); }).catch(() => {}); render(); } }).catch(() => {});
})();
