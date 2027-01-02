import {
  AREA_OPTIONS,
  adHtml,
  fillAds,
  loadAnalytics,
  CATEGORY_COLOR,
  PRICE_OPTIONS,
  STATUS_LABEL,
  badge,
  esc,
  getFavorites,
  icon,
  noticeCard,
  noticeStatus,
  placesHtml,
  fillRoutes,
  placesStore,
  findPlace,
  readSettings,
  refreshFavorites,
  settingsStore,
  sortNotices,
  timeAgo,
  todayApplyCard,
  typeLabel,
  toggleFavorite,
  todayStr,
} from './common.js';
import { hideBanner, installBannerHtml, installCardHtml, onInstallChange, promptInstall } from './install.js';
import { disablePush, enablePush, paintPushDiag, pushBusy, pushCardHtml, pushEnabled, pushWarningHtml, registerServiceWorker, syncDaily, syncSubscription, testNotification } from './push.js';
const NEW_WINDOW_MS = 48 * 60 * 60 * 1000;
const STATUS_FILTERS = ['all', 'open', 'upcoming', 'waiting', 'closed'];
const TITLES = { list: '청약 공고', fav: '찜한 공고', analysis: '찜 분석', settings: '설정' };

const view = document.getElementById('view');
const titleEl = document.getElementById('title');

let data = null; // { updatedAt, kinds, groups, regions, notices }
let settings = readSettings();
let lastPerm = 'Notification' in window ? Notification.permission : 'none';
// 목록 필터는 상세 페이지에 다녀와도 남도록 세션에 둔다
const listState = Object.assign(
  { query: '', region: 'mine', kind: 'all', status: 'all' },
  JSON.parse(sessionStorage.getItem('cy.list') || '{}')
);
const saveListState = () => sessionStorage.setItem('cy.list', JSON.stringify(listState));

const href = (n) => `n/${encodeURIComponent(n.key)}.html`;
const isNew = (n) => n.firstSeen > Date.now() - NEW_WINDOW_MS;
const kindShort = (id) => data.kinds.find((k) => k.id === id)?.short ?? id;
const myPool = () => data.notices.filter((n) => settings.kinds.includes(n.kind));

function inRegion(n, tab) {
  if (tab === 'nation') return true;
  if (tab === 'mine') return settings.regions.length === 0 || settings.regions.includes(n.region);
  return n.region === tab;
}

// ── 탭 전환 ───────────────────────────────────────────────────
/** #/analysis/APT_... → { tab: 'analysis', param: 'APT_...' } */
function route() {
  const [tab, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { tab: TITLES[tab] ? tab : 'list', param: decodeURIComponent(rest.join('/')) };
}
const currentTab = () => route().tab;

function render() {
  if (!data) return;
  lastPerm = 'Notification' in window ? Notification.permission : 'none';
  const { tab, param } = route();
  const title = tab === 'analysis' && param ? '지역 분석' : TITLES[tab];
  titleEl.textContent = title;
  document.title = tab === 'list' ? '청약알림 — 서울·경기·부산 청약 일정과 분양가 한눈에' : `${title} | 청약알림`;
  for (const a of document.querySelectorAll('.tabbar a')) a.classList.toggle('on', a.dataset.tab === tab);
  document.getElementById('area-links').hidden = tab !== 'list';
  updateFavCount();
  if (tab === 'analysis' && param) return renderAnalysisOne(param);
  ({ list: renderList, fav: renderFav, analysis: renderAnalysis, settings: renderSettings })[tab]();
  paintPushDiag().catch(() => {});
}

function updateFavCount() {
  const n = Object.keys(getFavorites()).length;
  const el = document.getElementById('fav-count');
  el.hidden = n === 0;
  el.textContent = n;
}

// ── 공고 목록 ─────────────────────────────────────────────────
function renderList() {
  view.innerHTML = `
    ${pushWarningHtml()}
    <div id="install-slot">${installBannerHtml()}</div>
    ${todayApplyCard(Object.values(getFavorites()), href)}
    <label class="search">${icon.search()}<input id="q" type="search" placeholder="단지명, 주소, 시공사 검색" value="${esc(listState.query)}" autocomplete="off"></label>
    <div id="list-body"></div>`;
  view.querySelector('#q').addEventListener('input', (e) => {
    listState.query = e.target.value;
    saveListState();
    renderListBody();
  });
  renderListBody();
  const y = Number(sessionStorage.getItem('cy.scroll') || 0);
  if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  sessionStorage.removeItem('cy.scroll');
}

function renderListBody() {
  const today = todayStr();
  const pool = myPool();

  const tabs = [];
  if (settings.regions.length > 1) tabs.push({ id: 'mine', label: '전체' });
  for (const r of settings.regions) tabs.push({ id: r, label: r });
  tabs.push({ id: 'nation', label: '전국' });
  for (const t of tabs) t.count = pool.filter((n) => inRegion(n, t.id)).length;
  const region = tabs.some((t) => t.id === listState.region) ? listState.region : tabs[0].id;

  const regionPool = pool.filter((n) => inRegion(n, region));
  const kindChips = settings.kinds.filter((k) => regionPool.some((n) => n.kind === k));
  const kind = kindChips.includes(listState.kind) ? listState.kind : 'all';
  const kindPool = kind === 'all' ? regionPool : regionPool.filter((n) => n.kind === kind);

  const counts = { all: kindPool.length, open: 0, upcoming: 0, waiting: 0, closed: 0 };
  for (const n of kindPool) counts[noticeStatus(n, today)]++;

  const q = listState.query.trim();
  const list = sortNotices(
    kindPool.filter(
      (n) =>
        (listState.status === 'all' || noticeStatus(n, today) === listState.status) &&
        (!q || `${n.name} ${n.address} ${n.builder ?? ''}`.includes(q))
    ),
    today
  );
  const favs = getFavorites();

  document.getElementById('list-body').innerHTML = `
    <div class="region-tabs" role="tablist">
      ${tabs.map((t) => `<button role="tab" data-region="${esc(t.id)}" class="${t.id === region ? 'on' : ''}" aria-selected="${t.id === region}">${esc(t.label)} <span class="cnt">${t.count}</span></button>`).join('')}
    </div>
    ${
      kindChips.length > 1
        ? `<div class="chips">
            <button class="chip ${kind === 'all' ? 'on' : ''}" data-kind="all">전체 종류</button>
            ${kindChips.map((k) => `<button class="chip ${k === kind ? 'on' : ''}" data-kind="${k}">${esc(kindShort(k))}</button>`).join('')}
          </div>`
        : '<div style="height:12px"></div>'
    }
    <div class="segment">
      ${STATUS_FILTERS.map((s) => `<button data-status="${s}" class="${s === listState.status ? 'on' : ''}">${s === 'all' ? '전체' : STATUS_LABEL[s]} ${counts[s]}</button>`).join('')}
    </div>
    <p class="updated">${timeAgo(data.updatedAt)} 업데이트 · 12시간마다 새로 받아와요</p>
    ${
      list.length
        ? list
            .map((n, i) => noticeCard(n, { favorite: !!favs[n.key], isNew: isNew(n), href: href(n) }) + (i % AD_EVERY === AD_EVERY - 1 && i < list.length - 1 ? adHtml('list') : ''))
            .join('')
        : emptyState(
            icon.inbox(),
            '조건에 맞는 공고가 없어요',
            region === 'nation' ? '설정에서 받아볼 공고 종류를 더 골라 보세요.' : '위의 "전국" 탭에서 다른 지역 공고도 볼 수 있어요.'
          )
    }`;
  fillAds(document.getElementById('list-body'));
}

/** 공고 카드 몇 개마다 광고 한 칸 (애드센스를 켰을 때만) */
const AD_EVERY = 8;

function emptyState(ic, title, body) {
  return `<div class="empty"><div class="empty-icon">${ic}</div><h2>${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ''}</div>`;
}

// ── 찜 ───────────────────────────────────────────────────────
function renderFav() {
  const today = todayStr();
  const favs = sortNotices(Object.values(getFavorites()), today);
  if (!favs.length) {
    view.innerHTML = pushCardHtml() + emptyState(
      icon.star(false),
      '찜한 공고가 없어요',
      '공고 목록에서 ☆ 를 누르면 여기에 모아 드려요.'
    );
    return;
  }

  view.innerHTML = `
    ${todayApplyCard(favs, href)}
    ${pushCardHtml()}
    <div class="section-title">찜한 공고 ${favs.length}</div>
    ${favs.map((n) => noticeCard(n, { favorite: true, isNew: false, href: href(n) })).join('')}`;

}

// ── 찜 분석 ──────────────────────────────────────────────────
// 문장은 웹 빌드가 data/analysis/<공고>.json 으로 만들어 둔다 (scripts/analysis.ts)
const analysisCache = new Map();
function loadAnalysis(key) {
  if (!analysisCache.has(key)) {
    analysisCache.set(
      key,
      fetch(`data/analysis/${encodeURIComponent(key)}.json`, { cache: 'no-cache' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    );
  }
  return analysisCache.get(key);
}

function analysisHtml(a) {
  const hl = a.highlights.length ? `<div class="badges an-hl">${a.highlights.map((h) => `<span class="an-chip">${esc(h)}</span>`).join('')}</div>` : '';
  const sections = a.sections
    .map(
      (s) => `
      <div class="an-sec">
        <div class="an-sec-title">${esc(s.title)}</div>
        ${s.points
          .map(
            (p) => `
          <div class="an-point${p.tone ? ` ${p.tone}` : ''}">
            <span class="an-ic">${(icon[p.icon] ?? icon.chart)()}</span>
            <div><div class="an-title">${esc(p.title)}</div><div class="an-text">${esc(p.text)}</div>${
              /^https?:\/\//.test(p.url ?? '') ? `<a class="an-src" href="${esc(p.url)}" target="_blank" rel="noopener nofollow">${esc(p.urlLabel ?? '출처 보기')}</a>` : ''
            }</div>
          </div>`
          )
          .join('')}
        ${s.note ? `<p class="an-note">${esc(s.note)}</p>` : ''}
      </div>`
    )
    .join('');
  const sum = a.summary ? `<div class="an-summary"><span>한눈에 · 자동 요약</span><p>${esc(a.summary)}</p></div>` : '';
  return hl + sum + sections;
}

const ANALYSIS_SOURCE = '<p class="source">분석은 공공데이터·카카오 로컬 자료로 자동으로 만든 참고용이에요. 청약 전에 모집공고문과 현장을 꼭 확인하세요.</p>';

function analysisCardHtml(n) {
  return `
    <div class="an-card" data-an="${esc(n.key)}">
      <a class="an-head" href="${href(n)}">
        <div class="badges">${badge(typeLabel(n), CATEGORY_COLOR[n.category])}${badge(n.region, 'var(--sub)')}</div>
        <h3 class="an-name">${esc(n.name)}</h3>
      </a>
      ${(() => {
        const places = placesHtml(n);
        return places ? `<div class="an-sec"><div class="an-sec-title">내 장소까지</div>${places}</div>` : '';
      })()}
      <div class="an-body"><p class="hint">분석을 불러오는 중…</p></div>
    </div>`;
}

/** 카드 자리에 분석을 채운다 (문장은 빌드가 만든 data/analysis/<공고>.json) */
function fillAnalysis(n) {
  fillRoutes([...view.querySelectorAll('[data-an]')].find((el) => el.dataset.an === n.key), n);
  loadAnalysis(n.key).then((a) => {
    const body = [...view.querySelectorAll('[data-an]')].find((el) => el.dataset.an === n.key)?.querySelector('.an-body');
    if (!body) return;
    body.innerHTML = a ? analysisHtml(a) : '<p class="hint">이 공고는 분석 자료가 없어요. 공고 목록에서 빠진 공고일 수 있어요.</p>';
  });
}

function renderAnalysis() {
  const favs = sortNotices(Object.values(getFavorites()), todayStr());
  if (!favs.length) {
    view.innerHTML = emptyState(icon.chart(), '찜한 공고가 없어요', '공고를 찜하면 지하철역·학교·시세·경쟁률·자금을 분석해 드려요.\n공고 상세의 "해당지역 분석하기"로 하나씩 볼 수도 있어요.');
    return;
  }
  view.innerHTML = `<p class="updated">찜한 공고 ${favs.length}개 · 입지 · 가격 · 경쟁 · 자금 · 조건</p>` + favs.map(analysisCardHtml).join('') + ANALYSIS_SOURCE;
  favs.forEach(fillAnalysis);
}

/** 공고 상세의 "해당지역 분석하기": 찜하지 않은 공고도 하나만 */
function renderAnalysisOne(key) {
  const n = data.notices.find((x) => x.key === key) ?? getFavorites()[key];
  if (!n) {
    view.innerHTML = emptyState(icon.chart(), '공고를 찾을 수 없어요', '목록에서 내려간 공고일 수 있어요.');
    return;
  }
  const fav = !!getFavorites()[key];
  view.innerHTML = `
    <a class="an-back" href="${href(n)}">${icon.back()}<span>공고 상세로</span></a>
    ${analysisCardHtml(n)}
    <div class="btn-row" style="margin-top:4px">
      ${fav ? '<a class="btn ghost" href="#/analysis">찜한 공고 분석 모두 보기</a>' : `<button class="btn secondary" data-fav-analysis="${esc(n.key)}">찜하고 분석 탭에 모아 보기</button>`}
    </div>
    ${ANALYSIS_SOURCE}`;
  fillAnalysis(n);
}

// ── 설정 ─────────────────────────────────────────────────────
function saveSettings() {
  settingsStore.write(settings);
  renderSettings();
  updateFavCount();
  // 공고 종류·지역·가격·면적은 새 공고 알림 조건이기도 하다
  syncSubscription().catch(() => {});
}

const PLACE_LABELS = ['직장', '본가', '학교', '기타'];

function myPlacesHtml() {
  const { places, hourly } = placesStore.read();
  return `
    <div class="section-title">내 장소</div>
    <div class="card">
      ${places.map((p, i) => `<div class="place-item"><div><b>${esc(p.label)}</b><span>${esc(p.address)}</span></div><button class="link" data-place-del="${i}">삭제</button></div>`).join('')}
      ${
        places.length < 3
          ? `<form class="place-form" id="place-form">
              <select name="label" aria-label="장소 종류">${PLACE_LABELS.filter((l) => l === '기타' || !places.some((p) => p.label === l)).map((l) => `<option>${l}</option>`).join('')}</select>
              <input name="q" placeholder="주소나 건물 이름 (예: 여의도 IFC)" required autocomplete="off">
              <button class="btn secondary" type="submit">추가</button>
            </form>`
          : ''
      }
      <label class="hourly">내 시간 가치 (선택) <input type="number" id="hourly" min="0" step="1000" inputmode="numeric" value="${hourly || ''}" placeholder="예: 15000"> 원/시간</label>
      <p class="hint">공고마다 내 장소까지 거리와 출퇴근 시간을 보여 드려요. 직장·본가 주소는 이 기기에만 저장되고 어디로도 보내지 않아요.</p>
    </div>`;
}

function bindPlaceForm() {
  view.querySelector('#place-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const q = form.q.value.trim();
    if (!q) return;
    const button = form.querySelector('button');
    button.disabled = true;
    button.textContent = '찾는 중…';
    try {
      const hit = await findPlace(q);
      if (!hit) throw new Error('그 주소를 찾지 못했어요. 도로명 주소나 건물 이름으로 다시 넣어 보세요.');
      const store = placesStore.read();
      store.places.push({ label: form.label.value, address: hit.address, lat: hit.lat, lng: hit.lng });
      placesStore.write(store);
      renderSettings();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
      button.disabled = false;
      button.textContent = '추가';
    }
  });
  view.querySelector('#hourly')?.addEventListener('change', (e) => {
    const store = placesStore.read();
    store.hourly = Math.max(0, Number(e.target.value) || 0);
    placesStore.write(store);
  });
}

function alertConditionsHtml() {
  const on = settings.newNotice;
  const kindCount = settings.kinds.length;
  return `
    <div class="card" style="margin-top:10px">
      <div class="push-head"><b>조건에 맞는 새 공고 알림</b><button class="push-state ${on ? 'on' : ''}${on && !pushEnabled() ? ' idle' : ''}" data-alert-toggle aria-pressed="${on}">${on ? (pushEnabled() ? '켜짐' : '켜짐 · 대기') : '꺼짐'}</button></div>
      <p class="hint" style="margin-top:4px">찜하지 않아도, 위에서 고른 공고 종류(${kindCount}개)·관심 지역(${settings.regions.length ? settings.regions.map(esc).join('·') : '전국'})에 맞는 새 공고가 올라오면 알려 드려요.</p>
      <div class="cond-label">최대 분양가</div>
      <div class="chips wrap">${PRICE_OPTIONS.map(([v, label]) => `<button class="chip ${settings.maxPrice === v ? 'on' : ''}" data-max-price="${v}">${label}</button>`).join('')}</div>
      <div class="cond-label">전용면적</div>
      <div class="chips wrap">${AREA_OPTIONS.map(([v, label]) => `<button class="chip ${settings.area === v ? 'on' : ''}" data-area="${v}">${label}</button>`).join('')}</div>
      <p class="hint">주택형 가운데 하나라도 조건에 맞으면 알려요. ${pushEnabled() ? '' : '<b>위의 알림 켜기를 먼저 눌러야 받을 수 있어요.</b>'}</p>
    </div>`;
}

function renderSettings() {
  const kindLabel = (id) => data.kinds.find((k) => k.id === id)?.label ?? id;
  view.innerHTML = `
    <div class="section-title" style="margin-top:4px">받아볼 공고 종류</div>
    <div class="card">
      ${data.groups
        .map((g) => {
          const allOn = g.kinds.every((k) => settings.kinds.includes(k));
          return `
          <div class="group">
            <div class="group-head"><b>${esc(g.title)}</b><button data-group="${esc(g.title)}">${allOn ? '모두 끄기' : '모두 켜기'}</button></div>
            <div class="chips wrap">
              ${g.kinds.map((k) => `<button class="chip ${settings.kinds.includes(k) ? 'on' : ''}" data-set-kind="${k}">${esc(kindLabel(k))}</button>`).join('')}
            </div>
          </div>`;
        })
        .join('')}
      <p class="hint">고른 종류만 목록에 보여요.</p>
    </div>

    <div class="section-title">관심 지역 <button class="link" data-regions-clear>전국으로</button></div>
    <div class="card">
      <div class="chips wrap">
        ${data.regions.map((r) => `<button class="chip ${settings.regions.includes(r) ? 'on' : ''}" data-set-region="${esc(r)}">${esc(r)}</button>`).join('')}
      </div>
      <p class="hint">${
        settings.regions.length
          ? `공고 목록 위에 ${settings.regions.map(esc).join(' · ')} 탭이 생겨요. 고른 순서대로 보여요.`
          : '지역을 고르지 않으면 전국 공고를 한 번에 보여요.'
      }</p>
    </div>

    ${myPlacesHtml()}

    <div class="section-title">앱 설치</div>
    <div id="install-slot">${installCardHtml()}</div>

    <div class="section-title">알림 받기</div>
    ${pushCardHtml()}
    ${alertConditionsHtml()}
    <div class="card" style="margin-top:10px">
      <p class="info-line"><b>새 공고 소식</b> — RSS 리더에 <a href="feed.xml">새 공고 피드</a>를 등록하면 새로 올라온 공고를 받아볼 수 있어요.</p>
    </div>

    <div class="section-title">정보</div>
    <div class="card">
      <p class="info-line">자료: 한국부동산원 청약홈 분양정보 · 경쟁률 조회 서비스 (공공데이터포털). ${timeAgo(data.updatedAt)} 업데이트, 하루 두 번(아침·저녁) 새로 받아와요.</p>
      <p class="info-line">찜과 설정은 이 브라우저에 저장돼요. 알림을 켜면 알림을 보내는 데 필요한 것(이 기기의 알림 주소, 찜한 공고, 알림 조건)만 알림 서버(Firebase)에 저장되고, 알림을 끄면 지워져요.</p>
      <p class="info-line">청약 전에는 반드시 청약홈의 모집공고문 원문을 확인하세요.</p>
      <p class="info-line"><a href="privacy.html">개인정보처리방침</a></p>
    </div>`;
  bindPlaceForm();
}

// ── 이벤트 (위임) ─────────────────────────────────────────────
view.addEventListener('click', (e) => {
  const t = e.target.closest('button, a');
  if (!t) return;
  const d = t.dataset;

  if ('install' in d) {
    promptInstall().then(paintInstall);
    return;
  }
  if ('installHide' in d) {
    hideBanner();
    paintInstall();
    return;
  }

  if (d.fav) {
    e.preventDefault();
    e.stopPropagation();
    const n = data.notices.find((x) => x.key === d.fav) ?? getFavorites()[d.fav];
    if (!n) return;
    const on = toggleFavorite(n);
    syncSubscription().catch(() => {});
    t.outerHTML = `<button class="star-btn" data-fav="${esc(n.key)}" aria-label="${on ? '찜 해제' : '찜하기'}" aria-pressed="${on}">${icon.star(on)}</button>`;
    updateFavCount();
    if (currentTab() === 'fav') renderFav();
    return;
  }
  if (d.push) {
    handlePush(d.push, t);
    return;
  }
  if (d.favAnalysis) {
    const n = data.notices.find((x) => x.key === d.favAnalysis);
    if (n && !getFavorites()[n.key]) toggleFavorite(n);
    syncSubscription().catch(() => {});
    location.hash = '#/analysis';
    return;
  }
  if (t.matches('a.notice-card')) sessionStorage.setItem('cy.scroll', String(window.scrollY));

  if (d.region !== undefined) {
    listState.region = d.region;
    listState.kind = 'all';
  } else if (d.kind !== undefined) listState.kind = d.kind;
  else if (d.status !== undefined) listState.status = d.status;
  if (d.region !== undefined || d.kind !== undefined || d.status !== undefined) {
    saveListState();
    renderListBody();
    return;
  }

  if (d.setKind) {
    settings.kinds = settings.kinds.includes(d.setKind) ? settings.kinds.filter((k) => k !== d.setKind) : [...settings.kinds, d.setKind];
    saveSettings();
  } else if (d.group) {
    const g = data.groups.find((x) => x.title === d.group);
    const allOn = g.kinds.every((k) => settings.kinds.includes(k));
    settings.kinds = allOn ? settings.kinds.filter((k) => !g.kinds.includes(k)) : [...new Set([...settings.kinds, ...g.kinds])];
    saveSettings();
  } else if (d.setRegion) {
    settings.regions = settings.regions.includes(d.setRegion) ? settings.regions.filter((r) => r !== d.setRegion) : [...settings.regions, d.setRegion];
    saveSettings();
  } else if (d.regionsClear !== undefined) {
    settings.regions = [];
    saveSettings();
  } else if (d.placeDel !== undefined) {
    const store = placesStore.read();
    store.places.splice(Number(d.placeDel), 1);
    placesStore.write(store);
    renderSettings();
  } else if (d.alertToggle !== undefined) {
    settings.newNotice = !settings.newNotice;
    saveSettings();
  } else if (d.maxPrice !== undefined) {
    settings.maxPrice = Number(d.maxPrice);
    saveSettings();
  } else if (d.area !== undefined) {
    settings.area = d.area;
    saveSettings();
  }
});

async function handlePush(action, button) {
  if (action === 'on' && pushBusy()) return;
  const label = button.textContent;
  try {
    // 권한 묻기는 버튼이 disabled 되기 전에 클릭 직후 동기로 시작해야 브라우저가 막지 않는다
    const task =
      action === 'on'
        ? enablePush((text) => (button.textContent = text))
        : action === 'off'
          ? disablePush()
          : testNotification();
    button.disabled = true;
    await task;
  } catch (e) {
    if (action !== 'on') alert(e instanceof Error ? e.message : String(e));
  }
  button.textContent = label;
  render();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || pushBusy() || !('Notification' in window)) return;
  if (Notification.permission !== lastPerm && ['fav', 'settings', 'list'].includes(currentTab())) {
    render();
  }
});

window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  render();
});

/** 설치 상태가 바뀌면(설치 창이 준비됨·설치함) 목록 띠와 설정 카드만 다시 그린다 */
function paintInstall() {
  const slot = document.getElementById('install-slot');
  if (!slot) return;
  const tab = currentTab();
  if (tab === 'list') slot.innerHTML = installBannerHtml();
  else if (tab === 'settings') slot.innerHTML = installCardHtml();
}
onInstallChange(paintInstall);

// ── 시작 ─────────────────────────────────────────────────────
registerServiceWorker();
loadAnalytics();

for (const i of document.querySelectorAll('.tabbar [data-icon]')) {
  i.outerHTML = icon[i.dataset.icon](false);
}

fetch('data/notices.json', { cache: 'no-cache' })
  .then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  })
  .then((json) => {
    data = json;
    refreshFavorites(data.notices);
    render();
    syncDaily();
  })
  .catch(() => {
    view.innerHTML = emptyState(icon.inbox(), '공고를 불러오지 못했어요', '잠시 뒤 새로고침해 주세요.');
  });

