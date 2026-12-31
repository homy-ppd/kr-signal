# 에코시티 보행신호 타이머

전주 에코시티(송천동·호성동)의 공식 횡단보도·신호등 데이터(전북특별자치도, 2021)와 OpenStreetMap 보완 지점을 **카카오맵** 위에 표시하는 정적 웹앱입니다.
공개 주소: <https://homy-ppd.github.io/eco-signal/>

## 구성
- `index.html` — 화면 (카카오맵 SDK `appkey=__KAKAO_JS_KEY__` 자리표시자 포함)
- `app.js` — 지도·마커·클러스터러·타이머·보정/즐겨찾기(localStorage) 로직
- `styles.css` — 모바일 우선 UI
- `data.json` — 공식 데이터 556개 횡단보도(보행신호 167 · 무신호 389), 신호등 그룹 66개, OSM 보완 10곳(횡단보도 7 · 신호등 3)
- `.github/workflows/pages.yml` — GitHub Pages 배포. 배포 시 `KAKAO_JS_KEY`(`secrets.KAKAO_JS_KEY` → `vars.KAKAO_JS_KEY` → workflow_dispatch 입력 `kakao_js_key` 순서)를 `index.html`의 `__KAKAO_JS_KEY__` 자리에 주입합니다. 키가 비어 있으면 빌드가 실패합니다.

## 데이터 출처
- 전북특별자치도_횡단보도 현황 제공_20211221 (기준일 2021-09-30, 공공저작물 출처표시·상업적 이용금지 제2유형)
- 전북특별자치도_신호등 현황 공간정보_20211221 (기준일 2021-10-30, 동일 라이선스)
- OpenStreetMap 보완 © OpenStreetMap contributors (ODbL, 2026-12 현재)

## 솔직한 한계
- 공식 자료는 2021년 기준이며, 실시간 신호 주기·현시 정보는 공개되지 않습니다.
- 신호 초(초록 30초·빨강 75초)는 **예시값**입니다. 지도의 `신호 조정` 드로어에서 현장 실측(1탭 맞춤, ±초 보정, 스톱워치)으로 보정할 수 있으며, 보정값은 사용자의 브라우저(localStorage)에만 저장됩니다.
- 무신호 횡단보도(공식 자료상 보행신호기 없음)와 보행등이 없는 신호등 그룹은 타이머를 표시하지 않습니다.
