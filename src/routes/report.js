// 광고주 공유용 공개 리포트 페이지: /r/:token
const express = require('express');
const db = require('../db');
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

router.get('/r/:token', (req, res) => {
  const r = db.get('reports', req.params.token);
  if (!r) return res.status(404).send('<!doctype html><meta charset="utf-8"><title>리포트 없음</title><body style="font-family:sans-serif;padding:40px">리포트를 찾을 수 없거나 만료되었습니다.</body>');
  db.update('reports', r.id, { views: (r.views || 0) + 1 });
  const s = r.snapshot; const a = s.audit.result; const sum = a.summary;
  const statusIcon = st => st === 'pass' ? '<span class="st pass">양호</span>' : st === 'warn' ? '<span class="st warn">주의</span>' : '<span class="st fail">개선</span>';
  const engineBlock = (key, e) => `<section class="card"><h3>${esc(e.name)} 진단 <span class="score">${e.score}점</span></h3><table class="checks"><tbody>${e.checks.map(c => `<tr><td class="stc">${statusIcon(c.status)}</td><td><div class="lbl">${esc(c.label)}</div><div class="dt">${esc(c.detail)}</div>${c.status !== 'pass' && c.fix ? `<div class="fx">조치: ${esc(c.fix)}</div>` : ''}</td></tr>`).join('')}</tbody></table></section>`;
  const vis = s.visibility; const off = s.offsite; const strat = s.strategy;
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
.checks td.stc{width:64px}.st{display:inline-block;font-size:12px;padding:2px 8px;border-radius:6px;font-weight:600}.st.pass{background:#dcfce7;color:#166534}.st.warn{background:#fef3c7;color:#92400e}.st.fail{background:#fee2e2;color:#991b1b}
.lbl{font-weight:600}.dt{color:var(--mut);font-size:13px}.fx{font-size:13px;color:#3730a3;margin-top:3px}
.pri li{margin:8px 0}.pri .tag{font-size:11px;background:#eef2ff;color:var(--acc);padding:1px 6px;border-radius:4px;margin-right:6px}
.kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.kpi div{background:#f9fafb;border-radius:10px;padding:14px}.kpi b{display:block;font-size:26px}.kpi span{color:var(--mut);font-size:13px}
.md h2{font-size:19px;margin-top:22px}.md h3{display:block;font-size:16px;margin-top:16px}.md table{margin:8px 0}.md .sub{margin-left:20px;color:var(--mut);font-size:14px}
.gap{display:inline-block;padding:2px 8px;border-radius:6px;font-size:12px;font-weight:600}.gap.missing{background:#fee2e2;color:#991b1b}.gap.weak{background:#fef3c7;color:#92400e}.gap.partial{background:#e0e7ff;color:#3730a3}.gap.covered{background:#dcfce7;color:#166534}
footer{text-align:center;color:var(--mut);font-size:12px;margin-top:40px}.meta{color:var(--mut);font-size:13px}
@media print{header{-webkit-print-color-adjust:exact}.card{break-inside:avoid}}
</style></head><body>
<header><div class="wrap"><h1>${esc(r.title)}</h1><p>${esc(s.site.advertiser ? s.site.advertiser + ' · ' : '')}${esc(s.site.url)} · 진단일 ${esc(String(s.audit.createdAt).slice(0, 10))}</p></div></header>
<div class="wrap">
<section class="card overall"><div><div class="big">${sum.overall}</div><div class="meta">종합 점수 / 100</div></div><div class="grade">등급 ${esc(sum.grade)}</div>
<div class="rings">${ring(sum.scores.seo, 'SEO')}${ring(sum.scores.geo, 'GEO (AI 검색)')}${ring(sum.scores.naver, '네이버')}${ring(sum.scores.aeo, 'AEO')}</div></section>
<section class="card"><h3>사이트 기본 상태</h3><div class="kpi">
<div><b>${sum.pagesCrawled}</b><span>분석 페이지</span></div><div><b>${sum.site.https ? '적용' : '미적용'}</b><span>HTTPS</span></div><div><b>${sum.site.sitemap ? '있음' : '없음'}</b><span>사이트맵</span></div><div><b>${sum.site.llmsTxt ? '있음' : '없음'}</b><span>llms.txt</span></div>
<div><b>${Object.values(sum.site.aiBots).filter(v => v === 'blocked').length}</b><span>차단된 AI 봇</span></div>${vis && vis.available ? `<div><b>${vis.visibilityRate}%</b><span>AI 답변 브랜드 노출률</span></div><div><b>${vis.citationRate}%</b><span>사이트 인용률</span></div>` : ''}${off ? `<div><b>${off.total}</b><span>외부 언급 페이지</span></div>` : ''}
</div></section>
<h2>우선 개선 과제</h2><section class="card"><ol class="pri">${a.priorities.slice(0, 12).map(p => `<li><span class="tag">${esc(p.engine)}</span><b>${esc(p.label)}</b> — ${esc(p.detail)}<div class="fx">조치: ${esc(p.fix)}</div></li>`).join('')}</ol></section>
${strat && strat.markdown ? `<h2>개선 전략 보고서</h2><section class="card md">${md(strat.markdown)}</section>` : ''}
${vis && vis.available ? `<h2>AI 브랜드 가시성</h2><section class="card"><div class="kpi"><div><b>${vis.visibilityRate}%</b><span>노출률</span></div><div><b>${vis.citationRate}%</b><span>인용률</span></div><div><b>${vis.avgPosition || '-'}</b><span>평균 언급 순위</span></div><div><b>${vis.total}</b><span>테스트 프롬프트</span></div></div>
<table style="margin-top:14px"><thead><tr><th>프롬프트</th><th>브랜드 언급</th><th>순위</th><th>감성</th><th>평가</th></tr></thead><tbody>${vis.results.map(x => `<tr><td>${esc(x.prompt)}</td><td>${x.mentioned ? '예' : '아니오'}</td><td>${x.position || '-'}</td><td>${esc(x.sentiment)}</td><td>${esc(x.summary || x.error || '')}</td></tr>`).join('')}</tbody></table>
${vis.topCompetitors && vis.topCompetitors.length ? `<p class="meta" style="margin-top:12px">AI 답변에 자주 등장한 경쟁 브랜드: ${vis.topCompetitors.map(c => esc(c.name) + ' (' + c.count + ')').join(', ')}</p>` : ''}</section>` : ''}
<h2>콘텐츠 사각지대</h2><section class="card">${a.gaps.keywords.length ? `<table><thead><tr><th>키워드</th><th>상태</th><th>전용 페이지</th><th>본문 언급</th><th>제안</th></tr></thead><tbody>${a.gaps.keywords.map(g => `<tr><td>${esc(g.keyword)}</td><td><span class="gap ${g.level}">${g.level === 'missing' ? '없음' : g.level === 'weak' ? '약함' : g.level === 'partial' ? '부분' : '충분'}</span></td><td>${g.dedicatedPages}</td><td>${g.mentionPages}</td><td>${esc(g.suggestion)}</td></tr>`).join('')}</tbody></table>` : '<p class="meta">등록된 키워드가 없습니다.</p>'}
${a.gaps.generic.length ? `<ul style="margin-top:12px">${a.gaps.generic.map(g => `<li><b>${esc(g.topic)}</b> — ${esc(g.why)}</li>`).join('')}</ul>` : ''}</section>
${off ? `<h2>Off-site 노출</h2><section class="card"><p class="meta">외부 언급 ${off.total}건 · 채널: ${off.byPlatform.map(p => esc(p.platform) + ' ' + p.count).join(', ') || '없음'}${off.recommendedChannels.length ? ' · 확보 권장 채널: ' + off.recommendedChannels.map(esc).join(', ') : ''}</p>
<table><thead><tr><th>채널</th><th>페이지</th></tr></thead><tbody>${off.mentions.slice(0, 15).map(m => `<tr><td>${esc(m.platform)}</td><td><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.title)}</a><div class="dt">${esc(m.snippet)}</div></td></tr>`).join('')}</tbody></table></section>` : ''}
<h2>On-site 페이지</h2><section class="card"><table><thead><tr><th>페이지</th><th>점수</th><th>단어</th><th>스키마</th><th>이슈</th></tr></thead><tbody>${a.pages.map(p => `<tr><td><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title || p.url)}</a><div class="dt">${esc(p.url)}</div></td><td>${p.score}</td><td>${p.words}</td><td>${esc(p.schema.join(', ') || '-')}</td><td>${esc(p.issues.join(', ') || '-')}</td></tr>`).join('')}</tbody></table></section>
<h2>상세 진단 항목</h2>${engineBlock('geo', a.engines.geo)}${engineBlock('seo', a.engines.seo)}${engineBlock('naver', a.engines.naver)}${engineBlock('aeo', a.engines.aeo)}
<footer>Weplatform AI 검색 최적화 플랫폼 · 본 리포트는 자동 진단 결과이며 공유 링크로 열람 중입니다.</footer>
</div></body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

module.exports = router;
