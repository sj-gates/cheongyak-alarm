/**
 * 알림 구독 저장 · 확인 · 삭제 (Firestore subscribers). 브라우저와 앱은 Firestore 를 직접 쓰지 않고 여기를 거친다.
 *   { op: 'save', id, fields }  fields 는 Firestore REST 모양 ({ stringValue } …)
 *   { op: 'get', id }           → { doc: { fields: { endpoint, dead, deadAt } } | null }  끊겼는지 확인용
 *   { op: 'delete', id }
 *   { op: 'log', fields }       알림 켜기가 실패한 단계 (clientlog)
 * id 는 알림 주소의 SHA-256 이라 그 기기만 안다.
 */
import { createHash } from 'node:crypto';

import { pushEndpointOk } from './guard.js';

const ID = /^[0-9a-f]{64}$/;
const B64 = /^[A-Za-z0-9_\-+/=]+$/;

class Bad extends Error {}
const need = (ok, what) => {
  if (!ok) throw new Bad(what);
};

/** Firestore REST 값 → 보통 값 */
function plain(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return String(v.stringValue);
  if ('booleanValue' in v) return v.booleanValue === true;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('arrayValue' in v) return Array.isArray(v.arrayValue?.values) ? v.arrayValue.values.map(plain) : [];
  return undefined;
}

const text = (v, max, what) => {
  need(typeof v === 'string' && v.length <= max, what);
  return v;
};
const texts = (v, max, what) => {
  need(Array.isArray(v) && v.length <= max && v.every((s) => typeof s === 'string' && s.length <= 80), what);
  return v;
};
const num = (v, max, what) => {
  need(Number.isFinite(v) && v >= 0 && v <= max, what);
  return v;
};

/** 받은 값에서 아는 칸만 골라 검사한다. 모르는 칸은 버린다 */
export function readSubscription(fields) {
  need(fields && typeof fields === 'object', 'fields');
  const f = Object.fromEntries(Object.entries(fields).slice(0, 40).map(([k, v]) => [k, plain(v)]));
  const d = {
    favorites: texts(f.favorites, 100, 'favorites'),
    newNotice: f.newNotice === true,
    kinds: texts(f.kinds ?? [], 30, 'kinds'),
    regions: texts(f.regions ?? [], 30, 'regions'),
    client: text(f.client ?? '', 120, 'client'),
  };
  if (f.maxPrice !== undefined) d.maxPrice = Math.round(num(f.maxPrice, 10_000_000, 'maxPrice'));
  if (f.fcm !== undefined) {
    need(f.endpoint === undefined, 'fcm+endpoint');
    d.fcm = text(f.fcm, 4096, 'fcm');
    need(d.fcm.length >= 20 && /^[\w:-]+$/.test(d.fcm), 'fcm');
    need(typeof f.dayBefore === 'boolean' && typeof f.dayOf === 'boolean', 'days');
    d.dayBefore = f.dayBefore;
    d.dayOf = f.dayOf;
    if (f.minArea !== undefined) d.minArea = num(f.minArea, 1000, 'minArea');
    if (f.maxArea !== undefined) d.maxArea = num(f.maxArea, 1000, 'maxArea');
    d.specials = texts(f.specials ?? [], 10, 'specials');
  } else {
    need(pushEndpointOk(f.endpoint), 'endpoint');
    d.endpoint = f.endpoint;
    d.p256dh = text(f.p256dh, 200, 'p256dh');
    d.auth = text(f.auth, 100, 'auth');
    need(B64.test(d.p256dh) && B64.test(d.auth), 'keys');
    if (f.area !== undefined) {
      need(['all', 'small', 'mid', 'large'].includes(f.area), 'area');
      d.area = f.area;
    }
  }
  return d;
}

/** 우리 앱의 살아 있는 토큰인지 구글에 물어본다 (실제로 보내지는 않는다) */
async function tokenAlive(messaging, token) {
  try {
    await messaging.send({ token, data: { check: '1' } }, true);
    return true;
  } catch (e) {
    const code = String(e?.code ?? '');
    if (/registration-token-not-registered|invalid-argument|invalid-registration-token|mismatched-credential/.test(code)) return false;
    console.error(`FCM 확인 실패: ${code} ${e?.message ?? e}`); // 구글 쪽 문제면 막지 않는다
    return true;
  }
}

/** @returns {Promise<{ status: number, body: object }>} */
export async function handleSubs(body, { db, messaging, allowNew, allowLog }) {
  const { op, id, fields } = body ?? {};
  try {
    if (op === 'log') {
      const f = Object.fromEntries(['step', 'detail', 'client', 'perm'].map((k) => [k, plain(fields?.[k]) ?? '']));
      const row = { step: text(f.step, 60, 'step'), detail: text(f.detail, 300, 'detail'), client: text(f.client, 120, 'client'), perm: text(f.perm, 10, 'perm') };
      if (await allowLog()) await db.collection('clientlog').add({ ...row, at: new Date() });
      return { status: 200, body: { ok: true } };
    }

    need(typeof id === 'string' && ID.test(id), 'id');
    const ref = db.collection('subscribers').doc(id);
    if (op === 'delete') {
      await ref.delete();
      return { status: 200, body: { ok: true } };
    }
    if (op === 'get') {
      const d = (await ref.get()).data();
      if (!d) return { status: 200, body: { doc: null } };
      const deadAt = d.deadAt?.toDate?.().toISOString();
      return {
        status: 200,
        body: {
          doc: {
            fields: {
              ...(d.endpoint ? { endpoint: { stringValue: d.endpoint } } : {}),
              dead: { booleanValue: d.dead === true },
              ...(deadAt ? { deadAt: { timestampValue: deadAt } } : {}),
            },
          },
        },
      };
    }
    need(op === 'save', 'op');

    const next = readSubscription(fields);
    const old = (await ref.get()).data();
    if (next.fcm) {
      need(createHash('sha256').update(next.fcm).digest('hex') === id, 'id');
      if ((!old || old.dead) && !(await tokenAlive(messaging, next.fcm))) return { status: 400, body: { error: 'dead token' } };
    }
    if (!old && !(await allowNew())) return { status: 429, body: { error: 'busy' } };
    // 통째로 바꾼다: 예전 조건과 '끊김' 표시가 남지 않게
    await ref.set({ ...next, updatedAt: new Date() });
    return { status: 200, body: { ok: true } };
  } catch (e) {
    if (e instanceof Bad) return { status: 400, body: { error: `bad ${e.message}` } };
    throw e;
  }
}
