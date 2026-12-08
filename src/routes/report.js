// 광고주 공유용 공개 리포트 페이지: /r/:token
const express = require('express');
const db = require('../db');
const auth = require('../auth');
const actions = require('../services/actions');
const proposals = require('../services/proposals');
const R = require('../render');
const gsc = require('../gsc');
const { gradeInfo } = require('../engines/grade');
const router = express.Router();

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// 최소 마크다운 → HTML (제목, 목록, 표, 굵게, 문단)
function md(src) {
  const lines = String(src || '').split(/\r?\n/); const out = []; let list = null; let table = null;
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>');
  const flush = () => { if (list) { out.push(`</${list}>`); list = null; } if (table) { out.push('</tbody></table>'); table = null; } };
  for (const raw of lines) {
    const l = raw.trimEnd();
    if (/^\|.*\|$/.test(l)) {
      const cells = l.slice(1, -1).split('|').map(c => c.trim());
      if (cells.every(c => /^:?-{2,}:?$/.test(c))) continue;
      if (!table) { if (list) { out.push(`</${list}>`); list = null; } table = true; out.push(`<table><thead><tr>${cells.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>`); }
      else out.push(`<tr>${cells.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`);
      continue;
    }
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

function ring(score, label) {
  const r = 34, c = 2 * Math.PI * r, off = c * (1 - score / 100);
  const color = score >= 75 ? '#16a34a' : score >= 50 ? '#d97706' : '#dc2626';
  return `<div class="ring"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="${r}" stroke="#e5e7eb" stroke-width="8" fill="none"/><circle cx="40" cy="40" r="${r}" stroke="${color}" stroke-width="8" fill="none" stroke-dasharray="${c}" stroke-dashoffset="${off}" stroke-linecap="round" transform="rotate(-90 40 40)"/><text x="40" y="45" text-anchor="middle" font-size="20" font-weight="700" fill="#111827">${score}</text></svg><div class="ring-label">${esc(label)}</div></div>`;
}

const notFound = (msg) => `<!doctype html><meta charset="utf-8"><title>리포트 없음</title><body style="font-family:sans-serif;padding:40px">${msg}</body>`;
const latest = (col, pred) => db.find(col, pred).sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0] || null;

// 사이트의 최신 진단·분석 결과로 리포트 스냅샷을 만든다 (공유 링크 생성과 PDF 출력이 같은 구조를 쓴다).
function snapshotFor(site) {
  const audit = latest('audits', x => x.siteId === site.id);
  if (!audit) return null;
  const run = (kind) => { const x = latest('promptRuns', p => p.siteId === site.id && p.kind === kind); return x ? x.result : null; };
  const adv = db.get('advertisers', site.advertiserId);
  return {
    site: { url: site.url, name: site.name, brand: site.brand, keywords: site.keywords, competitors: site.competitors, description: site.description || '', industry: site.industry || '', advertiser: adv ? adv.name : '' },
    audit: { createdAt: audit.createdAt, result: audit.result }, visibility: run('visibility'), offsite: run('offsite'), strategy: run('strategy'), channels: run('channels'), ga4: run('ga4'),
    compare: run('compare'), prompts: db.find('prompts', p => p.siteId === site.id && p.active !== false).map(p => p.text), gscConnected: gsc.connected()
  };
}

// r = { title, snapshot }. opts.autoPrint: 열자마자 인쇄(PDF 저장) 창을 띄운다. opts.shared: 공유 링크로 열람 중인지.
function buildHtml(r, opts = {}) {
  const s = r.snapshot; const a = s.audit.result; const sum = a.summary;
  const statusIcon = st => st === 'pass' ? '<span class="st pass">양호</span>' : st === 'warn' ? '<span class="st warn">주의</span>' : '<span class="st fail">개선</span>';
  const engineBlock = (key, e) => `<section class="card"><h3>${esc(e.name)} 진단 <span class="score">${e.score}점${e.max ? ` = 득점 ${e.earned} ÷ 배점 ${e.max} × 100` : ''}</span></h3><table class="checks"><thead><tr><th>판정</th><th>항목 · 측정 결과 · 산정 근거</th><th>득점/배점</th></tr></thead><tbody>${e.checks.map(c => `<tr><td class="stc">${statusIcon(c.status)}</td><td><div class="lbl">${esc(c.label)}${c.basisLabel ? ` <span class="bz ${esc(c.basis)}">${esc(c.basisLabel)}</span>` : ''}</div><div class="dt">${esc(c.detail)}</div>${c.status !== 'pass' && c.fix ? `<div class="fx">조치: ${esc(c.fix)}</div>` : ''}${c.rule ? `<div class="bs"><b>판정 기준</b> ${esc(c.rule)} · <b>데이터</b> ${esc(c.src)} · <b>참고</b> ${esc(c.ref)}</div>` : ''}</td><td class="pt">${c.max != null ? `${c.earned} / ${c.max}` : '-'}</td></tr>`).join('')}</tbody></table></section>`;
  const vis = s.visibility; const off = s.offsite; const strat = s.strategy;
  const offOk = off && off.scanned != null && !off.needsBrand;
  const M = sum.methodology; const B = sum.breakdown;
  const formula = B ? `<p class="formula"><b>산정식</b> 종합 ${sum.overall}점 = ${B.map(x => `${esc(x.name)} ${x.score}×${x.weight.toFixed(2)}`).join(' + ')} (반올림) · 영역 점수 = 항목 득점 합 ÷ 배점 합 × 100 · 항목 득점 = 배점 × (양호 1.0, 주의 0.5, 개선 0)</p>` : '';
  // 채널·유입 분석 섹션
  const ch = s.channels; const ga = s.ga4;
  const num = (v) => (v == null ? '-' : Number(v).toLocaleString('ko-KR'));
  const yn = (v) => (v === null || v === undefined ? '<span class="st off">확인 불가</span>' : v ? '<span class="st pass">있음</span>' : '<span class="st fail">없음</span>');
  const stLabel = { collected: ['pass', '수집됨'], partial: ['warn', '일부 수집'], unavailable: ['off', '수집 불가'], error: ['fail', '오류'] };
  let channelBlock = '';
  if (ch && ch.registered) {
    channelBlock = `<h2>채널·유입 경로 분석</h2><section class="card">
<p class="note">${esc(ch.method.note)}</p>
<div class="kpi"><div><b>${ch.registered}</b><span>등록 채널</span></div><div><b>${ch.counts.collected + ch.counts.partial}</b><span>공개 데이터를 수집한 채널</span></div><div><b>${ch.score == null ? '-' : ch.score}</b><span>채널 연결 점수 (${ch.earned}/${ch.max}, 종합 점수와 별개)</span></div>${ga ? `<div><b>${num(ga.totalSessions)}</b><span>GA4 세션 (최근 ${ga.days}일)</span></div>` : ''}</div>
<table style="margin-top:12px"><thead><tr><th>채널</th><th>수집 상태</th><th>규모</th><th>최근 활동</th><th>사이트→채널</th><th>채널→사이트</th></tr></thead><tbody>${ch.channels.map(c => `<tr><td><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.label)}</a><div class="dt">${esc(c.name || c.handle)}</div></td><td><span class="st ${(stLabel[c.status] || stLabel.error)[0]}">${(stLabel[c.status] || stLabel.error)[1]}</span>${c.statusNote ? `<div class="dt">${esc(c.statusNote)}</div>` : ''}</td><td>${esc(c.metrics.followersText || '-')}${c.metrics.avgViews != null ? `<div class="dt">최근 ${c.metrics.recentCount}개 평균 조회 ${num(c.metrics.avgViews)}</div>` : ''}</td><td>${c.metrics.lastPublished ? `${esc(String(c.metrics.lastPublished).slice(0, 10))}<div class="dt">최근 30일 ${c.metrics.posts30d}건</div>` : '-'}</td><td>${yn(c.linkedFromSite)}</td><td>${yn(c.linksToSite)}</td></tr>`).join('')}</tbody></table>
${ch.checks.length ? `<h3 style="margin-top:18px">유입 경로 점검</h3><table class="checks"><thead><tr><th>판정</th><th>항목 · 측정 결과 · 산정 근거</th><th>득점/배점</th></tr></thead><tbody>${ch.checks.map(c => `<tr><td class="stc">${c.status === 'na' ? '<span class="st off">제외</span>' : statusIcon(c.status)}</td><td><div class="lbl">${esc(c.label)} <span class="bz ${esc(c.basis)}">${esc(c.basisLabel)}</span></div><div class="dt">${esc(c.detail)}</div>${c.status !== 'pass' && c.status !== 'na' && c.fix ? `<div class="fx">조치: ${esc(c.fix)}</div>` : ''}${c.rule ? `<div class="bs"><b>판정 기준</b> ${esc(c.rule)} · <b>데이터</b> ${esc(c.src)}</div>` : ''}</td><td class="pt">${c.status === 'na' ? '-' : `${c.earned} / ${c.max}`}</td></tr>`).join('')}</tbody></table><p class="meta">${esc(ch.method.scoreNote)}</p>` : ''}
${ga ? `<h3 style="margin-top:18px">실제 유입 (GA4, 최근 ${ga.days}일)</h3><p class="note">${esc(ga.note)}</p><table><thead><tr><th>채널 그룹</th><th>세션</th><th>비중</th><th>사용자</th><th>참여 세션</th></tr></thead><tbody>${ga.groups.map(g => `<tr><td>${esc(g.channelGroup)}</td><td>${num(g.sessions)}</td><td>${ga.totalSessions ? Math.round(g.sessions / ga.totalSessions * 100) : 0}%</td><td>${num(g.totalUsers)}</td><td>${num(g.engagedSessions)}</td></tr>`).join('')}</tbody></table>` : '<p class="meta" style="margin-top:12px">실제 유입량(세션 수)은 GA4를 연동하지 않아 이 리포트에 포함되지 않았습니다.</p>'}
<ul class="meta" style="margin-top:10px">${ch.method.limits.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>`;
  }
  // 실무 개선안 (리포트 마지막 섹션): 사이트 진단 + 채널·유입 데이터에서 도출한 실행 목록
  const P = actions.plan({ url: s.site.url, brand: s.site.brand }, { audit: a, channels: ch, ga4: ga });
  const planBlock = P.items.length ? `<h2>실무 개선안 (실행 계획)</h2><section class="card">
<p class="note">${esc(P.note)}</p>
<p class="meta">즉시 ${P.counts.now}건 · 단기 ${P.counts.short}건 · 중기 ${P.counts.mid}건</p>
<table class="plan"><thead><tr><th>시기 · 영역</th><th>과제 · 근거 · 실행 방법</th><th>담당 · 난이도</th></tr></thead><tbody>${P.items.map(it => `<tr><td class="pw"><span class="wh ${it.when}">${esc(it.whenLabel)}</span><div class="dt">${esc(it.area)}</div></td><td><div class="lbl">${esc(it.title)}</div><div class="dt"><b>근거</b> ${esc(it.evidence)}</div><ol class="steps">${it.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>${it.list ? `<div class="bs"><b>${esc(it.listLabel)}</b><ul>${it.list.map(l => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)}</a> (${esc(l.meta)})</li>`).join('')}</ul></div>` : ''}${it.snippet ? `<div class="bs"><b>${esc(it.snippetLabel)}</b></div><pre class="snip">${esc(it.snippet)}</pre>` : ''}</td><td class="pw">${esc(it.owner)}<div class="dt">난이도 ${esc(it.effortLabel)}</div></td></tr>`).join('')}</tbody></table></section>` : '';
  // 등급 근거, 경쟁사 비교, 보완 방안(콘텐츠·기사), SEO/GEO 운영 제안
  const gi = gradeInfo(a);
  const PR = proposals.all(s.site, { audit: a, compare: s.compare || null, offsite: off || null, channels: ch || null, visibility: vis || null, ga4: ga || null, prompts: s.prompts || [], gscConnected: !!s.gscConnected });
  const gradeBlock = `<h2>등급 산정 기준과 판정 근거</h2><section class="card">${R.grade(gi)}</section>`;
  const compareBlock = s.compare ? `<h2>경쟁사 비교</h2><section class="card">${R.compare(s.compare)}</section>` : '';
  const proposalBlock = `<h2>보완 방안 ① 콘텐츠 노출 실행안</h2><section class="card">${R.content(PR.content)}</section>
<h2>보완 방안 ② 기사 노출 실행안</h2><section class="card">${R.press(PR.press)}</section>
<h2>검색엔진 최적화 실행 (SEO/GEO) 운영 제안</h2><section class="card">${R.operation(PR.operation)}</section>`;
  let methodBlock = '';
  if (M && B) {
    const all = Object.values(a.engines).flatMap(e => e.checks);
    const totalW = all.reduce((x, c) => x + (c.max || 0), 0) || 1;
    const share = Object.entries(M.basisLevels).map(([k, v]) => { const cs = all.filter(c => c.basis === k); return { k, label: v.label, desc: v.desc, count: cs.length, pct: Math.round(cs.reduce((x, c) => x + c.max, 0) / totalW * 100) }; });
    const g = M.grades.find(x => x.grade === sum.grade);
    methodBlock = `<h2>점수 산정 근거와 한계</h2><section class="card">
<h3>1. 계산 방법</h3>${formula}
<table><thead><tr><th>영역</th><th>득점 / 배점</th><th>영역 점수</th><th>가중치</th><th>종합 기여</th></tr></thead><tbody>${B.map(x => `<tr><td>${esc(x.name)}</td><td>${x.earned} / ${x.max}</td><td>${x.score}</td><td>${Math.round(x.weight * 100)}%</td><td>${x.contribution}</td></tr>`).join('')}<tr><td colspan="4"><b>합계 (반올림)</b></td><td><b>${sum.overall}</b></td></tr></tbody></table>
<p class="note warn">${esc(M.weightNote)}</p>
<h3 style="margin-top:18px">2. 등급 기준</h3><p class="meta">${M.grades.map(x => `${x.grade}: ${x.min}~${x.max}점`).join(' · ')}${g ? ` → 현재 ${sum.overall}점은 ${g.grade} 등급 구간입니다.` : ''} 등급별 판정 조건, 구간을 나눈 이유, 결격 조건은 앞의 "등급 산정 기준과 판정 근거"에 정리했습니다. ${esc(M.gradeNote)}</p>
<h3 style="margin-top:18px">3. 항목별 근거 수준</h3><table><thead><tr><th>근거 수준</th><th>의미</th><th>항목 수</th><th>배점 비중</th></tr></thead><tbody>${share.map(x => `<tr><td><span class="bz ${x.k}">${esc(x.label)}</span></td><td class="dt">${esc(x.desc)}</td><td>${x.count}</td><td>${x.pct}%</td></tr>`).join('')}</tbody></table>
<h3 style="margin-top:18px">4. 사용한 데이터</h3><ul>${M.dataSources.map(x => `<li><b>${esc(x.name)}</b> — ${esc(x.detail)}</li>`).join('')}</ul>
<h3 style="margin-top:18px">5. 한계와 해석 시 주의</h3><ul>${M.limitations.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
<p class="meta">수집 시각 ${esc(String(M.crawl.startedAt).replace('T', ' ').slice(0, 16))} UTC · 분석 페이지 ${M.crawl.pages}개(최대 ${M.crawl.maxPages}개) · 접근 실패 ${M.crawl.errors}건 · 산정 기준 버전 ${esc(M.version)}</p></section>`;
  }
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(r.title)}</title>
<style>
:root{--bg:#f6f7fb;--card:#fff;--ink:#111827;--mut:#6b7280;--line:#e5e7eb;--acc:#4f46e5}
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans KR","Malgun Gothic",sans-serif;background:var(--bg);color:var(--ink);line-height:1.55}
.wrap{max-width:1040px;margin:0 auto;padding:32px 16px 80px}
header{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;padding:36px 16px}header .wrap{padding:0 16px}header h1{margin:0 0 6px;font-size:26px}header p{margin:0;opacity:.9}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px;margin:18px 0}
.rings{display:flex;gap:18px;flex-wrap:wrap;justify-content:space-around}.ring{width:120px;text-align:center}.ring svg{width:96px;height:96px}.ring-label{font-size:13px;color:var(--mut);margin-top:4px}
.overall{display:flex;align-items:center;gap:22px;flex-wrap:wrap}.overall .big{font-size:56px;font-weight:800;line-height:1}.overall .grade{font-size:22px;color:var(--acc);font-weight:700}
h2{font-size:20px;margin:30px 0 8px}h3{font-size:17px;margin:0 0 12px;display:flex;justify-content:space-between;align-items:center}.score{font-size:14px;background:#eef2ff;color:var(--acc);padding:3px 10px;border-radius:999px}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:9px 8px;border-top:1px solid var(--line);vertical-align:top;text-align:left}th{background:#f9fafb}
.checks td.stc{width:64px}.st{display:inline-block;font-size:12px;padding:2px 8px;border-radius:6px;font-weight:600}.st.pass{background:#dcfce7;color:#166534}.st.warn{background:#fef3c7;color:#92400e}.st.fail{background:#fee2e2;color:#991b1b}.st.off{background:#f3f4f6;color:#6b7280}
.lbl{font-weight:600}.dt{color:var(--mut);font-size:13px}.fx{font-size:13px;color:#3730a3;margin-top:3px}
.pri li{margin:8px 0}.pri .tag{font-size:11px;background:#eef2ff;color:var(--acc);padding:1px 6px;border-radius:4px;margin-right:6px}
.kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.kpi div{background:#f9fafb;border-radius:10px;padding:14px}.kpi b{display:block;font-size:26px}.kpi span{color:var(--mut);font-size:13px}
.md h2{font-size:19px;margin-top:22px}.md h3{display:block;font-size:16px;margin-top:16px}.md table{margin:8px 0}.md .sub{margin-left:20px;color:var(--mut);font-size:14px}
.gap{display:inline-block;padding:2px 8px;border-radius:6px;font-size:12px;font-weight:600}.gap.missing{background:#fee2e2;color:#991b1b}.gap.weak{background:#fef3c7;color:#92400e}.gap.partial{background:#e0e7ff;color:#3730a3}.gap.covered{background:#dcfce7;color:#166534}
.note{background:#f1f5f9;border-left:3px solid #64748b;border-radius:8px;padding:10px 12px;font-size:13px;color:#334155;margin:10px 0}.note.warn{background:#fffbeb;border-left-color:#d97706;color:#78350f}
.formula{margin:14px 0 0;padding:10px 12px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:10px;font-size:13px;flex-basis:100%}
.bz{display:inline-block;font-size:11px;font-weight:600;padding:1px 7px;border-radius:5px;vertical-align:middle}.bz.official{background:#dcfce7;color:#166534}.bz.practice{background:#e0e7ff;color:#3730a3}.bz.research{background:#cffafe;color:#155e75}.bz.heuristic{background:#fef3c7;color:#92400e}.bz.proposed{background:#f3e8ff;color:#6b21a8}
.wh{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px;white-space:nowrap}.wh.now{background:#fee2e2;color:#991b1b}.wh.short{background:#fef3c7;color:#92400e}.wh.mid{background:#e0e7ff;color:#3730a3}
.plan td.pw{width:118px}.steps{margin:6px 0 2px;padding-left:20px;font-size:13px}.steps li{margin:2px 0}
pre.snip{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;font-size:11.5px;line-height:1.5;white-space:pre-wrap;word-break:break-all;margin:4px 0 0;font-family:ui-monospace,Consolas,monospace}
.bs ul{margin:2px 0 0;padding-left:18px}
.bs{font-size:12px;color:#64748b;margin-top:4px}.pt{white-space:nowrap;width:84px;font-variant-numeric:tabular-nums}
footer{text-align:center;color:var(--mut);font-size:12px;margin-top:40px}.meta{color:var(--mut);font-size:13px}
.toolbar{position:sticky;top:0;z-index:10;background:#111827;color:#e5e7eb;padding:10px 16px;display:flex;gap:12px;align-items:center;justify-content:flex-end;flex-wrap:wrap;font-size:13px}
.toolbar button{background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:8px 16px;font-weight:700;font-size:14px;cursor:pointer}.toolbar button:hover{background:#4338ca}
.toolbar .tip{opacity:.8;margin-right:auto}
h4.mh{font-size:15px;margin:20px 0 8px}p{margin:6px 0}.steps.dt li{color:#6b7280}
${R.CSS}
@page{size:A4;margin:13mm 11mm}
@media print{
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.noprint{display:none!important}
body{background:#fff;font-size:11.5px;line-height:1.45}
.wrap{max-width:none;padding:0}
header{padding:16px 0}header .wrap{padding:0 14px}header h1{font-size:20px}
.card{margin:8px 0;padding:12px 14px;border-color:#d1d5db;border-radius:8px}
h2{font-size:15px;margin:16px 0 4px;break-after:avoid}h3{font-size:13px;break-after:avoid}
table{font-size:10.5px}td,th{padding:5px 6px}
thead{display:table-header-group}
tr,li,.ring,.kpi div,.note,.formula,.overall{break-inside:avoid}
.overall .big{font-size:40px}.ring{width:96px}.ring svg{width:72px;height:72px}
.kpi b{font-size:18px}.kpi div{padding:8px 10px}
.md h2{font-size:14px}.md h3{font-size:12.5px}
a{color:inherit;text-decoration:none}
footer{margin-top:18px}
}
</style></head><body>
<div class="toolbar noprint"><span class="tip">인쇄 창의 "대상"에서 <b>PDF로 저장</b>을 선택하면 PDF 파일로 저장됩니다. 배경 그래픽 옵션을 켜면 색상이 그대로 나옵니다.</span><button type="button" onclick="window.print()">PDF로 저장 / 인쇄</button></div>
<header><div class="wrap"><h1>${esc(r.title)}</h1><p>${esc(s.site.advertiser ? s.site.advertiser + ' · ' : '')}${esc(s.site.url)} · 진단일 ${esc(String(s.audit.createdAt).slice(0, 10))}</p></div></header>
<div class="wrap">
<section class="card overall"><div><div class="big">${sum.overall}</div><div class="meta">종합 점수 / 100</div></div><div><div class="grade">등급 ${esc(gi.grade)} · ${esc(gi.label)}</div><div class="meta">${gi.band.min}~${gi.band.max}점 구간${gi.capped ? ` · 결격 항목으로 상한 ${esc(gi.grade)} 적용` : ''}${gi.next ? ` · ${esc(gi.next.grade)}등급까지 ${gi.next.need}점` : ''}</div></div>
<div class="rings">${ring(sum.scores.seo, 'SEO')}${ring(sum.scores.geo, 'GEO (AI 검색)')}${ring(sum.scores.naver, '네이버')}${ring(sum.scores.aeo, 'AEO')}</div></section>
<section class="card"><h3>사이트 기본 상태</h3><div class="kpi">
<div><b>${sum.pagesCrawled}</b><span>분석 페이지</span></div><div><b>${sum.site.https ? '적용' : '미적용'}</b><span>HTTPS</span></div><div><b>${sum.site.sitemap ? '있음' : '없음'}</b><span>사이트맵</span></div><div><b>${sum.site.llmsTxt ? '있음' : '없음'}</b><span>llms.txt</span></div>
<div><b>${Object.values(sum.site.aiBots).filter(v => v === 'blocked').length}</b><span>차단된 AI 봇</span></div>${vis && vis.available ? `<div><b>${vis.visibilityRate}%</b><span>브랜드 언급률 (Claude 시뮬레이션)</span></div>` : ''}${offOk ? `<div><b>${off.total} / ${off.scanned}</b><span>검색 결과 표본 중 브랜드 언급</span></div>` : ''}
</div>${formula}</section>
${gradeBlock}
${compareBlock}
<h2>우선 개선 과제</h2><section class="card"><ol class="pri">${a.priorities.slice(0, 12).map(p => `<li><span class="tag">${esc(p.engine)}</span><b>${esc(p.label)}</b> — ${esc(p.detail)}<div class="fx">조치: ${esc(p.fix)}</div></li>`).join('')}</ol></section>
${strat && strat.markdown ? `<h2>개선 전략 보고서</h2><section class="card md">${md(strat.markdown)}</section>` : ''}
${vis && vis.available ? `<h2>AI 브랜드 가시성 (시뮬레이션)</h2><section class="card"><p class="note">${esc((vis.method && vis.method.note) || 'Claude 모델 1종에게 웹 검색 없이 질문해 얻은 답변을 분석한 시뮬레이션입니다. 실제 ChatGPT·Perplexity·네이버 AI브리핑 답변을 수집한 값이 아닙니다.')}</p><div class="kpi"><div><b>${vis.visibilityRate}%</b><span>브랜드 언급률</span></div><div><b>${vis.citationRate}%</b><span>도메인 언급률</span></div><div><b>${vis.avgPosition || '-'}</b><span>평균 언급 순위 (모델 평가)</span></div><div><b>${vis.total}</b><span>테스트 프롬프트</span></div></div>
<table style="margin-top:14px"><thead><tr><th>프롬프트</th><th>브랜드 언급</th><th>순위</th><th>감성</th><th>평가</th></tr></thead><tbody>${vis.results.map(x => `<tr><td>${esc(x.prompt)}</td><td>${x.mentioned ? '예' : '아니오'}</td><td>${x.position || '-'}</td><td>${esc(x.sentiment)}</td><td>${esc(x.summary || x.error || '')}</td></tr>`).join('')}</tbody></table>
${vis.topCompetitors && vis.topCompetitors.length ? `<p class="meta" style="margin-top:12px">AI 답변에 자주 등장한 경쟁 브랜드: ${vis.topCompetitors.map(c => esc(c.name) + ' (' + c.count + ')').join(', ')}</p>` : ''}</section>` : ''}
<h2>콘텐츠 사각지대</h2><section class="card">${a.gaps.keywords.length ? `<table><thead><tr><th>키워드</th><th>상태</th><th>전용 페이지</th><th>본문 언급</th><th>제안</th></tr></thead><tbody>${a.gaps.keywords.map(g => `<tr><td>${esc(g.keyword)}</td><td><span class="gap ${g.level}">${g.level === 'missing' ? '없음' : g.level === 'weak' ? '약함' : g.level === 'partial' ? '부분' : '충분'}</span></td><td>${g.dedicatedPages}</td><td>${g.mentionPages}</td><td>${esc(g.suggestion)}</td></tr>`).join('')}</tbody></table>` : '<p class="meta">등록된 키워드가 없습니다.</p>'}
${a.gaps.generic.length ? `<ul style="margin-top:12px">${a.gaps.generic.map(g => `<li><b>${esc(g.topic)}</b> — ${esc(g.why)}</li>`).join('')}</ul>` : ''}</section>
${offOk ? `<h2>Off-site 노출 (검색 결과 표본)</h2><section class="card"><p class="note">${esc(off.note)} 출처: ${off.sources.map(esc).join(', ')}. 검색어: ${off.queries.map(esc).join(', ')}.</p><p class="meta">확인한 외부 검색 결과 ${off.scanned}건 중 제목·요약에 브랜드명이 있는 페이지 ${off.total}건 · 채널: ${off.byPlatform.map(p => esc(p.platform) + ' ' + p.count).join(', ') || '없음'}${off.notFoundChannels.length ? ' · 검색 결과 1페이지에서 발견되지 않은 채널: ' + off.notFoundChannels.map(esc).join(', ') : ''}</p>
<table><thead><tr><th>채널</th><th>페이지</th></tr></thead><tbody>${off.mentions.slice(0, 15).map(m => `<tr><td>${esc(m.platform)}</td><td><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.title)}</a><div class="dt">${esc(m.snippet)}</div></td></tr>`).join('')}</tbody></table></section>` : ''}
${channelBlock}
<h2>On-site 페이지</h2><section class="card"><table><thead><tr><th>페이지</th><th>점수</th><th>단어</th><th>스키마</th><th>이슈</th></tr></thead><tbody>${a.pages.map(p => `<tr><td><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title || p.url)}</a><div class="dt">${esc(p.url)}</div></td><td>${p.score}</td><td>${p.words}</td><td>${esc(p.schema.join(', ') || '-')}</td><td>${esc(p.issues.join(', ') || '-')}</td></tr>`).join('')}</tbody></table></section>
${methodBlock}
<h2>상세 진단 항목</h2>${engineBlock('geo', a.engines.geo)}${engineBlock('seo', a.engines.seo)}${engineBlock('naver', a.engines.naver)}${engineBlock('aeo', a.engines.aeo)}
${proposalBlock}
${planBlock}
<footer>Weplatform AI 검색 최적화 플랫폼 · 본 리포트는 자동 진단 결과입니다${opts.shared ? ' (공유 링크 열람)' : ''} · 진단일 ${esc(String(s.audit.createdAt).slice(0, 10))}</footer>
${opts.autoPrint ? '<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},500)})</script>' : ''}
</div></body></html>`;
  return html;
}

// 공유 리포트 (로그인 불필요). ?print=1 이면 열자마자 인쇄 창을 띄운다.
router.get('/r/:token', (req, res) => {
  const r = db.get('reports', req.params.token);
  if (!r) return res.status(404).send(notFound('리포트를 찾을 수 없거나 만료되었습니다.'));
  db.update('reports', r.id, { views: (r.views || 0) + 1 });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(buildHtml(r, { shared: true, autoPrint: req.query.print === '1' }));
});

// PDF 출력용 보기 (로그인 필요). 공유 링크를 만들지 않고 사이트의 최신 결과를 바로 인쇄한다.
router.get('/print/:siteId', (req, res) => {
  if (!auth.current(req)) return res.redirect('/login');
  const site = db.get('sites', req.params.siteId);
  if (!site) return res.status(404).send(notFound('사이트를 찾을 수 없습니다.'));
  const snapshot = snapshotFor(site);
  if (!snapshot) return res.status(400).send(notFound('아직 진단 결과가 없습니다. 먼저 사이트 진단을 실행하세요.'));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(buildHtml({ title: `${site.brand || site.name} AI 검색 최적화 진단 보고서`, snapshot }, { autoPrint: req.query.auto !== '0' }));
});

router.snapshotFor = snapshotFor;
module.exports = router;
