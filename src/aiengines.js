// 다중 AI 엔진 질의: Claude 외에 ChatGPT(OpenAI), Gemini, Perplexity, Grok(xAI)에 같은 질문을 보내 브랜드 언급을 비교한다.
// 각 엔진은 API 키가 있을 때만 사용한다. 키는 연동 관리에서 저장(db.setting)하거나 환경변수로 지정한다.
// 모델명은 기본값이며 연동 관리에서 바꿀 수 있다. (API 모델명은 서비스 측에서 바뀔 수 있다)
const db = require('./db');
const ai = require('./ai');

const SYSTEM = '당신은 사용자의 질문에 답하는 AI 검색 어시스턴트입니다. 알고 있는 범위에서 구체적인 브랜드·제품·서비스를 추천하거나 비교하며 한국어로 답하세요. 추천 항목은 번호 목록으로 제시하세요. 모르는 브랜드를 지어내지 마세요.';

const ENGINES = {
  claude: { label: 'Claude', env: '', model: ai.MODEL },
  openai: { label: 'ChatGPT', env: 'OPENAI_API_KEY', model: 'gpt-4o', base: 'https://api.openai.com/v1' },
  gemini: { label: 'Gemini', env: 'GEMINI_API_KEY', model: 'gemini-2.0-flash' },
  perplexity: { label: 'Perplexity', env: 'PERPLEXITY_API_KEY', model: 'sonar', base: 'https://api.perplexity.ai' },
  grok: { label: 'Grok', env: 'XAI_API_KEY', model: 'grok-3', base: 'https://api.x.ai/v1' }
};

const keyOf = (id) => (id === 'claude' ? (ai.available() ? 'set' : '') : (db.setting('engineKey_' + id) || process.env[ENGINES[id].env] || ''));
const modelOf = (id) => db.setting('engineModel_' + id) || ENGINES[id].model;
const available = (id) => !!keyOf(id);

function status() {
  return Object.entries(ENGINES).map(([id, e]) => ({ id, label: e.label, configured: available(id), model: modelOf(id), source: id === 'claude' ? (ai.available() ? 'claude' : 'none') : (db.setting('engineKey_' + id) ? 'settings' : (process.env[e.env] ? 'env' : 'none')) }));
}
function setConfig(id, { apiKey, model }) {
  if (!ENGINES[id] || id === 'claude') throw new Error('지원하지 않는 엔진입니다.');
  if (apiKey !== undefined) db.setting('engineKey_' + id, String(apiKey || '').trim());
  if (model !== undefined) db.setting('engineModel_' + id, String(model || '').trim());
}

async function post(url, headers, body) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((j.error && (j.error.message || j.error)) || j.message || ('HTTP ' + res.status));
    return j;
  } finally { clearTimeout(t); }
}

// 반환: { text, citations: [url] }
async function ask(id, prompt) {
  if (!available(id)) throw new Error(ENGINES[id].label + ' API 키가 없습니다.');
  if (id === 'claude') return { text: await ai.complete(SYSTEM, prompt, { maxTokens: 1500, effort: 'low' }), citations: [] };
  const key = keyOf(id); const model = modelOf(id);
  if (id === 'gemini') {
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key },
      { systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 1500 } });
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    return { text: parts.map(p => p.text || '').join('\n').trim(), citations: [] };
  }
  const j = await post(ENGINES[id].base + '/chat/completions', { Authorization: 'Bearer ' + key },
    { model, max_tokens: 1500, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }] });
  const text = (((j.choices || [])[0] || {}).message || {}).content || '';
  return { text: String(text).trim(), citations: Array.isArray(j.citations) ? j.citations.map(c => (typeof c === 'string' ? c : c.url)).filter(Boolean) : [] };
}

module.exports = { ENGINES, status, setConfig, available, ask, modelOf };
