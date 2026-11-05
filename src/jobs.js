// 장시간 작업(크롤링·AI 분석)을 백그라운드로 실행하고 상태를 조회한다.
const crypto = require('crypto');
const jobs = new Map();

function start(type, meta, fn) {
  const id = crypto.randomBytes(8).toString('hex');
  const job = { id, type, meta, status: 'running', progress: '시작', startedAt: Date.now(), result: null, error: null };
  jobs.set(id, job);
  const setProgress = (p) => { job.progress = p; };
  Promise.resolve().then(() => fn(setProgress)).then(r => { job.status = 'done'; job.result = r; job.finishedAt = Date.now(); })
    .catch(e => { job.status = 'error'; job.error = e.message || String(e); job.finishedAt = Date.now(); console.error('job failed', type, e); });
  // 1시간 후 정리
  setTimeout(() => jobs.delete(id), 3600000).unref();
  return job;
}

function get(id) { return jobs.get(id) || null; }
function running() { return [...jobs.values()].filter(j => j.status === 'running'); }

module.exports = { start, get, running };
