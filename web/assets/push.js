// 웹 푸시 알림 켜기·끄기.
// 이 기기의 알림 주소(구독), 찜한 공고 목록, 새 공고 알림 조건만 Firebase Firestore 에 저장하고,
// Firebase 예약 함수(push/route)가 매일 오전·밤 10시에 읽어서 찜한 공고 접수일과 조건에 맞는 새 공고를 알린다.
import { PUSH } from './config.js';
import { esc, getFavorites, readSettings } from './common.js';

const STATE_KEY = 'cy.push';
const SW_URL = new URL('../sw.js', import.meta.url);
const SCOPE = new URL('../', import.meta.url);
// 서비스 워커가 알림이 끊겼을 때 혼자 다시 저장하려고 쓰는 메모 (sw.js 와 같은 이름)
const META_CACHE = 'cy-push-meta';
const META_URL = new URL('../push-meta', import.meta.url).href;

let pushInFlight = false;
let lastErrorMsg = '';
export const pushBusy = () => pushInFlight;

function readState() {
  try {
    return JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
  } catch {
    return {};
  }
}
function writeState(v) {
  try {
    if (v) localStorage.setItem(STATE_KEY, JSON.stringify(v));
    else localStorage.removeItem(STATE_KEY);
  } catch {
    /* 저장 못 해도 알림 자체는 켜진다 */
  }
}

export function pushConfigured() {
  return !!(PUSH.firebaseProjectId && PUSH.firebaseApiKey && PUSH.vapidPublicKey);
}

/** 'ok' | 'unconfigured' | 'unsupported' | 'ios-install' | 'denied' */
export function pushSupport() {
  if (!pushConfigured()) return 'unconfigured';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  // 아이폰은 '홈 화면에 추가'한 앱에서만 웹 푸시가 된다
  if (ios && !standalone) return 'ios-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ok';
}

export function pushEnabled() {
  return !!readState().docId && 'Notification' in window && Notification.permission === 'granted';
}

/** 알림을 켜 뒀는데 브라우저 쪽에서 권한이 사라진 경우 (다시 켜야 한다) */
export function pushLost() {
  return !!readState().docId && 'Notification' in window && Notification.permission !== 'granted';
}

/** 서비스 워커: 웹 푸시 + 홈 화면 앱 설치 + 오프라인 (알림을 안 켜도 등록한다) */
export function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register(SW_URL, { scope: SCOPE.pathname }).catch(() => {});
  }
}

function vapidKey(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function docUrl(docId) {
  return `https://firestore.googleapis.com/v1/projects/${PUSH.firebaseProjectId}/databases/(default)/documents/subscribers/${docId}?key=${PUSH.firebaseApiKey}`;
}

/** 어떤 브라우저에서 켰는지 (알림이 끊길 때 원인을 찾으려고 서버 기록에 남긴다): "Chrome 141 · Android · 앱" */
function clientLabel() {
  const ua = navigator.userAgent;
  const browser =
    ua.match(/SamsungBrowser\/(\d+)/)?.[0].replace('/', ' ') ??
    ua.match(/(?:Edg|EdgA)\/(\d+)/)?.[0].replace(/\//, ' ') ??
    ua.match(/(?:Chrome|CriOS)\/(\d+)/)?.[0].replace('/', ' ') ??
    ua.match(/Firefox\/(\d+)/)?.[0].replace('/', ' ') ??
    (/Safari/.test(ua) ? 'Safari' : '기타');
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : '기타';
  const app = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true ? '앱' : '브라우저';
  return `${browser} · ${os} · ${app}`;
}

/** 서버에 저장할 찜 · 새 공고 알림 조건 (Firestore 필드 모양) */
function conditionFields() {
  const favorites = Object.keys(getFavorites()).slice(0, 100);
  const s = readSettings();
  const list = (items) => ({ arrayValue: items.length ? { values: items.map((v) => ({ stringValue: v })) } : {} });
  return {
    favorites: list(favorites),
    newNotice: { booleanValue: !!s.newNotice },
    kinds: list(s.kinds.slice(0, 30)),
    regions: list(s.regions.slice(0, 30)),
    maxPrice: { integerValue: String(Number(s.maxPrice) || 0) },
    area: { stringValue: s.area },
  };
}

/** 서비스 워커용 메모: 서비스 워커가 앱을 안 열어도 같은 내용으로 다시 저장할 수 있게 */
async function writeMeta(docId) {
  await caches
    .open(META_CACHE)
    .then((c) =>
      c.put(META_URL, new Response(JSON.stringify({ docUrl: docUrl(docId), vapid: PUSH.vapidPublicKey, fields: conditionFields(), client: clientLabel() })))
    );
}

async function saveSubscription(docId, sub) {
  const { endpoint, keys } = sub.toJSON();
  if (!keys?.p256dh || !keys?.auth) throw new Error('이 브라우저에서 알림 암호화 키를 만들지 못했어요.');
  const body = {
    fields: {
      endpoint: { stringValue: endpoint },
      p256dh: { stringValue: keys.p256dh },
      auth: { stringValue: keys.auth },
      ...conditionFields(),
      client: { stringValue: `${clientLabel()} · 켜기`.slice(0, 120) },
      updatedAt: { timestampValue: new Date().toISOString() },
    },
  };
  const res = await fetch(docUrl(docId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`알림 설정을 저장하지 못했어요 (${res.status})`);
  await writeMeta(docId).catch(() => {});
}

/**
 * 서비스 워커에게 확인을 부탁한다 (sw.js 의 syncPush):
 * 서버 문서를 보고 끊겼으면 새로 구독해 다시 저장 + 끊긴 사이 놓친 공고 알림, 아니면 찜·조건만 저장.
 */
async function askWorker() {
  const reg = await navigator.serviceWorker.ready;
  const worker = reg.active;
  if (!worker) return { result: 'none' };
  return new Promise((resolve) => {
    const done = (e) => {
      if (e.data?.type !== 'cy-sync') return;
      navigator.serviceWorker.removeEventListener('message', done);
      resolve({ result: e.data.result, message: e.data.message });
    };
    navigator.serviceWorker.addEventListener('message', done);
    worker.postMessage({ type: 'cy-sync' });
    setTimeout(() => resolve({ result: 'timeout' }), 20000);
  });
}

/** 홈 화면 앱이면 하루 한두 번 백그라운드에서 알림이 살아 있는지 확인 (크롬) */
async function registerPeriodicCheck() {
  const reg = await navigator.serviceWorker.ready;
  if (!('periodicSync' in reg)) return;
  const status = await navigator.permissions.query({ name: 'periodic-background-sync' }).catch(() => null);
  if (status?.state !== 'granted') return;
  await reg.periodicSync.register('cy-sync', { minInterval: 12 * 3600 * 1000 });
}

function subscribe(reg) {
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey(PUSH.vapidPublicKey) });
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration(SCOPE.pathname);
  return reg ? reg.pushManager.getSubscription() : null;
}

/** 단계마다 시간 제한: 멈추면 버튼이 잠긴 채로 남지 않고 어느 단계인지 알려 준다 */
function step(name, promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('시간 초과')), ms)),
  ]).catch((e) => {
    const err = new Error(`${name}에서 멈췄어요 (${e?.message ?? e})`);
    err.step = name;
    err.detail = `${e?.name ?? ''} ${e?.message ?? e}`.trim();
    throw err;
  });
}

/**
 * 휴대폰에서 알림 켜기가 실패하면 원인을 알 수 있게 알림 서버에 짧게 남긴다 (단계 · 오류 · 브라우저 종류 · 권한 상태).
 * 개인 정보는 없고, 사이트에서는 읽을 수 없다 (push/firestore.rules 의 clientlog).
 */
export function reportPushProblem(stepName, detail) {
  if (!pushConfigured()) return;
  const body = {
    fields: {
      step: { stringValue: String(stepName).slice(0, 60) },
      detail: { stringValue: String(detail).slice(0, 300) },
      client: { stringValue: clientLabel().slice(0, 120) },
      perm: { stringValue: 'Notification' in window ? Notification.permission : 'none' },
      at: { timestampValue: new Date().toISOString() },
    },
  };
  fetch(`https://firestore.googleapis.com/v1/projects/${PUSH.firebaseProjectId}/databases/(default)/documents/clientlog?key=${PUSH.firebaseApiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {});
}

/**
 * 알림 켜기: 서비스 워커 → 권한 → 알림 주소 → 서버 저장. 어느 단계든 멈추거나 실패하면 이유를 보여 주고 남긴다.
 * progress(text): 지금 하는 단계를 버튼에 보여 준다 (오래 걸려도 멈춘 것처럼 보이지 않게)
 */
const isSamsung = () => /SamsungBrowser/.test(navigator.userAgent);
const isDesktop = () => !/Android|iPhone|iPad|iPod/.test(navigator.userAgent);

function deniedGuideHtml() {
  if (isDesktop()) {
    return '주소창 왼쪽 아이콘(사이트 정보/자물쇠) → <b>알림 → 허용</b>으로 바꾼 뒤 아래 버튼을 눌러 주세요.';
  }
  if (isSamsung()) {
    return '① 휴대폰 설정 → 애플리케이션 → <b>삼성 인터넷 → 알림 → 알림 허용</b><br>② 삼성 인터넷 → 아래쪽 ≡ → 설정 → 사이트 및 다운로드 → 사이트 알림 → ⋮ → 허용 또는 차단된 사이트 → <b>sj-gates.github.io</b> 허용(또는 삭제)<br>③ 홈 화면 앱이면 앱 아이콘 길게 누르기 → 앱 정보 → 알림 → 허용';
  }
  return '① 휴대폰 설정 → 애플리케이션 → <b>Chrome → 알림 → 알림 허용</b><br>② 크롬 → ⋮ → 설정 → 사이트 설정 → 알림 → <b>sj-gates.github.io</b> 허용 (또는 주소창 왼쪽 아이콘 → 권한 → 알림 → 허용)<br>③ 홈 화면 앱이면 앱 아이콘 길게 누르기 → 앱 정보 → 알림 → 허용';
}

function timeoutGuideText() {
  if (isSamsung()) {
    return `권한 창이 뜨지 않았어요. 삼성 인터넷이나 휴대폰 알림 설정이 꺼져 있으면 권한 창이 숨겨질 수 있어요.

1) 휴대폰 설정 → 애플리케이션 → 삼성 인터넷 → 알림 → 알림 허용 켜기 (홈 화면 앱이면 청약알림 앱 알림도 확인)
2) 삼성 인터넷 → 아래쪽 ≡ → 설정 → 사이트 및 다운로드 → 사이트 알림이 켜져 있는지 확인
3) 주소창에 종·자물쇠 아이콘이 보이면 눌러서 권한 → 알림 → 허용
4) 삼성 인터넷에서 계속 안 뜨면 크롬(Chrome) 브라우저에서 sj-gates.github.io/cheongyak-alarm 을 열어 알림 켜기`;
  }
  if (isDesktop()) {
    return `권한 창이 보이지 않았어요.
주소창 오른쪽의 종 아이콘 또는 왼쪽 사이트 정보(자물쇠) 아이콘을 눌러 알림을 허용한 뒤 다시 눌러 주세요.`;
  }
  return `권한 창이 뜨지 않았어요.

1) 휴대폰 설정 → 애플리케이션 → Chrome → 알림 → 알림 허용 확인
2) 주소창 왼쪽 아이콘 → 권한 → 알림 → 허용 (또는 크롬 → ⋮ → 설정 → 사이트 설정 → 알림)
3) 홈 화면 앱이면 크롬 브라우저에서 sj-gates.github.io/cheongyak-alarm 을 열어 한 번만 켜 주세요`;
}

/**
 * 권한 요청은 반드시 클릭 직후 동기로 부른다.
 * 일부 모바일 브라우저(삼성 인터넷 등)는 프롬프트가 숨거나 주소창/설정에서 바꿨을 때 Promise 가 끝나지 않으므로
 * Permissions API 변화와 창 복귀(visibilitychange/focus)도 같이 감시한다.
 */
function requestNotificationPermission(onSlow) {
  let settled = false;
  let permStatus = null;
  let slowTimer = null;
  let resolveFn;
  let rejectFn;

  const cleanup = () => {
    if (slowTimer) {
      clearTimeout(slowTimer);
      slowTimer = null;
    }
    document.removeEventListener('visibilitychange', syncFromEnv);
    window.removeEventListener('focus', syncFromEnv);
    if (permStatus) permStatus.onchange = null;
  };

  const finish = (perm) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolveFn(perm);
  };

  const onErr = (err) => {
    if (settled) return;
    settled = true;
    cleanup();
    rejectFn(err);
  };

  function syncFromEnv() {
    if ('Notification' in window && Notification.permission !== 'default') {
      finish(Notification.permission);
    }
  }

  const promise = new Promise((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });

  try {
    const req = Notification.requestPermission(finish);
    if (req && typeof req.then === 'function') req.then(finish, onErr);
  } catch (err) {
    onErr(err);
    return { promise, cancel: cleanup };
  }

  document.addEventListener('visibilitychange', syncFromEnv);
  window.addEventListener('focus', syncFromEnv);
  navigator.permissions
    ?.query({ name: 'notifications' })
    .then((status) => {
      if (settled) return;
      permStatus = status;
      status.onchange = () => {
        if (status.state === 'granted' || status.state === 'denied') finish(status.state);
        else syncFromEnv();
      };
      if (status.state === 'granted' || status.state === 'denied') finish(status.state);
    })
    .catch(() => {});

  slowTimer = setTimeout(() => {
    if (!settled) onSlow?.();
  }, 3500);

  return { promise, cancel: cleanup };
}

export async function enablePush(progress = () => {}) {
  if (pushInFlight) return;
  lastErrorMsg = '';
  // 권한은 반드시 '누른 그 순간'에 묻는다. 다른 걸 먼저 기다리거나 DOM 을 바꾸면 브라우저가 방금 누른 것으로 보지 않아
  // 권한 창을 조용히 막는다 (삼성 인터넷 홈 화면 앱에서 창이 안 뜨고 멈추던 원인)
  const asked = 'Notification' in window && Notification.permission !== 'granted';
  const permWatch = asked
    ? requestNotificationPermission(() => {
        progress('권한 창 확인 중…');
        const hint = document.getElementById('push-wait-hint');
        if (hint) {
          hint.hidden = false;
          hint.textContent = '권한 창이 안 보이면 주소창의 종·자물쇠 아이콘이나 휴대폰 앱 알림 설정을 확인해 주세요.';
        }
      })
    : null;
  const permissionPromise = permWatch ? permWatch.promise : Promise.resolve('granted');
  pushInFlight = true;
  const permNow = 'Notification' in window ? Notification.permission : 'none';
  const activeFlag = navigator.userActivation?.isActive ?? '?';
  reportPushProblem('누름', `권한 ${permNow} · 서비스워커 ${navigator.serviceWorker?.controller ? '있음' : '없음'} · 활성 ${activeFlag} · 포커스 ${document.hasFocus()}`);
  try {
    progress(asked ? '알림 권한 확인 중…' : '준비 중…');
    const permission = await step('알림 권한 묻기(권한 창이 안 보였을 수 있어요)', permissionPromise, 15000).catch((e) => {
      e.message = timeoutGuideText();
      throw e;
    });
    if (permission !== 'granted') {
      const err = new Error(
        permission === 'denied'
          ? isDesktop()
            ? '이 사이트 알림이 차단돼 있어요. 주소창 왼쪽 아이콘 → 알림 → 허용으로 바꾼 뒤 다시 눌러 주세요.'
            : isSamsung()
              ? '알림이 차단돼 있어요. 휴대폰 설정 → 애플리케이션 → 삼성 인터넷 → 알림 허용과 삼성 인터넷 → 설정 → 사이트 및 다운로드 → 사이트 알림을 확인해 주세요.'
              : '알림이 차단돼 있어요. 휴대폰 설정 → 애플리케이션 → Chrome → 알림 허용과 크롬 사이트 설정 → 알림을 확인해 주세요.'
          : '알림 권한을 허용해야 알림을 받을 수 있어요. 다시 눌러서 "허용"을 골라 주세요.'
      );
      err.step = '알림 권한';
      err.detail = permission;
      throw err;
    }
    progress('준비 중…');
    const reg = await step('알림 준비(서비스 워커)', navigator.serviceWorker.register(SW_URL, { scope: SCOPE.pathname }).then(() => navigator.serviceWorker.ready), 15000);
    // 알림 주소: 남아 있는 옛 주소는 끊겼을 수 있어서 늘 새로 만든다 (실패하면 옛 것을 지우고 한 번 더)
    let sub;
    progress('알림 주소 만드는 중…');
    try {
      const old = await step('옛 알림 주소 정리', reg.pushManager.getSubscription(), 8000);
      if (old) await step('옛 알림 주소 정리', old.unsubscribe(), 8000).catch(() => {});
      sub = await step('알림 주소 만들기', subscribe(reg), 15000);
    } catch (first) {
      progress('한 번 더 시도 중…');
      const again = await reg.pushManager.getSubscription().catch(() => null);
      await again?.unsubscribe().catch(() => {});
      sub = await step('알림 주소 만들기(다시)', subscribe(reg), 15000).catch((e) => {
        e.detail = `${first.detail ?? first.message} → ${e.detail ?? e.message}`;
        throw e;
      });
    }
    // 예전에 켰다가 꺼진 기기면 같은 문서를 다시 쓴다
    const docId = readState().docId ?? (await sha256(sub.endpoint));
    progress('알림 서버에 저장 중…');
    await step('알림 서버에 저장', saveSubscription(docId, sub), 15000);
    writeState({ docId, syncedAt: Date.now(), lastResult: 'ok' });
    lastErrorMsg = '';
    reportPushProblem('성공', clientLabel());
    registerPeriodicCheck().catch(() => {});
  } catch (e) {
    lastErrorMsg = e instanceof Error ? e.message : String(e);
    reportPushProblem(e.step ?? '알 수 없음', e.detail ?? e.message);
    throw e;
  } finally {
    permWatch?.cancel();
    pushInFlight = false;
  }
}

/** 알림 끄기: 저장된 구독 지우고 브라우저 구독도 해제 */
export async function disablePush() {
  lastErrorMsg = '';
  const { docId } = readState();
  if (docId) await fetch(docUrl(docId), { method: 'DELETE' }).catch(() => {});
  const sub = await currentSubscription().catch(() => null);
  await sub?.unsubscribe().catch(() => {});
  await caches.delete(META_CACHE).catch(() => {});
  const reg = await navigator.serviceWorker.getRegistration(SCOPE.pathname).catch(() => null);
  await reg?.periodicSync?.unregister('cy-sync').catch(() => {});
  writeState(null);
}

/** 찜 목록이나 알림 조건이 바뀌면 서버에 저장된 것도 맞춘다 (끊겨 있었으면 그 김에 다시 잇는다) */
export async function syncSubscription() {
  const { docId } = readState();
  if (!docId || !pushConfigured() || !pushEnabled()) return;
  await writeMeta(docId);
  const { result, message } = await askWorker();
  const ok = result !== 'error' && result !== 'none' && result !== 'timeout' && result !== 'blocked';
  writeState({ ...readState(), ...(ok ? { syncedAt: Date.now() } : {}), lastResult: result, lastCheck: Date.now() });
  if (!ok) reportPushProblem(`열 때 확인: ${result}`, message ?? '');
}

/**
 * 사이트(홈 화면 앱)를 열 때 알림이 살아 있는지 확인하고 고친다 (30분에 한 번).
 * 크롬은 알림 주소를 말없이 바꾸거나 없앨 때가 있고, 그러면 알림 서버가 '끊김'으로 표시한다.
 * 서비스 워커가 그 표시를 보고 새로 구독해 다시 저장한다. 홈 화면 앱은 백그라운드 확인도 같이 켠다.
 */
export function syncDaily() {
  const state = readState();
  if (!state.docId || !pushConfigured() || !pushEnabled()) return;
  registerPeriodicCheck().catch(() => {});
  if (Date.now() - (state.syncedAt ?? 0) < 30 * 60 * 1000) return;
  syncSubscription().catch(() => {});
}

export async function testNotification() {
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification('🔔 알림 테스트', {
    body: '이 기기에서 청약알림 알림을 받을 수 있어요.',
    icon: new URL('../icons/icon-192.png', import.meta.url).href,
    badge: new URL('../icons/badge-96.png', import.meta.url).href,
  });
}

function statusLine() {
  const s = readState();
  const when = s.syncedAt ? new Date(s.syncedAt) : null;
  const label = when ? `${when.getMonth() + 1}/${when.getDate()} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}` : '';
  const bad = s.lastResult && ['error', 'timeout', 'blocked', 'none'].includes(s.lastResult);
  return bad
    ? '<p class="push-warn">알림 서버 연결을 확인하지 못했어요. "알림 끄기" 후 "알림 켜기"를 다시 눌러 주세요.</p>'
    : label
      ? `<p class="hint" style="margin-top:4px">알림 서버 연결 확인: ${label}</p>`
      : '';
}

/** 공고 목록 위 경고: 켜 둔 알림이 꺼졌을 때만 */
export function pushWarningHtml() {
  if (!pushConfigured() || !pushLost()) return '';
  return '<a class="push-lost" href="#/fav"><b>알림이 꺼졌어요</b><span>찜한 공고 알림을 받으려면 눌러서 다시 켜 주세요</span></a>';
}

/** 알림이 꺼져 있을 때 카드 아래 작은 상태 한 줄: 권한 · 서비스 워커 · 알림 주소 (안 될 때 캡처해 주시면 원인을 안다) */
export async function paintPushDiag() {
  const el = document.getElementById('push-diag');
  if (!el) return;
  const perm = 'Notification' in window ? Notification.permission : '없음';
  const reg = await navigator.serviceWorker?.getRegistration(SCOPE.pathname).catch(() => null);
  const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
  const permKo = { granted: '허용', denied: '차단', default: '안 물어봄' }[perm] ?? perm;
  el.textContent = `상태: 권한 ${permKo} · 서비스워커 ${reg?.active ? '켜짐' : '없음'} · 알림 주소 ${sub ? '있음' : '없음'} · 서버 ${readState().docId ? '기록 있음' : '기록 없음'}`;
}

/** 알림 설정 카드 (찜 탭·설정 탭 공용). 설정 전(Firebase 미설정)이면 빈 문자열 */
export function pushCardHtml() {
  const support = pushSupport();
  if (support === 'unconfigured') return '';
  const on = support === 'ok' && pushEnabled();
  const lost = pushLost();
  const body = {
    'ios-install':
      '<p class="hint">아이폰은 사파리 아래쪽 <b>공유 버튼 → 홈 화면에 추가</b>를 한 뒤, 홈 화면의 청약알림으로 열어야 알림을 켤 수 있어요.</p>',
    unsupported: '<p class="hint">이 브라우저는 알림을 지원하지 않아요. 크롬이나 사파리(홈 화면에 추가)로 열어 주세요.</p>',
    denied: `<p class="push-warn">${lost ? '켜 두셨던 알림이 ' : '이 사이트 알림이 '}브라우저에서 차단돼 있어요. 휴대폰 알림 설정이 켜져 있어도 브라우저의 사이트별 설정이 따로 있어요.<br>${deniedGuideHtml()}<br>그다음 아래 버튼을 눌러 주세요.</p><div class="push-actions"><button class="btn primary" data-push="on">허용했어요, 다시 켜기</button></div>`,
    ok: on
      ? `<div class="push-actions"><button class="btn secondary" data-push="off">알림 끄기</button><button class="btn ghost" data-push="test">테스트 알림</button></div>`
      : `${lost ? '<p class="push-warn">켜 두셨던 알림이 꺼졌어요. 휴대폰이나 브라우저가 알림 권한을 해제한 것 같아요. 다시 켜 주세요.</p>' : ''}${lastErrorMsg ? `<p class="push-warn push-msg">${esc(lastErrorMsg)}</p>` : ''}<p class="hint" id="push-wait-hint" hidden></p><div class="push-actions"><button class="btn primary" data-push="on"${pushInFlight ? ' disabled' : ''}>${pushInFlight ? '알림 확인 중…' : lost ? '알림 다시 켜기' : '알림 켜기'}</button></div>`,
  }[support];
  return `
  <div class="card push-card">
    <div class="push-head"><b>이 기기 알림</b><span class="push-state ${on ? 'on' : ''}">${on ? '켜짐' : '꺼짐'}</span></div>
    ${on ? statusLine() : ''}
    ${on ? '' : '<p class="push-diag" id="push-diag"></p>'}
    <p class="hint" style="margin-top:4px">찜한 공고는 청약 접수 전날 밤 10시와 당일 오전 10시에, 조건에 맞는 새 공고는 오전 10시·밤 10시에 모아서 알려 드려요.</p>
    ${body}
  </div>`;
}
