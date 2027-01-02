/**
 * 지난 공고 보관 (웹 빌드 전용).
 * 목록은 최근 60일 공고만 보여 주지만, 경쟁률·당첨가점은 그 뒤에도 많이 찾으므로 상세 페이지를 계속 만든다.
 * GitHub Actions 는 매번 빈 폴더에서 시작하므로 자료를 사이트의 data/archive.json 에 두고 다음 빌드가 다시 읽는다.
 *
 *   목록에서 내려갈 때  state.json 에 있던 주택형·경쟁률·가점·실거래를 그대로 옮긴다
 *   그 전에 지나간 것   최근 1년 공고를 청약홈에서 조금씩 받아 채운다 (한 번에 PER_RUN 건)
 */
import { fetchCompetition, fetchModels, fetchScores } from '../src/lib/api';
import { addDays } from '../src/lib/dates';
import type { CompetitionRow, HouseModel, NearbyTrades, Notice, ScoreRow } from '../src/lib/types';

export interface ArchiveItem {
  n: Notice;
  m: HouseModel[];
  c: CompetitionRow[];
  s: ScoreRow[];
  t?: NearbyTrades;
  u?: number; // 단지 전체 세대수
  g?: { lat: number; lng: number; approx?: boolean };
}
export interface ArchiveFile {
  v: 1;
  items: Record<string, ArchiveItem>;
  /** 받아 봤지만 경쟁률이 없던 공고 → 그때의 모집공고일 (다시 묻지 않는다) */
  empty: Record<string, string>;
}

const KEEP_DAYS = 730;
const PER_RUN = 300;
const CONCURRENCY = 6;
const BUDGET_MS = 120000;
/** 연속으로 이만큼 실패하면 청약홈이 안 되는 것으로 보고 이번에는 그만둔다 */
const MAX_FAILS = 5;
// 발표 뒤 며칠은 경쟁률·가점이 덜 올라와 있을 수 있다
const SETTLED_DAYS = 7;

interface Tables {
  models: Record<string, HouseModel[]>;
  competition: Record<string, { rows: CompetitionRow[] }>;
  scores: Record<string, { rows: ScoreRow[] }>;
  nearby: Record<string, NearbyTrades>;
  complex: Record<string, { units: number | null }>;
  geo: Record<string, { lat: number; lng: number; approx?: boolean }>;
}

/** 이번에 목록에서 내려간 공고를 옮긴다. 경쟁률이 없는 공고는 볼 것이 없어 남기지 않는다 */
export function moveToArchive(archive: ArchiveFile, dropped: Notice[], state: Tables, now: number): number {
  let moved = 0;
  for (const n of dropped) {
    const c = state.competition[n.key]?.rows ?? [];
    if (!c.length || archive.items[n.key]) continue;
    const g = state.geo[n.key];
    const t = state.nearby[n.key];
    archive.items[n.key] = {
      n,
      m: state.models[n.key] ?? [],
      c,
      s: state.scores[n.key]?.rows ?? [],
      ...(t?.items.length && now - t.at < 90 * 86400000 ? { t } : {}),
      ...(state.complex[n.key]?.units ? { u: state.complex[n.key].units! } : {}),
      ...(g ? { g: { lat: g.lat, lng: g.lng, ...(g.approx ? { approx: true } : {}) } } : {}),
    };
    moved++;
  }
  return moved;
}

/** 보관을 시작하기 전에 지나간 공고를 최근 것부터 조금씩 받아 채운다 */
export async function backfillArchive(
  archive: ArchiveFile,
  o: { serviceKey: string; pool: Notice[]; today: string; now: number }
): Promise<{ added: number; left: number; calls: number }> {
  const todo = o.pool
    .filter((n) => !archive.items[n.key] && !(n.key in archive.empty))
    .filter((n) => {
      const end = n.winnerDate ?? n.receiptEnd;
      return !!end && addDays(end, SETTLED_DAYS) < o.today;
    })
    .sort((a, b) => (b.announceDate ?? '').localeCompare(a.announceDate ?? ''));
  const batch = todo.slice(0, PER_RUN);
  const deadline = Date.now() + BUDGET_MS;
  let next = 0;
  let calls = 0;
  let added = 0;
  let done = 0;
  let fails = 0;
  const work = async () => {
    while (next < batch.length && fails < MAX_FAILS && Date.now() < deadline) {
      const n = batch[next++];
      try {
        calls++;
        const c = await fetchCompetition(o.serviceKey, n);
        if (c.length) {
          calls += n.category === 'APT' ? 2 : 1;
          const [m, s] = await Promise.all([fetchModels(o.serviceKey, n), fetchScores(o.serviceKey, n)]);
          archive.items[n.key] = { n, m, c, s };
          added++;
        } else {
          archive.empty[n.key] = n.announceDate ?? o.today;
        }
        fails = 0;
        done++;
      } catch {
        fails++; // 다음 빌드에서 다시
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
  if (fails >= MAX_FAILS) console.warn('! 지난 공고 채우기 멈춤: 청약홈 응답 없음');
  return { added, left: todo.length - done, calls };
}

/** 2년 지난 것과 목록에 다시 나타난 것은 뺀다 */
export function pruneArchive(archive: ArchiveFile, live: Set<string>, today: string): void {
  const since = addDays(today, -KEEP_DAYS);
  for (const [key, a] of Object.entries(archive.items)) {
    if (live.has(key) || (a.n.announceDate ?? '') < since) delete archive.items[key];
  }
  for (const [key, date] of Object.entries(archive.empty)) if (date < since) delete archive.empty[key];
}
