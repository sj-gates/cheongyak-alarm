/**
 * 내 장소(직장·본가 등) → 공고까지 시간. 웹(web/assets/common.js)과 같은 계산이다.
 * 장소는 이 휴대폰에만 저장하고, 길찾기에는 좌표만 보낸다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { ROUTE_URL } from './config';
import { request } from './site';

export interface Point {
  lat: number;
  lng: number;
}
export interface Place extends Point {
  label: string;
  address: string;
}
export interface PlacesData {
  places: Place[];
  hourly: number; // 내 시간 가치 (원/시간, 0 이면 안 씀)
}
export interface RouteResult {
  car: { minutes: number; km: number; taxi: number | null; toll: number | null } | null;
  transit: { minutes: number; transfers: number; lines: string[] } | null;
  at: number;
}

export const PLACE_LABELS = ['직장', '본가', '학교', '기타'];
export const MAX_PLACES = 3;
const PLACES_KEY = 'places.v1';
const ROUTES_KEY = 'routes.v1';
const ROUTE_CACHE_MS = 30 * 60 * 1000;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const loadPlaces = () => readJson<PlacesData>(PLACES_KEY, { places: [], hourly: 0 });

export async function savePlaces(data: PlacesData) {
  await AsyncStorage.setItem(PLACES_KEY, JSON.stringify(data));
}

export function distanceKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** 직선거리로 어림한 시간 (분). 가까우면 느리고(걷기·환승), 멀면 광역 교통으로 빨라진다 */
export function estimateMinutes(km: number) {
  return {
    transit: Math.round(12 + Math.min(km, 10) * 3.2 + Math.max(km - 10, 0) * 1.9),
    car: Math.round(8 + Math.min(km, 10) * 2.0 + Math.max(km - 10, 0) * 1.3),
  };
}

export const minutesLabel = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);
export const wonLabel = (won: number) =>
  won >= 10000 ? `${(won / 10000).toFixed(1).replace(/\.0$/, '')}만원` : `${won.toLocaleString('ko-KR')}원`;

/** 직장 출퇴근: 왕복 시간 · 한 달 시간 · 내 시간 가치 */
export function commuteLabel(minutes: number, hourly: number, approx: boolean): string {
  const monthHours = Math.round((minutes * 2 * 21) / 60);
  const cost = hourly > 0 ? ` (내 시간 가치로 약 ${Math.round((monthHours * hourly) / 10000).toLocaleString('ko-KR')}만원)` : '';
  return `출퇴근 왕복 ${approx ? '약 ' : ''}${minutesLabel(minutes * 2)} → 한 달 약 ${monthHours}시간${cost}`;
}

/** 카카오맵 길찾기 주소 */
export function kakaoRouteUrl(from: Place, to: Point, name: string): string {
  const clean = (s: string) => encodeURIComponent(s.replace(/,/g, ' '));
  return `https://map.kakao.com/link/from/${clean(from.label)},${from.lat},${from.lng}/to/${clean(name)},${to.lat},${to.lng}`;
}

/** 실제 길찾기 (자동차: 지금 교통, 대중교통: 서울시 환승경로). 30분 동안은 휴대폰에 기억한 결과를 쓴다 */
export async function fetchRoute(from: Point, to: Point): Promise<RouteResult> {
  const key = `${from.lat},${from.lng}>${to.lat},${to.lng}`;
  const now = Date.now();
  const cached = (await readJson<Record<string, RouteResult>>(ROUTES_KEY, {}))[key];
  if (cached && now - cached.at < ROUTE_CACHE_MS) return cached;

  const res = await request(ROUTE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: { lat: from.lat, lng: from.lng }, to: { lat: to.lat, lng: to.lng } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { car?: { error?: string } | null; transit?: { error?: string } | null };
  const ok = <T,>(v: { error?: string } | null | undefined) => (v && !v.error ? (v as unknown as T) : null);
  const result: RouteResult = { car: ok(body.car), transit: ok(body.transit), at: now };
  if (result.car || result.transit) {
    const all = await readJson<Record<string, RouteResult>>(ROUTES_KEY, {});
    const fresh = Object.fromEntries(Object.entries(all).filter(([, r]) => now - r.at < ROUTE_CACHE_MS));
    await AsyncStorage.setItem(ROUTES_KEY, JSON.stringify({ ...fresh, [key]: result }));
  }
  return result;
}
