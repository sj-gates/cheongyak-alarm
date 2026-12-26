import { CATEGORIES, typeLabel } from './categories';
import { rangeLabel } from './dates';
import { matchesBasic, matchesModels, needsModelFilter } from './filters';
import { notifyNow } from './notifications';
import { syncAlerts } from './push';
import { errorMessage, fetchDetail, fetchSiteNotices } from './site';
import {
  appendAlertLog,
  loadFavorites,
  loadSeen,
  loadSettings,
  saveFavorites,
  saveLastCheck,
  saveNoticeCache,
  saveSeen,
} from './storage';
import type { Category, CheckResult, Notice } from './types';

const ALL_CATEGORIES = Object.keys(CATEGORIES) as Category[];

const describe = (n: Notice) => `${n.name} (${typeLabel(n, ' ')})\n접수 ${rangeLabel(n.receiptStart, n.receiptEnd)}`;

async function notifyNewNotices(list: Notice[]) {
  if (list.length <= 3) {
    for (const n of list) await notifyNow(`🏠 새 청약 공고 · ${n.region}`, describe(n), { noticeKey: n.key }, 'new');
    return;
  }
  const body =
    list
      .slice(0, 4)
      .map((n) => `· ${n.name} (${n.region})`)
      .join('\n') + (list.length > 4 ? `\n외 ${list.length - 4}건` : '');
  await notifyNow(`🏠 새 청약 공고 ${list.length}건`, body, {}, 'new');
}

/**
 * 사이트에서 공고를 새로 받아
 *  1) 목록 저장  2) 찜한 공고 최신화 + 알림 맞추기(push.ts)
 *  3) 처음 보는 공고 중 조건에 맞는 것을 알림내역에 남기기. 서버가 알림을 못 보내는 상태면 여기서 직접 알린다
 * 백그라운드 확인과 앱 새로고침이 같이 쓴다.
 */
export async function runCheck(): Promise<CheckResult> {
  const now = Date.now();
  try {
    const settings = await loadSettings();
    const { notices, updatedAt } = await fetchSiteNotices();
    await saveNoticeCache({ fetchedAt: now, updatedAt, notices });

    // 정정공고로 일정이 바뀔 수 있어서 찜한 공고도 새 내용으로 바꿔 둔다
    const favorites = await loadFavorites();
    let favChanged = false;
    for (const n of notices) {
      const old = favorites[n.key];
      if (old && JSON.stringify(old) !== JSON.stringify(n)) {
        favorites[n.key] = n;
        favChanged = true;
      }
    }
    if (favChanged) await saveFavorites(favorites);
    const push = await syncAlerts();

    // 처음 조회하는 공급유형은 알림 없이 '본 공고'로만 채운다 (알림 폭탄 방지)
    const seen = await loadSeen();
    const seeding = ALL_CATEGORIES.filter((c) => !seen.seededCategories.includes(c));
    const fresh: Notice[] = [];
    for (const n of notices) {
      if (n.key in seen.keys) continue;
      const isSeed = seeding.includes(n.category);
      seen.keys[n.key] = isSeed ? 0 : now;
      if (!isSeed) fresh.push(n);
    }
    seen.seededCategories = [...new Set([...seen.seededCategories, ...seeding])];
    await saveSeen(seen);

    let matched = fresh.filter((n) => matchesBasic(n, settings));
    if (matched.length > 0 && needsModelFilter(settings)) {
      const keep: Notice[] = [];
      for (const n of matched) {
        const models = await fetchDetail(n.key).then(
          (d) => d.models,
          () => []
        );
        if (matchesModels(n, models, settings)) keep.push(n);
      }
      matched = keep;
    }

    if (settings.newNoticeAlert && matched.length > 0) {
      if (!push.active) await notifyNewNotices(matched);
      await appendAlertLog(
        matched.map((n) => ({
          at: now,
          title: `새 공고 · ${n.region} ${CATEGORIES[n.category].short}`,
          body: describe(n),
          noticeKey: n.key,
        }))
      );
    }

    const result: CheckResult = {
      ok: true,
      at: now,
      message: matched.length > 0 ? `새 공고 ${matched.length}건` : '새 공고 없음',
      total: notices.length,
    };
    await saveLastCheck(result);
    return result;
  } catch (e) {
    const result: CheckResult = { ok: false, at: now, message: errorMessage(e) };
    await saveLastCheck(result);
    return result;
  }
}
