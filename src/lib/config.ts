// 앱 설정. 앱 파일을 열어 보면 누구나 볼 수 있으므로 "공개용" 값만 넣는다 (비밀 키는 절대 넣지 않는다).
// 웹의 web/assets/config.js 와 같은 값이다.

/** 웹 사이트 주소. 공고 자료·지도·분석을 여기서 읽는다 (도메인을 바꾸면 같이 바꾼다) */
export const WEB_BASE = 'https://sj-gates.github.io/cheongyak-alarm';

/** 내 장소 → 공고 길찾기 (push/route/index.js 의 route) */
export const ROUTE_URL = 'https://asia-northeast3-cheongyak-alarm.cloudfunctions.net/route';

/** 푸시 알림 구독을 저장하는 Firestore. 자기 기기 문서만 쓸 수 있게 규칙(push/firestore.rules)으로 막혀 있다 */
export const FIREBASE = {
  projectId: 'cheongyak-alarm',
  apiKey: 'AIzaSyDuQgFbSrR58b_QqAUUCN-HGbTnkzEgd5M',
};

export const PRIVACY_URL = `${WEB_BASE}/privacy.html`;
export const CONTACT_URL = 'https://github.com/sj-gates/cheongyak-alarm/issues';
