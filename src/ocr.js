// 실행 메뉴: 상품 정보 이미지 → 텍스트 추출 → AI가 읽을 수 있는 HTML(시맨틱 마크업 + Product JSON-LD)
const ai = require('./ai');

function esc(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// Claude Vision 경로: 이미지에서 구조화된 상품 정보를 추출
async function extractWithClaude(buffer, mimeType, hints) {
  const system = '당신은 이커머스 상품 상세 이미지를 분석해 검색엔진과 AI 검색(ChatGPT, Perplexity, 네이버 AI브리핑)이 읽을 수 있는 구조화 텍스트로 변환하는 전문가입니다. 이미지에 실제로 적힌 내용만 추출하고 추측하지 마세요.';
  const prompt = `이 상품 정보 이미지의 모든 텍스트를 읽고 다음 JSON으로 정리하세요.
${hints.brand ? `브랜드: ${hints.brand}\n` : ''}${hints.productName ? `상품명 힌트: ${hints.productName}\n` : ''}
{
  "productName": "상품명",
  "brand": "브랜드명 또는 빈 문자열",
  "summary": "상품을 2~3문장으로 요약 (이미지 내용 기반)",
  "features": ["핵심 특징 1", "..."],
  "specs": [{"label": "항목", "value": "값"}],
  "price": "가격 텍스트 또는 빈 문자열",
  "faq": [{"q": "소비자가 물을 법한 질문", "a": "이미지 내용으로 답할 수 있는 답변"}],
  "rawText": "이미지의 전체 텍스트 (줄바꿈 유지)"
}`;
  const text = await ai.vision(buffer.toString('base64'), mimeType, system, prompt, { maxTokens: 8000 });
  return ai.parseJson(text);
}

// 오프라인 경로: tesseract.js (한국어+영어) → 단순 구조화
// 언어 데이터는 npm 패키지(@tesseract.js-data/*)에 포함되어 있어 외부 CDN 접속이 필요 없다.
const fs = require('fs'); const os = require('os'); const path = require('path');
function langDir() {
  const dir = path.join(os.tmpdir(), 'wp-tessdata');
  fs.mkdirSync(dir, { recursive: true });
  for (const l of ['kor', 'eng']) {
    const dst = path.join(dir, l + '.traineddata.gz');
    if (fs.existsSync(dst)) continue;
    const src = path.join(path.dirname(require.resolve(`@tesseract.js-data/${l}/package.json`)), '4.0.0_best_int', l + '.traineddata.gz');
    fs.copyFileSync(src, dst);
  }
  return dir;
}
async function extractWithTesseract(buffer) {
  const { createWorker } = require('tesseract.js');
  let langPath; try { langPath = langDir(); } catch (e) { langPath = undefined; }
  let onErr; const failed = new Promise((_, rej) => { onErr = rej; });
  const worker = await createWorker(['kor', 'eng'], 1, { ...(langPath ? { langPath, cachePath: langPath } : {}), errorHandler: (e) => onErr(e instanceof Error ? e : new Error(String(e))) });
  try {
    const { data } = await Promise.race([worker.recognize(buffer), failed]);
    const lines = data.text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw new Error('이미지에서 텍스트를 찾지 못했습니다. 글자가 선명한 이미지를 사용하세요.');
    const specs = []; const features = [];
    for (const l of lines) {
      const m = l.match(/^([^:：]{1,20})[:：]\s*(.+)$/);
      if (m) specs.push({ label: m[1].trim(), value: m[2].trim() });
      else if (l.length > 6 && l.length < 80) features.push(l.replace(/^[-•*·]\s*/, ''));
    }
    const price = (data.text.match(/[\d,]{3,}\s*원/) || [''])[0];
    return { productName: lines[0] || '', brand: '', summary: lines.slice(0, 3).join(' '), features: features.slice(0, 12), specs: specs.slice(0, 20), price, faq: [], rawText: data.text, engine: 'tesseract' };
  } finally { try { await worker.terminate(); } catch (e) { /* ignore */ } }
}

function buildHtml(d) {
  const name = d.productName || '상품명';
  const jsonld = {
    '@context': 'https://schema.org', '@type': 'Product', name,
    ...(d.brand ? { brand: { '@type': 'Brand', name: d.brand } } : {}),
    description: d.summary || '',
    ...(d.specs && d.specs.length ? { additionalProperty: d.specs.map(s => ({ '@type': 'PropertyValue', name: s.label, value: s.value })) } : {}),
    ...(d.price ? { offers: { '@type': 'Offer', price: String(d.price).replace(/[^\d.]/g, ''), priceCurrency: 'KRW', availability: 'https://schema.org/InStock' } } : {})
  };
  const faqld = d.faq && d.faq.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: d.faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) } : null;
  let html = `<!-- AI 검색 최적화용 상품 정보: 이미지 아래 또는 상품 설명 영역에 삽입하세요 -->
<section class="product-info" itemscope itemtype="https://schema.org/Product">
  <h2 itemprop="name">${esc(name)}</h2>
${d.brand ? `  <p class="brand">브랜드: <span itemprop="brand">${esc(d.brand)}</span></p>\n` : ''}${d.summary ? `  <p class="summary" itemprop="description">${esc(d.summary)}</p>\n` : ''}`;
  if (d.features && d.features.length) {
    html += `  <h3>주요 특징</h3>\n  <ul class="features">\n${d.features.map(f => `    <li>${esc(f)}</li>`).join('\n')}\n  </ul>\n`;
  }
  if (d.specs && d.specs.length) {
    html += `  <h3>상세 스펙</h3>\n  <table class="specs">\n    <tbody>\n${d.specs.map(s => `      <tr><th scope="row">${esc(s.label)}</th><td>${esc(s.value)}</td></tr>`).join('\n')}\n    </tbody>\n  </table>\n`;
  }
  if (d.price) html += `  <p class="price">가격: <span itemprop="offers">${esc(d.price)}</span></p>\n`;
  if (d.faq && d.faq.length) {
    html += `  <h3>자주 묻는 질문</h3>\n  <dl class="faq">\n${d.faq.map(f => `    <dt>${esc(f.q)}</dt>\n    <dd>${esc(f.a)}</dd>`).join('\n')}\n  </dl>\n`;
  }
  html += `</section>\n<script type="application/ld+json">\n${JSON.stringify(jsonld, null, 2)}\n</script>`;
  if (faqld) html += `\n<script type="application/ld+json">\n${JSON.stringify(faqld, null, 2)}\n</script>`;
  return html;
}

async function imageToHtml(buffer, mimeType, hints = {}) {
  let data; let engine; let note = '';
  if (ai.available()) {
    try { data = await extractWithClaude(buffer, mimeType, hints); engine = 'claude'; }
    catch (e) { note = 'Claude 추출 실패(' + (e.message || e) + ') → OCR로 대체'; }
  }
  if (!data) { data = await extractWithTesseract(buffer); engine = 'tesseract'; }
  if (!data || typeof data !== 'object') throw new Error('텍스트 추출 결과를 해석하지 못했습니다.');
  for (const k of ['features', 'specs', 'faq']) if (!Array.isArray(data[k])) data[k] = [];
  if (hints.brand && !data.brand) data.brand = hints.brand;
  if (hints.productName && !data.productName) data.productName = hints.productName;
  return { engine, data, html: buildHtml(data), note };
}

module.exports = { imageToHtml, buildHtml };
