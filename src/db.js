// 저장소: 컬렉션별 배열을 메모리에 두고, 변경 시 저장한다.
// - DATABASE_URL이 있으면 Postgres(예: Neon 무료)에 문서 단위로 저장한다. 재배포·재시작해도 데이터가 남는다.
// - 없으면 기존처럼 서버의 data/db.json 파일에 저장한다 (Render 무료 플랜에서는 재배포 시 초기화).
// 앱의 나머지 코드는 동기 API(all/find/get/insert/update/remove/setting)만 쓰고, 저장은 뒤에서 비동기로 처리한다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

// DATA_DIR을 만들 수 없으면(예: 디스크 없는 호스팅) 프로젝트 내 data/ 또는 임시 폴더로 대체한다.
function resolveDataDir() {
  const candidates = [config.DATA_DIR, path.join(__dirname, '..', 'data'), path.join(require('os').tmpdir(), 'weplatform-geo')];
  for (const dir of candidates) {
    try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); return dir; } catch (e) { console.warn(`data dir unavailable: ${dir} (${e.code})`); }
  }
  throw new Error('writable data directory not found');
}
const DATA_DIR = resolveDataDir();
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
config.DATA_DIR = DATA_DIR; config.UPLOAD_DIR = UPLOAD_DIR;

const FILE = path.join(DATA_DIR, 'db.json');
const TABLE = 'weplatform_docs';
const COLLECTIONS = [
  'advertisers', 'sites', 'audits', 'prompts', 'promptRuns', 'reports',
  'tracks', 'trackRuns', 'extractions', 'settings', 'integrations'
];

// 보관 개수: 오래된 진단 이력은 자동 정리한다 (공유 링크인 reports는 정리하지 않는다).
const RETENTION = {
  audits: { group: d => d.siteId, keep: 10 },
  promptRuns: { group: d => `${d.siteId}:${d.kind}`, keep: 5 },
  trackRuns: { group: d => d.trackId, keep: 30 }
};

let state = null;
let writeTimer = null;
let pool = null;              // Postgres 연결 (없으면 파일 모드)
let saved = new Map();        // Postgres에 마지막으로 저장한 문서 JSON (collection:id → string)
let flushing = null;
const status = { type: 'file', ok: true, detail: '', lastSavedAt: null, lastError: '' };

function emptyState() { const s = {}; for (const c of COLLECTIONS) s[c] = []; return s; }
function normalize(s) { s = s && typeof s === 'object' ? s : {}; for (const c of COLLECTIONS) if (!Array.isArray(s[c])) s[c] = []; return s; }

function loadFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  let s = null;
  if (fs.existsSync(FILE)) { try { s = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { s = null; } }
  return normalize(s || emptyState());
}

// 동기 로드 (파일 모드). Postgres 모드는 init()을 쓴다.
function load() { if (!state) state = loadFile(); return state; }

function pgSsl(url) { return /sslmode=disable|@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : { rejectUnauthorized: true }; }

// 서버 시작 시 한 번 호출한다. opts.pool을 넘기면 그 연결을 쓴다(테스트용).
async function init(opts = {}) {
  const url = opts.databaseUrl !== undefined ? opts.databaseUrl : process.env.DATABASE_URL;
  if (!url && !opts.pool) { state = loadFile(); status.type = 'file'; status.detail = `서버 파일 (${FILE})`; return status; }
  if (opts.pool) pool = opts.pool;
  else {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: url, ssl: pgSsl(url), max: 3, idleTimeoutMillis: 30000, connectionTimeoutMillis: 15000 });
    pool.on('error', (e) => { status.lastError = e.message; console.error('postgres pool error', e.message); });
  }
  await pool.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (collection TEXT NOT NULL, id TEXT NOT NULL, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (collection, id))`);
  const { rows } = await pool.query(`SELECT collection, id, data FROM ${TABLE}`);
  state = emptyState(); saved = new Map();
  for (const r of rows) {
    if (!state[r.collection]) state[r.collection] = [];
    const doc = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    state[r.collection].push(doc);
    saved.set(r.collection + ':' + r.id, JSON.stringify(doc));
  }
  // 생성 순서 유지
  for (const c of Object.keys(state)) state[c].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  status.type = 'postgres'; status.ok = true; status.detail = `Postgres (${hostOf(url)})`;
  // Postgres가 비어 있고 서버 파일에 데이터가 있으면 한 번 옮긴다 (로컬에서 전환할 때 유용)
  if (!rows.length && !opts.pool) {
    const fileState = loadFile();
    if (COLLECTIONS.some(c => fileState[c].length)) { state = fileState; await flush(); console.log('migrated file data to postgres'); }
  }
  console.log(`storage: postgres, ${rows.length} documents loaded`);
  return status;
}
function hostOf(url) { try { return new URL(url).hostname; } catch (e) { return 'unknown'; } }

// 바뀐 문서만 저장한다. 메모리의 문서를 직접 고친 경우도 JSON 비교로 잡아낸다.
async function flushPg() {
  const current = new Map();
  for (const c of Object.keys(state)) for (const d of state[c]) if (d && d.id) current.set(c + ':' + d.id, { c, d, json: JSON.stringify(d) });
  const upserts = []; const deletes = [];
  for (const [k, v] of current) if (saved.get(k) !== v.json) upserts.push(v);
  for (const k of saved.keys()) if (!current.has(k)) deletes.push(k);
  if (!upserts.length && !deletes.length) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const u of upserts) await client.query(`INSERT INTO ${TABLE} (collection, id, data, updated_at) VALUES ($1, $2, $3::jsonb, NOW()) ON CONFLICT (collection, id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`, [u.c, u.d.id, u.json]);
    for (const k of deletes) { const i = k.indexOf(':'); await client.query(`DELETE FROM ${TABLE} WHERE collection = $1 AND id = $2`, [k.slice(0, i), k.slice(i + 1)]); }
    await client.query('COMMIT');
    for (const u of upserts) saved.set(u.c + ':' + u.d.id, u.json);
    for (const k of deletes) saved.delete(k);
    status.ok = true; status.lastError = ''; status.lastSavedAt = new Date().toISOString();
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

function flushFile() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, FILE);
  status.lastSavedAt = new Date().toISOString();
}

// 저장 실행. 동시에 두 번 돌지 않게 하고, 실패하면 잠시 뒤 다시 시도한다.
async function flush() {
  clearTimeout(writeTimer); writeTimer = null;
  if (!state) return;
  if (!pool) { flushFile(); return; }
  if (flushing) { await flushing; return flush(); }
  flushing = flushPg().catch(e => {
    status.ok = false; status.lastError = e.message; console.error('postgres save failed, retrying', e.message);
    if (!writeTimer) writeTimer = setTimeout(() => { flush().catch(() => {}); }, 5000);
  }).finally(() => { flushing = null; });
  return flushing;
}

function save() {
  if (writeTimer) return;
  writeTimer = setTimeout(() => { flush().catch(e => console.error('db save failed', e)); }, pool ? 400 : 150);
}

function id(len = 16) { return crypto.randomBytes(len).toString('base64url').slice(0, len); }

function col(name) {
  if (!state) load();
  if (!state[name]) state[name] = [];
  return state[name];
}

function prune(name, row) {
  const r = RETENTION[name]; if (!r) return;
  const g = r.group(row); const arr = col(name);
  const same = arr.filter(d => r.group(d) === g).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const drop = new Set(same.slice(r.keep).map(d => d.id));
  if (drop.size) state[name] = arr.filter(d => !drop.has(d.id));
}

const db = {
  load, init, flush, id, status: () => ({ ...status }),
  all: (name) => col(name).slice(),
  find: (name, pred) => col(name).filter(pred),
  get: (name, idv) => col(name).find(x => x.id === idv) || null,
  insert(name, doc) {
    const row = { id: doc.id || id(), createdAt: new Date().toISOString(), ...doc };
    col(name).push(row); prune(name, row); save(); return row;
  },
  update(name, idv, patch) {
    const row = db.get(name, idv); if (!row) return null;
    Object.assign(row, patch, { updatedAt: new Date().toISOString() }); save(); return row;
  },
  remove(name, idv) {
    const arr = col(name); const i = arr.findIndex(x => x.id === idv);
    if (i >= 0) { arr.splice(i, 1); save(); return true; } return false;
  },
  setting(key, value) {
    const arr = col('settings');
    const row = arr.find(x => x.key === key);
    if (value === undefined) return row ? row.value : undefined;
    if (row) row.value = value; else arr.push({ id: id(), key, value, createdAt: new Date().toISOString() });
    save(); return value;
  },
  // 종료 직전 남은 변경을 저장한다 (Render 재배포 시 SIGTERM)
  async close() { try { await flush(); } catch (e) { console.error('final save failed', e.message); } if (pool && pool.end) await pool.end().catch(() => {}); }
};

process.on('exit', () => { if (writeTimer && !pool) { try { flushFile(); } catch (e) { /* ignore */ } } });
module.exports = db;
