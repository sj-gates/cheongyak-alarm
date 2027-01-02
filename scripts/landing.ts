/**
 * 모음 페이지 (웹 빌드 전용): 지역별 · 무순위 · 오피스텔 · 신혼희망타운 · 이번 주 · 최근 경쟁률.
 * 목록 화면(index.html)은 브라우저에서 그려져 검색에 잘 안 잡히므로, "경기 청약 일정" 같은 말로 찾는 사람을 위해 내용을 미리 채운 페이지를 만든다.
 * 상태·D-day 는 날짜가 지나면 달라지므로 assets/region.js 가 브라우저에서 다시 맞춘다.
 */
import { typeLabel } from '../src/lib/categories';
import { addDays, parseDate, rangeLabel, shortDate } from '../src/lib/dates';
import { STATUS_LABEL, isReceipt, nextReceipt, noticeStatus, sortNotices } from '../src/lib/filters';
import { formatManwonShort, toNumber } from '../src/lib/format';
import { rateText, type PriceGap } from '../src/lib/nearby';
import type { CompetitionRow, HouseModel, Notice, NoticeStatus, ScoreRow } from '../src/lib/types';
import { CATEGORY_COLOR, SITE_NAME, SITE_URL, badge, breadcrumb, esc, headHtml } from './html';
import { summarizeRank1 } from './rates';

export const LANDING_DIR = 'r';

const REGION_FILES: Record<string, string> = {
  서울: 'seoul',
  경기: 'gyeonggi',
  인천: 'incheon',
  부산: 'busan',
  대구: 'daegu',
  광주: 'gwangju',
  대전: 'daejeon',
  울산: 'ulsan',
  세종: 'sejong',
  강원: 'gangwon',
  충북: 'chungbuk',
  충남: 'chungnam',
  전북: 'jeonbuk',
  전남: 'jeonnam',
  경북: 'gyeongbuk',
  경남: 'gyeongnam',
  제주: 'jeju',
};
/** 공고의 지역 모음 페이지 (사이트 맨 위 기준 경로) */
export const regionLink = (region: string): string | null => (REGION_FILES[region] ? `${LANDING_DIR}/${REGION_FILES[region]}.html` : null);

export interface LandingNotice {
  n: Notice;
  models: HouseModel[];
  competition: CompetitionRow[];
  scores: ScoreRow[];
  gap: PriceGap | null;
}
export interface LandingPage {
  file: string;
  html: string;
  /** 보여 줄 공고가 있어 검색에 올릴 만한 페이지인지 */
  index: boolean;
}

const STATUS_COLOR: Record<NoticeStatus, string> = { open: '#12A150', upcoming: '#2F6BFF', waiting: '#8E4EC6', closed: '#8A94A6' };
const MAX_RESULTS = 200;

const TOPICS = [
  { file: 'week.html', label: '이번 주 청약 일정' },
  { file: 'unranked.html', label: '무순위·줍줍' },
  { file: 'newlywed.html', label: '신혼희망타운' },
  { file: 'officetel.html', label: '오피스텔' },
  { file: 'results.html', label: '최근 경쟁률·당첨가점' },
];

function priceRange(models: HouseModel[]): string {
  const v = models.map((m) => m.price).filter((p): p is number => !!p);
  if (!v.length) return '';
  const [min, max] = [Math.min(...v), Math.max(...v)];
  return min === max ? formatManwonShort(min) : `${formatManwonShort(min)} ~ ${formatManwonShort(max)}`;
}

function card({ n, models, gap }: LandingNotice, today: string): string {
  const status = noticeStatus(n, today);
  const receipt = nextReceipt(n, today);
  const next = receipt
    ? `${receipt.label} ${rangeLabel(receipt.start, receipt.end)}`
    : status === 'waiting' && n.winnerDate
      ? `당첨자 발표 ${shortDate(n.winnerDate)}`
      : `접수 ${rangeLabel(n.receiptStart, n.receiptEnd)}`;
  const price = priceRange(models);
  const meta = [n.address, n.totalUnits ? `${n.totalUnits.toLocaleString('ko-KR')}세대` : ''].filter(Boolean).join(' · ');
  const dates = { receiptStart: n.receiptStart, receiptEnd: n.receiptEnd, winnerDate: n.winnerDate, announceDate: n.announceDate, events: n.events.filter(isReceipt) };
  return `
  <a class="notice-card" href="../n/${esc(encodeURIComponent(n.key))}.html" data-dates="${esc(JSON.stringify(dates))}">
    <div class="badges">${badge(typeLabel(n), CATEGORY_COLOR[n.category])}${badge(n.region, 'var(--sub)')}</div>
    <h3 class="nc-name">${esc(n.name)}</h3>
    <p class="nc-meta">${esc(meta)}</p>
    ${price ? `<p class="nc-meta">분양가 ${esc(price)}</p>` : ''}
    ${gap ? `<p class="nc-gap ${gap.tone}">${esc(gap.text)}</p>` : ''}
    <div class="nc-bottom"><span class="nc-status">${badge(STATUS_LABEL[status], STATUS_COLOR[status])}</span><span class="nc-next">${esc(next)}</span></div>
  </a>`;
}

/** 경쟁률이 나온 공고 한 줄: APT 는 1순위 평균, 나머지는 전체 접수 ÷ 세대수 */
function result({ n, competition, scores }: LandingNotice): { text: string; short: boolean; rate: number; score: string } | null {
  let units = 0;
  let requests = 0;
  if (n.category === 'APT') {
    const own = summarizeRank1(n, competition);
    if (!own) return null;
    ({ units, requests } = own);
  } else {
    // 같은 주택형이 거주지역별로 나뉘면 세대수는 한 번만 센다
    const byType = new Map<string, { units: number; requests: number }>();
    for (const r of competition) {
      const t = byType.get(r.houseType) ?? { units: 0, requests: 0 };
      t.units = Math.max(t.units, r.units ?? 0);
      t.requests += toNumber(r.requests) ?? 0;
      byType.set(r.houseType, t);
    }
    for (const t of byType.values()) {
      units += t.units;
      requests += t.requests;
    }
    if (!units) return null;
  }
  const rate = requests / units;
  const points = scores.flatMap((s) => [toNumber(s.min), toNumber(s.max)]).filter((v): v is number => !!v && v > 0);
  const text =
    rate >= 1000
      ? { text: `${Math.round(rate).toLocaleString('ko-KR')} : 1`, short: false }
      : rate < 1 && n.category !== 'APT'
        ? { text: '미달', short: true }
        : rateText({ units, requests });
  return { ...text, rate, score: points.length ? `가점 ${Math.min(...points)}~${Math.max(...points)}` : '' };
}

function resultRows(list: LandingNotice[], withRegion: boolean): { html: string; count: number } {
  const rows = list
    .map((x) => ({ x, r: result(x) }))
    .filter((v): v is { x: LandingNotice; r: NonNullable<ReturnType<typeof result>> } => !!v.r)
    .sort((a, b) => (b.x.n.announceDate ?? '').localeCompare(a.x.n.announceDate ?? ''))
    .slice(0, MAX_RESULTS);
  return {
    count: rows.length,
    html: rows
      .map(({ x: { n }, r }) => {
        const [y, m] = (n.announceDate ?? '').split('-').map(Number);
        const meta = [withRegion ? n.region : '', typeLabel(n, ' '), y ? `${y}.${m} 공고` : '', n.totalUnits ? `${n.totalUnits.toLocaleString('ko-KR')}세대` : ''].filter(Boolean).join(' · ');
        return `<a class="res-row" href="../n/${esc(encodeURIComponent(n.key))}.html"><span><b>${esc(n.name)}</b><small>${esc(meta)}</small></span><span><b${r.short ? ' class="short"' : ''}>${esc(r.text)}</b>${r.score ? `<small>${esc(r.score)}</small>` : ''}</span></a>`;
      })
      .join(''),
  };
}

const RESULT_NOTE = '<p class="table-hint">APT는 1순위 평균 경쟁률(접수 건수 ÷ 일반공급 세대수), 무순위·오피스텔은 전체 접수 기준이에요. 가점은 주택형별 최저~최고예요.</p>';

interface PageInput {
  file: string;
  h1: string;
  title: string;
  description: string;
  lead: string;
  body: string;
  index: boolean;
}

function page(p: PageInput): LandingPage {
  const url = `${SITE_URL}/${LANDING_DIR}/${p.file}`;
  const link = (file: string, label: string) => `<a href="${file}"${file === p.file ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  const extra = breadcrumb([{ name: SITE_NAME, url: `${SITE_URL}/` }, { name: p.h1, url }]) + (p.index ? '' : '<meta name="robots" content="noindex, follow">\n');
  const html = `${headHtml({ title: `${p.title} | ${SITE_NAME}`, shareTitle: p.title, description: p.description, url, extra })}
<body>
<header class="topbar">
  <a class="icon-btn" href="../" aria-label="공고 목록으로"><i data-icon="back"></i></a>
  <span class="sub-title">청약 모아 보기</span>
  <button class="icon-btn" id="share-top" aria-label="공유하기"><i data-icon="share"></i></button>
</header>
<main class="container" style="padding-bottom:12px">
  <div class="hero">
    <h1>${esc(p.h1)}</h1>
    <p class="lead">${p.lead}</p>
  </div>
  ${p.body}
  <div class="btn-row">
    <a class="btn primary" href="../#/settings">새 공고 알림 받기 (무료)</a>
    <a class="btn ghost" href="../">전체 공고 보기</a>
  </div>
  <div id="ad-slot"></div>
  <p class="source">자료: 한국부동산원 청약홈, 국토교통부 실거래가 (공공데이터포털) · 하루 두 번 갱신<br>청약 전에 반드시 모집공고문 원문을 확인하세요. · <a href="../privacy.html">개인정보처리방침</a></p>
</main>
<nav class="area-links" style="padding-bottom:40px" aria-label="다른 모음">
  <b>모아 보기</b>
  <p>${TOPICS.map((t) => link(t.file, t.label)).join('')}</p>
  <b>지역별 청약 일정</b>
  <p>${Object.entries(REGION_FILES).map(([name, f]) => link(`${f}.html`, name)).join('')}</p>
</nav>
<script type="module" src="../assets/region.js"></script>
</body>
</html>
`;
  return { file: p.file, html, index: p.index };
}

const section = (title: string, cards: string) => (cards ? `<div class="section-title">${esc(title)}</div>${cards}` : '');
const cards = (list: LandingNotice[], today: string) => list.map((x) => card(x, today)).join('');

/** 상태별로 나눈 공고 카드 + 지난 결과 표 */
function listing(live: LandingNotice[], archived: LandingNotice[], today: string, withRegion: boolean) {
  const byKey = new Map(live.map((x) => [x.n.key, x]));
  const sorted = sortNotices(live.map((x) => x.n), today).map((n) => byKey.get(n.key)!);
  const of = (...s: NoticeStatus[]) => sorted.filter((x) => s.includes(noticeStatus(x.n, today)));
  const open = of('open');
  const upcoming = of('upcoming');
  const waiting = of('waiting');
  const results = resultRows([...live, ...archived], withRegion);
  const body = [
    section(`접수중 ${open.length}`, cards(open, today)),
    section(`접수 예정 ${upcoming.length}`, cards(upcoming, today)),
    section(`당첨자 발표 대기 ${waiting.length}`, cards(waiting, today)),
    results.count ? `<div class="section-title">최근 경쟁률·당첨가점 ${results.count}</div><div class="card tight">${results.html}${RESULT_NOTE}</div>` : '',
  ].join('\n');
  const next = [...open, ...upcoming][0];
  const nextReceiptText = next ? nextReceipt(next.n, today) : undefined;
  const lead = [
    open.length || upcoming.length
      ? `지금 접수중인 공고는 <b>${open.length}건</b>, 접수 예정은 <b>${upcoming.length}건</b>이에요.`
      : '지금은 접수중이거나 접수 예정인 공고가 없어요. 새 공고 알림을 켜 두면 올라올 때 알려 드려요.',
    next && nextReceiptText ? `가장 가까운 일정은 <b>${esc(next.n.name)}</b> ${esc(nextReceiptText.label)} ${esc(rangeLabel(nextReceiptText.start, nextReceiptText.end))}이에요.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return { body, lead, open: open.length, upcoming: upcoming.length, results: results.count, any: live.length + results.count > 0 };
}

export function landingPages(o: { today: string; live: LandingNotice[]; archived: LandingNotice[] }): LandingPage[] {
  const { today, live, archived } = o;
  const [year, month] = today.split('-').map(Number);
  const ym = `${year}년 ${month}월`;
  const pages: LandingPage[] = [];

  const group = (file: string, name: string, keyword: string, pick: (n: Notice) => boolean, withRegion: boolean) => {
    const l = listing(live.filter((x) => pick(x.n)), archived.filter((x) => pick(x.n)), today, withRegion);
    pages.push(
      page({
        file,
        h1: `${name} 청약 일정`,
        title: `${name} 청약 일정 ${ym} — ${withRegion ? '' : '아파트 '}분양가·경쟁률${keyword}`,
        description: `${ym} ${name} 청약 공고 모음. 접수중 ${l.open}건, 접수 예정 ${l.upcoming}건의 접수일·분양가·주변 시세와 최근 분양 ${l.results}건의 경쟁률을 한곳에서 확인하세요.`,
        lead: l.lead,
        body: l.body,
        index: l.any,
      })
    );
  };
  for (const [region, f] of Object.entries(REGION_FILES)) group(`${f}.html`, region, '·당첨가점', (n) => n.region === region, false);
  group('unranked.html', '무순위·줍줍', '', (n) => n.category === 'REMNDR' || n.category === 'RESUPPLY', true);
  group('newlywed.html', '신혼희망타운', '', (n) => n.kind === 'APT_NEWLYWED', true);
  group('officetel.html', '오피스텔', '', (n) => n.kind === 'URBTY_OFFICETEL', true);

  // 이번 주(월~일)와 다음 주에 접수가 있는 공고
  const monday = addDays(today, -((parseDate(today).getDay() + 6) % 7));
  const inWeek = (start: string) => {
    const end = addDays(start, 6);
    const key = (x: LandingNotice) => x.n.events.filter((e) => isReceipt(e) && e.start <= end && (e.end ?? e.start) >= start).map((e) => e.start).sort()[0];
    return live.filter(key).sort((a, b) => key(a).localeCompare(key(b)));
  };
  const thisWeek = inWeek(monday);
  const nextWeek = inWeek(addDays(monday, 7)).filter((x) => !thisWeek.includes(x));
  // 주 후반에는 이미 끝난 접수가 많다 → 남은 것을 먼저, 끝난 것은 맨 아래
  const left = thisWeek.filter((x) => x.n.events.some((e) => isReceipt(e) && e.start <= addDays(monday, 6) && (e.end ?? e.start) >= today));
  const over = thisWeek.filter((x) => !left.includes(x));
  const weekRange = `${shortDate(monday)} ~ ${shortDate(addDays(monday, 6))}`;
  pages.push(
    page({
      file: 'week.html',
      h1: '이번 주 청약 일정',
      title: `이번 주 청약 일정 (${weekRange}) — 아파트·무순위·오피스텔`,
      description: `${weekRange} 청약 접수 ${thisWeek.length}건과 다음 주 ${nextWeek.length}건. 전국 아파트·무순위·오피스텔 접수일과 분양가, 주변 시세를 한눈에 확인하세요.`,
      lead: `이번 주(${weekRange})에 남은 접수는 <b>${left.length}건</b>, 다음 주 접수는 <b>${nextWeek.length}건</b>이에요.`,
      body: section(`이번 주 남은 접수 ${left.length}`, cards(left, today)) + section(`다음 주 ${nextWeek.length}`, cards(nextWeek, today)) + section(`이번 주에 끝난 접수 ${over.length}`, cards(over, today)),
      index: true,
    })
  );

  const all = resultRows([...live, ...archived], true);
  pages.push(
    page({
      file: 'results.html',
      h1: '최근 청약 경쟁률·당첨가점',
      title: `아파트 청약 경쟁률·당첨가점 ${ym} — 전국 최근 분양`,
      description: `전국 최근 분양 ${all.count}건의 청약 경쟁률과 당첨가점. 단지를 누르면 주택형별 경쟁률과 가점, 분양가를 볼 수 있어요.`,
      lead: `최근 공고부터 <b>${all.count}건</b>이에요. 단지를 누르면 주택형별로 볼 수 있어요.`,
      body: all.count ? `<div class="card tight">${all.html}${RESULT_NOTE}</div>` : '',
      index: all.count > 0,
    })
  );
  return pages;
}
