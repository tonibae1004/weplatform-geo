// 단순 JSON 파일 저장소. 컬렉션별 배열을 메모리에 두고 변경 시 디스크에 기록한다.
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
const COLLECTIONS = [
  'advertisers', 'sites', 'audits', 'prompts', 'promptRuns', 'reports',
  'tracks', 'trackRuns', 'extractions', 'settings', 'integrations'
];

let state = null;
let writeTimer = null;

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  if (fs.existsSync(FILE)) {
    try { state = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { state = null; }
  }
  if (!state) state = {};
  for (const c of COLLECTIONS) if (!Array.isArray(state[c])) state[c] = [];
  return state;
}

function flush() {
  clearTimeout(writeTimer);
  writeTimer = null;
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, FILE);
}

function save() {
  if (writeTimer) return;
  writeTimer = setTimeout(() => { try { flush(); } catch (e) { console.error('db save failed', e); } }, 150);
}

function id(len = 16) {
  return crypto.randomBytes(len).toString('base64url').slice(0, len);
}

function col(name) {
  if (!state) load();
  if (!state[name]) state[name] = [];
  return state[name];
}

const db = {
  load, flush, id,
  all: (name) => col(name).slice(),
  find: (name, pred) => col(name).filter(pred),
  get: (name, idv) => col(name).find(x => x.id === idv) || null,
  insert(name, doc) {
    const row = { id: doc.id || id(), createdAt: new Date().toISOString(), ...doc };
    col(name).push(row); save(); return row;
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
    if (row) row.value = value; else arr.push({ id: id(), key, value });
    save(); return value;
  }
};

process.on('exit', () => { if (writeTimer) { try { flush(); } catch (e) {} } });
module.exports = db;
