// 앱 설정. 앱 파일을 열어 보면 누구나 볼 수 있으므로 "공개용" 값만 넣는다 (비밀 키는 절대 넣지 않는다).
// 웹의 web/assets/config.js 와 같은 값이다.

/** 웹 사이트 주소. 공고 자료·지도·분석을 여기서 읽는다 (도메인을 바꾸면 같이 바꾼다) */
export const WEB_BASE = 'https://sj-gates.github.io/cheongyak-alarm';

/** 내 장소 → 공고 길찾기 (push/route/index.js 의 route) */
export const ROUTE_URL = 'https://asia-northeast3-cheongyak-alarm.cloudfunctions.net/route';

/** 푸시 알림 구독 저장 (push/route/index.js 의 subs) */
export const SUBS_URL = 'https://asia-northeast3-cheongyak-alarm.cloudfunctions.net/subs';

/** 서버 함수를 부를 때 붙이는 머리글. 앱에서 온 요청임을 알린다 (push/route/guard.js 의 APP_HEADER) */
export const API_HEADERS = { 'Content-Type': 'application/json', 'X-Cheongyak': 'app' };

export const PRIVACY_URL = `${WEB_BASE}/privacy.html`;
export const CONTACT_URL = 'https://github.com/sj-gates/cheongyak-alarm/issues';
