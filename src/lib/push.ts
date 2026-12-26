/**
 * 알림 맞추기. 찜·조건이 바뀌거나 공고를 새로 받을 때 syncAlerts 를 부른다.
 *
 *   안드로이드: 이 기기의 FCM 토큰과 찜·조건을 Firestore subscribers 에 저장한다. 매일 오전·밤 10시에 서버(push/route)가 보낸다.
 *   서버에 저장하지 못했을 때(인터넷 끊김, 구글 플레이 서비스 없음, 아이폰): 찜 일정은 휴대폰에 예약해 두고,
 *   새 공고는 백그라운드 확인(check.ts)이 알린다. 다음에 저장이 되면 예약은 지운다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { FIREBASE } from './config';
import { todayStr } from './dates';
import { getPermissionState, rescheduleFavoriteAlerts } from './notifications';
import { errorMessage, request } from './site';
import { loadFavorites, loadSettings } from './storage';
import type { Notice, Settings } from './types';

const STATE_KEY = 'push.v1';
/** 바뀐 게 없어도 이만큼 지나면 다시 저장한다 (서버가 '끊김'으로 표시했으면 풀린다) */
const RESAVE_MS = 12 * 3600 * 1000;
const MAX_FAVORITES = 100; // firestore.rules 와 같게

export interface PushState {
  /** 지금 찜·조건이 서버에 저장돼 있다 = 서버가 알림을 보낸다 */
  active: boolean;
  docId?: string;
  saved?: string;
  at?: number;
  error?: string;
}

export async function loadPushState(): Promise<PushState> {
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    return raw ? (JSON.parse(raw) as PushState) : { active: false };
  } catch {
    return { active: false };
  }
}

const savePushState = (s: PushState) => AsyncStorage.setItem(STATE_KEY, JSON.stringify(s));

const docUrl = (id: string) =>
  `https://firestore.googleapis.com/v1/projects/${FIREBASE.projectId}/databases/(default)/documents/subscribers/${id}?key=${FIREBASE.apiKey}`;

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

const strings = (list: string[]) => ({ arrayValue: { values: list.map((v) => ({ stringValue: v })) } });

/** 서버에 저장할 찜 · 알림 조건 (Firestore REST 모양) */
export function subscriptionFields(s: Settings, favorites: Notice[], today = todayStr()) {
  // 접수가 끝난 찜은 알릴 게 없으므로 뺀다
  const keys = favorites
    .filter((n) => (n.receiptEnd ?? n.receiptStart ?? '9999') >= today)
    .map((n) => n.key)
    .sort()
    .slice(0, MAX_FAVORITES);
  return {
    favorites: strings(keys),
    // 서버는 종류가 비어 있으면 '모두'로 본다. 앱에서 종류를 다 끈 건 '받지 않음'이다
    newNotice: { booleanValue: s.newNoticeAlert && s.kinds.length > 0 },
    kinds: strings(s.kinds),
    regions: strings(s.regions),
    ...(s.maxPrice ? { maxPrice: { integerValue: String(Math.min(Math.round(s.maxPrice), 10_000_000)) } } : {}),
    ...(s.minArea ? { minArea: { doubleValue: Math.min(s.minArea, 1000) } } : {}),
    ...(s.maxArea ? { maxArea: { doubleValue: Math.min(s.maxArea, 1000) } } : {}),
    specials: strings(s.specialKinds),
    dayBefore: { booleanValue: s.dayBeforeAlert },
    dayOf: { booleanValue: s.dayOfAlert },
  };
}

async function deleteDoc(id: string) {
  const res = await request(docUrl(id), { method: 'DELETE' }, 15000);
  if (!res.ok && res.status !== 404) throw new Error(`알림 정보를 지우지 못했어요 (HTTP ${res.status})`);
}

async function syncServer(settings: Settings, favorites: Notice[]): Promise<PushState> {
  const prev = await loadPushState();
  if (Platform.OS !== 'android') return { active: false };

  // 알림을 모두 껐으면 서버에 남겨 둘 이유가 없다
  if (!settings.newNoticeAlert && !settings.dayBeforeAlert && !settings.dayOfAlert) {
    if (prev.docId) await deleteDoc(prev.docId);
    return { active: false };
  }
  if ((await getPermissionState()) !== 'granted') return { ...prev, active: false, error: undefined };

  const { data: token } = await withTimeout(Notifications.getDevicePushTokenAsync(), 20000, '구글 알림 서비스가 응답하지 않아요.');
  const docId = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, String(token));
  const fields = subscriptionFields(settings, favorites);
  const saved = JSON.stringify(fields);
  if (prev.active && prev.docId === docId && prev.saved === saved && Date.now() - (prev.at ?? 0) < RESAVE_MS) return prev;

  const res = await request(
    docUrl(docId),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          ...fields,
          fcm: { stringValue: String(token) },
          client: { stringValue: `앱 ${Constants.expoConfig?.version ?? ''} · Android ${Platform.Version}`.slice(0, 120) },
          updatedAt: { timestampValue: new Date().toISOString() },
        },
      }),
    },
    15000
  );
  if (!res.ok) throw new Error(`알림 설정을 저장하지 못했어요 (HTTP ${res.status})`);
  // 토큰이 바뀌었으면 예전 문서는 지운다 (같은 알림이 두 번 오지 않게)
  if (prev.docId && prev.docId !== docId) await deleteDoc(prev.docId).catch(() => {});
  return { active: true, docId, saved, at: Date.now() };
}

let queue: Promise<unknown> = Promise.resolve();

/** 저장된 찜·설정대로 서버 구독과 휴대폰 예약 알림을 맞춘다. 겹쳐 부르면 차례대로 돈다 */
export function syncAlerts(): Promise<PushState> {
  const run = async () => {
    const [settings, favs] = await Promise.all([loadSettings(), loadFavorites()]);
    const favorites = Object.values(favs);
    let state: PushState;
    try {
      state = await syncServer(settings, favorites);
    } catch (e) {
      state = { ...(await loadPushState()), active: false, error: errorMessage(e) };
    }
    await savePushState(state);
    await rescheduleFavoriteAlerts(state.active ? [] : favorites, settings).catch(() => 0);
    return state;
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}
