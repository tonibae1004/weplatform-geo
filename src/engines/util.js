// 진단 엔진 공통 유틸: 체크 항목을 모아 가중 점수를 계산한다.
function check(id, label, status, weight, detail, fix, meta) {
  return { id, label, status, weight, detail: detail || '', fix: fix || '', ...(meta || {}) };
}

function score(checks) {
  const total = checks.reduce((a, c) => a + c.weight, 0);
  if (!total) return 0;
  const got = checks.reduce((a, c) => a + c.weight * (c.status === 'pass' ? 1 : c.status === 'warn' ? 0.5 : 0), 0);
  return Math.round((got / total) * 100);
}

function pct(n, d) { return d ? Math.round((n / d) * 100) : 0; }

function grade(s) {
  if (s >= 90) return 'A';
  if (s >= 75) return 'B';
  if (s >= 60) return 'C';
  if (s >= 40) return 'D';
  return 'F';
}

module.exports = { check, score, pct, grade };
