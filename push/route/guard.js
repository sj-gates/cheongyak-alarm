/**
 * 공개된 함수(route · subs)를 지키는 도구: 요청 출처 · 횟수 제한 · 하루 한도 · 알림 주소 검사.
 * 가입이 없는 서비스라 누구나 부를 수 있으므로, 장난 요청이 와도 요금과 외부 API 한도가 새지 않게 한다.
 * (출처는 프로그램으로 속일 수 있다. 실제로 막는 건 횟수 제한 · 하루 한도 · maxInstances 다)
 */
import { FieldValue } from 'firebase-admin/firestore';

export const ORIGINS = ['https://sj-gates.github.io', /^http:\/\/localhost(:\d+)?$/];
/** 앱은 Origin 이 없어서 이 머리글로 알린다 (src/lib/config.ts 와 같게) */
export const APP_HEADER = 'x-cheongyak';

/** 우리 사이트나 앱에서 온 요청인지 */
export function fromUs(req) {
  const origin = req.headers.origin;
  if (origin) return ORIGINS.some((o) => (typeof o === 'string' ? o === origin : o.test(origin)));
  return req.headers[APP_HEADER] === 'app';
}

/** 구글 프런트가 마지막에 붙인 주소가 진짜다. 앞쪽은 보낸 사람이 지어낼 수 있다 */
export function clientIp(req) {
  const list = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.at(-1) ?? req.socket?.remoteAddress ?? '?';
}

/**
 * 같은 접속 주소의 횟수 제한. 메모리에만 두고 저장·기록하지 않는다.
 * 통신사는 여러 사람이 주소 하나를 같이 쓰기도 해서 넉넉하게 잡는다.
 */
export function rateLimiter({ perMinute, perDay }, now = Date.now) {
  const seen = new Map();
  return (ip) => {
    const t = now();
    if (seen.size > 20_000) {
      for (const [k, v] of seen) if (t - v.min > 60_000) seen.delete(k);
      if (seen.size > 20_000) seen.clear();
    }
    let v = seen.get(ip);
    if (!v || t - v.day > 86_400_000) v = { day: t, dayCount: 0, min: t, minCount: 0 };
    if (t - v.min > 60_000) {
      v.min = t;
      v.minCount = 0;
    }
    v.minCount++;
    v.dayCount++;
    seen.set(ip, v);
    return v.minCount <= perMinute && v.dayCount <= perDay;
  };
}

const kstDate = (t) => new Date(t + 9 * 3600_000).toISOString().slice(0, 10);

/** 서비스 전체의 하루 한도 (Firestore usage/날짜 에 센다). 세지 못하면 막지 않는다 */
export function dailyQuota(getDb, name, max, now = Date.now) {
  let fullOn = '';
  return async () => {
    const today = kstDate(now());
    if (fullOn === today) return false;
    try {
      const ref = getDb().collection('usage').doc(today);
      await ref.set({ [name]: FieldValue.increment(1) }, { merge: true });
      const used = (await ref.get()).data()?.[name] ?? 0;
      if (used <= max) return true;
      fullOn = today;
      console.warn(`하루 한도 넘음: ${name} ${used}/${max}`);
      return false;
    } catch (e) {
      console.error(`한도를 세지 못함: ${name} ${e?.message ?? e}`);
      return true;
    }
  };
}

/** 브라우저 회사들의 웹 푸시 서버 (firestore.rules 의 webOk 와 같게) */
const PUSH_HOSTS = [
  /^(fcm|android)\.googleapis\.com$/, // 크롬 · 삼성 인터넷 · 웨일 · 엣지(안드로이드)
  /^jmt17\.google\.com$/, // 크롬 시험판
  /^([a-z0-9-]+\.)+push\.apple\.com$/, // 사파리
  /^([a-z0-9-]+\.)+push\.services\.mozilla\.com$/, // 파이어폭스
  /^([a-z0-9-]+\.)+notify\.windows\.com$/, // 엣지(윈도우)
];

/** 진짜 웹 푸시 주소인지. 아무 주소나 받으면 우리 서버가 남의 서버에 요청을 보내게 된다 */
export function pushEndpointOk(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
  let u;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && u.pathname.length > 1 && PUSH_HOSTS.some((h) => h.test(u.hostname));
}
