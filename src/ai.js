// Claude API 래퍼. ANTHROPIC_API_KEY(또는 설정 화면에 저장한 키)가 있으면 활성화된다.
const Anthropic = require('@anthropic-ai/sdk');
const config = require('./config');
const db = require('./db');

const MODEL = 'claude-opus-5-5';
let client = null; let clientKey = null;

function apiKey() { return db.setting('anthropicApiKey') || config.ANTHROPIC_API_KEY || ''; }
function available() { return !!apiKey(); }
function getClient() {
  const key = apiKey();
  if (!key) return null;
  if (!client || clientKey !== key) { client = new Anthropic({ apiKey: key }); clientKey = key; }
  return client;
}

function textOf(res) {
  if (res.stop_reason === 'refusal') throw new Error('AI가 요청을 거부했습니다.');
  return res.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
}

async function create(params) {
  const c = getClient();
  if (!c) throw new Error('ANTHROPIC_API_KEY가 설정되지 않았습니다. 연동 관리에서 키를 등록하세요.');
  try {
    return await c.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  } catch (e) {
    // 베타 파라미터를 지원하지 않는 환경이면 일반 엔드포인트로 재시도
    if (e && e.status === 400 && /fallback|beta/i.test(String(e.message))) return c.messages.create(params);
    throw e;
  }
}

async function complete(system, user, opts = {}) {
  const res = await create({
    model: opts.model || MODEL, max_tokens: opts.maxTokens || 8000, system,
    output_config: { effort: opts.effort || 'medium' },
    messages: [{ role: 'user', content: user }]
  });
  return textOf(res);
}

function parseJson(text) {
  const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch (e) {
    const m = t.match(/[\[{][\s\S]*[\]}]/);
    if (m) return JSON.parse(m[0]);
    throw new Error('AI 응답을 JSON으로 해석할 수 없습니다.');
  }
}

async function json(system, user, opts = {}) {
  const text = await complete(system + '\n\n반드시 유효한 JSON만 출력하세요. 설명이나 코드펜스를 붙이지 마세요.', user, opts);
  return parseJson(text);
}

async function vision(imageBase64, mediaType, system, prompt, opts = {}) {
  const res = await create({
    model: opts.model || MODEL, max_tokens: opts.maxTokens || 8000, system,
    output_config: { effort: opts.effort || 'medium' },
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
      { type: 'text', text: prompt }
    ] }]
  });
  return textOf(res);
}

module.exports = { available, complete, json, vision, parseJson, MODEL };
