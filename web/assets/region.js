// 모음 페이지(r/*.html): 내용은 빌드가 미리 채워 두고, 날짜에 따라 바뀌는 상태·D-day 만 브라우저에서 다시 맞춘다.
import { STATUS_COLOR, STATUS_LABEL, adHtml, badge, dDayLabel, diffDays, fillAds, icon, loadAnalytics, nextReceipt, noticeStatus, sharePage, todayStr } from './common.js';
import { registerServiceWorker } from './push.js';

const today = todayStr();

for (const i of document.querySelectorAll('[data-icon]')) i.outerHTML = icon[i.dataset.icon](false);

for (const card of document.querySelectorAll('[data-dates]')) {
  const n = JSON.parse(card.dataset.dates);
  const status = noticeStatus(n, today);
  card.querySelector('.nc-status').innerHTML = badge(STATUS_LABEL[status], STATUS_COLOR[status]);
  const receipt = nextReceipt(n, today);
  if (!receipt) continue;
  const tag = document.createElement('span');
  tag.className = `dday${diffDays(receipt.start, today) <= 1 ? ' urgent' : ''}`;
  tag.textContent = receipt.start <= today ? '진행중' : dDayLabel(receipt.start, today);
  card.querySelector('.nc-bottom').append(tag);
}

const title = document.querySelector('h1').textContent;
document.getElementById('share-top').addEventListener('click', () => sharePage(title, `${title} 모아 보기`));

loadAnalytics();
{
  const slot = document.getElementById('ad-slot');
  const ad = adHtml('list');
  if (slot && ad) {
    slot.innerHTML = ad;
    fillAds(slot);
  }
}
registerServiceWorker();
