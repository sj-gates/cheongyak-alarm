/**
 * 공고 자료 읽기. 공공데이터포털 인증키를 앱에 넣지 않으려고 공공데이터는 웹 빌드(scripts/build-web.ts)가 받고,
 * 앱은 그 결과를 사이트에서 읽는다.
 */
import { WEB_BASE } from './config';
import type { AppNotice, AppNoticesFile, NoticeDetail } from './types';

const TIMEOUT_MS = 20000;

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 시간 제한이 있는 fetch. 끊김·시간 초과를 읽을 수 있는 말로 바꾼다 */
export async function request(url: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    throw new Error(controller.signal.aborted ? '응답 시간이 초과됐어요.' : '인터넷 연결을 확인해 주세요.');
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSiteNotices(): Promise<{ updatedAt: number; notices: AppNotice[] }> {
  const res = await request(`${WEB_BASE}/data/app.json`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`공고를 받지 못했어요 (HTTP ${res.status})`);
  const file = (await res.json()) as AppNoticesFile;
  if (!Array.isArray(file.notices) || file.notices.length === 0) throw new Error('공고 자료가 비어 있어요. 잠시 뒤 다시 확인해 주세요.');
  return { updatedAt: file.updatedAt, notices: file.notices };
}

/** 주택형 · 경쟁률 · 당첨 가점 */
export async function fetchDetail(key: string): Promise<NoticeDetail> {
  const res = await request(`${WEB_BASE}/data/detail/${encodeURIComponent(key)}.json`);
  if (!res.ok) throw new Error(res.status === 404 ? '이 공고의 자세한 자료가 아직 없어요.' : `자료를 받지 못했어요 (HTTP ${res.status})`);
  return (await res.json()) as NoticeDetail;
}
