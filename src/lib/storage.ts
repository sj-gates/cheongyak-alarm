import AsyncStorage from '@react-native-async-storage/async-storage';

import { KINDS } from './categories';
import type { AlertLogEntry, AppNotice, Category, CheckResult, Kind, Notice, Settings } from './types';

const K = {
  settings: 'settings.v1',
  favorites: 'favorites.v1',
  seen: 'seen.v1',
  notices: 'notices.v3', // v3: 사이트의 data/app.json (firstSeen · geo 추가)
  log: 'alertLog.v1',
  lastCheck: 'lastCheck.v1',
};

export const DEFAULT_SETTINGS: Settings = {
  kinds: ['APT_PRIVATE', 'APT_PUBLIC', 'APT_NEWLYWED', 'APT_PRESALE', 'REMNDR', 'RESUPPLY'],
  regions: ['서울', '경기', '부산'],
  maxPrice: null,
  minArea: null,
  maxArea: null,
  specialKinds: [],
  newNoticeAlert: true,
  dayBeforeAlert: true,
  dayOfAlert: true,
};

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function writeJson(key: string, value: unknown) {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

// ── 설정 ─────────────────────────────────────────────────────
export async function loadSettings(): Promise<Settings> {
  const saved = await readJson<Partial<Settings> & { categories?: Category[] }>(K.settings, {});
  const { categories: oldCategories, ...rest } = saved;
  const settings: Settings = { ...DEFAULT_SETTINGS, ...rest };
  // 예전 설정은 공급유형(categories) 단위였다 → 그 유형의 세부 종류를 모두 켠 것으로 옮긴다.
  // 무순위에는 불법행위 재공급이 섞여 있었으므로 무순위를 켰으면 재공급도 켠다.
  if (!rest.kinds && oldCategories) {
    const cats = new Set<Category>(oldCategories);
    if (cats.has('REMNDR')) cats.add('RESUPPLY');
    settings.kinds = KINDS.filter((k) => cats.has(k.category)).map((k): Kind => k.id);
    await writeJson(K.settings, settings);
  }
  return settings;
}

export async function saveSettings(settings: Settings) {
  await writeJson(K.settings, settings);
}

// ── 찜: 공고 전체를 저장해 두어 오프라인에서도 일정 알림을 다시 잡을 수 있게 ──
export async function loadFavorites(): Promise<Record<string, AppNotice>> {
  return readJson(K.favorites, {});
}

export async function saveFavorites(favs: Record<string, Notice>) {
  await writeJson(K.favorites, favs);
}

// ── 본 공고 (중복 알림 방지) ─────────────────────────────────────
// keys: 공고 key → 처음 본 시각 (처음 조회로 채운 것은 0)
export interface SeenState {
  keys: Record<string, number>;
  seededCategories: Category[];
}

const MAX_SEEN = 4000;

export async function loadSeen(): Promise<SeenState> {
  return readJson<SeenState>(K.seen, { keys: {}, seededCategories: [] });
}

export async function saveSeen(state: SeenState) {
  const entries = Object.entries(state.keys);
  if (entries.length > MAX_SEEN) {
    entries.sort((a, b) => b[1] - a[1]);
    state = { ...state, keys: Object.fromEntries(entries.slice(0, MAX_SEEN)) };
  }
  await writeJson(K.seen, state);
}

// ── 마지막으로 받아온 공고 목록 ─────────────────────────────────
export interface NoticeCache {
  fetchedAt: number; // 앱이 받은 시각
  updatedAt: number; // 사이트가 청약홈에서 받은 시각
  notices: AppNotice[];
}

export async function loadNoticeCache(): Promise<NoticeCache | null> {
  return readJson<NoticeCache | null>(K.notices, null);
}

export async function saveNoticeCache(cache: NoticeCache) {
  await writeJson(K.notices, cache);
}

// ── 알림내역 ─────────────────────────────────────────────────
const MAX_LOG = 200;

export async function loadAlertLog(): Promise<AlertLogEntry[]> {
  return readJson(K.log, []);
}

export async function appendAlertLog(entries: Omit<AlertLogEntry, 'id'>[]) {
  if (entries.length === 0) return;
  const log = await loadAlertLog();
  const stamped = entries.map((e, i) => ({ ...e, id: `${e.at}-${i}-${Math.random().toString(36).slice(2, 7)}` }));
  await writeJson(K.log, [...stamped.reverse(), ...log].slice(0, MAX_LOG));
}

export async function clearAlertLog() {
  await writeJson(K.log, []);
}

// ── 마지막 확인 결과 ─────────────────────────────────────────
export async function loadLastCheck(): Promise<CheckResult | null> {
  return readJson<CheckResult | null>(K.lastCheck, null);
}

export async function saveLastCheck(result: CheckResult) {
  await writeJson(K.lastCheck, result);
}
