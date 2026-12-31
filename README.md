# 에코시티 보행신호 타이머

전주 에코시티(송천동·호성동)의 공식 횡단보도·신호등 데이터(전북특별자치도, 2021)와 OpenStreetMap 보완 지점을 **카카오맵** 위에 표시하는 정적 웹앱입니다.
공개 주소: <https://homy-ppd.github.io/eco-signal/>

## 구성
- `index.html` — 화면 (카카오맵 SDK `appkey=__KAKAO_JS_KEY__`, Supabase 설정 `__SUPABASE_URL__` · `__SUPABASE_ANON_KEY__` 자리표시자 포함)
- `app.js` — 지도·마커·클러스터러·타이머·보정/즐겨찾기(localStorage) + 로그인·실시간 공유·보정 기록(롤백) 로직
- `styles.css` — 모바일 우선 UI
- `data.json` — 공식 데이터 556개 횡단보도(보행신호 167 · 무신호 389), 신호등 그룹 66개, OSM 보완 10곳(횡단보도 7 · 신호등 3)
- `vendor/supabase.min.js` — supabase-js v2.121.0 UMD 번들 (MIT, jsDelivr에서 고정 버전으로 받아 둔 파일 — CDN 런타임 의존 없음)
- `supabase/schema.sql` — Supabase 테이블·RLS·트리거·Realtime·저장 RPC SQL
- `supabase/SETUP.md` — Supabase 연결 3단계 안내
- `.github/workflows/pages.yml` — GitHub Pages 배포. 배포 시 `KAKAO_JS_KEY`(`secrets.KAKAO_JS_KEY` → `vars.KAKAO_JS_KEY` → workflow_dispatch 입력 순서)를 `__KAKAO_JS_KEY__` 자리에 주입하고, `SUPABASE_URL`·`SUPABASE_ANON_KEY`(`secrets` → `vars` → workflow_dispatch 입력)가 있으면 함께 주입합니다. Supabase 값이 비어 있으면 자리표시자를 그대로 두고 로그인 없는 "내 폰에만 저장" 모드로 배포합니다.

## 로그인·실시간 협업 (feat/supabase-auth)
- **로그인 없는 방문자**: 모든 신호·타이머·즐겨찾기·보정 기록 보기 자유. 보정 저장(지금 초록/빨강 시작 · ±초 · 스톱워치 적용 · 되돌리기)을 누르면 로그인 모달이 뜨고, 모달에서 **"내 폰에만 임시로 테스트"** 를 고르면 공유 없이 이 기기에만 저장됩니다(배지에 `내 폰에만 임시 적용` 표시).
- **로그인(이메일+비밀번호, 닉네임)**: 상단 오른쪽 `로그인` → 가입/로그인. 다른 사용자에게 보이는 건 **닉네임뿐**이며 이메일은 공개 테이블에 저장하지 않습니다.
- **실시간 공유**: 저장하면 `save_signal_calibration` RPC가 `signal_edits`(이력) + `signal_states`(현재 값)를 한 번에 기록하고, 열려 있는 모든 화면이 Supabase Realtime으로 즉시 갱신되며 `방금 ○○님이 세병로 신호를 맞췄어요` 토스트가 뜹니다.
- **보정 기록 탭**: 하단 시트의 `보정 기록` 탭에서 최근 5건(누가 · 언제 · 초록/빨강/점멸 초)을 보고, 로그인한 사용자는 `이 값으로 되돌리기` 로 예전 값을 새 보정으로 복원할 수 있습니다.
- **도배 방지**: 같은 사용자가 같은 신호를 10초 안에 두 번 저장하면 DB 트리거가 거절합니다.

## 데이터 출처
- 전북특별자치도_횡단보도 현황 제공_20211221 (기준일 2021-09-30, 공공저작물 출처표시·상업적 이용금지 제2유형)
- 전북특별자치도_신호등 현황 공간정보_20211221 (기준일 2021-10-30, 동일 라이선스)
- OpenStreetMap 보완 © OpenStreetMap contributors (ODbL, 2026-12 현재)

## 솔직한 한계
- 공식 자료는 2021년 기준이며, 실시간 신호 주기·현시 정보는 공개되지 않습니다.
- 신호 초(초록 30초·빨강 75초)는 **예시값**입니다. 지도의 `신호 조정` 드로어에서 현장 실측(1탭 맞춤, ±초 보정, 스톱워치)으로 보정할 수 있습니다.
- Supabase가 연결되면 보정값은 로그인한 이웃과 실시간으로 공유되고, 연결 전(또는 로그아웃 임시 테스트)에는 사용자의 브라우저(localStorage)에만 저장됩니다.
- 무신호 횡단보도(공식 자료상 보행신호기 없음)와 보행등이 없는 신호등 그룹은 타이머를 표시하지 않습니다.
