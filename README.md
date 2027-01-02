# 청약알림 (휴대폰 앱 · 웹)

한국부동산원 청약홈 공공데이터로 **새 모집공고**와 **찜한 공고의 청약 일정**을 휴대폰 알림으로 받는 앱.
Expo(React Native)로 만들어 안드로이드·아이폰 공용이다.

## 기능

| 화면 | 내용 |
|---|---|
| 공고 | 오늘 접수하는 찜 공고 카드(청약하러 가기), 모집공고 목록 (접수중 → 접수예정 → 발표대기 → 마감 순), 지역 탭(전체·서울·경기·부산·전국), 종류·상태 필터, 검색, 당겨서 새로고침, NEW 표시 |
| 공고 상세 | 주소 지도(카카오맵·네이버지도로 열기), 접수일엔 **청약 접수하러 가기** 버튼(청약홈 청약신청 화면), 청약 일정표(특별공급 → 1순위 → 2순위 → 당첨자 발표 → 계약, D-day), 주택형별 분양가·세대수·특별공급 세부, 경쟁률(접수 시작 후), 당첨가점(발표 후, APT), 청약홈 모집공고 링크 |
| 찜 | 오늘 청약 접수 카드, 찜한 공고 목록, 예약된 알림 목록 |
| 설정 | 받아볼 공고 종류(APT 민영·국민·신혼희망타운, 무순위, 불법행위 재공급, 오피스텔 등), 관심 지역, 알림 조건(분양가·전용면적·특별공급), 전날/당일 알림, 내 장소, 알림 상태·테스트, 알림내역, 앱 정보(정부 공식 앱이 아니라는 안내 · 자료 출처) |

**알림 종류**
- 안드로이드 앱: 기기의 FCM 토큰 · 찜 · 조건을 Firestore `subscribers` 에 저장하고(`src/lib/push.ts`), 서버(`push/route`)가 매일 오전·밤 10시에 보낸다. 웹 푸시와 같은 코드·같은 시각이다.
- 서버에 저장하지 못한 동안(인터넷 끊김, 구글 플레이 서비스 없음, 아이폰)은 찜 일정을 휴대폰에 예약해 두고, 새 공고는 12시간마다 백그라운드 확인이 알린다.
- 찜 알림은 청약 접수일(특별공급 · 1순위 · 2순위 등)의 전날 밤 · 당일 오전 · 접수 마감일. 당첨자 발표·계약일은 알리지 않는다.

## 처음 실행

```bash
npm install
npx expo start
```

- 휴대폰에 **Expo Go** 앱(플레이스토어/앱스토어)을 설치하고, 터미널에 나온 QR 코드를 찍으면 바로 열린다 (PC와 휴대폰이 같은 와이파이).
- `npx expo start --web` 으로 PC 브라우저에서도 화면을 볼 수 있다 (알림·백그라운드는 휴대폰에서만).

## 인증키

1. data.go.kr 로그인 → 활용신청
   - `한국부동산원_청약홈 분양정보 조회 서비스` (필수)
   - `한국부동산원_청약홈 청약접수 경쟁률 및 특별공급 신청현황 조회 서비스` (경쟁률·당첨가점)
   - `국토교통부_아파트 매매 실거래가 자료` · `행정안전부_행정표준코드_법정동코드` (공고 상세의 주변 실거래가. 웹 빌드만 쓴다, 둘 다 자동승인)
2. 마이페이지 → 데이터활용 → Open API → 활용신청 현황 → 신청한 서비스 → **일반 인증키** 복사 (Encoding·Decoding 아무거나, 계정당 하나라 두 서비스 모두 같은 키)
3. 웹 빌드에만 쓴다: GitHub Secret `SERVICE_KEY`, 로컬은 `.env.local` 의 `EXPO_PUBLIC_SERVICE_KEY` (git 에 올라가지 않는다).

**앱에는 인증키가 없다.** 앱은 웹 빌드가 사이트에 올린 `data/app.json`(목록) · `data/detail/<공고>.json`(주택형·경쟁률·가점) · `nearby` · `analysis` 를 읽는다.
설치된 앱이 오래 쓰는 파일이므로 모양을 바꿀 때 예전 칸을 없애지 않는다.

## 안드로이드에 설치 파일(APK)로 설치

Expo Go 없이 앱 아이콘으로 쓰려면 클라우드에서 APK를 빌드한다 (무료 Expo 계정 필요, PC에 안드로이드 SDK 불필요).

```bash
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview
```

빌드가 끝나면 나오는 링크/QR로 휴대폰에서 APK를 받아 설치한다.
설치 후 **설정 → 애플리케이션 → 청약알림 → 배터리 → 제한 없음**으로 두면 백그라운드 확인이 안정적이다 (특히 삼성).

아이폰은 Expo Go로 쓰거나, 설치 파일을 만들려면 Apple 개발자 계정이 필요하다.

## 웹 버전 (GitHub Pages)

`web/` 은 앱과 같은 디자인의 공개 웹 사이트다. 빌드 과정 없는 HTML/CSS/JS 이고,
공고 데이터는 GitHub Actions 가 12시간마다(한국 06:40·18:40) 받아서 만든다. 인증키는 GitHub Secret 에만 두므로 사이트 코드에 드러나지 않는다.

```
web/index.html          목록 · 찜 · 설정 (앱과 같은 3개 탭)
web/assets/             style.css, app.js(목록), detail.js(상세), common.js(공용)
web/r/*.html            지역별·무순위·이번 주·경쟁률 모음 (검색 유입용, scripts/landing.ts)
scripts/archive.ts      목록에서 내려간 공고의 경쟁률·가점 보관 (web/data/archive.json, 2년)
scripts/build-web.ts    공고 받아서 web/data/*.json, web/n/<공고>.html, sitemap·feed 생성
.github/workflows/web.yml  12시간마다 위 스크립트 실행 → GitHub Pages 배포
web/map.html            공고 위치 지도 (카카오맵, 키가 없으면 구글 지도)
web/sw.js · web/assets/push.js   웹 푸시 알림 받기 · 켜기/끄기
push/send.ts            찜한 공고 알림 보내기 (.github/workflows/push.yml)
```

- 공고 상세는 공고마다 미리 만든 정적 페이지(`web/n/…html`)라 검색에 잡힌다. `sitemap.xml`, `feed.xml`(RSS)도 같이 만든다. 모집공고 60일이 지나 목록에서 내려가도 경쟁률이 있으면 페이지를 2년 동안 남긴다.
- 상세 제목 아래 **주변 실거래가보다 약 ○ 낮아요/높아요** 는 분석 탭과 같은 계산(비교 단지 ㎡당 중간값)이다. 지은 지 10년 안팎 단지가 3곳 미만이거나 토지임대부·지분적립형이면 숨긴다 (`src/lib/nearby.ts` priceGap).
- 공유 버튼은 휴대폰의 공유 창(카톡·문자)을 열고, 공유 창이 없는 PC 에서는 링크를 복사한다.
- 찜·설정(받아볼 종류, 관심 지역)은 방문자 브라우저에만 저장된다.

**로컬에서 보기**
```bash
npm run build:web
```
```bash
npx serve web
```

**처음 배포할 때 (한 번만)**
1. GitHub 에 새 저장소를 만들고 이 프로젝트를 올린다 (무료 계정은 공개 저장소여야 Pages 를 쓸 수 있다. `.env.local` 은 올라가지 않는다).
2. 저장소 **Settings → Secrets and variables → Actions → New repository secret**: 이름 `SERVICE_KEY`, 값 = 인증키
3. **Settings → Pages → Source: GitHub Actions**
4. **Actions → 청약 데이터 갱신 · 웹 배포 → Run workflow** 로 첫 배포. 이후엔 12시간마다 자동.
5. (선택) 도메인: Settings → Pages → Custom domain 에 도메인을 넣고, **Variables** 에 `SITE_URL` = `https://도메인` 추가.

**찜 분석 탭** — 찜한 공고마다 입지(지하철역·학교·학원·병원·마트) · 가격(분양가 대 주변 시세) · 경쟁 · 자금 · 조건을 보여 준다.
문장은 웹 빌드(`scripts/analysis.ts`)가 `data/analysis/<공고>.json` 으로 만들고 웹·앱은 그대로 보여 주므로, 분석 내용을 바꿔도 앱을 다시 빌드할 필요가 없다.
입지는 카카오 로컬 API 를 쓴다: 카카오 디벨로퍼스 앱의 **REST API 키**를 GitHub Secret `KAKAO_REST_KEY` 에 (없으면 입지만 빠진다).

**지도 (카카오맵)** — `web/map.html` 이 주소를 카카오 지오코더로 찾아 보여 준다. 웹 상세와 앱 상세가 같이 쓴다.
카카오 디벨로퍼스에서 앱을 만들고 [카카오맵] 사용 설정을 켠 뒤, JavaScript 키에 `https://sj-gates.github.io` 를 등록하고
그 키를 `web/assets/config.js` 의 `KAKAO_JS_KEY` 에 넣는다. 비어 있으면 구글 지도로 보여 준다.

**웹 알림 (웹 푸시): 찜한 공고 접수일 + 조건에 맞는 새 공고**
- 찜 탭·설정 탭의 **알림 켜기** → 이 기기의 알림 주소, 찜한 공고 key, 새 공고 알림 조건(공고 종류·지역·최대 분양가·전용면적)만 `subs` 함수(`push/route/subs.js`)를 거쳐 Firebase Firestore(`subscribers`)에 저장한다. 함수가 출처·횟수·하루 한도·알림 주소를 검사한다(`push/route/guard.js`).
- 새 공고 알림: 지난 발송 뒤 새로 올라온 공고(웹 빌드의 firstSeen) 가운데 조건에 맞는 것을 보낸다. 어디까지 보냈는지는 `meta/push` 문서에 남긴다. 규칙을 바꾸면 `push/` 에서 `npx firebase-tools deploy --only firestore:rules --project cheongyak-alarm`.
- Firebase 예약 함수(`push/route/index.js`)가 매일 오전 10시(오늘 접수·오늘 마감)·밤 10시(내일 접수)에 보낸다. `.github/workflows/push.yml` 은 손으로 돌리는 시험용.
- 아이폰은 사파리에서 **홈 화면에 추가**한 뒤 그 아이콘으로 열어야 알림을 켤 수 있다 (iOS 16.4+). 안드로이드 크롬·PC 는 바로 된다.
- 설정 (한 번만)
  1. Firebase 콘솔에서 프로젝트 만들기 → Firestore Database 만들기(위치 asia-northeast3) → 규칙에 `push/firestore.rules` 붙여넣기
  2. 프로젝트 설정 → 내 앱에 웹 앱 추가 → 배포된 `subs` 함수 주소를 `web/assets/config.js` 의 `PUSH.subsUrl` · `web/sw.js` · `src/lib/config.ts` 에 넣기
  3. 프로젝트 설정 → 서비스 계정 → 새 비공개 키 생성 → JSON 내용 전체를 GitHub Secret `FIREBASE_SERVICE_ACCOUNT` 에
  4. `.env.push.local` 의 `VAPID_PRIVATE_KEY` 값을 GitHub Secret `VAPID_PRIVATE_KEY` 에 (공개 키는 이미 config.js 에 있다)
- 시험: Actions → 찜한 공고 웹 알림 → Run workflow (dry_run 을 켜면 보내지 않고 누구에게 무엇을 보낼지만 출력)

**예약 실행 유지** — 공개 저장소는 60일 동안 커밋이 없으면 GitHub 이 예약 실행을 끈다.
`.github/workflows/keepalive.yml` 이 매주 확인해서 마지막 커밋이 40일 넘었을 때만 빈 커밋을 남긴다.
그런 커밋이 생긴 뒤 PC 에서 올릴 땐 `git pull` 을 먼저 한다.

## 알아둘 점

- 백그라운드 확인(서버 알림이 안 될 때의 대비책)은 실제 실행 시각을 휴대폰(배터리·네트워크)이 정한다. 아이폰은 특히 불규칙하다.
- 아이폰은 앱당 예약 알림이 64개까지라 가까운 일정부터 60개만 잡고, 조회할 때마다 다음 일정으로 채운다.
- 조회 범위는 최근 60일 모집공고. 하루 호출 한도(개발계정 4만 건)에 비해 훨씬 적게 쓴다.
- 공고 상세의 **잔금대출 예상**은 분양가 × LTV 에 주택가격별 최대한도를 씌운 참고값이다. 대출 규제나 규제지역이 바뀌면 `src/lib/loan.ts` 의 기준만 고친다.
- **주변 실거래가**(국토부 실거래)와 **주변 청약 경쟁률**(최근 1년 APT 1순위)은 웹 빌드가 만들어 `data/nearby/<공고>.json` 으로 올리고, 앱 상세도 그 파일을 읽는다. 실거래가 API 활용신청 전에는 그 칸만 빠진다.
- 응답 항목은 공공데이터포털 명세(swagger) 기준으로 맞췄다. 실제 응답과 다른 항목이 있으면 `src/lib/normalize.ts` 만 고치면 된다.

## 구조

```
index.ts                 진입점 (백그라운드 작업을 먼저 등록)
src/app/                 화면 (Expo Router)
  (tabs)/index.tsx       공고 목록
  (tabs)/favorites.tsx   찜 · 예약된 알림
  (tabs)/settings.tsx    설정 · 알림 테스트 · 알림내역
  notice/[key].tsx       공고 상세
src/lib/
  config.ts              앱 설정 (사이트·길찾기·Firebase 주소. 공개용 값만)
  site.ts                사이트에서 공고 자료 읽기
  push.ts                서버 알림 구독(FCM) + 휴대폰 예약 알림 맞추기
  places.ts              내 장소 · 길찾기
  api.ts                 청약홈 API 호출 (웹 빌드만 쓴다)
  normalize.ts           5가지 공고 응답 → 하나의 Notice 형식, 일정표 만들기
  filters.ts             상태 판정, 지역·분양가·면적·특별공급 조건
  check.ts               새 공고 확인 (백그라운드·새로고침 공용), 중복 알림 방지
  alertPlan.ts           찜한 공고 → 전날/당일/마감 알림 계획
  applyhome.ts           오늘 접수 판정, 청약홈 청약신청 주소, 지도 주소
  address.ts             공급위치 주소 → 지도 검색용 주소 (번지·도로명만 남김)
  notifications.ts       알림 권한 · 채널 · 즉시/예약 알림
  background.ts          주기적 백그라운드 확인 등록
  storage.ts             설정 · 찜 · 본 공고 · 알림내역 저장
  store.tsx              화면 공용 상태
```

검사: `npm run typecheck`, `npm run lint`, `npx expo-doctor`
