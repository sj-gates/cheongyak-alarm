/** 정적 페이지(공고 상세 · 지역별 모음)가 같이 쓰는 HTML 조각 */
import type { Category, Notice } from '../src/lib/types';

export const SITE_NAME = '청약알림';
export const SITE_URL = (process.env.SITE_URL ?? '').trim().replace(/\/+$/, '');

export const CATEGORY_COLOR: Record<Category, string> = {
  APT: '#2F6BFF',
  REMNDR: '#E5484D',
  RESUPPLY: '#E8590C',
  URBTY: '#8E4EC6',
  PBLPVT: '#0E9F8E',
  OPT: '#B7791F',
};

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
export const badge = (label: string, color: string) => `<span class="badge" style="--c:${color}">${esc(label)}</span>`;
export const pageFile = (n: Notice) => `${n.key}.html`;
export const pageUrl = (n: Notice) => (SITE_URL ? `${SITE_URL}/n/${pageFile(n)}` : `n/${pageFile(n)}`);

const favicon =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%232F6BFF'/%3E%3Cpath d='M16 30L32 17l16 13v16a2 2 0 0 1-2 2h-9V37h-10v11h-9a2 2 0 0 1-2-2z' fill='white'/%3E%3C/svg%3E";

/** 검색 결과에 뜨는 경로 표시 (홈 › 서울 청약 일정 › 단지) */
export function breadcrumb(items: { name: string; url: string }[]): string {
  if (!SITE_URL) return '';
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })),
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n`;
}

/** n/ · r/ 아래 페이지의 <head> (한 단계 아래 폴더 기준 상대 주소) */
export function headHtml(o: { title: string; shareTitle: string; description: string; url: string; extra?: string }): string {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
${SITE_URL ? `<link rel="canonical" href="${esc(o.url)}">\n<meta property="og:url" content="${esc(o.url)}">` : ''}
<meta property="og:type" content="article">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:title" content="${esc(o.shareTitle)}">
<meta property="og:description" content="${esc(o.description)}">
${SITE_URL ? `<meta property="og:image" content="${esc(SITE_URL)}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f3f5f9" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0d1016" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${favicon}">
<link rel="manifest" href="../manifest.webmanifest">
<link rel="apple-touch-icon" href="../icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="청약알림">
<link rel="stylesheet" href="../assets/style.css">
${o.extra ?? ''}</head>`;
}
