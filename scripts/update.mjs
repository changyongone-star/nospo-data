// 노스포스포츠 하이라이트 자동 수집기
// 공식 유튜브 채널들의 '긴 영상' 업로드 RSS(API 키 불필요)를 읽어
// 제목에서 리그·대진·세트(차전) 번호만 뽑아 matches.json(결과 정보 없음)을 갱신한다.
// 원본 제목은 저장하지 않는다. 파싱한 영상 정보(videos.json)는 30일이 지나면 지운다.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const feedUrl = (channelId) => `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${channelId.slice(2)}`;
const SOURCES = [
  { name: 'LCK', channel: 'UCw1DsweY9b2AKGjV4kGJP1A', parse: parseLol },
  { name: 'TVING SPORTS', channel: 'UC8JtQf77wqhVpOQ8Cze8JjA', parse: parseTving },
  { name: '쿠팡플레이 스포츠', channel: 'UCnBht7BrOx-A328KFXgysqQ', parse: parseCoupang },
  { name: 'NBA', channel: 'UCWJ2lWNubArHWmf3FIHbfcQ', parse: parseNba },
  { name: 'SPOTV', channel: 'UCtm_QoN2SIxwCE-59shX7Qg', parse: parseSpotv },
];
const KEEP_VIDEO_DAYS = 30; // 유튜브 데이터 보관 30일 원칙
const KEEP_MATCH_DAYS = 120;
const READY_AFTER_H = 6;

// ---------- 팀 이름 → 앱 팀 id ----------
const LCK = ['gen', 'hle', 't1', 'dk', 'kt', 'bfx', 'ns', 'dnf', 'drx', 'bro'];
const LOL_ALIAS = { tl: 'tlaw', geng: 'gen' };
const KBO = { LG: 'lg', 두산: 'doosan', 키움: 'kiwoom', SSG: 'ssg', KT: 'kt', NC: 'nc', 롯데: 'lotte', 삼성: 'samsung', KIA: 'kia', 한화: 'hanwha' };
const KBL = { SK: 'sk', 삼성: 'samsung', LG: 'lg', KT: 'kt', 현대모비스: 'mobis', 모비스: 'mobis', DB: 'db', 정관장: 'kgc', KCC: 'kcc', 소노: 'sono', 한국가스공사: 'kogas', 가스공사: 'kogas' };
// 사전에 없는 팀은 '리그:이름' 형태로 (앱이 이름 그대로 표시)
const mapTeam = (league, table, name) => {
  const n = name.trim();
  const hit = table[n] ?? table[n.toUpperCase()];
  return hit ? `${league}-${hit}` : `${league}:${n}`;
};

// ---------- 제목 파서: { leagueId, a, b, unit:'game'|'match'|'single', n, stage, event, gameDate? } ----------
export function parseLol(title) {
  const parts = title.split('|').map((s) => s.trim());
  const i = parts.findIndex((p) => /^\S+ vs \S+ (게임 \d|매치) 하이라이트$/.test(p));
  if (i < 0) return null;
  const m = parts[i].match(/^(\S+) vs (\S+) (?:게임 (\d)|매치) 하이라이트$/);
  const id = (c) => {
    const x = c.toLowerCase().replace(/[^a-z0-9]/g, '');
    return LOL_ALIAS[x] ?? x;
  };
  return {
    leagueId: 'lol',
    a: id(m[1]),
    b: id(m[2]),
    unit: m[3] ? 'game' : 'match',
    n: m[3] ? Number(m[3]) : null,
    stage: parts[i + 1] ?? '',
    event: parts[i + 2] ?? '',
  };
}

// [KT vs 삼성] 2026/11/7 한국시리즈 4차전 I 2026 신한 SOL KBO 한국시리즈 I 하이라이트 I TVING
// [정관장 vs SK] 11/6 경기 I 2026-27 KCC 프로농구 I 하이라이트 I TVING
export function parseTving(title) {
  const m = title.match(/^\[([^\]]+?) vs ([^\]]+?)\]\s+(\S+)\s+(.*?)\s*I\s*(.+?)\s*I\s*하이라이트\s*I\s*TVING$/);
  if (!m) return null;
  const [, a, b, dateStr, rest, event] = m;
  const leagueId = /KBO/.test(event) ? 'kbo' : /프로농구|KBL/.test(event) ? 'kbl' : null;
  if (!leagueId) return null;
  const table = leagueId === 'kbo' ? KBO : KBL;
  const series = rest.match(/^(.+?)\s*(\d+)차전$/); // 포스트시즌 시리즈
  return {
    leagueId,
    a: mapTeam(leagueId, table, a),
    b: mapTeam(leagueId, table, b),
    unit: series ? 'game' : 'single',
    n: series ? Number(series[2]) : null,
    stage: series ? series[1].trim() : '',
    event,
    dateStr,
  };
}

// [프리미어리그] 9R 첼시 vs 맨유 2분 하이라이트 / [K리그1] 34R 서울 vs 인천 풀 하이라이트 / [라리가] 12R AT. 마드리드 vs 바르셀로나 2분 하이라이트
export function parseCoupang(title) {
  const m = title.match(/^\[(프리미어리그|K리그1|라리가)\]\s+(\S+)\s+(.+?) vs (.+?)\s+(풀|\d+분) 하이라이트$/);
  if (!m) return null;
  const leagueId = { 프리미어리그: 'epl', K리그1: 'kleague', 라리가: 'laliga' }[m[1]];
  return {
    leagueId,
    a: `${leagueId}:${m[3].trim()}`,
    b: `${leagueId}:${m[4].trim()}`,
    unit: 'single',
    n: null,
    stage: m[2],
    event: m[1],
    quality: m[5] === '풀' ? 2 : 1, // 풀 하이라이트를 우선
  };
}

// SPOTV: 챔피언스리그·세리에A(SPOTV FOOTBALL), 여자프로농구
// [26/27 세리에A] 16R AC 밀란 vs 코모 3분 하이라이트｜SPOTV FOOTBALL
// [26/27 UCL] 아스날 vs 릴 3분 하이라이트｜SPOTV FOOTBALL
// [여자프로농구] KB스타즈 vs BNK 썸ㅣ5분 하이라이트 (12.23)
const WKBL = { KB스타즈: 'kb', 우리은행: 'woori', 삼성생명: 'samsung', 신한은행: 'shinhan', 하나은행: 'hana', BNK썸: 'bnk' };
export function parseSpotv(title) {
  let m = title.match(/^\[여자프로농구\]\s*(.+?) vs (.+?)\s*[ㅣ|｜]\s*(\d+)분 하이라이트\s*\((\d{1,2})\.(\d{1,2})\)$/);
  if (m) {
    const id = (x) => mapTeam('wkbl', WKBL, x.replace(/\s+/g, ''));
    return { leagueId: 'wkbl', a: id(m[1]), b: id(m[2]), unit: 'single', n: null, stage: '', event: '여자프로농구', dateStr: `${m[4]}/${m[5]}` };
  }
  // 녹아웃 단계 제목에 단계 이름이 붙으면 팀 이름에 섞이지 않게 따로 뺀다 (예: 16강 1차전, 결승)
  m = title.match(/^\[\d{2}\/\d{2} (세리에A|UCL)\]\s+(?:(\d+R|(?:녹아웃\s*)?(?:PO|플레이오프|\d+강|준결승|결승)(?:\s*\d차전)?)\s+)?(.+?) vs (.+?)\s+(풀|\d+분)?\s*하이라이트\s*[｜|ㅣ]\s*SPOTV FOOTBALL$/);
  if (!m) return null;
  const leagueId = m[1] === 'UCL' ? 'ucl' : 'seriea';
  if (leagueId === 'seriea' && !/^\d+R$/.test(m[2] ?? '')) return null; // 라운드 없는 세리에A 영상(코파 등)은 제외
  return {
    leagueId,
    a: `${leagueId}:${m[3].trim()}`,
    b: `${leagueId}:${m[4].trim()}`,
    unit: 'single',
    n: null,
    stage: m[2] ?? '',
    event: m[1],
    quality: m[5] === '풀' ? 2 : 1,
  };
}

// ---------- 공통 ----------
const kstDate = (iso) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
const hashId = (s) => 'm-' + createHash('sha1').update(s).digest('hex').slice(0, 10);

/** 제목 속 날짜(2026/11/7, 11/7)를 YYYY-MM-DD로. 없으면 업로드 날짜 */
// NBA 공식 채널: "[EXTENDED: ]TRAIL BLAZERS at LAKERS | [EMIRATES NBA CUP 🏆 | ]FULL GAME HIGHLIGHTS | November 6, 2026"
// 풀게임 하이라이트만 쓴다 (다른 영상 제목은 기록·결과를 담고 있어서 제외)
const NBA = {
  HAWKS: 'atl', CELTICS: 'bos', NETS: 'bkn', HORNETS: 'cha', BULLS: 'chi', CAVALIERS: 'cle', MAVERICKS: 'dal', NUGGETS: 'den',
  PISTONS: 'det', WARRIORS: 'gsw', ROCKETS: 'hou', PACERS: 'ind', CLIPPERS: 'lac', LAKERS: 'lal', GRIZZLIES: 'mem', HEAT: 'mia',
  BUCKS: 'mil', TIMBERWOLVES: 'min', PELICANS: 'nop', KNICKS: 'nyk', THUNDER: 'okc', MAGIC: 'orl', '76ERS': 'phi', SUNS: 'phx',
  'TRAIL BLAZERS': 'por', KINGS: 'sac', SPURS: 'sas', RAPTORS: 'tor', JAZZ: 'uta', WIZARDS: 'was',
};
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export function parseNba(title) {
  const parts = title.split('|').map((s) => s.trim());
  if (!parts.some((p) => /^FULL GAME HIGHLIGHTS$/i.test(p))) return null;
  const extended = /^EXTENDED:\s*/i.test(parts[0]);
  const m = parts[0].replace(/^EXTENDED:\s*/i, '').match(/^(.+?)\s+(?:at|vs\.?)\s+(.+)$/i);
  if (!m) return null;
  const a = NBA[m[1].trim().toUpperCase()];
  const b = NBA[m[2].trim().toUpperCase()];
  if (!a || !b) return null;
  const d = parts[parts.length - 1].match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
  const mon = d ? MONTHS.indexOf(d[1].toLowerCase()) + 1 : 0;
  const cup = parts.some((p) => /NBA CUP/i.test(p));
  return {
    leagueId: 'nba',
    a: `nba-${a}`,
    b: `nba-${b}`,
    unit: 'single',
    n: null,
    stage: cup ? 'NBA컵' : '',
    event: 'NBA',
    dateStr: mon ? `${d[3]}/${mon}/${d[2]}` : undefined,
    quality: extended ? 2 : 1, // 확장판 우선
  };
}

function gameDate(v) {
  const pub = kstDate(v.published);
  const s = v.dateStr ?? '';
  let m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (m) {
    // 연도 없는 날짜: 올린 해로 붙이되, 1월 초에 올라온 12월 경기처럼 미래가 되면 작년으로
    let y = Number(pub.slice(0, 4));
    if (`${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` > pub && Number(m[1]) > Number(pub.slice(5, 7)) + 1) y -= 1;
    return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  return pub;
}

/**
 * 채널의 최신 영상 목록. 1) 유튜브 RSS (키 불필요)  2) RSS가 막히면 YouTube Data API (YT_API_KEY 필요)
 * 둘 다 공식 제공 방식이며, 제목·영상 ID·게시 시각만 사용한다.
 */
async function fetchChannel(src) {
  const ua = { 'user-agent': 'nospo-sports-updater' };
  const errors = [];
  for (const url of [feedUrl(src.channel), `https://www.youtube.com/feeds/videos.xml?channel_id=${src.channel}`]) {
    try {
      const res = await fetch(url, { headers: ua });
      if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
      return parseFeed(await res.text(), src.parse);
    } catch (e) {
      errors.push(e.message);
    }
  }
  const key = process.env.YT_API_KEY;
  if (!key) throw new Error(errors.join(' / ') + ' (YT_API_KEY 없음)');
  const out = await fetchApiList(src, key);
  console.log(`[${src.name}] RSS 실패 → API로 ${out.length}개`);
  return out;
}

/** YouTube Data API로 채널의 최신 영상 50개 (RSS는 15개뿐이라, 갱신이 멈췄던 동안의 영상을 다시 채울 때도 쓴다) */
async function fetchApiList(src, key) {
  const errors = [];
  for (const pl of [`UULF${src.channel.slice(2)}`, `UU${src.channel.slice(2)}`]) {
    const url = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${pl}&key=${key}`;
    const res = await fetch(url);
    if (!res.ok) {
      errors.push(`API HTTP ${res.status}`);
      continue;
    }
    const out = [];
    for (const it of (await res.json()).items ?? []) {
      const id = it.contentDetails?.videoId;
      const title = it.snippet?.title;
      const published = it.contentDetails?.videoPublishedAt ?? it.snippet?.publishedAt;
      if (!id || !title || !published) continue;
      const p = src.parse(title);
      if (p) out.push({ id, published, ...p });
    }
    return out;
  }
  throw new Error(errors.join(' / '));
}

function parseFeed(xml, parse) {
  const out = [];
  for (const e of xml.split('<entry>').slice(1)) {
    const id = e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    const title = e
      .match(/<title>([^<]*)<\/title>/)?.[1]
      ?.replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
    const published = e.match(/<published>([^<]+)<\/published>/)?.[1];
    if (!id || !title || !published) continue;
    const p = parse(title);
    if (p) out.push({ id, published, ...p });
  }
  return out;
}

const pair = (league, a, b) => {
  const rank = (x) => (league === 'lol' && LCK.includes(x) ? 0 : 1);
  return [a, b].sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
};
const leagueLabel = (v) => {
  if (v.leagueId === 'lol') {
    const ev = v.event.includes('월드 챔피언십') ? '월즈' : v.event.replace(/^\d{4}\s*/, '');
    return `${ev} ${v.stage.replace(/\s*Day\s*\d+$/i, '')}`.trim();
  }
  if (v.leagueId === 'kbo') return v.stage ? `KBO ${v.stage}` : 'KBO 리그';
  if (v.leagueId === 'kbl') return 'KBL';
  if (v.leagueId === 'nba') return v.stage ? `NBA · ${v.stage}` : 'NBA';
  if (v.leagueId === 'epl') return `프리미어리그 ${v.stage}`;
  if (v.leagueId === 'kleague') return `K리그1 ${v.stage}`;
  if (v.leagueId === 'laliga') return `라리가 ${v.stage}`;
  if (v.leagueId === 'seriea') return `세리에A ${v.stage}`;
  if (v.leagueId === 'wkbl') return 'WKBL';
  // 챔피언스리그: 2~6월 경기는 녹아웃 단계 — 대진만 보여도 앞 단계 결과가 드러나서 사이트가 대진을 가린다 ('녹아웃' 글자로 판단)
  if (v.leagueId === 'ucl' && v.stage) return `챔피언스리그 녹아웃 ${v.stage.replace(/^녹아웃\s*/, "")}`;
  if (v.leagueId === 'ucl') return [2, 3, 4, 5, 6].includes(Number(kstDate(v.published).slice(5, 7))) ? '챔피언스리그 녹아웃' : '챔피언스리그 리그 페이즈';
  return v.event;
};
const SERIES_LEN = (v) => (v.leagueId === 'kbo' ? (/한국시리즈/.test(v.stage) ? 7 : /와일드카드/.test(v.stage) ? 3 : 5) : 5);

async function readJSON(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

/** 다른 사이트에 넣어 재생할 수 있는 영상인지 (embeddable, 한국 지역 제한) — API 키가 있을 때만 확인 */
async function checkEmbeddable(videos, recheck = false) {
  const key = process.env.YT_API_KEY;
  if (!key) return;
  // 처음 보는 영상은 항상 확인. recheck(실행마다 첫 라운드)일 때는 최근 3일 영상도 다시 확인한다
  // — 올라온 직후에는 재생 가능으로 나오다가 나중에 국가 제한이 걸리는 영상이 있어서 (NBA에서 확인됨)
  const fresh = (v) => Date.now() - Date.parse(v.published) < 3 * 864e5;
  const todo = videos.filter((v) => v.emb === undefined || (recheck && fresh(v)));
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    const url = `https://www.googleapis.com/youtube/v3/videos?part=status,contentDetails&id=${batch.map((v) => v.id).join(',')}&key=${key}`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = new Map(((await res.json()).items ?? []).map((it) => [it.id, it]));
      for (const v of batch) {
        const it = items.get(v.id);
        const rr = it?.contentDetails?.regionRestriction;
        const regionOk = !rr || (!(rr.blocked ?? []).includes('KR') && (!rr.allowed || rr.allowed.includes('KR')));
        v.emb = !!it && it.status?.embeddable !== false && regionOk;
      }
    } catch (e) {
      console.error('[embed check] 실패:', e.message);
      return;
    }
  }
  const bad = videos.filter((v) => v.emb === false).length;
  if (bad) console.log(`[embed check] 재생 불가 영상 ${bad}개 제외`);
}

async function main() {
  const now = Date.now();
  let videos = await readJSON('videos.json', []);
  for (const v of videos) v.leagueId ??= 'lol'; // 예전 형식 호환
  for (const v of videos) if (v.leagueId === 'lol' && v.kind) ((v.unit = v.kind), (v.n = v.game), delete v.kind, delete v.game);

  // BACKFILL=1 (실행마다 첫 라운드): API로 50개까지 더 읽어 RSS(15개)에서 밀려난 영상을 다시 채운다
  const backfill = !!process.env.BACKFILL && !!process.env.YT_API_KEY;
  const status = {};
  const merge = (list) => {
    let added = 0;
    for (const v of list) {
      const i = videos.findIndex((x) => x.id === v.id);
      if (i >= 0) videos[i] = { ...v, emb: videos[i].emb };
      else videos.push(v), (added += 1);
    }
    return added;
  };
  if (!process.env.OFFLINE) {
    for (const src of SOURCES) {
      const st = (status[src.name] = {});
      try {
        const list = await fetchChannel(src);
        st.parsed = list.length;
        merge(list);
      } catch (e) {
        st.error = e.message.slice(0, 120);
        console.error(`[${src.name}] 실패:`, e.message); // 한 채널이 실패해도 나머지는 계속
      }
      if (backfill) {
        try {
          const list = await fetchApiList(src, process.env.YT_API_KEY);
          st.apiParsed = list.length;
          st.apiAdded = merge(list);
          if (st.apiAdded) console.log(`[${src.name}] 보충 수집으로 ${st.apiAdded}개 추가`);
        } catch (e) {
          st.apiError = e.message.slice(0, 120);
          console.error(`[${src.name}] 보충 수집 실패:`, e.message);
        }
      }
    }
  }
  videos = videos.filter((v) => now - Date.parse(v.published) < KEEP_VIDEO_DAYS * 864e5);
  await checkEmbeddable(videos, backfill);

  // 경기(또는 시리즈)별로 묶기
  const groups = new Map();
  for (const v of videos.filter((x) => x.emb !== false)) {
    const [a, b] = pair(v.leagueId, v.a, v.b);
    // LoL은 예전 matchId와 같게 유지 (리그 접두어 없음)
    const prefix = v.leagueId === 'lol' ? '' : `${v.leagueId}|`;
    const key =
      v.unit === 'single'
        ? `${prefix}${gameDate(v)}|${v.stage}|${a}|${b}`
        : `${prefix}${v.event}|${v.stage}|${a}|${b}`;
    if (!groups.has(key)) groups.set(key, { a, b, vids: [] });
    groups.get(key).vids.push(v);
  }

  const matches = await readJSON('matches.json', []);
  for (const [key, g] of groups) {
    const v0 = g.vids[0];
    const games = g.vids.filter((v) => v.unit === 'game');
    const matchVid = g.vids.find((v) => v.unit === 'match');
    const singles = g.vids.filter((v) => v.unit === 'single').sort((x, y) => (y.quality ?? 0) - (x.quality ?? 0));
    const last = Math.max(...g.vids.map((v) => Date.parse(v.published)));
    const firstDate = g.vids.map(gameDate).sort()[0];
    let m;
    if (games.length) {
      const len = SERIES_LEN(v0);
      m = {
        bestOf: len,
        // LoL: 매치 하이라이트가 올라오면 경기 종료 / 야구 시리즈: 각 차전 영상이 곧 완결
        ready: v0.leagueId !== 'lol' || !!matchVid || now - last > READY_AFTER_H * 3600e3,
        sets: Array.from({ length: len }, (_, i) => ({ setNo: i + 1, videoId: games.find((v) => v.n === i + 1)?.id ?? null })),
      };
    } else {
      const vid = matchVid ?? singles[0];
      if (!vid) continue;
      m = { bestOf: 1, ready: true, sets: [{ setNo: 1, videoId: vid.id }] };
    }
    m = {
      matchId: hashId(key),
      leagueId: v0.leagueId,
      date: firstDate,
      league: leagueLabel(v0),
      teamA: g.a,
      teamB: g.b,
      ...m,
    };
    const i = matches.findIndex((x) => x.matchId === m.matchId);
    if (i >= 0) matches[i] = m;
    else matches.push(m);
  }

  for (const m of matches) m.leagueId ??= 'lol';
  // 재생 불가 영상만 남은 경기는 목록에서 뺀다
  const blocked = new Set(videos.filter((v) => v.emb === false).map((v) => v.id));
  const playable = (m) => m.sets.some((x) => x.videoId && !blocked.has(x.videoId));
  const kept = matches
    .filter(playable)
    .filter((m) => now - Date.parse(m.date) < KEEP_MATCH_DAYS * 864e5)
    .sort((x, y) => y.date.localeCompare(x.date));
  await writeFile('matches.json', JSON.stringify(kept, null, 1) + '\n');
  await writeFile('videos.json', JSON.stringify(videos, null, 1) + '\n');
  const by = kept.reduce((acc, m) => ((acc[m.leagueId] = (acc[m.leagueId] ?? 0) + 1), acc), {});
  if (backfill) {
    const prev = await readJSON('status.json', {});
    if (!prev.checkedAt || now - Date.parse(prev.checkedAt) > 55 * 60e3) {
      const latest = {};
      for (const m of kept) if (!latest[m.leagueId] || m.date > latest[m.leagueId]) latest[m.leagueId] = m.date;
      const doc = { checkedAt: new Date(now).toISOString(), matches: kept.length, latestByLeague: latest, sources: status };
      await writeFile('status.json', JSON.stringify(doc, null, 1) + '\n');
    }
  }
  console.log(`videos ${videos.length}, matches ${kept.length}`, by);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
