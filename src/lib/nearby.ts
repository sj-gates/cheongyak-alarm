/**
 * 공고 상세의 "주변 실거래가".
 * 공고의 대표 주택형과 넓이가 비슷한 주변 아파트의 최근 매매를 골라 보여 준다.
 * 실거래 자료는 웹 빌드(scripts/rtms.ts)가 받아서 사이트의 data/nearby/<공고>.json 으로 올리고, 앱은 그 파일을 읽는다.
 */
import { dotDate } from './dates';
import { formatArea, formatManwon, formatManwonShort } from './format';
import type { HouseModel, NearbyRate, NearbyTrade, NearbyTrades, Notice } from './types';

/** 이 공고들만 비교한다 (오피스텔·도시형·임대는 아파트 매매와 비교하기 어렵다) */
export const NEARBY_CATEGORIES = new Set(['APT', 'REMNDR', 'RESUPPLY']);

/** 비교 기준 주택형: 세대수가 가장 많은 것 (같으면 84㎡에 가까운 것) */
export function baseModel(models: HouseModel[]): HouseModel | undefined {
  const units = (m: HouseModel) => (m.generalUnits ?? 0) + (m.specialUnits ?? 0);
  return models
    .filter((m) => m.exclusiveArea)
    .sort((a, b) => units(b) - units(a) || Math.abs(a.exclusiveArea! - 84) - Math.abs(b.exclusiveArea! - 84))[0];
}

/** "간석1동"(행정동) → "간석동"(법정동) */
function legalDong(dong: string): string {
  return dong.replace(/(\D)\d+동$/, '$1동');
}

const nameKey = (s: string) => s.replace(/\([^)]*\)/g, '').replace(/[^가-힣a-zA-Z0-9]/g, '').toLowerCase();

/** 공고 단지 자신의 거래는 빼기 위한 느슨한 이름 비교 */
function sameComplex(a: string, b: string): boolean {
  const x = nameKey(a);
  const y = nameKey(b);
  if (!x || !y) return false;
  return x === y || (x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y));
}

/**
 * 비슷한 조건의 주변 단지 고르기.
 *   넓이: 기준 전용면적 ±10% (최소 ±5㎡)
 *   순서: 같은 동의 최근 10년 안에 지은 단지 → 같은 시·군·구의 최근 지은 단지 → 같은 동 → 나머지, 그 안에서는 최근 거래 순
 *   단지마다 가장 최근 거래 하나씩
 */
export function pickNearby(
  trades: NearbyTrade[],
  opts: { area: number; dong?: string; name: string; year: number; count?: number }
): NearbyTrade[] {
  const band = Math.max(5, opts.area * 0.1);
  const dong = opts.dong ? legalDong(opts.dong) : undefined;
  const inDong = (t: NearbyTrade) => !!dong && (t.dong === dong || t.dong.startsWith(`${dong} `));
  const rank = (t: NearbyTrade) => ((t.buildYear ?? 0) >= opts.year - 10 ? 0 : 2) + (inDong(t) ? 0 : 1);

  const sorted = trades
    .filter((t) => Math.abs(t.area - opts.area) <= band && !sameComplex(t.name, opts.name))
    .sort((a, b) => rank(a) - rank(b) || b.date.localeCompare(a.date));

  const picked: NearbyTrade[] = [];
  const seen = new Set<string>();
  for (const t of sorted) {
    const key = `${t.dong}|${nameKey(t.name)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(t);
    if (picked.length >= (opts.count ?? 2)) break;
  }
  return picked;
}

/** "대방동 · 2019년 준공 · 전용 84.97㎡ · 12층" */
export function tradeMeta(t: NearbyTrade): string {
  return [t.dong, t.buildYear ? `${t.buildYear}년 준공` : '', `전용 ${formatArea(t.area)}`, t.floor !== undefined ? `${t.floor}층` : '']
    .filter(Boolean)
    .join(' · ');
}

/** "2026.8.14 거래" */
export const tradeDate = (t: NearbyTrade) => `${dotDate(t.date)} 거래`;

/** 1순위 평균 경쟁률 "12.3 : 1", 모자라면 "미달" */
export function rateText(r: Pick<NearbyRate, 'units' | 'requests'>): { text: string; short: boolean } {
  const rate = r.requests / r.units;
  return rate < 1 ? { text: '1순위 미달', short: true } : { text: `${rate.toFixed(rate >= 100 ? 0 : 1)} : 1`, short: false };
}

/** "동작구 · 2026.5 공고 · 일반 312세대 · 최고 59A 45.1:1" */
export function rateMeta(r: NearbyRate): string {
  const [y, m] = r.date.split('-').map(Number);
  return [r.area, `${y}.${m} 공고`, `일반 ${r.units.toLocaleString('ko-KR')}세대`, r.top ? `최고 ${r.top.type} ${r.top.rate.toFixed(1)}:1` : '']
    .filter(Boolean)
    .join(' · ');
}

export interface PriceGap {
  /** low: 분양가가 주변보다 낮음, high: 높음, same: 3% 안쪽 */
  tone: 'low' | 'high' | 'same';
  /** 만원 (반올림한 값, 늘 양수) */
  amount: number;
  /** "주변 실거래가보다 약 1억 2,000만원 낮아요" */
  text: string;
  /** "84A 최고 분양가 6억 · 비슷한 넓이 주변 5곳 실거래 중간값 기준" */
  basis: string;
}

/** 땅값이 빠졌거나 지분만 사는 집은 분양가를 시세와 바로 견줄 수 없다 */
const NOT_COMPARABLE = /토지임대|지분적립|이익공유|나눔형|임대/;
/** 비교 단지 가운데 지은 지 10년 안팎인 곳이 이만큼은 있어야 한 줄로 내세운다 */
const MIN_RECENT = 3;

/**
 * 분양가와 주변 실거래가의 차이 (같은 넓이로 환산).
 * 계산은 분석 탭의 "분양가 대 시세"와 같다: 비교 단지 ㎡당 가격의 중간값.
 */
export function priceGap(n: Notice, trades: NearbyTrades | undefined): PriceGap | null {
  if (!trades?.price || !trades.area || !NEARBY_CATEGORIES.has(n.category)) return null;
  if (NOT_COMPARABLE.test([n.name, n.typeName, ...n.tags].join(' '))) return null;
  const year = new Date(trades.at).getFullYear();
  if (trades.items.filter((t) => (t.buildYear ?? 0) >= year - 11).length < MIN_RECENT) return null;
  const v = trades.items.map((t) => t.price / t.area).sort((a, b) => a - b);
  const mid = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  const diff = trades.price - mid * trades.area;
  const step = Math.abs(diff) >= 10000 ? 1000 : 100;
  const amount = Math.round(Math.abs(diff) / step) * step;
  const tone = Math.abs(diff) / (mid * trades.area) < 0.03 || !amount ? 'same' : diff < 0 ? 'low' : 'high';
  return {
    tone,
    amount,
    text: tone === 'same' ? '주변 실거래가와 비슷해요' : `주변 실거래가보다 약 ${formatManwon(amount)} ${tone === 'low' ? '낮아요' : '높아요'}`,
    basis: `${trades.model} 최고 분양가 ${formatManwonShort(trades.price)} · 비슷한 넓이 주변 ${trades.items.length}곳 실거래 중간값 기준`,
  };
}
