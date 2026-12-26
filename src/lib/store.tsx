import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { registerBackgroundCheck } from './background';
import { runCheck } from './check';
import { ensurePermission } from './notifications';
import { syncAlerts, type PushState } from './push';
import { DEFAULT_SETTINGS, loadFavorites, loadLastCheck, loadNoticeCache, loadSettings, saveFavorites, saveSettings } from './storage';
import type { AppNotice, CheckResult, Settings } from './types';

const AUTO_REFRESH_MS = 30 * 60 * 1000;
const NEW_WINDOW_MS = 48 * 60 * 60 * 1000;

interface AppStore {
  ready: boolean;
  settings: Settings;
  notices: AppNotice[];
  /** 사이트가 청약홈에서 공고를 받은 시각 */
  updatedAt: number | null;
  favorites: Record<string, AppNotice>;
  /** 최근 48시간 안에 올라온 공고 (NEW 표시) */
  newKeys: Set<string>;
  lastCheck: CheckResult | null;
  refreshing: boolean;
  /** 서버 알림 연결 상태 (null: 아직 확인 전) */
  push: PushState | null;
  refresh: () => Promise<CheckResult | null>;
  /** 알림 권한을 묻고 서버 알림을 다시 맞춘다 */
  connectAlerts: () => Promise<boolean>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  toggleFavorite: (n: AppNotice) => Promise<boolean>;
  findNotice: (key: string) => AppNotice | undefined;
}

const Ctx = createContext<AppStore | null>(null);

export function useApp(): AppStore {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider 안에서만 쓸 수 있어요');
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [notices, setNotices] = useState<AppNotice[]>([]);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [favorites, setFavorites] = useState<Record<string, AppNotice>>({});
  const [newKeys, setNewKeys] = useState<Set<string>>(new Set());
  const [lastCheck, setLastCheck] = useState<CheckResult | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [push, setPush] = useState<PushState | null>(null);

  const settingsRef = useRef(settings);
  const favoritesRef = useRef(favorites);
  const refreshingRef = useRef(false);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);

  /** 찜·조건을 서버에 맞춘다. 화면은 기다리지 않는다 */
  const sync = useCallback(() => {
    syncAlerts()
      .then(setPush)
      .catch(() => {});
  }, []);

  /** runCheck 가 저장소에 쓴 결과를 화면 상태로 다시 읽어온다 */
  const reloadFromStorage = useCallback(async () => {
    const [cache, favs, last] = await Promise.all([loadNoticeCache(), loadFavorites(), loadLastCheck()]);
    if (cache) {
      setNotices(cache.notices);
      setUpdatedAt(cache.updatedAt);
      const since = Date.now() - NEW_WINDOW_MS;
      setNewKeys(new Set(cache.notices.filter((n) => (n.firstSeen ?? 0) > since).map((n) => n.key)));
    }
    setFavorites(favs);
    setLastCheck(last);
  }, []);

  const refresh = useCallback(async (): Promise<CheckResult | null> => {
    if (refreshingRef.current) return null;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      const result = await runCheck();
      await reloadFromStorage();
      sync();
      return result;
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, [reloadFromStorage, sync]);

  const connectAlerts = useCallback(async () => {
    const ok = await ensurePermission().catch(() => false);
    setPush(await syncAlerts());
    return ok;
  }, []);

  // 처음 실행: 저장된 것부터 보여주고, 오래됐으면 새로 받아온다
  useEffect(() => {
    (async () => {
      setSettings(await loadSettings());
      await reloadFromStorage();
      setReady(true);

      await ensurePermission().catch(() => false);
      await registerBackgroundCheck().catch(() => {});
      const cache = await loadNoticeCache();
      if (!cache || Date.now() - cache.fetchedAt > AUTO_REFRESH_MS) refresh();
      else sync();
    })();
  }, [refresh, reloadFromStorage, sync]);

  // 다시 앱으로 돌아오면 30분 지났을 때 새로고침
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return;
      await reloadFromStorage();
      const cache = await loadNoticeCache();
      if (!cache || Date.now() - cache.fetchedAt > AUTO_REFRESH_MS) refresh();
      else sync(); // 휴대폰 설정에서 알림을 켜고 돌아온 경우
    });
    return () => sub.remove();
  }, [refresh, reloadFromStorage, sync]);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      const next = { ...settingsRef.current, ...patch };
      setSettings(next);
      settingsRef.current = next;
      await saveSettings(next);
      sync();
    },
    [sync]
  );

  const toggleFavorite = useCallback(
    async (n: AppNotice) => {
      const favs = { ...favoritesRef.current };
      const on = !favs[n.key];
      if (on) favs[n.key] = n;
      else delete favs[n.key];
      setFavorites(favs);
      favoritesRef.current = favs;
      await saveFavorites(favs);
      sync();
      return on;
    },
    [sync]
  );

  const findNotice = useCallback(
    (key: string) => notices.find((n) => n.key === key) ?? favorites[key],
    [notices, favorites]
  );

  const value = useMemo<AppStore>(
    () => ({
      ready,
      settings,
      notices,
      updatedAt,
      favorites,
      newKeys,
      lastCheck,
      refreshing,
      push,
      refresh,
      connectAlerts,
      updateSettings,
      toggleFavorite,
      findNotice,
    }),
    [ready, settings, notices, updatedAt, favorites, newKeys, lastCheck, refreshing, push, refresh, connectAlerts, updateSettings, toggleFavorite, findNotice]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
