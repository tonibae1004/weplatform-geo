// SNS·채널 URL 판별: 어떤 플랫폼의 어떤 계정(프로필)인지 식별한다. 공유 버튼·개별 게시물 링크는 프로필로 보지 않는다.
// capability: 로그인 없이 공개적으로 수집할 수 있는 범위 (2026-11 기준 실측)
const PLATFORMS = {
  youtube: { label: 'YouTube', capability: 'full', collects: '채널명, 구독자 수(표시값), 최근 15개 영상의 제목·게시일·조회수·설명' },
  naverblog: { label: '네이버 블로그', capability: 'full', collects: '블로그명, 최근 글 제목·게시일 (RSS). 조회수·이웃 수는 비공개' },
  tiktok: { label: 'TikTok', capability: 'exists', collects: '계정 존재 여부와 계정명만. 팔로워·조회수는 봇 차단으로 수집 불가' },
  kakao: { label: '카카오톡 채널', capability: 'exists', collects: '채널명만. 친구 수는 비공개' },
  instagram: { label: 'Instagram', capability: 'none', collects: '수집 불가 (로그인하지 않으면 프로필 데이터가 제공되지 않음)' },
  facebook: { label: 'Facebook', capability: 'none', collects: '수집 불가 (비로그인 요청 차단)' },
  x: { label: 'X (트위터)', capability: 'none', collects: '수집 불가 (비로그인 시 데이터 미제공)' },
  threads: { label: 'Threads', capability: 'none', collects: '수집 불가' },
  linkedin: { label: 'LinkedIn', capability: 'none', collects: '수집 불가' },
  naverstore: { label: '네이버 스토어', capability: 'none', collects: '수집 불가 (봇 차단)' }
};

const RESERVED = {
  instagram: /^(p|reel|reels|explore|accounts|stories|tv|share|direct|about|developer|legal)$/i,
  facebook: /^(sharer|sharer\.php|share|share\.php|dialog|plugins|tr|login|watch|events|groups|hashtag|photo|photo\.php|permalink\.php|story\.php|help|policies)$/i,
  x: /^(intent|share|home|search|hashtag|i|login|signup|explore|settings|tos|privacy)$/i,
  tiktok: /^(tag|music|discover|foryou|embed|share|login|video)$/i
};

// URL → { platform, handle, url(정규화), key } 또는 null(프로필이 아님)
function detect(raw) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(String(raw).trim()) ? String(raw).trim() : 'https://' + String(raw).trim()); } catch (e) { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  const seg = u.pathname.split('/').filter(Boolean);
  const out = (platform, handle, url) => (handle ? { platform, label: PLATFORMS[platform].label, handle, url, key: platform + ':' + handle.toLowerCase() } : null);

  if (host === 'instagram.com') return seg[0] && !RESERVED.instagram.test(seg[0]) ? out('instagram', seg[0], `https://www.instagram.com/${seg[0]}/`) : null;
  if (host === 'youtube.com') {
    if (seg[0] && seg[0].startsWith('@')) return out('youtube', decodeURIComponent(seg[0]), `https://www.youtube.com/${seg[0]}`);
    if ((seg[0] === 'channel' || seg[0] === 'c' || seg[0] === 'user') && seg[1]) return out('youtube', seg[0] === 'channel' ? seg[1] : seg[0] + '/' + decodeURIComponent(seg[1]), `https://www.youtube.com/${seg[0]}/${seg[1]}`);
    return null; // watch, shorts, playlist 등은 채널이 아님
  }
  if (host === 'tiktok.com') return seg[0] && seg[0].startsWith('@') && seg.length === 1 ? out('tiktok', seg[0], `https://www.tiktok.com/${seg[0]}`) : null;
  if (host === 'blog.naver.com') {
    const id = seg[0] && !/\.(naver|nhn)$/i.test(seg[0]) ? seg[0] : u.searchParams.get('blogId');
    return id && !/^(PostView|PostList|prologue)/i.test(id) ? out('naverblog', id, `https://blog.naver.com/${id}`) : (u.searchParams.get('blogId') ? out('naverblog', u.searchParams.get('blogId'), `https://blog.naver.com/${u.searchParams.get('blogId')}`) : null);
  }
  if (/\.blog\.me$/.test(host)) return out('naverblog', host.split('.')[0], `https://blog.naver.com/${host.split('.')[0]}`);
  if (host === 'facebook.com' || host === 'fb.com') {
    if (seg[0] === 'profile.php' && u.searchParams.get('id')) return out('facebook', u.searchParams.get('id'), u.toString());
    if (seg[0] === 'pages' && seg[1]) return out('facebook', seg[seg.length - 1], u.origin + u.pathname);
    return seg[0] && !RESERVED.facebook.test(seg[0]) ? out('facebook', seg[0], `https://www.facebook.com/${seg[0]}`) : null;
  }
  if (host === 'x.com' || host === 'twitter.com') return seg[0] && seg.length === 1 && !RESERVED.x.test(seg[0]) ? out('x', seg[0], `https://x.com/${seg[0]}`) : null;
  if (host === 'pf.kakao.com') return seg[0] ? out('kakao', seg[0], `https://pf.kakao.com/${seg[0]}`) : null;
  if (host === 'threads.net' || host === 'threads.com') return seg[0] && seg[0].startsWith('@') ? out('threads', seg[0], `https://www.threads.net/${seg[0]}`) : null;
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return (seg[0] === 'company' || seg[0] === 'in') && seg[1] ? out('linkedin', seg[0] + '/' + seg[1], `https://www.linkedin.com/${seg[0]}/${seg[1]}`) : null;
  if (host === 'smartstore.naver.com' || host === 'brand.naver.com') return seg[0] && !/^(main|inflow)$/i.test(seg[0]) ? out('naverstore', seg[0], `https://${host}/${seg[0]}`) : null;
  return null;
}

// 여러 입력(문자열, 줄바꿈·쉼표 구분 텍스트, 배열)을 받아 중복 없는 채널 목록으로 정리한다. 인식하지 못한 입력은 rejected로 돌려준다.
function parseChannels(inputs) {
  const flat = [];
  const push = (v) => { if (Array.isArray(v)) v.forEach(push); else if (v && typeof v === 'object' && v.url) flat.push(v.url); else String(v || '').split(/[\n,\s]+/).forEach(s => { if (s.trim()) flat.push(s.trim()); }); };
  push(inputs);
  const seen = new Set(); const channels = []; const rejected = [];
  for (const raw of flat) {
    const d = detect(raw);
    if (!d) { rejected.push(raw); continue; }
    if (seen.has(d.key)) continue;
    seen.add(d.key); channels.push({ platform: d.platform, label: d.label, handle: d.handle, url: d.url, key: d.key });
  }
  return { channels, rejected };
}

// 플랫폼 필드에 핸들만 입력한 경우(예: "@brand", "brand")를 URL로 바꾼다.
function fromField(platform, value) {
  const v = String(value || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v) || /\.[a-z]{2,}\//i.test(v) || /\.(com|net|me)$/i.test(v)) return v;
  const h = v.replace(/^@/, '');
  if (platform === 'instagram') return `https://www.instagram.com/${h}/`;
  if (platform === 'youtube') return /^UC[\w-]{22}$/.test(h) ? `https://www.youtube.com/channel/${h}` : `https://www.youtube.com/@${h}`;
  if (platform === 'tiktok') return `https://www.tiktok.com/@${h}`;
  if (platform === 'naverblog') return `https://blog.naver.com/${h}`;
  return v;
}

module.exports = { PLATFORMS, detect, parseChannels, fromField };
