/* 초록불 지도 — 전국 보행신호 지도 (정적 웹앱)
 * 데이터: data.go.kr 전국횡단보도표준데이터(15028201) · 전국신호등표준데이터(15028198)
 *        + 전북 전주시 덕진구 보완 자료(전북 2021 + OSM 보완, data/eco-legacy.json)
 * 지도: Kakao Maps SDK (appkey 자리표시자는 배포 시 주입) · 360° 회전 스테이지
 * 저장: Supabase(설정 시) 또는 로컬 미리보기(내 폰 저장)
 */
(function () {
  'use strict';

  /* ─────────── 상수 ─────────── */
  var DEFAULT_GREEN = 30, DEFAULT_RED = 75;
  var LIMITS = { green: [5, 180], red: [5, 300], warn: [0, 30], total: [20, 360] };
  var BASE_ANCHOR = Date.parse('2026-01-01T00:00:00+09:00');
  var KOREA_CENTER = { lat: 36.25, lon: 127.75 };
  var KOREA_LEVEL = 12;
  var LOCK_STALE_MS = 45000;      // (데모) 실시간 API 응답이 45초 넘게 끊기면 '연동 지연'
  var LIVE_STALE_MS = 60000;      // 실시간 신호(Worker) 응답·값이 60초 넘게 오래되면 '연동 지연'
  var LIVE_POLL_MS = 15000;       // Worker 캐시(20초)보다 짧게 폴링해 체감 지연 최소화
  var LIVE_FETCH_TIMEOUT_MS = 8000;
  var SEOUL_PED_POLL_MS = 10000;  // 서울 T-Data 보행신호: Worker 캐시(10초)와 같은 주기로 '보고 있는 1곳만' 조회
  var SEOUL_PED_DAILY_MAX = 500;  // 이 기기의 하루 최대 서울 보행신호 요청 수(개발계정 1,000회/일 한도 보호)
  var SEOUL_PED_LS = 'kr_seoulped_calls';
  /* 초록불 도우미 AI(Workers AI /api/ai/help) — 무료 · 과도한 호출 방지 상한 */
  var AI_HELP_DAILY_MAX = 30;     // 기기당 하루 AI 질문 상한(localStorage)
  var AI_HELP_COOLDOWN_MS = 3000; // 연타 방지 3초 쿨다운
  var AI_HELP_TIMEOUT_MS = 15000; // Workers AI 응답 대기 상한
  var AI_HELP_MAX_MSG = 300;      // Worker message 상한(≤300자)
  var AI_HELP_MAX_CTX = 2000;     // Worker context 상한(≤2,000자)
  var AI_HELP_TURNS = 4;          // Worker history 최근 4턴
  var AI_HELP_LS = 'kr_ai_help';
  /* ─────────── 업데이트 소식(What's New) · 신규 온보딩 가이드 ───────────
     · 추후 업데이트할 때는 APP_VERSION 과 CHANGELOG 맨 앞 항목만 바꾸면
       이전 버전을 본 기존 사용자에게 자동으로 「업데이트 소식」이 뜬다.
     · 저장은 localStorage 뿐(DB 변경 0): kr_seen_app_ver · kr_onboarding_done · kr_onboarding_done_<uid> */
  var APP_VERSION = '2027.01.07';
  /* 초록이 마스코트(128px WebP data URI) — pages.yml 이 index.html·app.js·styles.css·data.json 만 복사하므로 인라인한다 */
  var CHOROKI_AVA = 'data:image/webp;base64,UklGRr4GAABXRUJQVlA4ILIGAAAQIwCdASqAAIAAPlUkjkSjoiEXSsV8OAVEsQBnkwm/quzS5v6f8nObK6C8Jc32gHrg/Y/cV8I/WN4qPTS8w/7Q/pz7wfos/Jn3AP2m6zv0AP2A9Mr9zvhQ/uH+19J/VLWfci1ubl1cMdK/M08iX1fwKkWJLC+2CaHEcm/b3Jc1y0xCLbgZZFcZB/YOnH2vretGqQB1sEMN9i/LahVvMJRjYXuHiS6tvEQ38o79PC6jkPnP0V9JvCA7VW6raSwqpDNcestLfEGAQ8Vek4ZGTI4LJxQ77qXrRi1SCTH0Xf/kCVceb2IkJXT4Lg9mP7lVJjDtbZo9mvcxv+yMosT2/g3r9FLedpsMsSBi5l3zhTXwwmPWbo/S9PKvOcCbLWACAWcAAP79VCurbjE8ZbSE1uojQoQCickxhvnxt9lHTv4M6LJNO0qh7+weQfbjDu27bQLo+O4UGZEe4cOZUUNLJinIh8wukid7zciVewRLI1yFrgvLYv/P51zokl3s4GmoYU9wubWB43r6B7twvNCYZ9eWi3VoTFXNi7cf/iCiaAv4CAgEmUz1avTs0xG5vt7NZ/1DxDy112VDE6nmGDoDx9F8eBe+HuqJmuxwrdhmWUg0t5DmVuOgR7gMeusCYwDThmqPl2L5R3obxtCy4a/vF6j8e49iRTqzh732W92f/RBNi8v8m5WEzzKp1N89od7a8Az6LznMBD6xXEWJ5k3UzCY6fW1dW64cA86NJW86JT/5q1lbrkAewHd/am+IN1c1lYXvz/ioM52/Li3K29lPoF+EV7W7jFAnNCbbb2JH2kCwVZ171yrlr0TeaNi6Ht0NldonyOrZVwigl9iwMZkA+EtK6oQAZD6tPUwq8Zb8iyxqQxW45ogmvZpASs047d3zSUotW8SB3ovysJ89SBdo5F8Wi7L+YnIlN9B+uCwGtUFAN38CBEu5GGLs4q+L53VnrU92MZ2ScwyYlYfSPvpsTQkQ0LwdHsIuxvfeIeaPci94RqJqzb6OYh3NO1uAwvrhYfb/YDd1JlxarlKV1NXEHQjS+KaYVmMmwM7NiilVg88edyMrm+4b4I5161JPEUqWI8xmv5c0ffbjO/O3PTKVqsogILA72P5SO07yjBxYgMD2UeNV2oxg1itCT+gdDmtqJ4TgXYX5OyhKBrj+mNUKmKYmHQML9HroannID7PECu3SYwc7YpySMfmdZzYkGwtfZOcxmMBq6uNw+0DAn/Od/uyPsr///LKT+/PCbeMXTTPI2grBLpKrGGd/TKQ9/+JKsrjlB6o962cLZnGhS5SieOT/DXbz4aOCQekdt8sJUPFSlC5+gVZ3ZA6/DWebJQ7sa5o+amWFDkHxYZKew2861j4JPo7bG5Q+LEGOoYlQQFACRAYLfzMGfY+utWVLGVxEFRVygTh2sTcx5bWQFk++YGff5QSjIqJiKnUBZU8nv0LH3IuBnUOyt9v2v6MfAP//l/p/fTxxD4KBl+xBO//Od/uQuvNj8gawt3YC8JWve2rJf3Y6TRUPoSDYMYAjcnPug5TJjHz/Y1rk3YUB5+x9zFtxoWrwDtut6Cbc8n/9JkyIDHIj+nGQvbCw/jkTagUyxjBw1xKWVTZBXyAAy+4vDd382cfzdDdjwVogqxbw7FZGHLD4mX/OHEyEoDDzWVGfhHspmLvJsWhpV6z54nEC+JEOun2a6BkXVVP950lS0grd7uziB+f323qa6/2koEWof1hxX+egsiiNBCXXiPd4ZQ5B/wc0SzxHwaw4wYNHkY13cLzz8F27fAw3sax22Rqq2t01QHIEksGIzouJCNYDhNZNpyc7YYIwVfcUHa60nByEWUxXpMhTD2IYucCbsawVvEQ2+Iso/CFZVFufQ9bAs/O5PLw7uKLDv1SrnwcfnK7WiaMiDkKEmXYNrdA9WDaEer4hzIAR9Evk3Z5/NYf7tiSUfNlV0iN6vMhaaxyKUQKJhzqDXiT44JvmEPJXVJe2EdLss45gI+dOvnLpPe017YIc/nl6/F6CxpZO+bVrpnBPV/8IorlPr+1p+SNWbj66pKH8Loj64Wg/m1kHY+gKJ7eSDiSHTJgoGdDs6JZmmG6Re0YtUhMtSYzqkmcP75EkBRpyip73wToDTmilTa6UcW3fL15B6cdx6wquA+6APErsoRbjbY8Oh9ROFxZVNGOpQT9OgYN36P7CxX9jCklrfj6PbFvlm9Nnbj3hfGrGZBT6s9Fr9I4kvP7tvKLSPWwirKoVSPaxQjI3tlko8NEWGpVN4yTdWyoRVHW76RjJCmIDqwAA';
  var CHANGELOG = [
    {
      ver: '2027.01.07', title: '초록이 마스코트 · 1초 출발 비교 · 극악 신호등 성적표 · 1탭 돌발 제보',
      items: [
        { ico: '🤖', title: '초록이 마스코트 — 도우미 · 1초 출발 카드 · 한 줄 브리핑', desc: '초록불 도우미 버튼과 채팅, 지도 위 1초 출발 카드에 마스코트 「초록이」가 함께해요. 내 길에서는 실제 날씨와 신호 값으로 「초록이 한 줄 브리핑」을 보여 드려요.', go: 'trips', goLabel: '내 길 열기' },
        { ico: '⚖️', title: '지금 vs 최적 출발 — 1초 비교 카드', desc: '지도 홈 위쪽에서 「지금 출발」과 「K초 뒤 출발(추천)」의 예상 신호 대기를 나란히 비교해요. 절약되는 초까지 한눈에 보여요.', go: 'map', goLabel: '지도 보기' },
        { ico: '🔥', title: '우리 동네 극악 신호등 성적표 TOP 5', desc: '지금 불러온 지역에서 빨강 대기 시간이 가장 긴 보행신호 5곳을 뽑아 보여 드려요. 누르면 그 신호로 이동하고, 공유를 누르면 한 줄 문구가 복사돼요.', go: 'map', goLabel: '지도 보기' },
        { ico: '🚨', title: '길 위 1탭 돌발 제보 — 신호 고장 · 공사 중 · 빙판·미끄럼', desc: '길 안내 HUD와 내 길 상세에서 돌발 상황을 한 번 눌러 문의 양식에 채워 넣어요. 자동으로 접수되지 않으니 확인 후 접수하기를 눌러 주세요.', go: 'trips', goLabel: '내 길 열기' }
      ]
    },
    {
      ver: '2027.01.06', title: '7일 출석 도장판 · 주간 3칸 미션 · 연속 초록불 콤보',
      items: [
        { ico: '📅', title: '7일 출석 도장판 — 매일 +5 P, 3일 +20 P · 7일 +50 P', desc: 'MY 탭 위쪽과 꾸미기 상점에서 매일 한 번 「오늘 출석하고 +5 P 받기」를 누르면 도장이 찍혀요. 3일차·7일차엔 보너스가 함께 들어오고, 7칸을 다 채우면 다음 날 새 도장판으로 이어져요.', go: 'my', goLabel: 'MY 열기' },
        { ico: '✅', title: '주간 3칸 미션 — 올클리어 보너스 +30 P', desc: '월요일부터 일요일까지 ① 출석 체크 ② 내 길 · 그린 웨이브 안내 1회 ③ 신호 실측·보정 1회를 모두 채우면 올클리어 보너스 +30 P를 받아요. 주 1회만 지급돼요.', go: 'my', goLabel: 'MY 열기' },
        { ico: '🔥', title: '연속 초록불 콤보 — 대기 없이 쭉쭉', desc: '내 길 · 그린 웨이브 안내 중 초록불(5초 이상 남음)을 대기 없이 연달아 통과하면 HUD에 「2연속 초록불!」 배지와 토스트가 떠요. 최고 연속 기록은 이 기기의 MY 아낀 시간 카드에 남아요.', go: 'trips', goLabel: '내 길 열기' }
      ]
    },
    {
      ver: '2027.01.05', title: '아낀 시간 리포트 · 왕큰 신호등 시계 · 확인 전 신호 미션',
      items: [
        { ico: '⏱️', title: '초록불에서 아낀 시간 리포트 + 한 장 공유 카드', desc: '내 길 그린 웨이브 출발 안내와 초록불 통과로 아낀 대기 시간을 이 기기에 모아 “이번 주 아낀 시간 N분 M초”로 보여 드려요. 한 장 카드 이미지로 저장하거나 공유할 수 있어요. 기록이 없을 땐 0초부터 정직하게 시작해요.', go: 'my', goLabel: 'MY 열기' },
        { ico: '🔆', title: '왕큰 신호등 시계 — 밤·눈·비에도 한눈에', desc: '신호 상세나 길 안내 HUD의 「⏱ 크게 보기」를 누르면 화면 가득 초대형 남은 초를 보여 드려요. 화면 꺼짐 방지(Wake Lock)를 시도하고 실시간·보정됨·예시 배지를 크게 표시해요.', go: 'map', goLabel: '지도 보기' },
        { ico: '🎯', title: '우리 동네 확인 전 신호 미니 미션', desc: '근처에 아직 확인 전인 보행신호 1곳을 골라 재면 초록 P +20 보너스와 동네 정복률 UP! 하루 1회, 같은 신호는 24시간 쿨다운이에요.', go: 'map', goLabel: '지도 보기' }
      ]
    },
    {
      ver: '2027.01.04', title: '초록 P 포인트 · 꾸미기 상점 · 우리 동네 정복률',
      items: [
        { ico: '💚', title: '초록 P — 참여할수록 쌓이는 포인트', desc: '신호 실측 +10 P · 현장 제보 +5 P · 내 길 첫 안내 +10 P · 3일/7일 연속 출석 보너스! 같은 신호 24시간 쿨다운과 하루 상한으로 어뷰징을 막아요.', go: 'my', goLabel: 'MY 열기' },
        { ico: '🛍️', title: '꾸미기 상점 — 프로필 스킨·배경·칭호', desc: '모은 초록 P로 네온 민트·레트로 앰버·황금 신호등 스킨, 밤하늘 네이비·눈 오는 겨울·벚꽃 핑크 배경, 동네 신호 수호자·초록불 장인 칭호를 사서 MY 프로필 카드에 바로 장착해요.', go: 'my', goLabel: 'MY 열기' },
        { ico: '🎟️', title: '쿠폰 교환소 (제휴 준비 중)', desc: '추후 지역·브랜드 제휴 및 광고 수익이 생기면 실물 기프티콘 교환이 열려요. 지금은 꾸미기 아이템으로 먼저 즐겨 주세요!', go: 'my', goLabel: 'MY 열기' },
        { ico: '🗺️', title: '우리 동네 정복률 게이지', desc: '지도 홈에서 지금 불러온 지역의 신호 중 실측·실시간으로 확인된 비율을 보여줘요. 아직 확인 전인 신호를 재면 +10 P와 함께 정복률이 올라가요!', go: 'map', goLabel: '지도 보기' }
      ]
    },
    {
      ver: '2027.01.03', title: '오늘의 보행 리포트 · 고정 신호 핀 · 1탭 제보',
      items: [
        { ico: '📊', title: '오늘의 보행 리포트 & 연속 출석 스트릭', desc: '내 길 안내를 시작하고 초록불을 통과할 때마다 연속 일수·이번 주 안내·아낀 대기 시간이 자동으로 쌓여요.', go: 'my', goLabel: 'MY 열기' },
        { ico: '📌', title: '자주 건너는 신호 1초 핀 카드 (최대 3개)', desc: '자주 건너는 신호를 고정하면 지도 상단에서 남은 초를 바로 보고, 눌러서 상세로 이동할 수 있어요.', go: 'map', goLabel: '지도 보기' },
        { ico: '📝', title: '상세 시트 1탭 오류·변동 제보', desc: '‘실측이랑 달라요’·‘여기 신호 없음’을 누르면 유형·신호 ID·지역이 채워진 문의창이 열려요.', go: 'map', goLabel: '지도 보기' }
      ]
    },
    {
      ver: '2027.01.02', title: '실제 도로 길안내 · 커뮤니티 · 내 문의',
      items: [
        { ico: '🛣️', title: '실제 도로 보행 길안내 & AI 길 추천', desc: '건물을 가로지르지 않는 진짜 도보 경로와 후보 비교, AI 추천까지 알려 드려요.', go: 'trips', goLabel: '내 길 열기' },
        { ico: '🌦️', title: '날씨 연동 자동 속도 보정 & 1초 출발 카드', desc: '눈·비·한파엔 걸음 속도를 자동 보정하고, 언제 나가면 좋을지 1초 카드로 알려 드려요.', go: 'trips', goLabel: '내 길 열기' },
        { ico: '🔊', title: '음성·진동 코칭 HUD', desc: '폰을 안 보고 걸어도 60m 앞과 신호 전환 5초 전을 음성·진동으로 알려 드려요.', go: 'trips', goLabel: '내 길 열기' },
        { ico: '🤝', title: '신뢰 회원 · 활동 배지 · 친구 추가 · 길/한시적 위치 공유', desc: '친구 코드로 친구를 맺고 내 길과 잠깐의 위치를 안전하게 나눠요.', go: 'my', goLabel: 'MY 열기' },
        { ico: '💬', title: '내 문의 수정·삭제 · 운영팀 답장 실시간 알림', desc: '보낸 문의를 직접 고치고 지우고, 답장이 오면 빨간 배지로 바로 알려 드려요.', go: 'tickets', goLabel: '내 문의 보기' }
      ]
    },
    {
      ver: '2027.01.01', title: '전국 보행신호 지도 개편',
      items: [
        { ico: '🗺️', title: '전국 16개 시도 · 253개 지역', desc: '', go: 'map', goLabel: '지도 보기' },
        { ico: '🔎', title: '4칩 필터 · 신호 코드 검색 · 지번 배지', desc: '', go: 'map', goLabel: '지도 보기' }
      ]
    },
    {
      ver: '2026.12.31', title: '실시간 연동 · 측정 도우미',
      items: [
        { ico: '🚦', title: '서울 보행신호 실시간 연동 · 5초 전 알림', desc: '' },
        { ico: '🤖', title: '초록불 도우미 AI · 내 문의 접수', desc: '', go: 'assist', goLabel: '도우미 열기' }
      ]
    }
  ];
  /* 신호 수정·제보 같은 쓰기 작업은 로그인한 사람만 — 비로그인 저장을 막고 안내하는 문구 */
  var LOGIN_REQUIRED_MSG = '로그인해야 신호를 수정하고 모두에게 공유할 수 있어요';
  var LOCK_DEMO_FRESH_MS = 9000;  // 데모 신호의 마지막 수신 시각(로드 시점 기준)
  var LS = {
    profile: 'kr_profile', favs: 'kr_favs', cfg: 'kr_cfg_', cmt: 'kr_cmt_',
    act: 'kr_act', tickets: 'kr_tickets', reports: 'kr_crep_', meta: 'kr_sigmeta',
    posProp: 'kr_pos_prop', tkRead: 'kr_tk_read',
    seenVer: 'kr_seen_app_ver', obDone: 'kr_onboarding_done', obDoneUid: 'kr_onboarding_done_',
    wnMute: 'kr_whats_new_mute',
    walk: 'kr_walk_stats_v1', pins: 'kr_pinned_signals',
    savedTime: 'kr_saved_time_v1', mission: 'kr_mission_v1'
  };
  var VIS = { live: '#03C75A', stale: '#F59E0B', measured: '#03C75A', example: '#8B95A1', nosig: '#C4CCD4', demo: '#4E5968' };

  function clusterStyle(px, fs, fw, top, bottom) {
    return {
      minWidth: px + 'px', height: px + 'px', padding: '0 5px',
      background: 'linear-gradient(180deg,' + top + ',' + bottom + ')', color: '#ffffff', textAlign: 'center', lineHeight: px + 'px',
      borderRadius: '999px', fontSize: fs + 'px', fontWeight: fw,
      whiteSpace: 'nowrap', letterSpacing: '-.2px',
      fontVariantNumeric: 'tabular-nums', fontFamily: 'inherit',
      border: '1px solid rgba(255,255,255,.92)',
      boxShadow: '0 1px 2px rgba(0,0,0,.12), 0 3px 10px rgba(3,199,90,.26)',
      boxSizing: 'border-box',
      transform: 'rotate(var(--map-rot, 0deg))'
    };
  }
  var CLUSTER_STYLES = [
    clusterStyle(26, 10.5, 700, '#2ED47A', '#03C75A'),
    clusterStyle(28, 11, 700, '#03C75A', '#00B853'),
    clusterStyle(31, 11.5, 700, '#00B853', '#00A846'),
    clusterStyle(35, 12, 700, '#00A846', '#008A3A')
  ];

  /* ─────────── 유틸 ─────────── */
  function $(id) { return document.getElementById(id); }
  function ce(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function clearNode(e) { if (!e) return; while (e.firstChild) e.removeChild(e.firstChild); }
  function on(e, ev, fn, opt) { if (e) e.addEventListener(ev, fn, opt); }
  function escXml(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clampInt(v, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(v))); }
  function clampNum(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function fmtN(n) { return (n == null ? 0 : n).toLocaleString('ko-KR'); }
  function fmtCompact(n) {
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '만';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + '천';
    return String(n);
  }
  function fmtMMSS(ms) {
    var sec = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + pad2(s);
  }
  function fmtDur(ms) {
    var sec = Math.max(0, Math.ceil(ms / 1000));
    return sec >= 60 ? fmtMMSS(ms) : sec + '초';
  }
  function fmtDist(m) {
    if (m == null) return '';
    return m < 1000 ? Math.round(m) + 'm' : (m / 1000).toFixed(1) + 'km';
  }
  function haversine(lat1, lng1, lat2, lng2) {
    var R = 6371000, toR = Math.PI / 180;
    var dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function regionCleanLabel(r) {
    return r ? String(r.label || '').replace(/\s*\(실시간 데모\)/g, '').replace(/\s*\(시범\)/g, '').trim() : '';
  }
  function hashStr(s) {
    var h = 0; s = String(s);
    for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
    return Math.abs(h);
  }
  function fmtWhen(ts) {
    var d = new Date(ts), n = new Date();
    var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (same) return hm;
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm;
  }
  function fmtDateYmd(d) { return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()); }

  /* ─────────── 상태 ─────────── */
  var INDEX = null, REGIONS = [], REGION_BY_CODE = {};
  /* 주요 지역(featured) — 관리자 콘솔이 site_settings(key='featured_regions')에 저장한 시군구 코드.
     값이 없거나 아직 SQL 을 실행하지 않았으면 중립 기본 5개 도시(대전 유성구 · 경기 수원시 · 전북 군산시 · 울산 남구 · 서울 동작구)로 동작한다. */
  var FEATURED_DEFAULT = ['30200', '41110', '52130', '31140', '11590'];
  var FEATURED_MAX = 12;
  var featuredCodes = FEATURED_DEFAULT.slice();
  var featuredRequested = false;
  var SHARDS = {};                  // data.json 번들의 샤드 원본 (키: region.shard = 'shards/11590.json' · 'eco-legacy.json')
  var map = null, clusterer = null, mapReady = false;
  var shardCache = new Map();       // code -> shard { region, raw, items }
  var shardInflight = {};           // code -> Promise
  var shardFailed = {};             // code -> timestamp
  var markersByCode = {};           // code -> { markers:[], items:[] } (생성한 마커 묶음 캐시)
  var desiredCodes = [];            // 샤드 모드에서 지금 화면에 보여야 할 지역 코드
  var itemById = {};                // id -> item (파싱된 모든 항목)
  var activeMarkers = [], activeItems = [];
  var activeIds = {};               // id -> 1 (activeItems 와 같은 집합 · 차분 계산용)
  var bubbles = [];                 // 개요 지역 버블 마커
  var bubbleMap = {};               // code -> { marker, svgKey }
  var bubbleSig = '';               // 마지막 개요 버블 배치 서명 (같으면 재생성 생략)
  var bubbleSvgCache = {};          // code -> { svg, w, h, uri, label, total }
  var viewMode = 'none';            // 'overview' | 'shards' | 'none'
  var viewSeq = 0, viewTimer = 0;
  var nearDirty = true, nearSig = '';   // 내 주변 목록: 숨김 중 변경 표시 · 같은 내용 재렌더 방지
  var hudPickKey = '', hudPickId = null;
  /* 도보 판정 · 5초 전 알림 · 공유 딥링크 */
  var alertOn = false, alertForId = null, alertArmed = true, alertAudio = null;
  var walkJudgeSig = '', deepLinkHandled = false;
  var deepLinkState = { status: 'idle', id: '', region: '' };   // 공유 링크 처리 상태 (idle → pending → opened | not-found | coords)
  var deepLinkStartedAt = 0, deepLinkSeq = 0, deepLinkSyncUrl = false;
  /* 공유 링크로 열 때 확대 레벨. 클러스터러 minLevel=4 라서 L3 이면 클러스터에 묶이지 않고
     선택한 마커가 파란 테두리로 바로 보인다. (L3 ≈ 500m 뷰 · 시트 위 가시 영역에 마커가 온다) */
  var DEEP_LINK_LEVEL = 3;
  var geoFailCount = 0;
  var focusCode = null;             // 검색·칩으로 고른 지역(드래그 전까지 그 지역만)
  var markers = {};                 // active id -> marker (호환용)
  var imgCache = {};
  /* 1차 필터 칩(단일 선택): 전체 · 신호 있음 · 실시간 · 확인 전.
     내부 레이어 키(ped·sig·nosig·live·pedlive)는 그대로 두고, 칩 선택에 따라 조합만 맞춘다. */
  var FILTER_SETS = {
    all:     { ped: true,  sig: true,  nosig: true,  live: true,  pedlive: true },
    signals: { ped: true,  sig: true,  nosig: false, live: false, pedlive: false },
    live:    { ped: false, sig: false, nosig: false, live: true,  pedlive: true },
    check:   { ped: false, sig: false, nosig: true,  live: false, pedlive: false }
  };
  var FILTER_LABELS = { all: '전체', signals: '신호 있음', live: '실시간', check: '확인 전' };
  var filterKey = 'signals';
  var filt = { ped: true, sig: true, live: false, pedlive: false, nosig: false };
  var autoDemoFilter = false, autoDemoPrevKey = 'signals';   // 울산 연동 예시 지역 자동 전환 기억
  /* 위치 수정 제안(관리자 확인 대기 · 내 화면 미리보기) 상태 */
  var POS_MAX_MOVE_M = 500;
  var posMode = null, posOrigOv = null, posPinOv = null, posLine = null, posPrevOv = null, posSubmitting = false, posPinDrag = null;
  var favOnly = false;
  var favs = {};
  var profile = { nick: '', named: false };

  var selectedId = null, sheetOpen = false, sheetSnap = 'mid', sheetTab = 'info';
  var sheetMode = 'home', homeSeg = 'nation', nearFilter = 'near';
  var activeBottomTab = 'map', savedPrevTab = 'map';
  var lastDragEndAt = 0, lastMarkerClickAt = 0;
  var lastPos = null, lastPosAcc = null, meMarker = null, meOverlay = null, meCircle = null, meEl = null;
  var watchId = null, tracking = false, followMode = false, geoBusy = false, geoWarnTimer = 0, geoWarned = false;
  /* 3단계 내 위치 버튼: off(중립) → follow(내 위치 · 북쪽 위) → heading(가는 방향 회전) */
  var locMode = 'off';
  var compassState = 'unknown';        // unknown | granted | denied | unavailable
  var compassEventsOn = false, compassLastAt = 0;
  var headingRaw = null, headingTarget = null, headingDeg = null, headingSource = null;
  var headingRaf = 0, headingFallbackShown = false, headingNoEventTimer = 0;
  var hudItemId = null, hudLastStage = '', hudLastState = '';
  var liveBannerHidden = false;
  var toastTimer = 0;
  var tickTimer = 0;
  var rotDeg = 0, rotAnimId = 0, rotDraggable = null;
  var rotWant = 0, rotRaf = 0, rotLabelDeg = null, rotPendingApply = false;   // 회전은 rAF당 1회만 반영
  var panDX = 0, panDY = 0, gestRaf = 0;             // 회전 상태 팬도 rAF로 합쳐서 1회 반영
  var markerLayer = null, rotEndTimer = 0;           // 역회전 CSS 변수를 마커 레이어에만 적용
  var stageEl = null, viewEl = null, touchPan = null, twistState = null, mouseDrag = null;
  var mapSky = false;
  var nearRenderToken = 0;

  /* 마법사 상태 (performance.now 단조 시계) */
  var wz = { step: 0, tGreen: 0, tBlink: 0, tRed: 0, skipped: false, done: null, msg: '', msgKind: '' };
  var wzTab = 'tap';
  var sheetDrag = null;

  /* 클라우드 */
  var CFG = { ready: false, url: '', key: '', libMissing: false, live: false };
  /* 실시간 차량신호 레이어 (Cloudflare Worker 프록시 · 행안부 15157604 울산광역시)
     meta[name=live-api-base] 가 비어 있거나 __LIVE_API_BASE__ 이면 꺼진 상태 = 기존 동작 그대로. */
  var LIVE = {
    enabled: false, base: '', items: [], byId: {}, markers: {}, mapById: {},
    loaded: false, loading: null, pollTimer: 0, pollInFlight: false, started: false,
    lastFetchAt: 0, lastError: '', failCount: 0, lastPayload: null,
    totalCount: 0, activeCount: 0, lastSweepAt: 0, regionNote: ''
  };
  /* 서울 T-Data 10381 실시간 보행신호 샘플(온디맨드)
     · 좌표·이름은 행안부 15157604 crsrd_map_info(서울 2,779곳)의 crsrdId=itstId 매핑을 그대로 쓴 실제 값이다.
     · 지도에는 씨앗(seed)만 먼저 띄우고, 실시간 값은 「지금 보고 있는 교차로 1곳」을 열 때만
       Worker /api/live/seoul?itstId=… 로 받아온다(일 1,000회 한도 보호). */
  var SEOUL_PED_SEEDS = [
    { itstId: '20386', name: '망원역(연등)', lat: 37.5568793, lon: 126.9093970 },
    { itstId: '3867', name: '망원우체국', lat: 37.5580539, lon: 126.9083109 },
    { itstId: '3849', name: '성산초교앞', lat: 37.5542351, lon: 126.9116469 },
    { itstId: '3863', name: '망원2주민센터입구', lat: 37.5611938, lon: 126.9054551 },
    { itstId: '3850', name: '홍익지구대', lat: 37.5518662, lon: 126.9124874 },
    { itstId: '3644', name: '경성고교입구', lat: 37.5603006, lon: 126.9162955 }
  ];
  var PED = {
    items: [], byId: {}, markers: {}, pollTimer: 0, pollInFlight: null,
    lastFetchAt: 0, lastError: '', failCount: 0, limitReached: false, started: false, loaded: false
  };
  function isVehicleLive(it) { return !!(it && it.vehicleLive); }
  function isPedLive(it) { return !!(it && it.pedLive); }
  var sb = null, auth = { user: null, nick: '' };
  var cloudRows = {};               // signal_states 최신 행 (id -> row) · 공개 읽기 + 실시간 구독
  var cloudChannel = null, cloudStatesRequested = false;
  var loginMode = 'in', loginBusy = false, loginSeq = 0;

  function readJson(key, fallback) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function writeJson(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }

  /* ─────────── 신호 계산 ─────────── */
  function blinkSecOf(green) {
    var v = Math.max(3, Math.min(10, Math.round(green * 0.30)));
    return Math.min(v, Math.max(1, Math.floor(green / 2)));
  }
  function stateAt(cfg, now) {
    var g = cfg.green * 1000, r = cfg.red * 1000, cyc = g + r;
    var t = ((now - cfg.anchorMs) % cyc + cyc) % cyc;
    var phase, remainMs;
    if (cfg.anchorPhase === 'green') {
      if (t < g) { phase = 'green'; remainMs = g - t; } else { phase = 'red'; remainMs = cyc - t; }
    } else {
      if (t < r) { phase = 'red'; remainMs = r - t; } else { phase = 'green'; remainMs = cyc - t; }
    }
    var bl = Math.max(1, Math.min(cfg.warnSec || blinkSecOf(cfg.green), Math.max(1, cfg.green - 1)));
    var stage = phase === 'red' ? 'red' : (remainMs <= bl * 1000 ? 'blink' : 'green');
    var toRedMs = stage === 'red' ? null : remainMs;
    var toGreenMs = stage === 'red' ? remainMs : remainMs + r;
    var toBlinkMs = stage === 'red' ? remainMs + Math.max(0, cfg.green - bl) * 1000
      : (stage === 'green' ? Math.max(0, remainMs - bl * 1000) : 0);
    return { phase: phase, stage: stage, remainMs: remainMs, blinkSec: bl, toRedMs: toRedMs, toGreenMs: toGreenMs, toBlinkMs: toBlinkMs };
  }

  /* ─────────── 데이터 파싱 ─────────── */
  function parseTimeStr(t) {
    if (!t) return null;
    var parts = String(t).split('+').map(function (x) { return parseInt(x, 10); }).filter(function (x) { return isFinite(x); });
    if (parts.length === 2 && parts[0] >= 5 && parts[1] >= 5) return { green: Math.min(180, parts[0]), red: Math.min(300, parts[1]), warn: 0 };
    if (parts.length === 3 && parts[0] >= 5 && parts[2] >= 5) return { green: Math.min(180, parts[0]), warn: Math.min(30, Math.max(1, parts[1])), red: Math.min(300, parts[2]) };
    return null;
  }

  function parseShard(region, raw) {
    var items = [];
    if (region.legacy) {
      (raw.crosswalks || []).forEach(function (c) {
        items.push({
          id: 'c-' + c.seq, type: 'cw', layer: c.ped ? 'ped' : 'nosig', locked: false, timer: !!c.ped,
          title: c.name || c.road || '횡단보도', road: c.road || '', jibun: c.jibun || '', lat: c.lat, lon: c.lon,
          flags: c.ped ? 1 : 0, kindName: c.type || '', width: c.widthM, length: c.lengthM, lanes: c.lanes,
          offGreen: 0, offRed: 0, time: '', baseDate: c.baseDate || '2021-09-30', region: region.code, osm: false
        });
      });
      (raw.signals || []).forEach(function (s) {
        var fl = (s.pedHeads > 0 ? 1 : 0) | (s.audibleSignal ? 2 : 0) | (s.pedPushButton ? 4 : 0) |
          (s.countdownTimer ? 8 : 0) | (s.nightBlink ? 16 : 0) | (s.vehicleHeads > 0 ? 64 : 0);
        items.push({
          id: 's-' + s.no, type: 'sg', layer: 'sig', locked: false, timer: s.pedHeads > 0,
          title: s.road || ('신호등 그룹 ' + s.no), road: s.road || '', jibun: s.jibun || '', lat: s.lat, lon: s.lon,
          flags: fl, veh: s.vehicleHeads || 0, ped: s.pedHeads || 0, other: 0, time: s.sequence || '',
          baseDate: s.baseDate || '2021-10-30', region: region.code, osm: false
        });
      });
      ((raw.osm && raw.osm.crosswalks) || []).forEach(function (o) {
        items.push({
          id: 'o-' + o.osmId, type: 'cw', layer: 'ped', locked: false, timer: true, osm: true,
          title: o.name || o.road || 'OSM 횡단보도', road: o.road || '', jibun: (o.road ? o.road + ' · ' : '') + 'OSM 신설 보완',
          lat: o.lat, lon: o.lon, flags: 1, width: 0, length: 0, lanes: 0, offGreen: 0, offRed: 0, time: '',
          baseDate: '2026-12 (OSM)', region: region.code
        });
      });
      ((raw.osm && raw.osm.signals) || []).forEach(function (o) {
        items.push({
          id: 'o-' + o.osmId, type: 'sg', layer: 'sig', locked: false, timer: true, osm: true,
          title: o.name || o.road || 'OSM 신호등', road: o.road || '', jibun: (o.road ? o.road + ' · ' : '') + 'OSM 신설 보완',
          lat: o.lat, lon: o.lon, flags: 1 | 64, veh: 1, ped: 1, other: 0, time: '',
          baseDate: '2026-12 (OSM)', region: region.code
        });
      });
      return items;
    }
    var roads = raw.roads || [], times = raw.times || [];
    /* 전국 공백 보강 자료(서울 T-GIS · OSM)는 ID 접두사로 출처를 구분한다.
       모든 지점에 각자의 기준일을 붙여, 섞여 있는 지역에서도 출처·기준일이 정확히 보이게 한다. */
    var OSM_DATE = '2027-01-01', TGIS_DATE = '2026-11-10';
    (raw.cw || []).forEach(function (r) {
      var road = roads[r[3]] || '';
      var ped = !!(r[5] & 1);
      var isOsm = r[0].indexOf('osm-') === 0, isTgis = r[0].indexOf('tgis-') === 0;
      items.push({
        id: r[0], type: 'cw', layer: ped ? 'ped' : 'nosig', locked: false, timer: ped,
        title: road || r[4] || '횡단보도', road: road, jibun: r[4] || '', lat: r[1], lon: r[2],
        flags: r[5], kindCode: r[6], width: r[7], length: r[8], lanes: r[9], offGreen: r[10] || 0, offRed: r[11] || 0,
        time: '', baseDate: isTgis ? TGIS_DATE : (isOsm ? OSM_DATE : (region.baseDate || '')),
        region: region.code, osm: isOsm, tgis: isTgis
      });
    });
    (raw.sg || []).forEach(function (r) {
      var road = roads[r[3]] || '';
      var ped = !!(r[5] & 1);
      var isOsm = r[0].indexOf('osm-') === 0, isTgis = r[0].indexOf('tgis-') === 0;
      items.push({
        id: r[0], type: 'sg', layer: 'sig', locked: false, timer: ped,
        title: road || r[4] || '신호등 지점', road: road, jibun: r[4] || '', lat: r[1], lon: r[2],
        flags: r[5], veh: r[6], ped: r[7], other: r[8], time: (r[9] >= 0 && times[r[9]]) ? times[r[9]] : '',
        baseDate: isTgis ? TGIS_DATE : (isOsm ? OSM_DATE : (region.baseDate || '')),
        region: region.code, osm: isOsm, tgis: isTgis
      });
    });
    (raw.locked || []).forEach(function (l) {
      var isDemo = !!l.demo;
      if (isDemo && LIVE.enabled) return;   // 실제 Worker 실시간 레이어가 켜지면 데모 예시 1건은 숨긴다
      var ttl = l.title || ((l.road || '') + ' 실시간 신호');
      if (isDemo) ttl = ttl.replace(/\s*실시간\s*신호\s*\(데모\)\s*$/, ' 연동 예시 신호');
      items.push({
        id: l.id, type: 'sg', layer: 'live', locked: true, timer: true, demo: isDemo,
        title: ttl, road: l.road || '', jibun: isDemo ? '시뮬레이션 예시 지점' : '공식 실시간 API 연동 지점',
        lat: l.lat, lon: l.lon, flags: 1 | 64, veh: 1, ped: 1, other: 0, time: '',
        lockSource: l.source || '공식 실시간 API', lockGreen: l.green || 28, lockWarn: l.warn || 6, lockRed: l.red || 62,
        apiLastAt: Date.now() - LOCK_DEMO_FRESH_MS, apiStale: false,
        baseDate: region.baseDate || '', region: region.code, osm: false
      });
    });
    return items;
  }

  /* ─────────── 로컬 설정(측정값) ─────────── */
  function clampCfg(c, defaults) {
    var green = clampInt(isNum(c.green) ? c.green : defaults.green, LIMITS.green[0], LIMITS.green[1]);
    var red = clampInt(isNum(c.red) ? c.red : defaults.red, LIMITS.red[0], LIMITS.red[1]);
    var warn = isNum(c.warnSec) ? clampInt(c.warnSec, LIMITS.warn[0], LIMITS.warn[1]) : blinkSecOf(green);
    if (warn >= green) warn = Math.max(1, green - 1);
    return {
      green: green, red: red, warnSec: warn,
      anchorMs: isNum(c.anchorMs) ? c.anchorMs : defaults.anchorMs,
      anchorPhase: c.anchorPhase === 'red' ? 'red' : 'green',
      measured: !!c.measured, anchored: !!c.anchored, mode: c.mode || '',
      fullCycle: !!c.fullCycle, skippedBlink: !!c.skippedBlink,
      syncCount: isNum(c.syncCount) ? Math.max(0, Math.round(c.syncCount)) : (c.anchored ? 1 : 0),
      editorNick: c.editorNick ? String(c.editorNick).slice(0, 20) : '',
      updatedAt: c.updatedAt ? String(c.updatedAt) : ''
    };
  }
  function defaultCfgFor(it) {
    var green = DEFAULT_GREEN, red = DEFAULT_RED, warn = null;
    if (it.type === 'cw') {
      if (it.offGreen >= 5 && it.offGreen <= 180) green = it.offGreen;
      if (it.offRed >= 5 && it.offRed <= 300) red = it.offRed;
    } else if (it.time) {
      var p = parseTimeStr(it.time);
      if (p) { green = p.green; red = p.red; if (p.warn) warn = p.warn; }
    }
    return {
      green: green, red: red, warnSec: warn || blinkSecOf(green),
      anchorMs: BASE_ANCHOR + (hashStr(it.id) % 600) * 1000, anchorPhase: 'green',
      measured: false, anchored: false, mode: '', fullCycle: false, skippedBlink: false,
      syncCount: 0, editorNick: '', updatedAt: ''
    };
  }
  function getCfg(it) {
    if (it.locked) {
      return { green: it.lockGreen, red: it.lockRed, warnSec: it.lockWarn, anchorMs: BASE_ANCHOR, anchorPhase: 'green', measured: false, anchored: false, mode: 'live', syncCount: 0, editorNick: '', updatedAt: '' };
    }
    if (it.cfg) return it.cfg;
    var def = defaultCfgFor(it);
    var saved = readJson(LS.cfg + it.id, null);
    var cfg = saved ? clampCfg(saved, def) : null;
    // 기존 클라우드 보정값(signal_states)이 있고, 기기에 저장된 값보다 새로우면(또는 기기 값이 없으면) 클라우드 값을 쓴다.
    var row = cloudRows[it.id];
    if (row) {
      var cc = cloudCfgFromRow(row, def);
      if (cc) {
        var sAt = cfg ? Date.parse(cfg.updatedAt || '') : NaN;
        var cAt = Date.parse(row.updated_at || '');
        if (!cfg || !isFinite(sAt) || !isFinite(cAt) || cAt >= sAt) cfg = cc;
      }
    }
    it.cfg = cfg || def;
    return it.cfg;
  }
  function persistCfg(it, cfg) {
    it.cfg = cfg;
    writeJson(LS.cfg + it.id, cfg);
    rememberSig(it);
  }
  /* 신호 제목·지역 기억(내 보정·내 댓글 목록에서 샤드 로드 전에도 이름을 보여 주기 위함) */
  var _sigMeta = null;
  function readSigMetaAll() {
    if (_sigMeta) return _sigMeta;
    var m = readJson(LS.meta, null);
    _sigMeta = (m && typeof m === 'object') ? m : {};
    return _sigMeta;
  }
  function sigMeta(id) { var m = readSigMetaAll(); return (id && m[id]) || {}; }
  function rememberSig(it) {
    if (!it || !it.id) return;
    try {
      var m = readSigMetaAll();
      m[it.id] = { title: it.title || '', region: it.region || '' };
      writeJson(LS.meta, m);
    } catch (e) {}
  }
  function isApiStale(it, now) {
    if (!it.locked || it.demo) return false;   // 테스트 예시는 실제 API가 아니므로 '연동 지연'으로 바꾸지 않는다
    if (it.vehicleLive || it.pedLive) {
      if (it.apiStale) return true;
      if (!(it.apiLastAt > 0)) return it.pedLive ? false : true;  // 서울 보행신호는 조회 전(0)이면 지연이 아니다(상태: idle)
      if ((now - it.apiLastAt) > LIVE_STALE_MS) return true;      // 응답이 60초 넘게 끊김
      if (it.live && isNum(it.live.regAtMs) && isNum(it.live.serverSkew)) {
        var dataAge = (now + it.live.serverSkew) - it.live.regAtMs; // 원본 전송 시각 기준 나이
        if (dataAge > LIVE_STALE_MS) return true;
      }
      return false;
    }
    if (it.apiStale) return true;
    return (now - (it.apiLastAt || 0)) > LOCK_STALE_MS;
  }
  function itemState(it) {
    if (it.locked) {
      if (it.demo) return 'demo';
      if (it.pedLive && !(it.apiLastAt > 0)) return 'idle';    // 아직 실시간 조회 전(서울 보행신호)
      return isApiStale(it, Date.now()) ? 'stale' : 'live';
    }
    var c = getCfg(it);
    if (c.anchored) return 'measured';
    return 'example';
  }
  function stateLabel(st) {
    if (st === 'live') return '실시간 연동';
    if (st === 'stale') return '연동 지연';
    if (st === 'demo') return '연동 예시';
    if (st === 'measured') return '주민 실측';
    if (st === 'idle') return '조회 전';
    return '예시값';
  }
  function confidenceText(cfg) {
    if (!cfg.anchored) return '';
    return cfg.fullCycle ? '풀 사이클 실측 완료' : '시작점만 맞춤(오차 있음)';
  }

  /* ─────────── 프로필 · 즐겨찾기 · 활동 ─────────── */
  function loadLocalState() {
    profile = readJson(LS.profile, { nick: '', named: false }) || { nick: '', named: false };
    if (typeof profile.nick !== 'string') profile.nick = '';
    favs = readJson(LS.favs, {}) || {};
    if (typeof favs !== 'object') favs = {};
  }
  function saveProfile() { writeJson(LS.profile, profile); }
  function saveFavs() { writeJson(LS.favs, favs); }
  function addActivity(text) {
    var list = readJson(LS.act, []);
    if (!Array.isArray(list)) list = [];
    list.unshift({ t: Date.now(), text: String(text).slice(0, 120) });
    if (list.length > 40) list = list.slice(0, 40);
    writeJson(LS.act, list);
  }
  function getTickets() { var a = readJson(LS.tickets, []); return Array.isArray(a) ? a : []; }
  function countCommentsAll() {
    var n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(LS.cmt) === 0) {
          var arr = readJson(k, []);
          if (Array.isArray(arr)) n += arr.length;
        }
      }
    } catch (e) {}
    return n;
  }
  function collectStats() {
    var measured = 0, full = 0, eco = 0, measuredToday = 0;
    var today = new Date(); var ymd = fmtDateYmd(today);
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(LS.cfg) === 0) {
          var c = readJson(k, null);
          if (c && c.anchored) {
            measured++;
            if (c.fullCycle) full++;
            var id = k.slice(LS.cfg.length);
            if (/^(c-|s-|o-)/.test(id)) eco++;
            if (c.updatedAt && fmtDateYmd(new Date(c.updatedAt)) === ymd) measuredToday++;
          }
        }
      }
    } catch (e) {}
    return {
      measured: measured, full: full, eco: eco, measuredToday: measuredToday,
      favs: Object.keys(favs).length, comments: countCommentsAll(), tickets: getTickets().length
    };
  }

  /* ─────────── 마커 SVG ─────────── */
  function starPath(cx, cy, R, r) {
    var pts = [];
    for (var i = 0; i < 10; i++) {
      var ang = -Math.PI / 2 + i * Math.PI / 5;
      var rad = (i % 2 === 0) ? R : r;
      pts.push((cx + Math.cos(ang) * rad).toFixed(2) + ',' + (cy + Math.sin(ang) * rad).toFixed(2));
    }
    return 'M' + pts.join('L') + 'Z';
  }
  function markerSvg(it, state, sel, fav) {
    var shape = it.type === 'cw' ? 'cw' : (it.locked ? 'lock' : (it.layer === 'nosig' ? 'nosig' : (it.type === 'sg' ? 'sig' : 'cw')));
    var color = state === 'live' ? VIS.live : state === 'stale' ? VIS.stale : state === 'demo' ? VIS.demo : state === 'measured' ? VIS.measured : (shape === 'nosig' ? VIS.nosig : VIS.example);
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">';
    var inset = sel ? 6 : 5;
    if (sel) {
      if (shape === 'sig' || shape === 'lock') s += '<rect x="2" y="2" width="60" height="60" rx="17" fill="none" stroke="#2563eb" stroke-width="3"/>';
      else s += '<circle cx="32" cy="32" r="29.5" fill="none" stroke="#2563eb" stroke-width="3"/>';
    }
    if (shape === 'sig') {
      var w = 64 - inset * 2;
      s += '<rect x="' + inset + '" y="' + inset + '" width="' + w + '" height="' + w + '" rx="15" fill="' + color + '" stroke="#ffffff" stroke-width="3.2"/>';
      s += '<rect x="23" y="12.5" width="18" height="39" rx="6" fill="#ffffff"/>' +
        '<circle cx="32" cy="21" r="4.2" fill="#ef4444" opacity=".9"/>' +
        '<circle cx="32" cy="32" r="4.2" fill="#f59e0b" opacity=".35"/>' +
        '<circle cx="32" cy="43" r="4.2" fill="#10b981" opacity=".95"/>';
    } else if (shape === 'lock') {
      var w2 = 64 - inset * 2;
      s += '<rect x="' + inset + '" y="' + inset + '" width="' + w2 + '" height="' + w2 + '" rx="16" fill="' + color + '" stroke="#ffffff" stroke-width="3.2"/>';
      if (state === 'stale') {
        s += '<path d="M32 16v19" stroke="#fff" stroke-width="6" stroke-linecap="round"/>' +
          '<circle cx="32" cy="45.5" r="3.6" fill="#fff"/>';
      } else {
        s += '<rect x="21.5" y="29" width="21" height="17" rx="4.2" fill="#fff"/>' +
          '<path d="M25.5 29v-4.4a6.5 6.5 0 0 1 13 0V29" fill="none" stroke="#fff" stroke-width="4.4" stroke-linecap="round"/>' +
          '<circle cx="32" cy="37.5" r="2.4" fill="' + color + '"/>';
      }
    } else if (shape === 'nosig') {
      var r0 = 32 - inset - 1.6;
      s += '<circle cx="32" cy="32" r="' + r0 + '" fill="' + color + '" stroke="#ffffff" stroke-width="3.2"/>' +
        '<g fill="#64748b" transform="rotate(-18 32 32)"><rect x="20.6" y="13" width="5.6" height="38" rx="2.8"/><rect x="29.2" y="13" width="5.6" height="38" rx="2.8"/><rect x="37.8" y="13" width="5.6" height="38" rx="2.8"/></g>';
    } else {
      var r = 32 - inset - 1.6;
      s += '<circle cx="32" cy="32" r="' + r + '" fill="' + color + '" stroke="#ffffff" stroke-width="3.2"/>';
      if (state === 'measured') {
        s += '<path d="M21 33.5 28.5 41 44 24" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>';
      } else {
        s += '<circle cx="33.8" cy="20.6" r="4.4" fill="#fff"/>' +
          '<path d="M32.6 26.4 L30.7 38.4 M30.7 38.4 L25.6 49.2 M30.7 38.4 L37.6 46.6 M32.3 29.8 L38.8 34.6 M31.8 29.8 L25.4 33" fill="none" stroke="#fff" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>';
      }
    }
    if (fav) {
      s += '<circle cx="13" cy="13" r="9.6" fill="#f59e0b" stroke="#ffffff" stroke-width="2.4"/>' +
        '<path d="' + starPath(13, 13, 6, 2.7) + '" fill="#ffffff"/>';
    }
    if (it.osm) {
      s += '<circle cx="51" cy="13" r="9.6" fill="#6366f1" stroke="#ffffff" stroke-width="2.4"/>' +
        '<path d="M51 8.4 L51 17.6 M46.4 13 L55.6 13" stroke="#ffffff" stroke-width="3" stroke-linecap="round" fill="none"/>';
    }
    s += '</svg>';
    return s;
  }
  function getMarkerImage(it, state, sel) {
    var shape = it.type === 'cw' ? 'cw' : (it.locked ? 'lock' : (it.layer === 'nosig' ? 'nosig' : 'sig'));
    var key = shape + '|' + state + '|' + (sel ? 1 : 0) + '|' + (favs[it.id] ? 1 : 0) + '|' + (it.osm ? 1 : 0);
    if (imgCache[key]) return imgCache[key];
    var disp = sel ? 36 : (shape === 'nosig' ? 20 : 26);
    var uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markerSvg(it, state, sel, !!favs[it.id]));
    var img = new kakao.maps.MarkerImage(uri, new kakao.maps.Size(disp, disp), { offset: new kakao.maps.Point(disp / 2, disp / 2) });
    imgCache[key] = img;
    return img;
  }

  /* ─────────── 샤드 로딩 (루트 data.json 번들에서 꺼내 파싱 · LRU · 레이스 방지) ───────────
     Pages 빌드(pages.yml)는 index.html·app.js·styles.css·data.json 4개 파일만 배포하므로,
     index.json + eco-legacy.json + shards/*.json 92개를 하나로 묶은 data.json을 부팅 때 한 번 받아
     두고(SHARDS), 샤드는 화면에 들어올 때 메모리에서 꺼내 파싱한다. (원본은 data/ 폴더 · scripts/build_bundle.py) */
  function getShard(code) {
    if (shardCache.has(code)) {
      var hit = shardCache.get(code);
      shardCache.delete(code); shardCache.set(code, hit);   // LRU 갱신
      return Promise.resolve(hit);
    }
    if (shardInflight[code]) return shardInflight[code];
    var region = REGION_BY_CODE[code];
    if (!region) return Promise.reject(new Error('unknown region ' + code));
    var raw = SHARDS[region.shard];
    if (!raw) {
      shardFailed[code] = Date.now();
      return Promise.reject(new Error('missing shard ' + region.shard));
    }
    var p = Promise.resolve().then(function () {
      var items = parseShard(region, raw);
      items.forEach(function (it) { itemById[it.id] = it; });
      var sh = { region: region, raw: raw, items: items };
      shardCache.set(code, sh);
      while (shardCache.size > 8) {
        var oldest = shardCache.keys().next().value;
        if (markersByCode[oldest] || oldest === code) break;   // 화면에 떠 있는 샤드는 유지
        shardCache.delete(oldest);
      }
      delete shardInflight[code];
      delete shardFailed[code];
      return sh;
    }).catch(function (err) {
      delete shardInflight[code];
      shardFailed[code] = Date.now();
      throw err;
    });
    shardInflight[code] = p;
    return p;
  }

  function scheduleViewport(delay) {
    clearTimeout(viewTimer);
    viewTimer = setTimeout(function () { updateViewport(); }, delay == null ? 130 : delay);
  }
  function currentBounds() {
    if (!map) return null;
    try {
      var b = map.getBounds();
      var sw = b.getSouthWest(), ne = b.getNorthEast();
      var latMin = sw.getLat(), lonMin = sw.getLng(), latMax = ne.getLat(), lonMax = ne.getLng();
      // #map 은 회전 스테이지(뷰포트보다 큰 정사각형) 전체를 덮으므로,
      // 실제 화면(뷰포트)에 보이는 영역만 잘라서 계산한다 (회전 시 외접 사각형).
      var S = (stageEl && stageEl.offsetWidth) || 0;
      var W = window.innerWidth || 390, H = window.innerHeight || 844;
      if (S > Math.max(W, H) * 1.05) {
        var clat = (latMin + latMax) / 2, clon = (lonMin + lonMax) / 2;
        var dLat = latMax - latMin, dLon = lonMax - lonMin;
        var r = Math.abs(rotDeg) * Math.PI / 180, cs = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r));
        var effW = Math.min(S, W * cs + H * sn), effH = Math.min(S, W * sn + H * cs);
        return {
          latMin: clat - dLat * effH / S / 2, latMax: clat + dLat * effH / S / 2,
          lonMin: clon - dLon * effW / S / 2, lonMax: clon + dLon * effW / S / 2
        };
      }
      return { latMin: latMin, lonMin: lonMin, latMax: latMax, lonMax: lonMax };
    } catch (e) { return null; }
  }
  function overlap(a, b) {
    return a[0] <= b.latMax && a[2] >= b.latMin && a[1] <= b.lonMax && a[3] >= b.lonMin;
  }

  function updateViewport() {
    if (!mapReady || !INDEX || !map) return;
    var b = currentBounds();
    if (!b) return;
    var token = ++viewSeq;
    var cands;
    if (focusCode && REGION_BY_CODE[focusCode]) {
      cands = [REGION_BY_CODE[focusCode]];
    } else {
      cands = REGIONS.filter(function (r) { return overlap(r.bbox, b); });
    }
    var sum = 0; cands.forEach(function (r) { sum += r.total; });
    var overview = !(focusCode && REGION_BY_CODE[focusCode]) && (cands.length > 10 || sum > 14000 || (cands.length === 0));
    if (cands.length === 0) { setOverview(token, []); return; }
    if (overview) setOverview(token, cands);
    else setShardMode(token, cands);
  }

  /* ─────────── 개요(지역 버블) ─────────── */
  function clearBubbles() {
    Object.keys(bubbleMap).forEach(function (code) { try { bubbleMap[code].marker.setMap(null); } catch (e) {} });
    bubbleMap = {}; bubbles = []; bubbleSig = '';
  }
  function clearItemMarkers() {
    // 클러스터에서만 내리고, 만들어 둔 마커 묶음(markersByCode)은 캐시로 남겨 모드 전환 시 재생성을 피한다.
    if (clusterer && activeMarkers.length) {
      try { clusterer.removeMarkers(activeMarkers); } catch (e) {}
    }
    activeMarkers = []; activeItems = []; activeIds = {}; markers = {};
  }
  function bubbleScreenPoint(lat, lon, b) {
    try {
      var proj = map.getProjection();
      if (proj && proj.containerPointFromCoords) {
        var p = proj.containerPointFromCoords(new kakao.maps.LatLng(lat, lon));
        if (p && isNum(p.x) && isNum(p.y)) {
          var S = (stageEl && stageEl.offsetWidth) || 0;
          if (S) {
            var ox = p.x - S / 2, oy = p.y - S / 2, r = rotDeg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
            return { x: (window.innerWidth || 390) / 2 + ox * cs - oy * sn, y: (window.innerHeight || 844) / 2 + ox * sn + oy * cs };
          }
          return { x: p.x, y: p.y };
        }
      }
    } catch (e) {}
    var vw = window.innerWidth || 390, vh = window.innerHeight || 844;
    if (!b) return { x: vw / 2, y: vh / 2 };
    var x = (lon - b.lonMin) / Math.max(1e-9, b.lonMax - b.lonMin) * vw;
    var y = (b.latMax - lat) / Math.max(1e-9, b.latMax - b.latMin) * vh;
    return { x: x, y: y };
  }
  function sidoShort(sido) {
    return String(sido || '')
      .replace('전남광주통합특별시', '전남광주')
      .replace(/(특별자치시|특별자치도|광역시|도)$/, '');
  }
  function regionShortLabel(r) {
    if (r.legacy) {
      var lg = String(r.label || '').replace(/\s*\(.*?\)\s*/g, '').trim();
      var sds0 = sidoShort(r.sido);
      if (sds0 && lg.indexOf(sds0) === 0) lg = lg.slice(sds0.length).trim();
      lg = lg.replace(/\s*(특별자치시|특별자치도|광역시|시|군|구)$/, '').trim();
      if (lg) return lg;
    }
    var g = String(r.sigungu || r.label || '').trim();
    var s = g.replace(/^(.+?)(시|군)\s+(.+?)(구)$/, '$1 $3');
    s = s.replace(/\s*(특별자치시|특별자치도|광역시|시|군|구)$/, '').trim();
    if (/^(남|동|서|중|북|수성|달서)$/.test(s)) {
      var sd = sidoShort(r.sido);
      if (sd) s = sd + ' ' + s;
    }
    if (!s) s = sidoShort(r.sido) || String(r.label || '').replace(' (실시간 데모)', '');
    return s;
  }
  var measureCtx = null;
  function measureTextWidth(text, font) {
    try {
      if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
      measureCtx.font = font;
      var m = measureCtx.measureText(String(text));
      if (m && isNum(m.width) && m.width > 0) return m.width;
    } catch (e) {}
    var s = String(text), w = 0;
    for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 255 ? 11 : 6.4;
    return w;
  }
  function bubbleSvg(r) {
    var label = regionShortLabel(r);
    var hit = bubbleSvgCache[r.code];
    if (hit && hit.label === label && hit.total === r.total) return hit;   // 라벨·개수는 고정 → SVG·데이터 URI 재사용
    var cnt = fmtCompact(r.total);
    var isDemo = !!(r.locked && r.lockedDemo);
    var lw = measureTextWidth(label, '700 11px Pretendard, -apple-system, Apple SD Gothic Neo, sans-serif');
    var cw = measureTextWidth(cnt, '700 10px Pretendard, -apple-system, Apple SD Gothic Neo, sans-serif');
    var w = Math.ceil(9 + lw + 4 + cw + 9);
    w = Math.max(46, Math.min(124, w));
    var h = 26;
    var cntFill = isDemo ? '#6B7684' : '#03C75A';
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<rect x="0.5" y="2.2" width="' + (w - 1) + '" height="23" rx="11.5" fill="rgba(0,0,0,.08)"/>' +
      '<rect x="0.5" y="0.5" width="' + (w - 1) + '" height="22.6" rx="11.3" fill="rgba(255,255,255,.97)" stroke="rgba(0,0,0,.07)" stroke-width="0.8"/>' +
      '<text x="9" y="15.8" font-family="Pretendard,Apple SD Gothic Neo,sans-serif" font-size="11" font-weight="700" fill="#191F28" letter-spacing="-.25">' + escXml(label) + '</text>' +
      '<text x="' + (w - 9) + '" y="15.7" text-anchor="end" font-family="Pretendard,Apple SD Gothic Neo,sans-serif" font-size="10" font-weight="700" fill="' + cntFill + '">' + escXml(cnt) + '</text>' +
      '</svg>';
    hit = { svg: s, w: w, h: h, label: label, total: r.total, uri: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s) };
    bubbleSvgCache[r.code] = hit;
    return hit;
  }
  function getMapUsableRect() {
    var W = window.innerWidth || 390, H = window.innerHeight || 844;
    if (isDesktopPanel()) return { left: 380 + 14, top: 14, right: Math.max(380 + 154, W - 70), bottom: Math.max(134, H - 14), W: W, H: H };
    var top = 8;
    try { var tb = $('topbar'); if (tb) top = tb.getBoundingClientRect().bottom; } catch (e) {}
    top += 10;
    var sheetH = 0;
    try {
      var sh = $('sheet');
      if (sh && sheetOpen) {
        sheetH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sheet-h')) || sh.getBoundingClientRect().height || 0;
      }
    } catch (e) {}
    var bottom = H - sheetH - 10;
    var left = 8, right = W - 64;
    return { left: left, top: top, right: Math.max(left + 140, right), bottom: Math.max(top + 120, bottom), W: W, H: H };
  }
  function setOverview(token, cands) {
    var wasOverview = viewMode === 'overview';
    viewMode = 'overview';
    document.body.dataset.view = 'overview';
    if (!wasOverview) {
      clearItemMarkers();
      desiredCodes = [];
      // 개요(지역 버블)에서도 켜 둔 실시간 레이어(울산 차량신호 · 서울 보행신호 샘플)는 지도에 남긴다.
      addLiveOverlayMarkers();
      if (clusterer && activeMarkers.length) {
        try { clusterer.addMarkers(activeMarkers); } catch (e) {}
        updateMarkerStates();
      }
    }
    var b = currentBounds();
    if (!b) { syncChipUI(); updateNearbyList(); updateSignalHud(); updateLiveBanner(); return; }
    var rect = getMapUsableRect();
    var list = cands.filter(function (r) {
      return r.center[0] >= b.latMin - 0.05 && r.center[0] <= b.latMax + 0.05 && r.center[1] >= b.lonMin - 0.05 && r.center[1] <= b.lonMax + 0.05;
    }).sort(function (a, c) {
      var pa = (a.lockedDemo ? 5e8 : 0) + a.total;
      var pc = (c.lockedDemo ? 5e8 : 0) + c.total;
      return pc - pa;
    });
    if (list.length > 60) list = list.slice(0, 60);
    var kept = [], maxCount = rect.W > 700 ? 26 : 15;
    for (var i = 0; i < list.length && kept.length < maxCount; i++) {
      var r = list[i];
      var p = bubbleScreenPoint(r.center[0], r.center[1], b);
      var bs = bubbleSvg(r);
      var box = { cx: p.x, cy: p.y, w: bs.w, h: bs.h, x1: p.x - bs.w / 2, x2: p.x + bs.w / 2, y1: p.y - bs.h / 2, y2: p.y + bs.h / 2, r: r, bs: bs };
      if (box.x1 < rect.left || box.x2 > rect.right || box.y1 < rect.top || box.y2 > rect.bottom) continue;
      var collide = false;
      for (var j = 0; j < kept.length; j++) {
        var k = kept[j];
        if (box.x1 < k.x2 + 7 && box.x2 > k.x1 - 7 && box.y1 < k.y2 + 5 && box.y2 > k.y1 - 5) { collide = true; break; }
      }
      if (collide) continue;
      kept.push(box);
    }
    // 배치 구성이 이전과 같으면 마커를 손대지 않는다 (팬 정지 때마다 전체 버블 재생성·깜빡임 방지)
    var sig = '';
    for (var ki = 0; ki < kept.length; ki++) sig += kept[ki].r.code + ':' + kept[ki].bs.w + ';';
    if (sig !== bubbleSig) {
      bubbleSig = sig;
      var seen = {};
      kept.forEach(function (k) {
        var code = k.r.code; seen[code] = 1;
        var entry = bubbleMap[code];
        if (entry) {
          if (entry.w !== k.bs.w || entry.uri !== k.bs.uri) {
            try {
              entry.marker.setImage(new kakao.maps.MarkerImage(k.bs.uri, new kakao.maps.Size(k.bs.w, k.bs.h), { offset: new kakao.maps.Point(k.bs.w / 2, k.bs.h / 2) }));
              entry.w = k.bs.w; entry.uri = k.bs.uri;
            } catch (e) {}
          }
          return;
        }
        var mk = new kakao.maps.Marker({
          position: new kakao.maps.LatLng(k.r.center[0], k.r.center[1]),
          image: new kakao.maps.MarkerImage(k.bs.uri, new kakao.maps.Size(k.bs.w, k.bs.h), { offset: new kakao.maps.Point(k.bs.w / 2, k.bs.h / 2) }),
          clickable: true, zIndex: 3
        });
        (function (reg) {
          kakao.maps.event.addListener(mk, 'click', function () {
            if (Date.now() - lastDragEndAt < 350) return;
            lastMarkerClickAt = Date.now();
            flyToRegion(reg.code);
          });
        })(k.r);
        mk.setMap(map);
        bubbleMap[code] = { marker: mk, w: k.bs.w, uri: k.bs.uri };
      });
      Object.keys(bubbleMap).forEach(function (code) {
        if (seen[code]) return;
        try { bubbleMap[code].marker.setMap(null); } catch (e) {}
        delete bubbleMap[code];
      });
      bubbles = Object.keys(bubbleMap).map(function (code) { return bubbleMap[code].marker; });
    }
    syncChipUI();
    syncRegionChipUI();
    updateNearbyList();
    updateSignalHud();
    updateLiveBanner();
  }

  /* ─────────── 샤드 모드(아이템 마커 + 클러스터) ─────────── */
  function setShardMode(token, cands) {
    viewMode = 'shards';
    document.body.dataset.view = 'shards';
    clearBubbles();
    syncRegionChipUI();
    updateLiveBanner();
    var desired = cands.map(function (r) { return r.code; });
    desiredCodes = desired;
    // 아직 없는 샤드 요청 (실패 후 4초 내 재시도 방지)
    var toLoad = desired.filter(function (code) {
      if (shardCache.has(code)) return false;
      if (shardFailed[code] && Date.now() - shardFailed[code] < 4000) return false;
      return true;
    });
    if (!toLoad.length) {
      if (token !== viewSeq) return;
      syncMarkersForDesired(desired);
      return;
    }
    // 이미 갖고 있는 지역 마커는 먼저 반영하고, 새 샤드는 도착하는 대로 합친다
    syncMarkersForDesired(desired);
    Promise.all(toLoad.map(function (code) {
      return getShard(code).then(function (sh) { return { code: code, ok: true, sh: sh }; })
        .catch(function (err) { return { code: code, ok: false, err: err }; });
    })).then(function (res) {
      if (token !== viewSeq) return;     // 그 사이 다른 지역으로 이동 → 레이스 무시
      var failed = res.filter(function (x) { return !x.ok; });
      syncMarkersForDesired(desired);
      if (failed.length) {
        var first = failed[0].code;
        var r = REGION_BY_CODE[first];
        toast((r ? r.label : '일부 지역') + ' 데이터를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
    });
  }
  function syncMarkersForDesired(desired) {
    // 로드된(캐시에 있는) 지역만 마커 생성 (이미 만들어 둔 지역은 만들어 둔 마커를 재사용)
    desired.forEach(function (code) {
      if (markersByCode[code]) return;
      var sh = shardCache.get(code);
      if (!sh) return;
      var ms = [], its = [], vks = [];
      for (var i = 0; i < sh.items.length; i++) {
        var it = sh.items[i];
        var m = new kakao.maps.Marker({ position: new kakao.maps.LatLng(it.lat, it.lon), clickable: true });
        (function (item) {
          kakao.maps.event.addListener(m, 'click', function () {
            if (Date.now() - lastDragEndAt < 350) return;
            if (posMode) { posSetPoint(item.lat, item.lon); return; }   // 핀 옮기기 중에는 마커를 눌러도 선택 대신 그 위치로 핀 이동
            lastMarkerClickAt = Date.now();
            selectItem(item.id, { pan: true });
          });
        })(it);
        var st0 = itemState(it);
        m.setImage(getMarkerImage(it, st0, false));
        m.setZIndex(1);
        ms.push(m); its.push(it);
        vks.push(st0 + (favs[it.id] ? '|f' : ''));
      }
      markersByCode[code] = { markers: ms, items: its, visKeys: vks };
    });
    pruneMarkerCache(desired);
    rebuildActiveMarkers();
  }
  function pruneMarkerCache(keep) {
    // 화면 밖으로 나간 지역의 마커 묶음은 정리하되, 최근 몇 개는 남겨 되돌아올 때 재생성을 피한다
    var codes = Object.keys(markersByCode);
    if (codes.length <= 8) return;
    codes.forEach(function (c) { if (keep.indexOf(c) < 0) delete markersByCode[c]; });
  }
  function passFilter(it) {
    if (!filt[it.layer]) return false;
    if (favOnly && !favs[it.id]) return false;
    return true;
  }
  /* 실시간 레이어(울산 차량신호 LIVE · 서울 보행신호 샘플 PED)의 마커를 activeItems 에 올린다. */
  function addLiveOverlayMarkers() {
    if (!LIVE.enabled) return;
    var stores = [LIVE, PED];
    for (var s = 0; s < stores.length; s++) {
      var store = stores[s];
      if (!store || !store.items.length) continue;
      for (var li = 0; li < store.items.length; li++) {
        var lit = store.items[li];
        if (!passFilter(lit)) continue;
        var lm = store.markers[lit.id];
        if (!lm) continue;
        if (markers[lit.id]) continue;
        activeItems.push(lit); activeMarkers.push(lm); activeIds[lit.id] = 1;
        markers[lit.id] = { marker: lm, item: lit, visKey: lm._krVk || '', sel: false };
      }
    }
  }
  function rebuildActiveMarkers() {
    if (!clusterer) return;
    var want = {}, wantItems = [], wantMarkers = [];
    desiredCodes.forEach(function (code) {
      var e = markersByCode[code];
      if (!e) return;
      for (var i = 0; i < e.items.length; i++) {
        var it = e.items[i];
        if (want[it.id] || !passFilter(it)) continue;
        want[it.id] = 1; wantItems.push(it); wantMarkers.push(e.markers[i]);
      }
    });
    // 실시간 레이어 — 샤드 경계와 무관하게 교차로를 그린다(울산 차량신호 · 서울 보행신호 샘플).
    if (LIVE.enabled) {
      var stores = [LIVE, PED];
      for (var s = 0; s < stores.length; s++) {
        var store = stores[s];
        if (!store || !store.items.length) continue;
        for (var li = 0; li < store.items.length; li++) {
          var lit = store.items[li];
          if (want[lit.id] || !passFilter(lit)) continue;
          var lm = store.markers[lit.id];
          if (!lm) continue;
          want[lit.id] = 1; wantItems.push(lit); wantMarkers.push(lm);
        }
      }
    }
    // 차분: 빠져야 할 마커만 빼고, 새로 들어온 마커만 넣는다 (같은 세트면 clusterer 호출 자체가 없다)
    var removeMs = [];
    for (var a = 0; a < activeItems.length; a++) {
      if (!want[activeItems[a].id]) removeMs.push(activeMarkers[a]);
    }
    var addMs = [];
    for (var w = 0; w < wantItems.length; w++) {
      if (!activeIds[wantItems[w].id]) addMs.push(wantMarkers[w]);
    }
    if (removeMs.length) { try { clusterer.removeMarkers(removeMs); } catch (e) {} }
    if (addMs.length) { try { clusterer.addMarkers(addMs); } catch (e) {} }
    var oldMarkers = markers;
    activeItems = wantItems; activeMarkers = wantMarkers; activeIds = {};
    markers = {};
    for (var j = 0; j < wantItems.length; j++) {
      var it2 = wantItems[j], id2 = it2.id, o = oldMarkers[id2];
      activeIds[id2] = 1;
      var vk = (o && o.marker === wantMarkers[j]) ? o.visKey : (wantMarkers[j]._krVk || '');
      markers[id2] = { marker: wantMarkers[j], item: it2, visKey: vk, sel: false };
    }
    updateMarkerStates();
    syncChipUI();
    updateNearbyList();
    updateSignalHud();
  }
  function updateMarkerStates(force) {
    // force 여부와 관계없이 visKey가 같으면 이미지·zIndex를 다시 쓰지 않는다 (같은 값 재기록으로 인한 클러스터러 재드로잉 방지)
    for (var i = 0; i < activeItems.length; i++) {
      var it = activeItems[i];
      var m = markers[it.id];
      if (!m) continue;
      var st = itemState(it);
      var sel = it.id === selectedId;
      var key = st + (sel ? '|s' : '') + (favs[it.id] ? '|f' : '');
      if (m.visKey === key) continue;
      m.visKey = key;
      try {
        m.marker.setImage(getMarkerImage(it, st, sel));
        m.marker.setZIndex(sel ? 30 : (favs[it.id] ? 5 : 1));
        m.marker._krVk = key;
      } catch (e) {}
    }
  }
  function refreshMarkerVisual(id) {
    var m = markers[id];
    if (!m) return;
    var it = m.item, now = Date.now();
    var st = itemState(it);
    var sel = id === selectedId;
    var key = st + (sel ? '|s' : '') + (favs[id] ? '|f' : '');
    m.visKey = key;
    try {
      m.marker.setImage(getMarkerImage(it, st, sel));
      m.marker.setZIndex(sel ? 30 : (favs[id] ? 5 : 1));
      m.marker._krVk = key;
    } catch (e) {}
  }
  function syncChipUI() {
    var chips = document.querySelectorAll('#chips .chip[data-f]');
    for (var i = 0; i < chips.length; i++) {
      var f = chips[i].getAttribute('data-f');
      var on = f === filterKey;
      chips[i].classList.toggle('on', on);
      chips[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var n = Object.keys(favs).length;
    var savedN = $('btabSavedN');
    if (savedN) { savedN.hidden = !n; setText(savedN, n > 99 ? '99+' : String(n)); }
  }
  function applyFilterKey(key) {
    if (!FILTER_SETS[key]) key = 'signals';
    filterKey = key;
    var s = FILTER_SETS[key];
    filt.ped = !!s.ped; filt.sig = !!s.sig; filt.nosig = !!s.nosig; filt.live = !!s.live; filt.pedlive = !!s.pedlive;
    syncChipUI();
  }
  /* 직접 고른 신호(검색·공유 링크)가 현재 필터에 가려지지 않게, 그 신호가 보이는 칩으로 자동 전환 */
  function ensureLayerVisible(it) {
    if (!it || !it.layer || !Object.prototype.hasOwnProperty.call(filt, it.layer)) return false;
    if (filt[it.layer]) return false;
    var key = (it.layer === 'live' || it.layer === 'pedlive') ? 'live' : (it.layer === 'nosig' ? 'check' : 'signals');
    autoDemoFilter = false;
    applyFilterKey(key);
    if (key === 'live' && LIVE.enabled && !LIVE.started) { try { startLiveLayer(); } catch (e) {} }
    return true;
  }
  function selectFilterChip(f) {
    if (!FILTER_SETS[f]) return;
    autoDemoFilter = false;
    var changed = filterKey !== f;
    applyFilterKey(f);
    if (f === 'live') {
      if (LIVE.enabled) {
        if (!LIVE.started) startLiveLayer();
        if (focusCode !== '31140') flyToRegion('31140', { silent: true, keepSeg: true, keepFilter: true });
        rebuildActiveMarkers();
        updateNearbyList(); updateSignalHud(); updateLiveBanner();
        livePollTick(true);
        toast('실시간 · 서울 보행신호와 울산 차량신호(보행신호 아님) 참고용');
      } else {
        if (focusCode !== '31140') flyToRegion('31140', { silent: true, keepSeg: true, keepFilter: true });
        rebuildActiveMarkers();
        updateNearbyList(); updateSignalHud(); updateLiveBanner();
        toast('실시간 연동 준비 중 · 울산 남구 예시 1곳');
      }
      return;
    }
    if (f === 'all' && LIVE.enabled && !LIVE.started) startLiveLayer();
    rebuildActiveMarkers();
    updateNearbyList(); updateSignalHud(); updateLiveBanner();
    if (!changed) return;
    if (f === 'check') toast('확인 전 · 공공데이터에 보행신호 정보가 없어 현장 확인이 필요한 지점');
    else if (f === 'all') toast('전체 표시 · ' + fmtN(activeItems.length) + '곳');
  }
  function syncRegionChipUI() {
    var chips = document.querySelectorAll('#chips .rchip[data-r]');
    for (var i = 0; i < chips.length; i++) {
      var code = chips[i].getAttribute('data-r');
      var on = code === '' ? !focusCode : focusCode === code;
      chips[i].classList.toggle('on', on);
      chips[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  function setText(el, txt) { if (el && el._t !== txt) { el._t = txt; el.textContent = txt; } }
  function setData(el, k, v) { if (el && el.dataset[k] !== v) el.dataset[k] = v; }
  function setHidden(el, hidden) { if (el && el.hidden !== !!hidden) el.hidden = !!hidden; }

  function isDesktopPanel() {
    try { return !!(window.matchMedia && window.matchMedia('(min-width: 900px)').matches); } catch (e) { return false; }
  }
  /* 바텀 시트 하단 페이드: 지금 보고 있는 스크롤 영역 아래에 더 있을 때만 표시 */
  var fadeTimer = 0;
  function activeScrollEl() {
    if (sheetMode === 'detail') return $('sheetBody');
    if (sheetMode === 'saved') return $('savedList');
    if (sheetMode === 'my') return $('sheetMy');
    if (sheetMode === 'myfix' || sheetMode === 'mycmt') return $('subBody');
    if (sheetMode === 'trips') return $('tripsBody');
    return homeSeg === 'near' ? $('paneNear') : $('paneNation');
  }
  function updateScrollFade() {
    if (fadeTimer) return;
    fadeTimer = setTimeout(function () {
      fadeTimer = 0;
      var el = activeScrollEl();
      var more = false;
      if (el && !isDesktopPanel()) more = (el.scrollHeight - el.scrollTop - el.clientHeight) > 6;
      if (document.body.classList.contains('more-below') !== more) document.body.classList.toggle('more-below', more);
    }, 30);
  }

  /* ─────────── 검색 ─────────── */
  var searchEntries = [], searchResults = [], searchIdx = -1, searchOpen = false;
  var sigPreviewTried = {};
  /* 신호 코드(공유 링크 ?signal=<id> 와 같은 ID) — 검색창에 직접 입력·붙여넣기 하면 바로 찾는다.
     · sg-/cw-/osm-/tgis-<5자리 시군구 코드>-<해시> · api-seoul-<id> · api-ulsan-<id> · 레거시 s-/c-/o- */
  var SIGNAL_CODE_RES = [
    /^(?:sg|cw|osm|tgis)-\d{5}-[a-z0-9]{4,}$/,
    /^api-seoul-\d+$/,
    /^api-ulsan-[a-z0-9][a-z0-9-]*$/,
    /^[sc]-\d+$/,
    /^o-(?:\d+|[cs]_\d+)$/
  ];
  function normalizeSignalCode(s) {
    return String(s == null ? '' : s).trim().replace(/^[\s"'“”‘’<(\[]+/, '').replace(/[\s"'“”‘’>)\],.;]+$/, '').toLowerCase();
  }
  function isSignalCode(id) {
    if (!id) return false;
    for (var i = 0; i < SIGNAL_CODE_RES.length; i++) if (SIGNAL_CODE_RES[i].test(id)) return true;
    return false;
  }
  /* 입력값에서 신호 코드를 뽑는다. 공유 링크 전체(…?signal=<id> · …&id=<id>)를 붙여넣어도 ID만 꺼낸다. */
  function extractSignalCode(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    var um = s.match(/[?&](?:signal|id)=([^&#\s]+)/i);
    if (um) {
      var v = um[1];
      try { v = decodeURIComponent(v); } catch (e) {}
      v = normalizeSignalCode(v);
      return { id: v, fromUrl: true, valid: isSignalCode(v) };
    }
    var n = normalizeSignalCode(s.replace(/\s+/g, ''));
    return { id: n, fromUrl: false, valid: isSignalCode(n) };
  }
  /* 신호 코드처럼 보이는데 아직 형식이 덜 갖춰진 입력(예: sg-52113 · 신호 링크) */
  function looksLikeSignalCode(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return false;
    if (/[?&](?:signal|id)=/i.test(s)) return true;
    s = normalizeSignalCode(s.replace(/\s+/g, ''));
    return /^(?:sg|cw|osm|tgis|api|s|c|o)-/.test(s);
  }
  function signalCodeEntry(id) {
    var it = itemById[id] || null;
    var sub = '입력한 코드의 신호등을 바로 찾아 열어요';
    if (it) {
      var reg = regionLabelOf(it);
      sub = (reg ? reg + ' · ' : '') + (it.title || '신호등');
    }
    return { type: 'signal', id: id, label: id, sub: sub };
  }
  function buildSearchEntries() {
    searchEntries = [{ type: 'all', label: '대한민국 전체', sub: '전국 개요로 돌아가기', cnt: INDEX.totals.items, ico: 'all' }];
    REGIONS.forEach(function (r) {
      searchEntries.push({
        type: 'region', code: r.code, label: regionCleanLabel(r), sub: r.sido + ' ' + r.sigungu,
        cnt: r.total, locked: !!r.locked, demo: !!(r.locked && r.lockedDemo), legacy: !!r.legacy,
        keys: (r.label + ' ' + r.sido + ' ' + r.sigungu + (r.lockedDemo ? ' 실시간 연동 예시 울산' : '')).toLowerCase().replace(/\s+/g, '')
      });
    });
  }
  function renderSearchDrop(query) {
    var raw = String(query || '');
    var q = raw.toLowerCase().replace(/\s+/g, '');
    var sig = extractSignalCode(raw);
    var codeHit = (sig && sig.valid) ? sig.id : '';
    var codeLike = !codeHit && looksLikeSignalCode(raw);
    var list;
    if (codeHit) {
      list = [signalCodeEntry(codeHit)];
    } else if (!q) {
      var picks = visibleFeaturedCodes();
      list = [searchEntries[0]];
      picks.forEach(function (code) {
        var e = searchEntries.filter(function (x) { return x.code === code; })[0];
        if (e) list.push(e);
      });
    } else {
      list = searchEntries.filter(function (e) {
        if (e.type === 'all') return ('대한민국전체전국개요'.indexOf(q) >= 0) || ('전체'.indexOf(q) >= 0);
        return e.keys.indexOf(q) >= 0;
      });
      list.sort(function (a, b) {
        if (a.type === 'all') return -1;
        if (b.type === 'all') return 1;
        var as = a.label.toLowerCase().replace(/\s+/g, '').indexOf(q) === 0 ? 0 : 1;
        var bs = b.label.toLowerCase().replace(/\s+/g, '').indexOf(q) === 0 ? 0 : 1;
        if (as !== bs) return as - bs;
        return b.cnt - a.cnt;
      });
      list = list.slice(0, 9);
    }
    searchResults = list; searchIdx = -1;
    var drop = $('searchDrop');
    clearNode(drop);
    if (!list.length) {
      var empty = ce('div', 'sdi-empty' + (codeLike ? ' code' : ''));
      if (codeLike) {
        empty.appendChild(ce('b', '', '신호 코드를 확인해 주세요.'));
        empty.appendChild(document.createTextNode(' 예: sg-52113-caa378 · 공유 링크를 붙여넣어도 바로 찾아요.'));
      } else {
        empty.appendChild(ce('b', '', '검색 결과가 없어요.'));
        empty.appendChild(document.createTextNode(' 시·군·구 이름(예: 유성구, 동작구, 수원시)이나 신호 코드로 찾아보세요.'));
      }
      drop.appendChild(empty);
    } else {
      list.forEach(function (e, i) {
        if (e.type === 'signal') {
          var sbtn = ce('button', 'sdi sdi-code');
          sbtn.type = 'button'; sbtn.setAttribute('role', 'option'); sbtn.setAttribute('data-i', String(i)); sbtn.setAttribute('data-code', e.id);
          var sico = ce('span', 'sdi-ico code');
          sico.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7.2"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M12 2.4v3M12 18.6v3M2.4 12h3M18.6 12h3"/></svg>';
          var smain = ce('span', 'sdi-main');
          var slab = ce('span', 'sdi-label');
          slab.appendChild(ce('span', 'sdi-code-tag', '신호 코드'));
          slab.appendChild(document.createTextNode(e.id));
          smain.appendChild(slab);
          smain.appendChild(ce('span', 'sdi-sub', e.sub));
          sbtn.appendChild(sico); sbtn.appendChild(smain); sbtn.appendChild(ce('span', 'sdi-go', '바로 찾기'));
          sbtn.addEventListener('click', function () { chooseSearchEntry(e); });
          drop.appendChild(sbtn);
          return;
        }
        var btn = ce('button', 'sdi');
        btn.type = 'button'; btn.setAttribute('role', 'option'); btn.setAttribute('data-i', String(i));
        var ico = ce('span', 'sdi-ico' + (e.type === 'all' ? ' all' : (e.legacy ? ' eco' : (e.demo ? ' demo' : ''))));
        ico.innerHTML = e.type === 'all'
          ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.6"/><path d="M3.6 12h16.8M12 3.4c2.5 2.4 3.8 5.3 3.8 8.6s-1.3 6.2-3.8 8.6c-2.5-2.4-3.8-5.3-3.8-8.6S9.5 5.8 12 3.4Z"/></svg>'
          : (e.legacy
            ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6.5-5.3 6.5-10.4A6.5 6.5 0 0 0 5.5 10.6C5.5 15.7 12 21 12 21Z"/><circle cx="12" cy="10.4" r="2.3"/></svg>'
            : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.2 12 3l8 3.2v11.6L12 21l-8-3.2Z"/><path d="M4 6.2 12 9.4l8-3.2M12 9.4V21"/></svg>');
        var main = ce('span', 'sdi-main');
        main.appendChild(ce('span', 'sdi-label', e.label + (e.type === 'region' && e.demo ? ' · 연동 예시' : (e.type === 'region' && e.locked ? ' · 실시간' : ''))));
        main.appendChild(ce('span', 'sdi-sub', e.sub));
        var cnt = ce('span', 'sdi-cnt', fmtN(e.cnt) + '곳');
        btn.appendChild(ico); btn.appendChild(main); btn.appendChild(cnt);
        btn.addEventListener('click', function () { chooseSearchEntry(e); });
        drop.appendChild(btn);
      });
      if (!q) drop.appendChild(ce('div', 'sdi-tip', '신호 코드나 공유 링크를 붙여넣으면 그 신호로 바로 이동해요'));
    }
    drop.hidden = false;
    searchOpen = true;
    $('searchInput').setAttribute('aria-expanded', 'true');
    /* 목록에 뜬 코드의 실제 신호 이름을 메모리 샤드에서 바로 보강(네트워크 없음) */
    if (codeHit && !itemById[codeHit] && !sigPreviewTried[codeHit]) {
      var rc = regionCodeFromSignalId(codeHit);
      if (rc && REGION_BY_CODE[rc]) {
        sigPreviewTried[codeHit] = 1;
        getShard(rc).then(function () {
          if (!itemById[codeHit] || !searchOpen) return;
          var cur = extractSignalCode($('searchInput').value);
          if (cur && cur.valid && cur.id === codeHit) renderSearchDrop($('searchInput').value);
        }, function () {});
      }
    }
  }
  function openSearch() { if (searchOpen) return; closeTransient('search'); renderSearchDrop($('searchInput').value); }
  function closeSearch() {
    if (!searchOpen) return;
    searchOpen = false; searchIdx = -1;
    $('searchDrop').hidden = true;
    $('searchInput').setAttribute('aria-expanded', 'false');
  }
  function chooseSearchEntry(e) {
    if (!e) return;
    if (e.type === 'signal') {
      closeSearch();
      if ($('searchInput')) { $('searchInput').value = e.id; }
      updateSearchClear();
      blurInputsAndPinShell();
      jumpToSignalCode(e.id);
      return;
    }
    closeSearch();
    if ($('searchInput')) { $('searchInput').value = e.label; }
    updateSearchClear();
    blurInputsAndPinShell();
    if (e.type === 'all') { flyToKorea(); return; }
    flyToRegion(e.code);
  }
  function updateSearchClear() {
    var has = !!$('searchInput').value;
    $('searchClear').hidden = !has;
  }
  function levelForBBox(r) {
    if (r.legacy) return 4;
    var latSpan = r.bbox[2] - r.bbox[0];
    var lonSpan = (r.bbox[3] - r.bbox[1]) * Math.cos((r.center[0] * Math.PI) / 180);
    var span = Math.max(latSpan, lonSpan);
    var lv;
    if (span <= 0.03) lv = 4;
    else if (span <= 0.06) lv = 5;
    else if (span <= 0.12) lv = 6;
    else if (span <= 0.25) lv = 7;
    else if (span <= 0.5) lv = 8;
    else if (span <= 1.0) lv = 9;
    else if (span <= 2.0) lv = 10;
    else lv = 11;
    // 넓은 화면에서는 같은 레벨이 더 넓게 보이므로 화면 폭에 맞춰 확대한다
    var w = window.innerWidth || 390;
    if (w > 500) lv -= Math.max(1, Math.round(Math.log(w / 390) / Math.log(2)));
    return Math.max(2, lv);
  }
  function fitRegion(r) {
    try {
      map.setCenter(new kakao.maps.LatLng(r.center[0], r.center[1]));
      var lv = levelForBBox(r);
      map.setLevel(lv);
      var fits = function(bb) {
        return bb && bb.latMin <= r.bbox[0] + 0.002 && bb.latMax >= r.bbox[2] - 0.002 &&
          bb.lonMin <= r.bbox[1] + 0.002 && bb.lonMax >= r.bbox[3] - 0.002;
      };
      var bb = currentBounds(), guard = 0;
      while (!fits(bb) && lv < 14 && guard++ < 10) { lv++; map.setLevel(lv); bb = currentBounds(); }
      guard = 0;
      while (lv > 1 && guard++ < 10) {
        map.setLevel(lv - 1);
        var nb = currentBounds();
        if (fits(nb)) { lv--; bb = nb; } else { map.setLevel(lv); break; }
      }
    } catch (e) {}
  }
  function clearSelectionForNav() {
    if (!selectedId) return;
    var old = selectedId;
    selectedId = null;
    refreshMarkerVisual(old);
    updateMarkerStates(true);
    if (sheetMode === 'detail') setSheetMode('home');
    updateAssistCtx();
  }
  function flyToRegion(code, opts) {
    var r = REGION_BY_CODE[code];
    if (!r || !map) return;
    opts = opts || {};
    clearSelectionForNav();
    clearSignalUrl();
    focusCode = code;
    // 울산 연동 예시 지역은 예시(실시간) 지점이 보이도록 자동으로 칩을 바꿔 둔다(전국으로 돌아오면 되돌림)
    if (!opts.keepFilter) {
      if (r.lockedDemo && filterKey !== 'all' && filterKey !== 'live') {
        autoDemoPrevKey = filterKey; autoDemoFilter = true; applyFilterKey('all');
      } else if (!r.lockedDemo && autoDemoFilter) {
        autoDemoFilter = false; applyFilterKey(autoDemoPrevKey || 'signals');
      }
    }
    liveBannerHidden = false;
    closeTransient('search');
    if ($('searchInput')) { $('searchInput').value = regionCleanLabel(r); updateSearchClear(); }
    try { fitRegion(r); } catch (e) {}
    syncRegionChipUI();
    if (!selectedId && sheetMode === 'home' && !opts.keepSeg) setHomeSeg('near');
    scheduleViewport(140);
    updateLiveBanner();
    if (opts.silent) return;
    if (code === '31140' && LIVE.enabled) toast('울산 실시간 차량신호 · 참고용 ' + fmtN(LIVE.activeCount || LIVE.items.length) + '곳');
    else toast(regionCleanLabel(r) + (r.lockedDemo ? ' · 연동 예시 1곳' : ' · ' + fmtN(r.total) + '곳'));
  }
  function flyToKorea(opts) {
    opts = opts || {};
    clearSelectionForNav();
    clearSignalUrl();
    focusCode = null;
    if (autoDemoFilter) { autoDemoFilter = false; applyFilterKey(autoDemoPrevKey || 'signals'); }
    try {
      map.setLevel(KOREA_LEVEL);
      map.setCenter(new kakao.maps.LatLng(KOREA_CENTER.lat, KOREA_CENTER.lon));
    } catch (e) {}
    syncRegionChipUI();
    if (!selectedId && sheetMode === 'home' && !opts.keepSeg) setHomeSeg('nation');
    scheduleViewport(260);
    updateLiveBanner();
  }
  function renderRegionChips() {
    var wrap = $('regionQuick');
    if (!wrap) return;
    clearNode(wrap);
    var mk = function (r) {
      if (!r) return;
      var b = ce('button', 'rchip' + (r.locked ? ' demo' : ''));
      b.type = 'button';
      b.setAttribute('data-r', r.code);
      b.setAttribute('aria-pressed', 'false');
      b.appendChild(ce('span', '', regionCleanLabel(r)));
      b.addEventListener('click', function () { flyToRegion(r.code); });
      wrap.appendChild(b);
    };
    var allBtn = ce('button', 'rchip all');
    allBtn.type = 'button';
    allBtn.setAttribute('data-r', '');
    allBtn.setAttribute('aria-pressed', 'false');
    allBtn.appendChild(ce('span', '', '전국'));
    allBtn.addEventListener('click', function () { flyToKorea(); });
    wrap.appendChild(allBtn);
    visibleFeaturedCodes().forEach(function (c) { mk(REGION_BY_CODE[c]); });
    syncRegionChipUI();
    updateTopVar();
  }

  /* ─────────── 지도 초기화 · 회전 ─────────── */
  function normDeg(d) { d = ((d + 180) % 360 + 360) % 360 - 180; return d === -180 ? 180 : d; }
  function isRotated() { return Math.abs(rotDeg) > 0.05; }
  function updateStageSize() {
    if (!stageEl) return;
    var w = window.innerWidth || document.documentElement.clientWidth || 390;
    var h = window.innerHeight || document.documentElement.clientHeight || 844;
    stageEl.style.setProperty('--stage-size', (Math.ceil(Math.sqrt(w * w + h * h)) + 12) + 'px');
  }
  function syncMapDraggable(force) {
    if (!map || !mapReady) return;
    var want = !isRotated();
    if (!force && rotDraggable === want) return;
    rotDraggable = want;
    try { if (map.setDraggable) map.setDraggable(want); } catch (e) {}
  }
  function findMarkerLayer() {
    try {
      var root = $('map'); if (!root) return null;
      var list = root.querySelectorAll('div');
      for (var i = list.length - 1; i >= 0; i--) {
        var el = list[i], s = el.getAttribute('style') || '';
        if (s.indexOf('translateZ') >= 0 && el.parentElement && el.parentElement.parentElement && el.parentElement.parentElement.id === 'map') return el;
      }
      var outer = root.firstElementChild;
      if (outer && outer.firstElementChild) {
        var kids = outer.firstElementChild.children;
        for (var k = kids.length - 1; k >= 0; k--) {
          if ((kids[k].getAttribute('style') || '').indexOf('translateZ') >= 0) return kids[k];
        }
      }
    } catch (e) {}
    return null;
  }
  function setRotating(on) {
    if (document.body.classList.contains('is-rotating') === !!on) return;
    document.body.classList.toggle('is-rotating', !!on);
  }
  function clearRotEndTimer() { if (rotEndTimer) { clearTimeout(rotEndTimer); rotEndTimer = 0; } }
  function endRotatingSoon() {
    clearRotEndTimer();
    rotEndTimer = setTimeout(function () {
      rotEndTimer = 0;
      if (!rotRaf && !rotAnimId && !mouseDrag && !twistState && !touchPan) setRotating(false);
    }, 140);
  }
  function applyRot(deg) {
    rotDeg = normDeg(deg);
    rotWant = rotDeg;
    // 스테이지 회전은 transform 을 직접 쓴다. CSS 변수로 넘기면 변수 변경이 상속돼
    // 타일·마커까지 수백 노드의 스타일이 매 프레임 재계산되지만, transform 변경은 이 레이어에만 적용된다.
    if (stageEl) {
      stageEl.style.transform = 'translate3d(-50%, -50%, 0) rotate(' + rotDeg.toFixed(2) + 'deg)';
      stageEl.dataset.rot = rotDeg.toFixed(2);
    }
    // 역회전(마커·클러스터를 화면 기준 똑바로)은 마커 레이어의 CSS 변수 1개만 갱신한다.
    // 스테이지 전체에 변수를 걸면 타일·오버레이까지 수백 노드의 스타일이 매 프레임 재계산된다.
    if (!markerLayer) markerLayer = findMarkerLayer();
    var invEl = markerLayer || stageEl;
    if (invEl) invEl.style.setProperty('--map-rot', (-rotDeg).toFixed(2) + 'deg');
    if (invEl !== stageEl && stageEl && stageEl.style.getPropertyValue('--map-rot')) stageEl.style.removeProperty('--map-rot');
    var on = isRotated();
    if (document.body.classList.contains('rot-on') !== on) document.body.classList.toggle('rot-on', on);
    var btn = $('rotBtn');
    if (btn) {
      // 지도가 rotDeg(시계 방향 +)만큼 돌면 화면에서 진짜 북쪽도 그만큼 돌아간다 → 바늘도 같은 각도
      btn.style.setProperty('--needle', rotDeg.toFixed(2) + 'deg');
      if (btn.classList.contains('rot-on') !== on) {
        btn.classList.toggle('rot-on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      var rd = Math.round(rotDeg);
      if (rotLabelDeg !== rd) {
        rotLabelDeg = rd;
        var lbl = on ? ('나침반 · 지도 ' + rd + '° 회전됨 · 탭하면 정북 복귀') : '나침반 · 정북 방향 · 탭하면 정북 복귀';
        if (btn.getAttribute('aria-label') !== lbl) btn.setAttribute('aria-label', lbl);
      }
    }
    syncMapDraggable();
  }
  /* 제스처(회전·회전 상태 팬)는 rAF당 1회만 DOM·지도에 반영한다 */
  function flushGesture() {
    gestRaf = 0;
    if (rotPendingApply) {
      rotPendingApply = false;
      applyRot(rotWant);
    }
    if (panDX || panDY) {
      var dx = panDX, dy = panDY; panDX = 0; panDY = 0;
      panScreen(dx, dy);
    }
    endRotatingSoon();
  }
  function scheduleGesture() { if (!gestRaf) gestRaf = requestAnimationFrame(flushGesture); }
  function requestRot(deg) { rotWant = normDeg(deg); rotPendingApply = true; setRotating(true); scheduleGesture(); }
  function queuePan(dx, dy) { panDX += dx; panDY += dy; setRotating(true); scheduleGesture(); }
  function cancelRotAnim() { if (rotAnimId) { try { cancelAnimationFrame(rotAnimId); } catch (e) {} rotAnimId = 0; } }
  function stopRotAnim() {
    cancelRotAnim();
    if (gestRaf) { try { cancelAnimationFrame(gestRaf); } catch (e) {} gestRaf = 0; }
    panDX = 0; panDY = 0; rotPendingApply = false; rotWant = rotDeg;
  }
  function animateRot(target, ms) {
    stopRotAnim();
    var from = rotDeg, delta = normDeg(target - from);
    if (Math.abs(delta) < 0.05) { applyRot(target); return; }
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 0;
    if (!ms) { applyRot(from + delta); return; }
    setRotating(true);
    var t0 = 0;
    function step(ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / ms);
      var e = 1 - Math.pow(1 - p, 3);
      applyRot(from + delta * e);
      if (p < 1) rotAnimId = requestAnimationFrame(step);
      else { rotAnimId = 0; applyRot(target); endRotatingSoon(); }
    }
    rotAnimId = requestAnimationFrame(step);
  }
  /* 회전 상태 팬 (screen px → 컨테이너 px 로 회전 보정 · rAF당 1회만 호출됨) */
  function panScreen(dx, dy) {
    if (!map || !mapReady) return;
    var th = rotDeg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
    var lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
    try {
      var proj = map.getProjection();
      var p = proj.containerPointFromCoords(map.getCenter());
      map.setCenter(proj.coordsFromContainerPoint(new kakao.maps.Point(p.x - lx, p.y - ly)));
    } catch (e) {}
  }
  function touchAngle(a, b) { return Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX); }
  function onTouchStart(e) {
    if (!mapReady) return;
    if (e.touches.length >= 2) {
      touchPan = null;
      var a = e.touches[0], b = e.touches[1];
      twistState = { a: touchAngle(a, b), mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2 };
      setRotating(true);
    } else if (e.touches.length === 1 && isRotated()) {
      twistState = null;
      touchPan = { lastX: e.touches[0].clientX, lastY: e.touches[0].clientY, sx: e.touches[0].clientX, sy: e.touches[0].clientY, moved: false };
    }
  }
  function onTouchMove(e) {
    if (!mapReady) return;
    if (e.touches.length >= 2) {
      var a = e.touches[0], b = e.touches[1];
      var ang = touchAngle(a, b);
      var mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
      if (!twistState) { twistState = { a: ang, mx: mx, my: my }; return; }
      var da = ang - twistState.a;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      twistState.a = ang;
      var dmx = mx - twistState.mx, dmy = my - twistState.my;
      twistState.mx = mx; twistState.my = my;
      if (da) {
        if (locMode !== 'off') dropLocToOff(false);   // 사용자가 두 손가락으로 비틀면 진행 방향 고정 해제(각도는 유지)
        cancelRotAnim(); requestRot(rotWant + da * 180 / Math.PI);
      }
      if ((dmx || dmy) && (isRotated() || rotPendingApply)) queuePan(dmx, dmy);
    } else if (e.touches.length === 1 && touchPan && isRotated()) {
      var t = e.touches[0];
      var dx = t.clientX - touchPan.lastX, dy = t.clientY - touchPan.lastY;
      touchPan.lastX = t.clientX; touchPan.lastY = t.clientY;
      if (!touchPan.moved && Math.hypot(t.clientX - touchPan.sx, t.clientY - touchPan.sy) > 6) {
        touchPan.moved = true;
        if (locMode !== 'off') dropLocToOff(true);
      }
      if (dx || dy) queuePan(dx, dy);
    }
  }
  function onTouchEnd(e) {
    var n = e.touches.length;
    if (n >= 2) {
      touchPan = null;
      var a = e.touches[0], b = e.touches[1];
      twistState = { a: touchAngle(a, b), mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2 };
    } else if (n === 1) {
      twistState = null;
      touchPan = isRotated() ? { lastX: e.touches[0].clientX, lastY: e.touches[0].clientY, sx: e.touches[0].clientX, sy: e.touches[0].clientY, moved: true } : null;
    } else {
      twistState = null;
      if (touchPan && touchPan.moved) lastDragEndAt = Date.now();
      touchPan = null;
      endRotatingSoon();
    }
  }
  function onPtrDown(e) {
    if (e.pointerType === 'touch' || !mapReady || e.button !== 0) return;
    if (!viewEl || !viewEl.contains(e.target)) return;
    if (e.shiftKey) {
      mouseDrag = { mode: 'rot', px: e.clientX, py: e.clientY, lx: e.clientX, ly: e.clientY, last: null, moved: false };
      // 회전 드래그 중에는 카카오 지도 자체 드래그를 꺼서 지도가 같이 밀리지 않게 한다
      try { if (map && map.setDraggable) { map.setDraggable(false); rotDraggable = false; } } catch (err) {}
    } else if (isRotated()) {
      mouseDrag = { mode: 'pan', sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, moved: false };
    }
  }
  function onPtrMove(e) {
    if (!mouseDrag || e.pointerType === 'touch') return;
    if (mouseDrag.mode === 'rot') {
      var dx = e.clientX - mouseDrag.px, dy = e.clientY - mouseDrag.py;
      if (!mouseDrag.moved) {
        if (Math.hypot(dx, dy) < 10) return;
        mouseDrag.moved = true;
        mouseDrag.lx = e.clientX; mouseDrag.ly = e.clientY;
        document.body.classList.add('rot-dragging');
        setRotating(true);
        e.preventDefault();
        return;
      }
      // 직선으로 끌어도 자연스럽게 돌도록 수평 이동량 기반으로 회전 (0.5° / px)
      var mdx = e.clientX - mouseDrag.lx, mdy = e.clientY - mouseDrag.ly;
      mouseDrag.lx = e.clientX; mouseDrag.ly = e.clientY;
      var da = mdx * 0.5 + mdy * 0.12;
      if (da && locMode !== 'off') dropLocToOff(false);
      cancelRotAnim();
      requestRot(rotWant + da);
      e.preventDefault();
    } else if (mouseDrag.mode === 'pan') {
      if (!mouseDrag.moved) {
        if (Math.hypot(e.clientX - mouseDrag.sx, e.clientY - mouseDrag.sy) < 5) return;
        mouseDrag.moved = true;
        document.body.classList.add('rot-dragging');
        setRotating(true);
        if (locMode !== 'off') dropLocToOff(true);
      }
      queuePan(e.clientX - mouseDrag.lx, e.clientY - mouseDrag.ly);
      mouseDrag.lx = e.clientX; mouseDrag.ly = e.clientY;
      e.preventDefault();
    }
  }
  function onPtrUp(e) {
    if (!mouseDrag || e.pointerType === 'touch') return;
    if (mouseDrag.mode === 'rot') syncMapDraggable(true);
    if (mouseDrag.moved) { lastDragEndAt = Date.now(); scheduleViewport(180); }
    mouseDrag = null;
    document.body.classList.remove('rot-dragging');
    endRotatingSoon();
  }

  function bindRotGestures() {
    viewEl = $('mapViewport');
    if (!viewEl) return;
    viewEl.addEventListener('touchstart', onTouchStart, { passive: true });
    viewEl.addEventListener('touchmove', onTouchMove, { passive: true });
    viewEl.addEventListener('touchend', onTouchEnd, { passive: true });
    viewEl.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('pointerdown', onPtrDown);
    window.addEventListener('pointermove', onPtrMove, { passive: false });
    window.addEventListener('pointerup', onPtrUp);
    window.addEventListener('pointercancel', onPtrUp);
  }
  function pinMapChrome() {
    var chrome = $('mapChrome'), mapNode = $('map');
    if (!chrome || !mapNode || chrome.firstChild) return;
    var kid = null;
    for (var i = 0; i < mapNode.children.length; i++) {
      var c = mapNode.children[i];
      if (c.style && c.style.position === 'absolute' && c.style.bottom === '0px') { kid = c; break; }
    }
    if (!kid) return;
    chrome.appendChild(kid);
    kid.style.position = 'relative'; kid.style.left = 'auto'; kid.style.bottom = 'auto'; kid.style.margin = '0';
  }

  var sdkTimeout = 0;
  function initMap() {
    if (!(window.kakao && kakao.maps && typeof kakao.maps.load === 'function')) {
      showAppError('지도를 불러오지 못했어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.');
      return;
    }
    sdkTimeout = setTimeout(function () {
      if (!mapReady) showAppError('지도를 불러오는 데 시간이 오래 걸리고 있어요. 네트워크를 확인한 뒤 다시 시도해 주세요.');
    }, 9000);
    kakao.maps.load(function () {
      try {
        if (!kakao.maps.Map) throw new Error('Map unavailable');
        stageEl = $('mapStage');
        updateStageSize();
        map = new kakao.maps.Map($('map'), {
          center: new kakao.maps.LatLng(KOREA_CENTER.lat, KOREA_CENTER.lon),
          level: KOREA_LEVEL,
          mapTypeId: kakao.maps.MapTypeId.ROADMAP,
          draggable: true, scrollwheel: true,
          zoomControl: false, mapTypeControl: false, scaleControl: false, logoControl: true
        });
        clusterer = new kakao.maps.MarkerClusterer({
          map: map, markers: [], gridSize: 56, averageCenter: true, minLevel: 4,
          disableClickZoom: false, calculator: [8, 20, 50], styles: CLUSTER_STYLES
        });
        kakao.maps.event.addListener(map, 'idle', function () { scheduleViewport(90); });
        kakao.maps.event.addListener(map, 'dragstart', function () {
          focusCode = null;
          if (locMode !== 'off') dropLocToOff(true);
        });
        kakao.maps.event.addListener(map, 'click', function (e) {
          if (posMode) { var qll = e && e.latLng; if (qll) posSetPoint(qll.getLat(), qll.getLng()); return; }
          if (GW.pick) { var pll = e && e.latLng; if (pll) gwHandleMapClick(pll.getLat(), pll.getLng()); return; }
          if (Date.now() - lastMarkerClickAt < 350) return;
          if (Date.now() - lastDragEndAt < 300) return;
          if (selectedId || sheetMode === 'detail') backToHomeSheet('mid');
          else if (sheetSnap !== 'min') applySheetSnap('min');
        });
        mapReady = true;
        clearTimeout(sdkTimeout);
        hideBoot();
        $('appError').hidden = true;
        pinMapChrome();
        applyRot(0);
        syncMapDraggable(true);
        updateTopVar();
        scheduleViewport(60);
        startTick();
        startLiveLayer();
        setTimeout(handleDeepLink, 60);
      } catch (e) {
        showAppError('지도를 초기화하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.');
      }
    });
  }

  /* ─────────── 시트 · 탭 (3단계 스냅: min / mid / full) ─────────── */
  var sheetEl;
  /* iOS Safari: 키보드·주소창·포커스 때문에 문서가 살짝 스크롤된 채 남거나 입력창에 포커스가 남은 상태를 정리한다.
     (고정 위치 요소들이 화면 밖/어중간에 걸리는 것을 막는다) */
  function blurInputsAndPinShell() {
    try {
      var ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) ae.blur();
      window.scrollTo(0, 0);
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    } catch (e) {}
  }
  /* 시트 아래 예약 띠 높이(떠 있는 탭 바 58px + 아래 여백 10px + 홈 인디케이터 안전 영역 + 여유) */
  function sheetReservePx() {
    if (!sheetEl) return 96;
    try {
      var pb = parseFloat(getComputedStyle(sheetEl).paddingBottom);
      return pb > 0 ? pb : 96;
    } catch (e) { return 96; }
  }
  /* 상세 시트가 접힘(min)일 때도 헤더·탭 줄(정보|신호 맞추기|댓글·제보)·실측 배지가 모두 예약 띠 위에 들어와야 한다.
     이 높이를 최소값으로 강제해, 어떤 상태에서도 떠 있는 하단 탭 바가 상세 내용을 덮지 않게 한다. */
  function detailMinHeightPx() {
    var need = 0;
    try {
      var detail = $('sheetDetail');
      if (detail && !detail.hidden) {
        var grip = $('sheetGrip'), head = detail.querySelector('.sheet-head'), tabs = detail.querySelector('.sheet-tabs');
        var body = $('sheetBody'), st = detail.querySelector('.status-row');
        var headH = head ? head.offsetHeight : 0;
        var tabsH = tabs ? tabs.offsetHeight + (parseFloat(getComputedStyle(tabs).marginTop) || 0) : 0;
        var bodyTop = 0, bodyBottom = 0;
        if (body) { var bcs = getComputedStyle(body); bodyTop = parseFloat(bcs.paddingTop) || 0; bodyBottom = parseFloat(bcs.paddingBottom) || 0; }
        var stH = st ? st.offsetHeight : 0;
        if (headH > 0 && tabsH > 0) {
          need = (grip ? grip.offsetHeight : 22) + headH + tabsH + bodyTop + stH + Math.min(bodyBottom, 12) + 8;
        }
      }
    } catch (e) {}
    if (!(need > 120)) need = 199;   // 측정 불가 시 기본값(그립 22 + 헤더 71 + 탭 56 + 상태줄 50)
    return Math.ceil(sheetReservePx() + need);
  }
  function sheetHeightFor(snap) {
    var H = window.innerHeight || 844;
    /* 접힘(min)은 그립(22) + 홈 세그먼트 한 줄(56) + 여유(8) + 하단 예약 띠가 항상 다 들어오는 높이 */
    var minH = Math.max(206, Math.ceil(sheetReservePx() + 86));
    var midH = Math.max(330, Math.min(Math.round(H * 0.5), 460));
    var fullH = Math.round(H * 0.86);
    var dMin = (sheetMode === 'detail' && sheetOpen) ? Math.max(minH, detailMinHeightPx()) : 0;
    if (dMin) { if (midH < dMin) midH = dMin; if (fullH < midH) fullH = midH; }
    if (snap === 'full') return fullH;
    if (snap === 'mid') return midH;
    return dMin || minH;
  }
  function isSheetFullPx() { return sheetHeightFor('full'); }
  function isSheetMidPx() { return sheetHeightFor('mid'); }
  function applySheetSnap(snap) {
    if (!sheetEl) return;
    if (snap !== 'min' && snap !== 'mid' && snap !== 'full') snap = 'mid';
    sheetSnap = snap;
    var h = sheetHeightFor(snap);
    sheetEl.style.setProperty('--sheet-h', h + 'px');
    if (isDesktopPanel()) {
      // 데스크톱은 좌측 고정 패널 레이아웃이라 지도 위 요소를 시트 높이로 밀지 않는다
      document.documentElement.style.setProperty('--sheet-h', '0px');
      document.body.classList.remove('sheet-full');
      document.body.classList.remove('sheet-min');
    } else {
      document.documentElement.style.setProperty('--sheet-h', h + 'px');
      document.body.classList.toggle('sheet-full', !!sheetOpen && snap === 'full');
      document.body.classList.toggle('sheet-min', !!sheetOpen && snap === 'min');
    }
    if (viewMode === 'overview') scheduleViewport(80);
    else updateSignalHud();
    setTimeout(function () { if (viewMode === 'overview') scheduleViewport(0); }, 330);
    updateScrollFade();
  }
  function setSheetSnap(s) { applySheetSnap(s); }
  function setActiveTab(tab) {
    activeBottomTab = tab;
    var tabs = document.querySelectorAll('#tabbar .btab[data-btab]');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-btab') === tab;
      tabs[i].classList.toggle('on', on);
      if (on) tabs[i].setAttribute('aria-current', 'page'); else tabs[i].removeAttribute('aria-current');
    }
    syncHeadingActivity();
  }
  /* 현재 보이는 화면(시트 모드·상세 탭·즐겨찾기 출처)에서 하단 5탭 활성 표시를 결정한다 */
  function syncBottomTab() {
    var t = 'map';
    if (isMySheetMode(sheetMode)) t = 'my';
    else if (sheetMode === 'saved') t = 'my';
    else if (sheetMode === 'trips') t = 'trips';
    else if (sheetMode === 'detail') {
      if (sheetTab === 'measure') t = 'measure';
      else if (sheetTab === 'comments') t = 'report';
    }
    setActiveTab(t);
  }
  /* 시트 모드가 바뀔 때 이전 화면의 모달·도우미·티켓이 다음 화면을 덮지 않도록 정리 */
  function hideTransientForSheetSwitch() {
    var pm = $('profileModal'), lm = $('loginModal'), nm = $('noticeModal'), gm = $('gwModal'), sm = $('shopModal');
    if (pm && !pm.hidden) pm.hidden = true;
    if (lm && !lm.hidden) lm.hidden = true;
    if (nm && !nm.hidden) nm.hidden = true;
    if (gm && !gm.hidden) gm.hidden = true;
    if (sm && !sm.hidden) { sm.hidden = true; shopUi.open = false; }
    if ($('savedCardModal') && !$('savedCardModal').hidden) $('savedCardModal').hidden = true;
    if (GUIDE.obOpen) closeOnboarding();
    if (GUIDE.wnOpen) closeWhatsNew();
    if (assistOpen) {
      assistOpen = false;
      if ($('assistPanel')) $('assistPanel').hidden = true;
      var ab = $('assistBtn'); if (ab) ab.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('assist-open');
    }
    if ($('assistTicket')) $('assistTicket').hidden = true;
    setInfoPop(false);
    syncModalClass();
  }
  function setSheetMode(mode) {
    var prev = sheetMode;
    if (posMode && mode !== 'detail') closePosPropose(true);
    sheetMode = mode;
    if (prev !== mode) { cmtEdit = null; cmtEditErr = ''; cmtDel = null; commentNotice = ''; tkEdit = null; tkEditErr = ''; tkDel = null; tkNotice = ''; }
    var home = $('sheetHome'), saved = $('sheetSaved'), detail = $('sheetDetail'), mine = $('sheetMy'), sub = $('sheetSub'), trips = $('sheetTrips');
    if (home) home.hidden = mode !== 'home';
    if (saved) saved.hidden = mode !== 'saved';
    if (detail) detail.hidden = mode !== 'detail';
    if (mine) mine.hidden = mode !== 'my';
    if (sub) sub.hidden = !(mode === 'myfix' || mode === 'mycmt');
    if (trips) trips.hidden = mode !== 'trips';
    document.body.classList.toggle('my-open', isMySheetMode(mode));
    hideTransientForSheetSwitch();
    if (mode === 'home') {
      if (homeSeg === 'near') updateNearbyList(); else updateNationPane();
    } else if (mode === 'saved') {
      setText($('savedTitle'), savedOrigin === 'my' ? '즐겨찾기 목록' : '저장한 신호');
      var backB = $('savedBack'); if (backB) backB.setAttribute('aria-label', savedOrigin === 'my' ? 'MY로 돌아가기' : '지도로 돌아가기');
      renderSavedPane();
    } else if (mode === 'my') {
      renderMyPane();
    } else if (mode === 'myfix') {
      setText($('subTitle'), '내 보정 목록');
      setText($('subSub'), '내가 직접 맞춘 신호 시간이에요 · 눌러서 지도에서 보기');
      renderMyFixes();
    } else if (mode === 'mycmt') {
      setText($('subTitle'), '내 댓글 목록');
      setText($('subSub'), '내가 남긴 현장 제보예요 · 수정·삭제할 수 있어요');
      renderMyComments();
    } else if (mode === 'detail') {
      updateAlertBtn();
    } else if (mode === 'trips') {
      gwOnTripsOpen();
    }
    updateSignalHud();
    updateLiveBanner();
    syncBottomTab();
    updateScrollFade();
  }
  function setHomeSeg(seg) {
    homeSeg = seg === 'nation' ? 'nation' : 'near';
    var a = $('segNear'), b = $('segNation'), pN = $('paneNear'), pT = $('paneNation');
    if (a) { a.classList.toggle('on', homeSeg === 'near'); a.setAttribute('aria-selected', homeSeg === 'near' ? 'true' : 'false'); }
    if (b) { b.classList.toggle('on', homeSeg === 'nation'); b.setAttribute('aria-selected', homeSeg === 'nation' ? 'true' : 'false'); }
    if (pN) pN.hidden = homeSeg !== 'near';
    if (pT) pT.hidden = homeSeg !== 'nation';
    if (sheetMode === 'home') {
      if (homeSeg === 'near') updateNearbyList(); else updateNationPane();
    }
    syncHeadingActivity();
  }
  function openHomeSheet(snap, keepSelection) {
    if (!sheetEl) return;
    sheetOpen = true;
    if (!keepSelection && selectedId) {
      var old = selectedId;
      selectedId = null;
      refreshMarkerVisual(old);
      updateMarkerStates(true);
    }
    setSheetMode('home');
    sheetEl.classList.add('open');
    sheetEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    applySheetSnap(snap || (sheetSnap === 'min' ? 'min' : 'mid'));
    updateAssistCtx();
    updateSignalHud();
    updateLiveBanner();
  }
  function openSheet(snap) {
    if (!sheetEl) return;
    sheetOpen = true;
    sheetEl.classList.add('open');
    sheetEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    applySheetSnap(snap || 'mid');
    closeTransient('sheet');
  }
  function backToHomeSheet(snap) {
    if (!sheetEl) return;
    if (posMode) closePosPropose(true);
    clearPosPreview();
    resetAlert();
    if (selectedId) {
      var old = selectedId;
      selectedId = null;
      refreshMarkerVisual(old);
      updateMarkerStates(true);
    }
    setSheetMode('home');
    sheetOpen = true;
    sheetEl.classList.add('open');
    sheetEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    applySheetSnap(snap || 'mid');
    updateAssistCtx();
    updateSignalHud();
    updateLiveBanner();
  }
  function closeSheet() {
    if (!sheetEl) return;
    if (sheetMode === 'detail' || selectedId) { backToHomeSheet('mid'); return; }
    applySheetSnap('min');
  }
  function clearSelection() {
    if (!selectedId) return;
    if (posMode) closePosPropose(true);
    clearPosPreview();
    resetAlert();
    var old = selectedId;
    selectedId = null;
    refreshMarkerVisual(old);
    updateMarkerStates(true);
    updateAssistCtx();
    updateLiveBanner();
    updateSignalHud();
  }
  function setTab(tab) {
    if (posMode && tab !== 'info') closePosPropose(true);
    sheetTab = tab;
    ['info', 'measure', 'comments'].forEach(function (t) {
      var b = $('tab' + t.charAt(0).toUpperCase() + t.slice(1));
      var p = $('pane' + t.charAt(0).toUpperCase() + t.slice(1));
      if (b) { b.classList.toggle('on', t === tab); b.setAttribute('aria-selected', t === tab ? 'true' : 'false'); }
      if (p) p.hidden = t !== tab;
    });
    // 측정 마법사는 단계·시계·큰 버튼이 한눈에 들어오도록 시트를 자동 확장
    if (sheetOpen && tab === 'measure') applySheetSnap('full');
    if (tab === 'measure') { resetWizard(true); renderMeasureTab(); setActiveTab('measure'); }
    if (tab === 'comments') { renderComments(); setActiveTab('report'); loadCloudComments(selectedId); loadCommentLikes(selectedId); loadCommEndorsed(false); }
    if (tab === 'info') { updateSheetLive(Date.now()); setActiveTab('map'); }
    var body = $('sheetBody'); if (body) body.scrollTop = 0;
    updateScrollFade();
  }
  function initSheetDrag() {
    var grip = $('sheetGrip');
    if (!grip) return;
    var drag = null;
    function applyDragHeight(h) {
      sheetEl.style.setProperty('--sheet-h', h + 'px');
      document.documentElement.style.setProperty('--sheet-h', h + 'px');
    }
    grip.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      var cur = sheetEl.getBoundingClientRect().height;
      drag = {
        id: e.pointerId, sy: e.clientY, h: cur, target: cur, moved: false,
        y: e.clientY, t: (window.performance && performance.now) ? performance.now() : Date.now(), v: 0, raf: 0
      };
      try { grip.setPointerCapture(e.pointerId); } catch (err) {}
      document.body.classList.add('sheet-dragging');
    });
    grip.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dy = e.clientY - drag.sy;
      if (!drag.moved && Math.abs(dy) < 6) return;
      drag.moved = true;
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      var dt = Math.max(1, now - drag.t);
      var inst = (e.clientY - drag.y) / dt;          // px/ms · 음수 = 위로(펼침)
      drag.v = drag.v * 0.55 + inst * 0.45;          // 손가락 속도 평활
      drag.y = e.clientY; drag.t = now;
      drag.target = clampNum(drag.h - dy, sheetHeightFor('min'), isSheetFullPx() + 40);
      if (!drag.raf) {
        drag.raf = requestAnimationFrame(function () {
          if (!drag) return;
          drag.raf = 0;
          applyDragHeight(Math.round(drag.target));
        });
      }
    });
    function end(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag;
      if (d.raf) { try { cancelAnimationFrame(d.raf); } catch (err) {} d.raf = 0; }
      drag = null;
      document.body.classList.remove('sheet-dragging');
      if (d.moved) {
        var cur = d.target;
        var v = d.v || 0;
        // 놓는 순간 속도까지 반영한 예상 높이로 스냅을 고른다 (가볍게 튕겨도 다음 단으로 넘어감)
        var proj = clampNum(cur - v * 180, sheetHeightFor('min'), sheetHeightFor('full'));
        var snaps = ['min', 'mid', 'full'], best = 'mid', bd = Infinity;
        snaps.forEach(function (sn) {
          var dd = Math.abs(sheetHeightFor(sn) - proj);
          if (dd < bd) { bd = dd; best = sn; }
        });
        applySheetSnap(best);
        lastDragEndAt = Date.now();
      } else {
        applySheetSnap(sheetSnap === 'min' ? 'mid' : (sheetSnap === 'mid' ? 'full' : 'min'));
        lastDragEndAt = Date.now();
      }
    }
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  }

  function selectItem(id, opts) {
    var it = itemById[id];
    if (!it) return false;
    opts = opts || {};
    if (posMode) closePosPropose(true);   // 다른 신호를 여는 순간 위치 제안 모드는 끝낸다
    /* 검색창에서 코드로 찾은 직후 등: iOS 키보드 닫힘·문서 스크롤 잔상을 먼저 정리한 뒤 시트를 연다 */
    blurInputsAndPinShell();
    if (selectedId && selectedId !== id) { refreshMarkerVisual(selectedId); resetAlert(); }
    selectedId = id;
    if (id !== deepLinkState.id) clearSignalUrl();   // 공유 링크로 열어 둔 주소(?signal=)는 다른 신호를 고르면 지운다
    wzTab = 'tap';
    resetWizard(false);
    renderSheetStatic(it);
    setSheetMode('detail');
    setTab('info');
    openSheet(opts.snap || 'mid');
    syncPosPreview(it);
    updateMarkerStates(true);
    updateSheetLive(Date.now());
    updateAssistCtx();
    updateSignalHud();
    updateLiveBanner();
    if (it.pedLive) fetchSeoulPed(it);
    if (opts.pan !== false) panToItem(it);
    loadCloudComments(id);            // 상세창을 열 때 서버(signal_comments)의 보이는 제보를 불러와 로컬 캐시와 머지
    return true;
  }
  function panToItem(it) {
    if (!map || !mapReady) return;
    try {
      var b = currentBounds();
      var span = b ? (b.latMax - b.latMin) : 0.02;
      var H = window.innerHeight || 844;
      var topH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || 100;
      var sheetH = sheetOpen ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sheet-h')) || sheetHeightFor(sheetSnap)) : 0;
      var ratio = Math.max(0, Math.min(0.34, ((sheetH - topH) / 2) / H));
      map.setCenter(new kakao.maps.LatLng(it.lat - span * ratio, it.lon));
      scheduleViewport(160);
    } catch (e) {}
  }
  function kindLabelOf(it) {
    if (it.locked) return it.demo ? '연동 예시 신호 · 테스트' : (it.vehicleLive ? '실시간 차량신호 · 참고용' : (it.pedLive ? '실시간 보행신호 · 참고용' : '실시간 연동 신호'));
    var isGapOsm = !!(it.osm && String(it.id || '').indexOf('osm-') === 0);
    if (it.type === 'cw') {
      if (isGapOsm) return it.layer === 'ped' ? 'OSM 보강 · 보행신호 횡단보도' : 'OSM 보강 · 횡단보도(신호 정보 없음)';
      if (it.osm) return 'OSM 신설 보완 · 횡단보도';
      return it.layer === 'ped' ? '보행신호 횡단보도' : '신호 정보 없음(확인 전)';
    }
    if (isGapOsm) return 'OSM 보강 · 신호등 지점';
    if (it.osm) return 'OSM 신설 보완 · 신호등';
    if (it.tgis || String(it.id || '').indexOf('tgis-') === 0) return '서울 T-GIS · 신호등 지점';
    return '신호등 지점';
  }
  function regionLabelOf(it) {
    if (it && it.vehicleLive) return '울산광역시';
    if (it && it.pedLive) return '서울특별시';
    var r = REGION_BY_CODE[it.region];
    return regionCleanLabel(r);
  }
  function renderSheetStatic(it) {
    setText($('shKind'), kindLabelOf(it));
    if ($('board')) $('board').classList.toggle('vehicle', !!it.vehicleLive);
    setText($('shTitle'), it.title || '횡단보도');
    var jibunTxt = (it.jibun || '') + (regionLabelOf(it) ? (it.jibun ? ' · ' : '') + regionLabelOf(it) : '');
    setText($('shJibun'), jibunTxt);
    setText($('shDist'), '');
    updateFavButton(it);
    updatePinButton(it);
    renderLocBox(it);
    renderOfficial(it);
    renderLockNote(it);
    updateSourceLine(it);
    // 측정 탭 잠금/안내
    var isLocked = !!it.locked;
    $('wzLock').hidden = !isLocked;
    $('wizardPane').hidden = isLocked;
    if (isLocked) {
      clearNode($('wzLock'));
      $('wzLock').className = 'lock-note lg' + (it.demo ? '' : ' live-note');
      var b = ce('b', '', it.demo ? '연동 예시 신호 · 수정 잠금' : (it.vehicleLive ? '실시간 차량신호 · 수정 잠금' : (it.pedLive ? '실시간 보행신호 · 수정 잠금' : '실시간 연동 신호 · 수정 잠금')));
      $('wzLock').appendChild(b);
      $('wzLock').appendChild(document.createTextNode(it.demo
        ? '실시간 API 연동은 준비 중이에요. 이 지점은 잠금·표시 방식을 미리 보여 드리는 예시이며 숫자는 실제 신호가 아닌 시뮬레이션 값이에요. 로그인해도 시간을 맞출 수 없어요.'
        : (it.vehicleLive
          ? '행안부 15157604 울산광역시 실시간 차량신호(직진·좌회전 기준 · 보행신호 아님)라 로그인해도 시간을 맞출 수 없어요. 응답이나 값이 ' + Math.round(LIVE_STALE_MS / 1000) + '초 넘게 오래되면 배지가 「실시간 차량신호 · 참고용」에서 「연동 지연」으로 바뀝니다.'
          : (it.pedLive
            ? '서울 T-Data 10381 실시간 보행신호(참고용)라 로그인해도 시간을 맞출 수 없어요. 이 교차로를 보고 있는 동안만 ' + Math.round(SEOUL_PED_POLL_MS / 1000) + '초마다 조회하고, 값이 ' + Math.round(LIVE_STALE_MS / 1000) + '초 넘게 오래되면 배지가 「실시간 보행신호 · 참고용」에서 「연동 지연」으로 바뀝니다.'
            : '공식 실시간 API(' + (it.lockSource || '행안부 15157604') + ')와 연동된 신호라 로그인해도 시간을 맞출 수 없어요. 응답이 ' + Math.round(LOCK_STALE_MS / 1000) + '초 넘게 끊기면 배지가 「실시간 연동」에서 「연동 지연」으로 바뀝니다.'))));
    }
    // 탭 가능 여부 (신호 정보가 없는 횡단은 보정 대상 아님)
    var tabM = $('tabMeasure');
    tabM.disabled = !it.timer && !isLocked;
    tabM.setAttribute('aria-disabled', tabM.disabled ? 'true' : 'false');
    updateCommentCount(it);
    if (tabM.disabled && sheetTab === 'measure') setTab('info');
  }
  function renderLockNote(it) {
    var n = $('shLockNote');
    if (!it.locked) { n.hidden = true; return; }
    n.hidden = false;
    clearNode(n);
    n.className = 'lock-note' + (it.demo ? '' : ' live-note');
    if (it.demo) {
      n.appendChild(ce('b', '', '🔒 연동 예시 신호 · 로그인해도 수정 불가'));
      n.appendChild(document.createTextNode('실시간 API 연동은 준비 중이에요. 이 지점은 잠금·표시 방식을 미리 보여 드리는 예시이며, 숫자는 실제 신호 값이 아닌 시뮬레이션 값이에요.'));
    } else if (it.vehicleLive) {
      n.appendChild(ce('b', '', '🔒 실시간 API 연동 신호 — 로그인해도 수정 불가'));
      n.appendChild(document.createTextNode('출처: ' + (it.lockSource || '행안부 15157604') + '. 보행신호가 아닌 차량신호(직진·좌회전 기준) 참고용 값이며, 응답이나 값이 ' + Math.round(LIVE_STALE_MS / 1000) + '초 넘게 오래되면 「연동 지연」으로 표시돼요.'));
    } else if (it.pedLive) {
      n.appendChild(ce('b', '', '🔒 실시간 API 연동 신호 — 로그인해도 수정 불가'));
      n.appendChild(document.createTextNode('출처: ' + (it.lockSource || '서울 T-Data 10381') + '. 보행신호 참고용 값이며, 지금 보고 있는 교차로만 ' + Math.round(SEOUL_PED_POLL_MS / 1000) + '초마다 새로 조회하고 닫으면 멈춰요. 값이 ' + Math.round(LIVE_STALE_MS / 1000) + '초 넘게 오래되면 「연동 지연」으로 표시돼요.'));
    } else {
      n.appendChild(ce('b', '', '🔒 실시간 API 연동 신호 — 로그인해도 수정 불가'));
      n.appendChild(document.createTextNode('출처: ' + (it.lockSource || '공식 실시간 API') + '. 값은 API가 자동으로 갱신하며, 응답이 ' + Math.round(LOCK_STALE_MS / 1000) + '초 넘게 없으면 「연동 지연」 상태로 표시돼요.'));
    }
  }
  function updateSourceLine(it) {
    if (it && it.vehicleLive) {
      var lst = itemState(it) === 'stale';
      var l2 = '현재 값 출처: ' + (lst ? '연동 지연(마지막 수신 차량신호 값)' : '실시간 차량신호 · 참고용') + ' · 보행신호 아님(직진·좌회전 기준)' + (it.live && it.live.regDt ? ' · 원본 갱신 ' + it.live.regDt : '');
      setText($('shSourceLine'), l2);
      return;
    }
    if (it && it.pedLive) {
      var pst = itemState(it);
      var l3;
      if (pst === 'idle') l3 = '현재 값 출처: 실시간 조회 전 · 서울 T-Data 10381 실시간 보행신호(탭하면 조회)';
      else l3 = '현재 값 출처: ' + (pst === 'stale' ? '연동 지연(마지막 수신 보행신호 값)' : '실시간 보행신호 · 참고용') + ' · 서울 T-Data 10381' + (it.live && it.live.regDt ? ' · 원본 전송 ' + it.live.regDt : '');
      setText($('shSourceLine'), l3);
      return;
    }
    var st = itemState(it);
    var r = REGION_BY_CODE[it.region];
    var src = st === 'demo' ? '테스트 시뮬레이션 값' : (st === 'live' ? '실시간 API 값(자동 갱신)' : st === 'stale' ? '실시간 API 응답 지연(마지막 수신 값)' : '공공데이터 기준');
    var line = '현재 값 출처: ' + stateLabel(st) + (st === 'live' || st === 'stale' ? '' : ' · ' + src);
    var bd = it.baseDate || (r && r.baseDate) || '';
    if (bd && !it.locked) line += ' · 기준일 ' + bd;
    setText($('shSourceLine'), line);
  }
  function updateFavButton(it) {
    var b = $('shFav');
    if (!b) return;
    var on = !!favs[it.id];
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', on ? '즐겨찾기 해제' : '즐겨찾기 추가');
  }

  /* ─────────── 지번 기준 대략 위치 안내 · 위치 수정 제안 ───────────
     · 공공 표준데이터(sg-·cw-)는 주소(지번) 중심 좌표라 실제 횡단보도와 다를 수 있다.
     · 25m 이내 OSM 지점 자동 스냅은 0건(공백 보강 OSM이 공식 자료 30m 내 겹치면 제외됨) → 데이터는 그대로 두고 안내 배지로 정직하게 알린다.
     · 위치 수정은 공개 좌표를 바로 덮어쓰지 않고 support_tickets('신호 위치·누락') 제안으로 접수 → 관리자 확인 대기.
     · 제안한 사람 화면에는 localStorage 미리보기만 표시한다(공개 좌표 불변). */
  function isParcelApprox(it) {
    if (!it || it.locked) return false;
    var id = String(it.id || '');
    return id.indexOf('sg-') === 0 || id.indexOf('cw-') === 0;
  }
  function getPosProposals() {
    var o = readJson(LS.posProp, {});
    return (o && typeof o === 'object') ? o : {};
  }
  function getPosProposal(id) { return getPosProposals()[id] || null; }
  function savePosProposal(id, prop) { var o = getPosProposals(); o[id] = prop; writeJson(LS.posProp, o); }
  function renderLocBox(it) {
    var box = $('shLocBox');
    if (!box) return;
    if (!isParcelApprox(it)) { box.hidden = true; return; }
    box.hidden = false;
    setText($('shLocBadge'), '지번 기준 대략 위치');
    setText($('shLocSrc'), it.type === 'cw' ? '전국횡단보도표준데이터' : '전국신호등표준데이터');
    setText($('shLocHelp'), '공공데이터 주소(지번) 기준이라 실제 횡단보도와 위치가 다를 수 있어요.');
    var prop = getPosProposal(it.id);
    var pv = $('shLocPrev');
    if (pv) {
      if (prop) {
        pv.hidden = false;
        pv.textContent = '제안한 위치(내 화면 미리보기 · 관리자 확인 대기)' + (prop.deltaM ? ' · ' + prop.deltaM + 'm 이동' : '') + (prop.ticketNo ? ' · ' + prop.ticketNo : '');
      } else { pv.hidden = true; pv.textContent = ''; }
    }
    setText($('shPosBtnTxt'), prop ? '위치 다시 제안' : '위치 수정 제안');
  }
  function clearPosPreview() {
    try { if (posPrevOv) posPrevOv.setMap(null); } catch (e) {}
    posPrevOv = null;
  }
  function syncPosPreview(it) {
    clearPosPreview();
    if (!it || !map || !mapReady || posMode) return;
    if (selectedId !== it.id || sheetMode !== 'detail') return;
    var prop = isParcelApprox(it) ? getPosProposal(it.id) : null;
    if (!prop) return;
    try {
      if (!(window.kakao && kakao.maps && kakao.maps.CustomOverlay)) return;
      var el = ce('div', 'pos-prev');
      el.innerHTML = '<span class="pos-prev-ring"></span><span class="pos-prev-lab">내 제안 위치 · 확인 대기</span>';
      posPrevOv = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(prop.lat, prop.lon), content: el, xAnchor: 0.5, yAnchor: 0.5, zIndex: 38, clickable: false });
      posPrevOv.setMap(map);
    } catch (e) {}
  }
  function posMoveDist() { return posMode ? haversine(posMode.origLat, posMode.origLon, posMode.lat, posMode.lon) : 0; }
  function updatePosBar() {
    var bar = $('posBar');
    if (!bar || !posMode) return;
    var d = posMoveDist();
    bar.setAttribute('data-dist', String(Math.round(d)));
    setText($('posSub'), d < 1 ? '아직 원래 위치예요 · 지도를 눌러 옮겨 주세요' : Math.round(d) + 'm 이동 · 이 위치로 제안하려면 아래 버튼');
  }
  function ensurePosOverlays() {
    if (!posMode || !map || !(window.kakao && kakao.maps && kakao.maps.CustomOverlay)) return;
    if (!posOrigOv) {
      var oel = ce('div', 'pos-orig');
      oel.innerHTML = '<span class="pos-orig-ring"></span><span class="pos-orig-lab">원래 위치(지번)</span>';
      posOrigOv = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(posMode.origLat, posMode.origLon), content: oel, xAnchor: 0.5, yAnchor: 0.5, zIndex: 40, clickable: false });
      posOrigOv.setMap(map);
    }
    if (!posPinOv) {
      var pel = ce('div', 'pos-pin');
      pel.innerHTML = '<span class="pos-pin-head"></span><span class="pos-pin-lab">제안 위치</span>';
      pel.addEventListener('pointerdown', posPinDragStart);
      posPinOv = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(posMode.lat, posMode.lon), content: pel, xAnchor: 0.5, yAnchor: 0.9, zIndex: 42, clickable: true });
      posPinOv.setMap(map);
    }
    try {
      if (!posLine && kakao.maps.Polyline) {
        posLine = new kakao.maps.Polyline({
          path: [new kakao.maps.LatLng(posMode.origLat, posMode.origLon), new kakao.maps.LatLng(posMode.lat, posMode.lon)],
          strokeWeight: 3, strokeColor: '#2563EB', strokeOpacity: 0.75, strokeStyle: 'dashed'
        });
        posLine.setMap(map);
      }
    } catch (e) {}
  }
  /* 화면 좌표 → 위도·경도(지도가 회전해 있어도 스테이지 회전을 되돌려 계산) */
  function posClientToLatLng(cx, cy) {
    var w = window.innerWidth || 390, h = window.innerHeight || 844;
    var Cx = w / 2, Cy = h / 2;
    var rad = rotDeg * Math.PI / 180;
    var dx = cx - Cx, dy = cy - Cy;
    var rx = dx * Math.cos(-rad) - dy * Math.sin(-rad);
    var ry = dx * Math.sin(-rad) + dy * Math.cos(-rad);
    var stW = stageEl ? stageEl.offsetWidth : w, stH = stageEl ? stageEl.offsetHeight : h;
    var left = Cx - stW / 2, top = Cy - stH / 2;
    var px = rx + Cx - left, py = ry + Cy - top;
    try {
      var proj = map.getProjection();
      if (proj && proj.coordsFromContainerPoint) {
        var ll = proj.coordsFromContainerPoint(new kakao.maps.Point(px, py));
        if (ll && ll.getLat) return { lat: ll.getLat(), lon: ll.getLng() };
      }
    } catch (e) {}
    try {
      var b = map.getBounds();
      if (b && b.getSouthWest) {
        var sw = b.getSouthWest(), ne = b.getNorthEast();
        var fx = px / stW, fy = py / stH;
        return { lat: ne.getLat() + (sw.getLat() - ne.getLat()) * fy, lon: sw.getLng() + (ne.getLng() - sw.getLng()) * fx };
      }
    } catch (e2) {}
    return null;
  }
  function posSetPoint(lat, lon) {
    if (!posMode) return false;
    lat = +(+lat).toFixed(6); lon = +(+lon).toFixed(6);
    if (!isFinite(lat) || !isFinite(lon)) return false;
    var d = haversine(posMode.origLat, posMode.origLon, lat, lon);
    if (d > POS_MAX_MOVE_M) { toast('원래 위치에서 ' + POS_MAX_MOVE_M + 'm 넘게는 옮길 수 없어요'); return false; }
    posMode.lat = lat; posMode.lon = lon;
    try { if (posPinOv) posPinOv.setPosition(new kakao.maps.LatLng(lat, lon)); } catch (e) {}
    try { if (posLine && posLine.setPath) posLine.setPath([new kakao.maps.LatLng(posMode.origLat, posMode.origLon), new kakao.maps.LatLng(lat, lon)]); } catch (e) {}
    updatePosBar();
    return true;
  }
  function posPinDragStart(e) {
    if (!posMode) return;
    e.preventDefault(); e.stopPropagation();
    posPinDrag = { id: e.pointerId };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    document.addEventListener('pointermove', posPinDragMove);
    document.addEventListener('pointerup', posPinDragEnd);
    document.addEventListener('pointercancel', posPinDragEnd);
  }
  function posPinDragMove(e) {
    if (!posMode || !posPinDrag || e.pointerId !== posPinDrag.id) return;
    e.preventDefault();
    var ll = posClientToLatLng(e.clientX, e.clientY);
    if (ll) posSetPoint(ll.lat, ll.lon);
  }
  function posPinDragEnd(e) {
    if (posPinDrag && e.pointerId !== posPinDrag.id) return;
    posPinDrag = null;
    document.removeEventListener('pointermove', posPinDragMove);
    document.removeEventListener('pointerup', posPinDragEnd);
    document.removeEventListener('pointercancel', posPinDragEnd);
  }
  function openPosPropose() {
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) return;
    if (it.locked) { toast('실시간 API 연동 신호는 위치 제안을 받지 않아요'); return; }
    if (!isParcelApprox(it)) return;
    if (posMode) closePosPropose(true);
    posMode = { id: it.id, origLat: it.lat, origLon: it.lon, lat: it.lat, lon: it.lon };
    autoDemoFilter = false;
    closeTransient('pos');
    clearPosPreview();
    var bar = $('posBar');
    if (bar) { bar.hidden = false; bar.setAttribute('data-signal', it.id); }
    updatePosBar();
    if (sheetOpen) applySheetSnap('min');
    ensurePosOverlays();
    try { map.setCenter(new kakao.maps.LatLng(it.lat, it.lon)); } catch (e) {}
    scheduleViewport(80);
    toast('지도를 눌러 실제 횡단보도 위로 핀을 옮겨 주세요');
  }
  function closePosPropose(silent) {
    if (!posMode) return;
    posMode = null;
    if (posPinDrag) posPinDragEnd({ pointerId: posPinDrag.id });
    var bar = $('posBar'); if (bar) bar.hidden = true;
    try { if (posPinOv) posPinOv.setMap(null); } catch (e) {}
    try { if (posOrigOv) posOrigOv.setMap(null); } catch (e) {}
    try { if (posLine) posLine.setMap(null); } catch (e) {}
    posPinOv = null; posOrigOv = null; posLine = null;
    if (!silent && sheetMode === 'detail' && selectedId) {
      applySheetSnap('mid');
      syncPosPreview(itemById[selectedId]);
    }
  }
  function submitPosPropose() {
    if (!posMode || posSubmitting) return;
    var it = itemById[posMode.id];
    if (!it) { closePosPropose(true); return; }
    var d = Math.round(posMoveDist());
    var candLat = posMode.lat, candLon = posMode.lon, origLat = posMode.origLat, origLon = posMode.origLon;
    if (!isLoggedIn() || !sb || !auth.user) {
      requireLoginForEdit('위치 수정 제안은 로그인 후 보낼 수 있어요');
      return;
    }
    if (d < 1) { toast('핀을 실제 횡단보도 위치로 조금 옮긴 뒤 제안해 주세요'); return; }
    posSubmitting = true;
    var btn = $('posSubmit'); if (btn) btn.disabled = true;
    var now = new Date();
    var rand = '', chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (var i = 0; i < 4; i++) rand += chars.charAt(Math.floor(Math.random() * chars.length));
    var no = 'KR-' + fmtDateYmd(now) + '-' + rand;
    var desc = '[위치 제안] ' + it.id + ' · ' + d + 'm 이동 · 지번 ' + origLat.toFixed(5) + ',' + origLon.toFixed(5) + ' → 제안 ' + candLat.toFixed(5) + ',' + candLon.toFixed(5);
    if (desc.length > 120) desc = desc.slice(0, 120);
    var row = {
      ticket_no: no, user_id: auth.user.id, ticket_type: '신호 위치·누락', description: desc,
      signal_id: it.id, region: regionLabelOf(it) || null, status: 'open'
    };
    var p;
    try { p = Promise.resolve(sb.from('support_tickets').insert(row)); } catch (err) { p = Promise.reject(err); }
    p.then(function (res) {
      posSubmitting = false; if (btn) btn.disabled = false;
      if (res && res.error) { toast('위치 제안을 보내지 못했어요 · 잠시 후 다시 시도해 주세요'); return; }
      savePosProposal(it.id, { lat: candLat, lon: candLon, origLat: origLat, origLon: origLon, deltaM: d, ticketNo: no, at: now.toISOString() });
      addActivity('위치 수정 제안 접수 ' + no + ' (' + it.id + ' · ' + d + 'm)');
      var arr = getTickets();
      arr.unshift({ no: no, type: '신호 위치·누락', desc: desc, signalId: it.id, region: regionLabelOf(it) || '', createdAt: now.toISOString(), status: '접수 완료' });
      writeJson(LS.tickets, arr.slice(0, 40));
      closePosPropose(true);
      if (selectedId === it.id) {
        renderSheetStatic(it);
        setSheetMode('detail');
        if (sheetOpen) applySheetSnap('mid');
        syncPosPreview(it);
      }
      toast('위치 수정 제안을 보냈어요 · 관리자 확인 후 반영돼요 (' + no + ')');
    }, function () {
      posSubmitting = false; if (btn) btn.disabled = false;
      toast('위치 제안을 보내지 못했어요 · 잠시 후 다시 시도해 주세요');
    });
  }
  function offCell(k, v, wide) {
    var c = ce('div', 'off-cell' + (wide ? ' wide' : ''));
    c.appendChild(ce('div', 'k', k));
    c.appendChild(ce('div', 'v', v));
    return c;
  }
  function yn(flag, bit) { return (flag & bit) ? '있음' : '없음'; }
  function renderOfficial(it) {
    var box = $('shOfficial');
    clearNode(box);
    var gapOsm = !!(it.osm && String(it.id || '').indexOf('osm-') === 0);
    var tgis = !!(it.tgis || String(it.id || '').indexOf('tgis-') === 0);
    var head = ce('div', 'off-title');
    head.appendChild(ce('b', '', it.locked ? '실시간 API 정보' : (gapOsm ? 'OpenStreetMap 상세' : (tgis ? '서울 T-GIS 상세' : '공공데이터 상세'))));
    var r = REGION_BY_CODE[it.region];
    head.appendChild(ce('span', '', (it.vehicleLive ? '울산광역시' : (it.pedLive ? '서울특별시' : regionCleanLabel(r))) + (it.baseDate ? ' · ' + it.baseDate : '')));
    box.appendChild(head);
    var grid = ce('div', 'off-grid');
    if (it.locked) {
      if (it.vehicleLive) {
        grid.appendChild(offCell('연동 출처', it.lockSource || '행안부 15157604', true));
        grid.appendChild(offCell('위치', '울산광역시', true));
        grid.appendChild(offCell('신호 종류', '차량신호(직진·좌회전) · 보행신호 아님', true));
        grid.appendChild(offCell('원본 갱신 시각', (it.live && it.live.regDt) ? it.live.regDt : '-', true));
        grid.appendChild(offCell('수정 권한', '없음 · 잠금(읽기 전용)'));
        grid.appendChild(offCell('상태 규칙', Math.round(LIVE_STALE_MS / 1000) + '초 초과 시 연동 지연'));
        box.appendChild(grid);
        return;
      }
      if (it.pedLive) {
        grid.appendChild(offCell('연동 출처', it.lockSource || '서울 T-Data 10381', true));
        grid.appendChild(offCell('위치', '서울특별시' + (it.road ? ' · ' + it.road : '') + ' (itstId ' + it.itstId + ')', true));
        grid.appendChild(offCell('신호 종류', '보행신호(방향별) + 차량신호 참고용', true));
        grid.appendChild(offCell('원본 전송 시각', (it.live && it.live.regDt) ? it.live.regDt : '-', true));
        grid.appendChild(offCell('수정 권한', '없음 · 잠금(읽기 전용)'));
        grid.appendChild(offCell('상태 규칙', Math.round(LIVE_STALE_MS / 1000) + '초 초과 시 연동 지연'));
        box.appendChild(grid);
        return;
      }
      grid.appendChild(offCell('연동 출처', it.lockSource || '공식 실시간 API', true));
      grid.appendChild(offCell('위치', regionLabelOf(it), true));
      grid.appendChild(offCell('수정 권한', '없음 · 잠금(읽기 전용)'));
      grid.appendChild(offCell('상태 규칙', it.demo ? '테스트 예시(시뮬레이션)' : Math.round(LOCK_STALE_MS / 1000) + '초 초과 시 연동 지연'));
    } else if (it.type === 'cw') {
      if (gapOsm) {
        grid.appendChild(offCell('출처', '© OpenStreetMap contributors (ODbL)', true));
        grid.appendChild(offCell('위치', it.jibun || it.title || '-', true));
        grid.appendChild(offCell('보행신호등', (it.flags & 1) ? '있음 · OSM 신호 태그 있음' : '신호 정보 없음(확인 전) · OSM 태그에 신호 표기 없음'));
        grid.appendChild(offCell('길 이름', it.road || '-', true));
        grid.appendChild(offCell('안내', (it.flags & 1) ? 'OSM 기여자 태그 기준이라 실제 신호 운영·시설과 다를 수 있어요(현장 확인 필요).' : 'OSM 태그에 보행신호 정보가 없어요. 실제 신호등이 있을 수 있으니 현장에서 확인해 주세요.', true));
        box.appendChild(grid);
        return;
      }
      grid.appendChild(offCell('위치', it.jibun || it.title || '-', true));
      grid.appendChild(offCell('관리기관', REGION_BY_CODE[it.region] ? (REGION_BY_CODE[it.region].sido + ' ' + REGION_BY_CODE[it.region].sigungu) : '-'));
      grid.appendChild(offCell('보행신호등', it.layer === 'ped' ? '있음' : '신호 정보 없음(확인 전)'));
      if (it.layer !== 'ped') grid.appendChild(offCell('안내', '공공데이터에 보행신호 정보가 없어요. 실제 신호등이 있을 수 있으니 현장에서 확인해 주세요.', true));
      grid.appendChild(offCell('횡단보도 폭', it.width ? it.width + 'm' : '-'));
      grid.appendChild(offCell('연장', it.length ? it.length + 'm' : '-'));
      grid.appendChild(offCell('차로수', it.lanes ? it.lanes + '차로' : '-'));
      grid.appendChild(offCell('음향·작동', yn(it.flags, 2) + ' / ' + yn(it.flags, 4)));
      grid.appendChild(offCell('점자블록', yn(it.flags, 32)));
      grid.appendChild(offCell('고원식', yn(it.flags, 64)));
      grid.appendChild(offCell('보도턱낮춤', yn(it.flags, 16)));
      grid.appendChild(offCell('자전거겸용', yn(it.flags, 128)));
      if (it.offGreen || it.offRed) grid.appendChild(offCell('공식 신호시간(참고)', '초록 ' + (it.offGreen || '-') + ' · 빨강 ' + (it.offRed || '-'), true));
    } else {
      grid.appendChild(offCell('위치', it.jibun || it.title || '-', true));
      grid.appendChild(offCell('신호등 수', '차량 ' + (it.veh || 0) + ' · 보행 ' + (it.ped || 0)));
      grid.appendChild(offCell('잔여시간표시기', yn(it.flags, 8)));
      grid.appendChild(offCell('음향신호기', yn(it.flags, 2)));
      grid.appendChild(offCell('보행자 작동', yn(it.flags, 4)));
      if (gapOsm) {
        grid.appendChild(offCell('출처', '© OpenStreetMap contributors (ODbL) · highway=traffic_signals', true));
        grid.appendChild(offCell('안내', 'OSM 기여자 태그 기준이라 실제 신호 운영·시설과 다를 수 있어요(현장 확인 필요).', true));
      } else if (tgis) {
        grid.appendChild(offCell('출처', '서울특별시 T-GIS 신호등 위치정보(15113147) · 공공누리 제1유형', true));
      } else {
        grid.appendChild(offCell('야간 점멸', yn(it.flags, 16)));
      }
      if (it.time) grid.appendChild(offCell('공식 신호시간(참고)', it.time, true));
    }
    box.appendChild(grid);
  }
  function setBadge(el, cls, label) {
    if (!el) return;
    var bk = cls + '|' + label;
    if (el._bk === bk) return;   // 같은 배지면 DOM을 다시 만들지 않는다 (250ms 틱마다 재생성 방지)
    el._bk = bk;
    el.className = 'meas-badge ' + cls;
    clearNode(el);
    var ico = ce('span', 'mb-ico');
    ico.style.display = 'inline-flex';
    ico.innerHTML = (cls === 'live' || cls === 'demo')
      ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
      : cls === 'stale'
        ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v8"/><circle cx="12" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg>'
        : cls === 'measured'
          ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5 9.5 17 19 7.5"/></svg>'
          : '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M12 7.6v5.2"/><circle cx="12" cy="16.2" r="1" fill="currentColor" stroke="none"/></svg>';
    el.appendChild(ico);
    el.appendChild(ce('span', '', label));
  }
  function boardStage(it, st, now) {
    if (it.vehicleLive) return liveBoard(it, now);
    if (it.locked) return { stage: it.demo ? 'demo' : 'live', phase: st.phase, count: String(Math.ceil(st.remainMs / 1000)), next: st.phase === 'green' ? '빨강까지 ' + fmtDur(st.toRedMs) : '다음 초록까지 ' + fmtDur(st.toGreenMs), sub: '초록 ' + it.lockGreen + '초 · 점멸 ' + it.lockWarn + '초 · 빨강 ' + it.lockRed + '초', soon: st.phase === 'green' && st.stage === 'blink' };
    if (!it.timer) return { stage: 'none', phase: 'none', count: '—', next: '신호 정보 없음(확인 전)', sub: '공공데이터에 보행신호 정보가 없어 현장 확인이 필요해요', soon: false };
    var stage = st.stage;
    var count = String(Math.ceil(st.remainMs / 1000));
    var next, sub;
    if (stage === 'red') { next = '다음 초록까지 ' + fmtDur(st.toGreenMs); sub = '점멸까지 ' + fmtDur(st.toBlinkMs) + ' · 초록 ' + it.cfg.green + '초'; }
    else if (stage === 'blink') { next = '빨강까지 ' + fmtDur(st.toRedMs); sub = '점멸 중 · 빨강 ' + it.cfg.red + '초'; }
    else { next = '빨강까지 ' + fmtDur(st.toRedMs); sub = '초록 ' + it.cfg.green + '초'; }
    return { stage: stage, phase: st.phase, count: count, next: next, sub: sub, soon: stage === 'green' && st.toRedMs <= 5000 };
  }
  function updateSheetLive(now) {
    if (!selectedId) return;
    var it = itemById[selectedId];
    if (!it) return;
    if (it.vehicleLive) { renderVehicleLiveSheet(it, now); updateWalkJudge(it, now); return; }
    if (it.pedLive) { renderPedLiveSheet(it, now); updateWalkJudge(it, now); return; }
    var cfg = getCfg(it);
    var st = stateAt(cfg, now);
    var b = boardStage(it, st, now);
    var board = $('board');
    setData(board, 'stage', b.stage);
    setData(board, 'phase', b.phase);
    board.classList.toggle('stale', it.locked && !it.demo && itemState(it) === 'stale');
    var stageTxt;
    if (it.locked) {
      if (it.demo) stageTxt = st.phase === 'green' ? '연동 예시 · 지금 초록' : '연동 예시 · 지금 빨강';
      else if (itemState(it) === 'stale') stageTxt = '연동 지연 · 마지막 값';
      else stageTxt = st.phase === 'green' ? '실시간 · 지금 초록' : '실시간 · 지금 빨강';
    } else {
      stageTxt = it.timer ? (b.stage === 'green' ? '지금 초록' : b.stage === 'blink' ? '지금 점멸' : '지금 빨강') : '확인 전';
    }
    setText($('shStage'), stageTxt);
    setText($('shCount'), b.count);
    setText($('shNext'), b.next);
    setText($('shSub'), b.sub);
    setHidden($('soonBadge'), !b.soon);

    var badgeCls, badgeLabel, meta;
    if (it.locked) {
      if (it.demo) {
        badgeCls = 'demo'; badgeLabel = '연동 예시';
        meta = '테스트 시뮬레이션 값 · 로그인해도 수정 불가';
      } else if (itemState(it) === 'stale') {
        badgeCls = 'stale'; badgeLabel = '연동 지연';
        meta = '마지막 수신 ' + fmtWhen(it.apiLastAt) + ' · 응답 지연 중(마지막 값 표시) · 수정 불가';
      } else {
        badgeCls = 'live'; badgeLabel = '실시간 연동';
        meta = '마지막 수신 방금 전 · 로그인해도 수정 불가';
      }
    } else if (cfg.anchored) {
      badgeCls = 'measured'; badgeLabel = '주민 실측';
      meta = (cfg.editorNick ? cfg.editorNick + '님 · ' : '') + confidenceText(cfg) +
        (cfg.syncCount > 1 ? ' · ' + cfg.syncCount + '명 확인' : '') +
        (cfg.skippedBlink && cfg.fullCycle ? ' · 점멸 건너뜀' : '') +
        (cfg.updatedAt ? ' · ' + fmtWhen(Date.parse(cfg.updatedAt) || now) : '');
    } else {
      badgeCls = 'example'; badgeLabel = '예시값 · 실측 필요';
      meta = it.timer ? ('예시 주기: 초록 ' + cfg.green + '초 · 점멸 ' + cfg.warnSec + '초 · 빨강 ' + cfg.red + '초') : '공공데이터 기준 · 타이머 대상 아님';
    }
    setBadge($('shBadge'), badgeCls, badgeLabel);
    setText($('shMeta'), meta);
    updateWalkJudge(it, now);
  }

  /* ─────────── 원탭 풀 사이클 마법사 ─────────── */
  function resetWizard(keepMsg) {
    wz = { step: 0, tGreen: 0, tBlink: 0, tRed: 0, skipped: false, done: null, msg: keepMsg ? wz.msg : '', msgKind: keepMsg ? wz.msgKind : '' };
    if (!keepMsg) { $('wzMsg').hidden = true; }
  }
  function renderMeasureTab() {
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) return;
    if (it.locked) { $('wzLock').hidden = false; $('wizardPane').hidden = true; return; }
    $('wzLock').hidden = true; $('wizardPane').hidden = false;
    setWzTab(wzTab);
    renderWizard();
  }
  function setWzTab(tab) {
    wzTab = tab;
    var tap = $('wzTabTap'), num = $('wzTabNum');
    tap.classList.toggle('on', tab === 'tap'); tap.setAttribute('aria-selected', tab === 'tap' ? 'true' : 'false');
    num.classList.toggle('on', tab === 'num'); num.setAttribute('aria-selected', tab === 'num' ? 'true' : 'false');
    $('wzTapPane').hidden = tab !== 'tap';
    $('wzNumPane').hidden = tab !== 'num';
    if (tab === 'num') {
      $('wzNumMsg').hidden = true;
      var it = selectedId ? itemById[selectedId] : null;
      if (it) {
        var c = getCfg(it);
        if (!$('wzNumRemain').value) $('wzNumRemain').placeholder = String(Math.min(c.green - 1, 18));
        if (!$('wzNumGreen').value) $('wzNumGreen').placeholder = String(c.green);
        if (!$('wzNumRed').value) $('wzNumRed').placeholder = String(c.red);
      }
    } else renderWizard();
  }
  function renderWizard() {
    var now = performance.now();
    var labels = ['초록 켜졌어요', '깜빡여요', '빨강 켜졌어요', '다시 초록!'];
    var cls = ['', 'step1', 'step2', 'step3'];
    var main = $('wzMain');
    var hint = $('wzHint');
    var steps = $('wzSteps').children;
    for (var i = 0; i < 4; i++) {
      var li = steps[i];
      li.className = '';
      var val = li.querySelector('span');
      val.textContent = '';
      if (wz.step > i || (wz.step === 4 && i < 4)) {
        li.classList.add('done');
        if (i === 0) val.textContent = wz.tBlink ? '+' + ((wz.tBlink - wz.tGreen) / 1000).toFixed(1) + '초' : (wz.tRed ? '+' + ((wz.tRed - wz.tGreen) / 1000).toFixed(1) + '초' : '');
        if (i === 1) val.textContent = wz.skipped ? '건너뜀' : (wz.tRed ? '+' + ((wz.tRed - wz.tBlink) / 1000).toFixed(1) + '초' : '');
        if (i === 2) val.textContent = (wz.done || wz.step === 4) ? '+' + ((wz.done ? wz.done.redMs : 0) / 1000).toFixed(1) + '초' : '';
        if (i === 3) val.textContent = wz.done ? '주기 ' + (wz.done.totalMs / 1000).toFixed(1) + '초' : '';
        if (i === 1 && wz.skipped) li.classList.add('skip');
      } else if (wz.step === i) {
        li.classList.add('cur');
      }
    }
    if (wz.step === 4 && wz.done) {
      main.textContent = '저장 완료';
      main.className = 'wz-main done';
      main.disabled = true;
      hint.textContent = '방금 잰 값으로 이 신호를 맞췄어요. 신호가 바뀌는 순간에 다시 재면 더 정확해져요.';
      $('wzSkip').hidden = true;
      $('wzReset').hidden = false;
      var sum = $('wzSummary');
      sum.hidden = false; clearNode(sum);
      [['초록', wz.done.green + '초'], ['점멸', wz.done.warn + '초' + (wz.skipped ? '(추정)' : '')], ['빨강', wz.done.red + '초'], ['총 주기', wz.done.total + '초'], ['정확도', '풀 사이클']].forEach(function (p) {
        var d = ce('div', 'wz-sum-item');
        d.appendChild(ce('small', '', p[0]));
        d.appendChild(ce('b', '', p[1]));
        sum.appendChild(d);
      });
      return;
    }
    $('wzReset').hidden = wz.step === 0;
    $('wzSummary').hidden = true;
    main.disabled = false;
    main.textContent = labels[wz.step];
    main.className = 'wz-main ' + cls[wz.step];
    $('wzSkip').hidden = wz.step !== 1;
    if (wz.step === 0) hint.textContent = '초록불이 켜지는 순간에 눌러 주세요. 0.1초 단위로 자동 계산돼요.';
    else if (wz.step === 1) hint.textContent = '초록이 깜빡이기 시작하면 「깜빡여요」를 누르세요. 깜빡임이 없으면 건너뛰어도 돼요.';
    else if (wz.step === 2) hint.textContent = '빨간불이 켜지는 순간에 「빨강 켜졌어요」를 누르세요.';
    else if (wz.step === 3) hint.textContent = '다시 초록불이 켜지면 「다시 초록!」을 누르세요. 총 주기가 계산되고 저장돼요.';
    var msg = $('wzMsg');
    if (wz.msg) { msg.hidden = false; msg.className = 'wz-msg ' + (wz.msgKind === 'err' ? 'err' : 'ok'); msg.textContent = wz.msg; }
    else msg.hidden = true;
    updateWizardClock(now);
  }
  function updateWizardClock(now) {
    if (sheetTab !== 'measure' || wzTab !== 'tap') return;
    var el = $('wzClock');
    if (!el) return;
    var base = wz.step >= 1 ? wz.tGreen : 0;
    var t = wz.step >= 1 ? (now - base) / 1000 : 0;
    if (wz.step === 4) t = wz.done ? wz.done.totalMs / 1000 : t;
    el.textContent = t.toFixed(1);
  }
  function wzMsgSet(kind, msg) { wz.msg = msg; wz.msgKind = kind; var el = $('wzMsg'); el.hidden = !msg; if (msg) { el.className = 'wz-msg ' + (kind === 'err' ? 'err' : 'ok'); el.textContent = msg; } }
  function wzTap() {
    var it = selectedId ? itemById[selectedId] : null;
    if (!it || it.locked || !it.timer) return;
    // API 잠금 신호는 위에서 이미 차단(읽기 전용). 비로그인 사용자는 측정 시작·최종 저장 모두 막는다.
    if ((wz.step === 0 || wz.step === 3) && !requireLoginForEdit()) return;
    var now = performance.now();
    if (wz.step === 0) {
      wz = { step: 1, tGreen: now, tBlink: 0, tRed: 0, skipped: false, done: null, msg: '', msgKind: '' };
    } else if (wz.step === 1) {
      wz.tBlink = now; wz.step = 2;
    } else if (wz.step === 2) {
      wz.tRed = now; wz.step = 3;
    } else if (wz.step === 3) {
      var tNext = now;
      var greenMs = (wz.tBlink ? wz.tBlink : wz.tRed) - wz.tGreen;
      var warnMs = wz.tBlink ? (wz.tRed - wz.tBlink) : 0;
      var redMs = tNext - wz.tRed;
      var totalMs = tNext - wz.tGreen;
      var g = Math.round(greenMs / 1000), r = Math.round(redMs / 1000), total = Math.round(totalMs / 1000);
      var w = wz.tBlink ? Math.round(warnMs / 1000) : blinkSecOf(g);
      // 상식 범위 검증 (누루 피드백 반영) — 벗어나면 저장 전 경고
      var problem = '';
      if (g < LIMITS.green[0] || g > LIMITS.green[1]) problem = '초록 ' + g + '초';
      else if (r < LIMITS.red[0] || r > LIMITS.red[1]) problem = '빨강 ' + r + '초';
      else if (total < LIMITS.total[0] || total > LIMITS.total[1]) problem = '총 주기 ' + total + '초';
      else if (wz.tBlink && (w < 1 || w > LIMITS.warn[1])) problem = '점멸 ' + w + '초';
      if (problem) {
        resetWizard(false);
        wzMsgSet('err', '측정값이 상식 범위를 벗어났어요 (' + problem + '). 신호가 바뀌는 순간에 같은 지점을 눌러 다시 측정해 주세요. (초록 5~180초 · 빨강 5~300초 · 총 주기 20~360초)');
        renderWizard();
        return;
      }
      var elapsed = performance.now() - wz.tGreen;
      var anchorMs = Date.now() - elapsed;
      var prev = getCfg(it);
      var cfg = clampCfg({
        green: g, red: r, warnSec: w, anchorMs: anchorMs, anchorPhase: 'green',
        measured: true, anchored: true, mode: 'full', fullCycle: true, skippedBlink: !wz.tBlink,
        syncCount: (prev.anchored ? (prev.syncCount || 1) : 0) + 1,
        editorNick: currentNick(), updatedAt: new Date().toISOString()
      }, defaultCfgFor(it));
      var wasUnconf = itemState(it) === 'example';   // 보정 전에는 아직 확인 전(예시값)이었나 — 미션 보너스 판정
      persistCfg(it, cfg);
      wz.done = { green: g, warn: w, red: r, total: total, greenMs: greenMs, redMs: redMs, totalMs: totalMs };
      wz.step = 4; wz.msg = ''; wz.msgKind = '';
      onCfgSaved(it, cfg, '원탭 풀 사이클 측정' + (wz.tBlink ? '' : ' (점멸 건너뜀)'), wasUnconf);
    }
    renderWizard();
    updateSheetLive(Date.now());
  }
  function wzSkip() {
    if (wz.step !== 1) return;
    wz.tBlink = 0; wz.skipped = true; wz.step = 2;
    renderWizard();
  }
  function saveNumericInput() {
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) return;
    if (it.locked) return;   // API 잠금 신호는 로그인해도 수정 불가(기존 규칙 우선)
    if (!requireLoginForEdit()) return;
    var msg = $('wzNumMsg');
    function fail(t) { msg.hidden = false; msg.className = 'wz-msg err'; msg.textContent = t; }
    var remain = parseInt($('wzNumRemain').value, 10);
    var green = parseInt($('wzNumGreen').value, 10);
    var red = parseInt($('wzNumRed').value, 10);
    var warnRaw = $('wzNumWarn').value.trim();
    var warn = warnRaw === '' ? null : parseInt(warnRaw, 10);
    if (!isFinite(green) || green < LIMITS.green[0] || green > LIMITS.green[1]) return fail('초록 총 초는 ' + LIMITS.green[0] + '~' + LIMITS.green[1] + '초 사이로 입력해 주세요.');
    if (!isFinite(red) || red < LIMITS.red[0] || red > LIMITS.red[1]) return fail('빨강 총 초는 ' + LIMITS.red[0] + '~' + LIMITS.red[1] + '초 사이로 입력해 주세요.');
    if (!isFinite(remain) || remain < 0 || remain >= green) return fail('지금 남은 초는 0 이상, 초록 총 초(' + green + '초)보다 작아야 해요.');
    if (warn != null && (!isFinite(warn) || warn < 0 || warn > LIMITS.warn[1])) return fail('점멸 초는 0~' + LIMITS.warn[1] + '초 사이로 입력해 주세요.');
    var w = warn == null ? blinkSecOf(green) : (warn >= green ? Math.max(1, green - 1) : warn);
    var anchorMs = Date.now() - (green - remain) * 1000;
    var prev = getCfg(it);
    var cfg = clampCfg({
      green: green, red: red, warnSec: w, anchorMs: anchorMs, anchorPhase: 'green',
      measured: true, anchored: true, mode: 'manual', fullCycle: false, skippedBlink: warn == null,
      syncCount: (prev.anchored ? (prev.syncCount || 1) : 0) + 1,
      editorNick: currentNick(), updatedAt: new Date().toISOString()
    }, defaultCfgFor(it));
    var wasUnconf = itemState(it) === 'example';   // 보정 전에는 아직 확인 전(예시값)이었나 — 미션 보너스 판정
    persistCfg(it, cfg);
    msg.hidden = false; msg.className = 'wz-msg ok';
    msg.textContent = '저장했어요 · 주민 실측 (시작점만 맞춤 · 오차 있음) · 초록 ' + green + '초 · 빨강 ' + red + '초';
    onCfgSaved(it, cfg, '숫자 입력 보정', wasUnconf);
  }
  function onCfgSaved(it, cfg, note, wasUnconfirmed) {
    if (!isLoggedIn()) { requireLoginForEdit(); return; }   // 안전망: 비로그인 저장은 반영하지 않는다
    refreshMarkerVisual(it.id);
    updateSheetLive(Date.now());
    updateSourceLine(it);
    addActivity((it.title || '신호') + ' · ' + note + ' (초록 ' + cfg.green + '초 · 빨강 ' + cfg.red + '초)');
    updateAssistCtx();
    updateNearbyList(); updateNationPane(); updateSignalHud();
    var msg = note === '숫자 입력 보정' ? '저장했어요 · 시작점만 맞춤(오차 있음)' : '풀 사이클 저장 완료 · 초록 ' + cfg.green + '초 · 점멸 ' + cfg.warnSec + '초 · 빨강 ' + cfg.red + '초';
    /* 초록 P 적립: 신호 실측·보정 완료 +10 P (같은 신호 24시간 쿨다운 · 하루 100 P 상한) */
    var pr = ptsEarn('measure', (it.title || '신호') + ' 실측', { id: it.id });
    /* 확인 전 신호 미션: 아직 확인 전(예시값)이던 신호를 처음 보정하면 미션 보너스 +20 P (하루 1회 · 같은 신호 24시간 쿨다운) */
    var mr = missionOnMeasured(it, wasUnconfirmed);
    if (pr.ok || (mr && mr.ok)) {
      var gainTxt = (pr.ok ? ' · +' + pr.amt + ' P' : '') + ((mr && mr.ok) ? ' · 미션 보너스 +' + mr.amt + ' P 🎯' : '');
      toast(msg + gainTxt, null, 'pts');
    }
    else if (pr.reason === 'cooldown') toast(msg + ' · 이 신호는 24시간 안에 이미 포인트를 받았어요');
    else if (pr.reason === 'daily_cap') toast(msg + ' · 오늘 실측 포인트 상한(' + PTS_DAILY_CAP.measure + ' P)에 도달했어요');
    else toast(msg);
    updateConquestGauge();
    cloudSaveSignal(it, cfg, note);
  }
  function currentNick() {
    if (auth.user && auth.nick) return auth.nick;
    return profile.nick || '';
  }

  /* ─────────── 댓글 · 자동 모더레이션 ─────────── */
  var BAD_WORDS = /(시발|씨발|씨팔|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|개새끼|개새|새끼|미친놈|미친년|좆|존나|조낸|엿먹|꺼져|닥쳐|fuck|shit|bitch|asshole)/i;
  var PHONE_RE = /(01[016789][\s.\-]?\d{3,4}[\s.\-]?\d{4})|(\b\d{2,3}[\s.\-]\d{3,4}[\s.\-]\d{4}\b)/;
  var EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  var LINK_RE = /(https?:\/\/|www\.|bit\.ly|t\.co|tinyurl|goo\.gl|url\.kr|\.(com|net|org|ly|me|io|gg)(\b|\/))/i;
  var IMPERSON_RE = /(관리자|운영자|운영팀|경찰|공무원|구청장|시장|교통경찰|초록불\s?지도\s?운영)/;
  var SPAM_RE = /(환전|도박|카지노|토토|먹튀|대출\s?광고|광고\s?문의|텔레그램|카톡\s?주세요|선착순\s?이벤트)/i;

  function moderateText(text, opts) {
    opts = opts || {};
    var t = String(text || '').trim();
    if (t.length < 2) return { ok: false, reason: '내용을 두 글자 이상 적어 주세요.' };
    if (opts.maxLen && t.length > opts.maxLen) return { ok: false, reason: opts.maxLen + '자 이내로 적어 주세요.' };
    if (BAD_WORDS.test(t)) return { ok: false, reason: '욕설·비속어는 올릴 수 없어요.' };
    if (PHONE_RE.test(t.replace(/\s+/g, '')) || PHONE_RE.test(t)) return { ok: false, reason: '전화번호는 개인정보라 올릴 수 없어요.' };
    if (EMAIL_RE.test(t)) return { ok: false, reason: '이메일 주소는 개인정보라 올릴 수 없어요.' };
    if (LINK_RE.test(t)) return { ok: false, reason: '외부 링크(http·bit.ly 등)는 올릴 수 없어요.' };
    if (IMPERSON_RE.test(t)) return { ok: false, reason: '운영자·공공기관 사칭은 올릴 수 없어요.' };
    if (SPAM_RE.test(t)) return { ok: false, reason: '광고·스팸성 내용은 올릴 수 없어요.' };
    // AI 2차 필터 연동 훅 (Supabase Edge Function · Cloudflare Worker). 지금은 로컬 통과.
    try { var second = aiSecondFilter(t); if (second && second.ok === false) return second; } catch (e) {}
    return { ok: true, reason: '' };
  }
  function aiSecondFilter(text) {
    /* TODO(AI 2차 필터): Edge Function/Worker의 모더레이션 API를 호출해
       결과가 부적절하면 hidden_pending_review 로 숨김 처리. 현재 로컬 미리보기는 통과. */
    return { ok: true };
  }
  function commentKey(id) { return LS.cmt + id; }
  function readComments(id) { var a = readJson(commentKey(id), []); return Array.isArray(a) ? a : []; }
  /* ─────────── 클라우드 댓글(signal_comments) ↔ 로컬 캐시 ───────────
     · DB 행(comment_id 있음)을 로컬 모양으로 바꿔 캐시하고, 상세창을 열 때·실시간 이벤트가 올 때마다 comment_id 기준으로 머지한다.
     · 예전 버전에서 기기에만 저장된(comment_id 없는) 미리보기 댓글은 지우지 않고 그대로 둔다. */
  function cloudCommentToLocal(row) {
    var at = row && row.created_at ? Date.parse(row.created_at) : NaN;
    return {
      id: 'c' + row.comment_id, comment_id: row.comment_id,
      nick: String(row.author_nick || '이웃').slice(0, 20), text: String(row.body || ''),
      at: isFinite(at) ? at : Date.now(), mine: false, author_id: row.author_id || '',
      rep: Number(row.report_count) || 0, moderation_status: row.moderation_status || 'visible', cloud: true
    };
  }
  function sortCommentsAsc(arr) {
    arr.sort(function (a, b) {
      var aa = (a && a.at) || 0, bb = (b && b.at) || 0;
      if (aa !== bb) return aa - bb;
      return String((a && a.id) || '') < String((b && b.id) || '') ? -1 : 1;
    });
    return arr;
  }
  function mergeCloudComments(signalId, rows) {
    var cur = readComments(signalId);
    var byCid = {}, seen = {};
    (rows || []).forEach(function (r) { if (r && r.comment_id != null) byCid[r.comment_id] = r; });
    var out = [];
    cur.forEach(function (c) {
      if (!c) return;
      if (c.comment_id != null) {
        var r = byCid[c.comment_id];
        if (!r) return;                         // 서버에서 삭제·숨김된 댓글 → 목록에서 뺀다
        var loc = cloudCommentToLocal(r);
        loc.mine = !!(c.mine || (auth.user && r.author_id === auth.user.id));
        loc.rep = Math.max(loc.rep, Number(c.rep) || 0);
        if (c.editedAt) loc.editedAt = c.editedAt;
        seen[c.comment_id] = 1;
        out.push(loc);
      } else out.push(c);                      // 기기에만 있던 예전 미리보기 댓글
    });
    (rows || []).forEach(function (r) {
      if (!r || r.comment_id == null || seen[r.comment_id]) return;
      var loc2 = cloudCommentToLocal(r);
      loc2.mine = !!(auth.user && r.author_id === auth.user.id);
      out.push(loc2);
    });
    sortCommentsAsc(out);
    writeJson(commentKey(signalId), out);
    return out;
  }
  function upsertLocalCloudComment(signalId, row, mine) {
    if (!row || row.comment_id == null) return null;
    var arr = readComments(signalId);
    var loc = cloudCommentToLocal(row);
    loc.mine = !!mine;
    var idx = -1;
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].comment_id === row.comment_id) { idx = i; break; }
    if (idx >= 0) {
      loc.rep = Math.max(loc.rep, Number(arr[idx].rep) || 0);
      loc.mine = !!(loc.mine || arr[idx].mine);
      if (arr[idx].editedAt) loc.editedAt = arr[idx].editedAt;
      arr[idx] = loc;
    } else arr.push(loc);
    sortCommentsAsc(arr);
    writeJson(commentKey(signalId), arr);
    return loc;
  }
  function findSignalIdByCommentId(cid) {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(LS.cmt) !== 0) continue;
        var arr = readJson(k, []);
        if (!Array.isArray(arr)) continue;
        for (var j = 0; j < arr.length; j++) if (arr[j] && arr[j].comment_id === cid) return k.slice(LS.cmt.length);
      }
    } catch (e) {}
    return '';
  }
  function afterCommentsChanged(signalId) {
    var it = itemById[signalId];
    if (it && selectedId === signalId) updateCommentCount(it);
    if (sheetMode === 'detail' && selectedId === signalId && sheetTab === 'comments') renderComments();
    if (sheetMode === 'mycmt') renderMyComments();
    if (sheetMode === 'my') renderMyPane();
  }
  var cloudCmtAt = {}, cloudCmtFlight = {};
  function loadCloudComments(signalId, force) {
    if (!sb || !signalId) return Promise.resolve(false);
    var now = Date.now();
    if (!force && cloudCmtAt[signalId] && now - cloudCmtAt[signalId] < 12000) return Promise.resolve(false);
    if (cloudCmtFlight[signalId]) return cloudCmtFlight[signalId];
    cloudCmtAt[signalId] = now;
    var p;
    try {
      p = Promise.resolve(sb.from('signal_comments')
        .select('comment_id,signal_id,author_id,author_nick,body,moderation_status,report_count,created_at')
        .eq('signal_id', signalId).eq('moderation_status', 'visible')
        .order('created_at', { ascending: true })).then(function (res) {
          delete cloudCmtFlight[signalId];
          if (!res || res.error) { cloudCmtAt[signalId] = 0; return false; }
          mergeCloudComments(signalId, res.data || []);
          afterCommentsChanged(signalId);
          loadCommentLikes(signalId);
          return true;
        }, function () { delete cloudCmtFlight[signalId]; cloudCmtAt[signalId] = 0; return false; });
    } catch (e) { delete cloudCmtFlight[signalId]; return Promise.resolve(false); }
    cloudCmtFlight[signalId] = p;
    return p;
  }
  /* Realtime postgres_changes(signal_comments) — 다른 사람의 새 제보·수정·삭제·숨김을 새로고침 없이 반영 */
  function applyRemoteComment(payload) {
    var ev = payload && payload.eventType;
    var row = (payload && payload.new) || null;
    var old = (payload && payload.old) || null;
    var sid = (row && row.signal_id) || '';
    if (!sid && old && old.comment_id != null) sid = findSignalIdByCommentId(old.comment_id) || '';
    if (!sid) return;
    if (ev === 'INSERT' || ev === 'UPDATE') {
      if (!row || row.comment_id == null) return;
      var mine = !!(auth.user && row.author_id === auth.user.id);
      if (row.moderation_status && row.moderation_status !== 'visible') {
        var arr0 = readComments(sid);
        var kept = arr0.filter(function (x) { return !(x && x.comment_id === row.comment_id); });
        if (kept.length !== arr0.length) { writeJson(commentKey(sid), kept); afterCommentsChanged(sid); }
        return;
      }
      upsertLocalCloudComment(sid, row, mine);
      afterCommentsChanged(sid);
      if (ev === 'INSERT' && !mine && selectedId === sid) toast((row.author_nick || '이웃') + ' 님이 제보를 남겼어요');
      return;
    }
    if (ev === 'DELETE') {
      if (!old || old.comment_id == null) return;
      var arr = readComments(sid);
      var left = arr.filter(function (x) { return !(x && x.comment_id === old.comment_id); });
      if (left.length !== arr.length) { writeJson(commentKey(sid), left); afterCommentsChanged(sid); }
    }
  }
  function visibleComment(c) {
    return !!c && !c.hidden && c.moderation_status !== 'hidden_pending_review' && c.moderation_status !== 'removed';
  }
  /* 본인 댓글 판별: 로컬 미리보기(mine:true) 또는 로그인 사용자(author_id === auth.user.id) */
  function isOwnComment(c) {
    if (!c) return false;
    if (c.mine === true) return true;
    if (auth && auth.user && c.author_id) return c.author_id === auth.user.id;
    return false;
  }
  function findComment(signalId, cid) {
    var arr = readComments(signalId);
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === cid) return { arr: arr, idx: i, c: arr[i] };
    return null;
  }
  var COMMENT_SQL_NOTICE = '댓글 수정·삭제 SQL 적용 후 사용할 수 있어요';
  var cmtEdit = null, cmtEditErr = '', cmtDel = null, commentNotice = '';
  function updateCommentCount(it) {
    var c = it ? readComments(it.id).filter(function (x) { return visibleComment(x); }).length : 0;
    setText($('cmtCount'), c ? String(c) : '');
  }
  /* 댓글 수정·삭제 UI 상태 */
  function rerenderComments() {
    if (sheetMode === 'detail') renderComments();
    if (sheetMode === 'mycmt') renderMyComments();
    if (sheetMode === 'myfix') renderMyFixes();
    if ($('sheetMy')) renderMyPane();
  }
  function beginCommentEdit(sid, cid) { cmtEdit = { sig: sid, id: cid }; cmtEditErr = ''; cmtDel = null; commentNotice = ''; rerenderComments(); }
  function cancelCommentEdit() { cmtEdit = null; cmtEditErr = ''; rerenderComments(); }
  function askDeleteComment(sid, cid) { cmtDel = { sig: sid, id: cid }; cmtEdit = null; cmtEditErr = ''; commentNotice = ''; rerenderComments(); }
  function cancelDeleteComment() { cmtDel = null; rerenderComments(); }
  function commentErrIsPermission(res) {
    var e = (res && res.error) || res || {};
    var code = String(e.code || '');
    var status = Number(e.status || (res && res.status) || 0);
    var msg = String(e.message || e.msg || '');
    if (code === '42501' || status === 403 || status === 401) return true;
    return /permission denied|row-level security|not authorized|insufficient privilege|invalid claim/i.test(msg);
  }
  /* 클라우드 signal_comments 행(comment_id 있음) 수정·삭제. SQL 미적용 시 42501/403 → 정직한 안내 */
  function cloudWriteComment(kind, c, text) {
    if (!sb) return Promise.resolve({ ok: false, needSql: true });
    try {
      var q = kind === 'delete'
        ? sb.from('signal_comments').delete().eq('comment_id', c.comment_id)
        : sb.from('signal_comments').update({ body: text }).eq('comment_id', c.comment_id);
      if (auth && auth.user && auth.user.id) q = q.eq('author_id', auth.user.id);
      q = q.select('comment_id');
      return Promise.resolve(q.then(function (res) {
        if (res && res.error) {
          if (commentErrIsPermission(res)) return { ok: false, needSql: true };
          return { ok: false, msg: '댓글을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.' };
        }
        if (Array.isArray(res && res.data) && res.data.length === 0) {
          return { ok: false, msg: '수정 권한이 없거나 이미 숨김 처리된 댓글이에요.' };
        }
        return { ok: true };
      }, function (err) {
        if (commentErrIsPermission(err)) return { ok: false, needSql: true };
        return { ok: false, msg: '네트워크에 연결하지 못해 댓글을 처리하지 못했어요.' };
      }));
    } catch (e) { return Promise.resolve({ ok: false, needSql: true }); }
  }
  function saveCommentEdit(sid, cid, raw) {
    if (!requireLoginForEdit()) return;
    var text = String(raw || '').trim();
    var res = moderateText(text, { maxLen: 80 });
    if (!res.ok) { cmtEditErr = res.reason; rerenderComments(); return; }
    var f = findComment(sid, cid);
    if (!f) { cmtEdit = null; cmtEditErr = ''; rerenderComments(); return; }
    var c = f.c;
    if (c.comment_id != null) {
      cloudWriteComment('update', c, text).then(function (r) {
        if (!r.ok) {
          cmtEdit = null; cmtEditErr = '';
          if (r.needSql) { commentNotice = COMMENT_SQL_NOTICE; toast(COMMENT_SQL_NOTICE); }
          else toast(r.msg || '댓글을 수정하지 못했어요.');
          rerenderComments(); return;
        }
        applyLocalCommentEdit(sid, cid, text);
      });
      return;
    }
    applyLocalCommentEdit(sid, cid, text);
  }
  function applyLocalCommentEdit(sid, cid, text) {
    var arr = readComments(sid);
    var c = arr.filter(function (x) { return x.id === cid; })[0];
    if (!c) return;
    c.text = text; c.editedAt = Date.now();
    writeJson(commentKey(sid), arr);
    cmtEdit = null; cmtEditErr = ''; commentNotice = '';
    rerenderComments();
    var it = itemById[sid]; if (it) updateCommentCount(it);
    toast('댓글을 수정했어요');
  }
  function deleteComment(sid, cid) {
    if (!requireLoginForEdit()) return;
    var f = findComment(sid, cid);
    if (!f) { cmtDel = null; rerenderComments(); return; }
    var c = f.c;
    if (c.comment_id != null) {
      cloudWriteComment('delete', c, '').then(function (r) {
        if (!r.ok) {
          cmtDel = null;
          if (r.needSql) { commentNotice = COMMENT_SQL_NOTICE; toast(COMMENT_SQL_NOTICE); }
          else toast(r.msg || '댓글을 삭제하지 못했어요.');
          rerenderComments(); return;
        }
        applyLocalCommentDelete(sid, cid);
      });
      return;
    }
    applyLocalCommentDelete(sid, cid);
  }
  function applyLocalCommentDelete(sid, cid) {
    var arr = readComments(sid).filter(function (x) { return x.id !== cid; });
    writeJson(commentKey(sid), arr);
    cmtDel = null; commentNotice = '';
    rerenderComments();
    var it = itemById[sid]; if (it) updateCommentCount(it);
    toast('댓글을 삭제했어요');
  }
  function makeCommentEditBlock(sid, c) {
    var form = ce('div', 'mc-edit');
    var input = ce('input', 'mc-edit-input');
    input.type = 'text'; input.maxLength = 80; input.value = c.text || '';
    input.setAttribute('aria-label', '댓글 수정'); input.setAttribute('data-edit-input', '1');
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveCommentEdit(sid, c.id, input.value); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelCommentEdit(); }
    });
    var btns = ce('div', 'mc-edit-btns');
    var save = ce('button', 'mc-btn primary', '저장'); save.type = 'button'; save.setAttribute('data-act', 'save');
    save.addEventListener('click', function () { saveCommentEdit(sid, c.id, input.value); });
    var cancel = ce('button', 'mc-btn', '취소'); cancel.type = 'button'; cancel.setAttribute('data-act', 'cancel');
    cancel.addEventListener('click', cancelCommentEdit);
    btns.appendChild(save); btns.appendChild(cancel);
    form.appendChild(input); form.appendChild(btns);
    if (cmtEditErr) form.appendChild(ce('p', 'mc-err', cmtEditErr));
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 20);
    return form;
  }
  function makeCommentConfirmBlock(sid, c) {
    var conf = ce('div', 'mc-confirm');
    conf.appendChild(ce('span', 'mc-confirm-t', '정말 삭제할까요?'));
    var delB = ce('button', 'mc-btn danger', '삭제'); delB.type = 'button'; delB.setAttribute('data-act', 'confirm-delete');
    delB.addEventListener('click', function () { deleteComment(sid, c.id); });
    var noB = ce('button', 'mc-btn', '취소'); noB.type = 'button'; noB.setAttribute('data-act', 'cancel-delete');
    noB.addEventListener('click', cancelDeleteComment);
    conf.appendChild(delB); conf.appendChild(noB);
    return conf;
  }
  function renderComments() {
    var it = selectedId ? itemById[selectedId] : null;
    var list = $('cmtList');
    clearNode(list);
    if (!it) return;
    var arr = readComments(it.id);
    updateCommentCount(it);
    if (commentNotice) list.appendChild(ce('div', 'cmt-notice', commentNotice));
    if (comm.sqlMissing) list.appendChild(ce('div', 'cmt-notice cmt-comm-notice', COMMUNITY_SQL_NOTICE));
    if (!arr.length) {
      list.appendChild(ce('div', 'cmt-empty', '아직 제보가 없어요. 이 교차로의 첫 현장 제보를 남겨 보세요.'));
      return;
    }
    /* 공감 2개 이상인 제보는 위로 올리고 강조한다 */
    var ordered = arr.slice().reverse();
    var hot = [], rest = [];
    ordered.forEach(function (c) {
      if (!visibleComment(c)) return;
      if (c.comment_id != null && commentLikeCount(c.comment_id) >= 2) hot.push(c); else rest.push(c);
    });
    hot.concat(rest).forEach(function (c) {
      var mine = isOwnComment(c);
      var editing = !!(cmtEdit && cmtEdit.sig === it.id && cmtEdit.id === c.id);
      var deleting = !!(cmtDel && cmtDel.sig === it.id && cmtDel.id === c.id);
      var likeN = c.comment_id != null ? commentLikeCount(c.comment_id) : 0;
      var isHot = likeN >= 2;
      var item = ce('div', 'cmt-item' + (isHot ? ' hot' : '') + (c.comment_id != null ? ' cloud' : ''));
      item.setAttribute('data-cid', c.id);
      if (c.comment_id != null) item.setAttribute('data-comment-id', String(c.comment_id));
      var nick = String(c.nick || '이웃').slice(0, 12);
      var av = ce('span', 'cmt-av', nick.slice(0, 1));
      var main = ce('div', 'cmt-main');
      var top = ce('div', 'cmt-top');
      top.appendChild(ce('span', 'cmt-nick', nick));
      top.appendChild(ce('span', 'cmt-when', fmtWhen(c.at || Date.now()) + (c.editedAt ? ' · 수정됨' : '')));
      if (isHot) top.appendChild(ce('span', 'cmt-hot-tag', '👍 공감 ' + likeN));
      main.appendChild(top);
      if (editing) {
        main.appendChild(makeCommentEditBlock(it.id, c));
      } else if (deleting) {
        main.appendChild(makeCommentConfirmBlock(it.id, c));
        main.appendChild(ce('div', 'cmt-text', String(c.text || '')));
      } else {
        main.appendChild(ce('div', 'cmt-text', String(c.text || '')));
      }
      item.appendChild(av); item.appendChild(main);
      if (mine) {
        if (!editing && !deleting) {
          var acts = ce('div', 'cmt-acts');
          var eb = ce('button', 'cmt-act', '수정'); eb.type = 'button'; eb.setAttribute('data-act', 'edit'); eb.setAttribute('aria-label', '내 댓글 수정');
          eb.addEventListener('click', function () { beginCommentEdit(it.id, c.id); });
          var db = ce('button', 'cmt-act danger', '삭제'); db.type = 'button'; db.setAttribute('data-act', 'delete'); db.setAttribute('aria-label', '내 댓글 삭제');
          db.addEventListener('click', function () { askDeleteComment(it.id, c.id); });
          acts.appendChild(eb); acts.appendChild(db);
          if (c.comment_id != null) appendCommentLikeButtons(acts, c, true);
          main.appendChild(acts);
        }
      } else if (!editing && !deleting) {
        if (c.comment_id != null) {
          var sacts = ce('div', 'cmt-acts cmt-acts-social');
          appendCommentLikeButtons(sacts, c, false);
          main.appendChild(sacts);
        }
        var rep = ce('button', 'cmt-rep', c.rep ? '신고됨' : '신고');
        rep.type = 'button';
        rep.disabled = !!c.rep;
        rep.setAttribute('aria-label', '이 제보 신고하기');
        rep.addEventListener('click', function () {
          var all = readComments(it.id);
          var target = all.filter(function (x) { return x.id === c.id; })[0];
          if (!target || target.rep) return;
          target.rep = 1;
          writeJson(commentKey(it.id), all);
          toast('신고가 접수됐어요. 서로 다른 3명이 신고하면 자동으로 가려져요.');
          renderComments();
        });
        item.appendChild(rep);
      }
      list.appendChild(item);
    });
  }
  /* 댓글 하나에 붙는 👍 맞아요(공감 토글) + 다른 작성자면 신뢰 추천 버튼 */
  function appendCommentLikeButtons(box, c, mine) {
    var cid = c.comment_id;
    var likeN = commentLikeCount(cid), liked = commentLikedByMe(cid);
    var lk = ce('button', 'cmt-like' + (liked ? ' on' : '') + (likeN >= 2 ? ' hot' : ''), '👍 맞아요' + (likeN ? ' ' + likeN : ''));
    lk.type = 'button'; lk.setAttribute('data-act', 'like');
    lk.setAttribute('aria-pressed', liked ? 'true' : 'false');
    lk.setAttribute('aria-label', '이 제보에 맞아요 공감' + (likeN ? ' · ' + likeN + '명' : ''));
    if (comm.sqlMissing) lk.disabled = true;
    lk.addEventListener('click', function () { toggleCommentLike(cid); });
    box.appendChild(lk);
    if (mine) return;
    if (!c.author_id) return;
    if (auth.user && String(c.author_id) === String(auth.user.id)) return;
    var en = !!comm.endorsed[c.author_id];
    var eb = ce('button', 'cmt-end' + (en ? ' on' : ''), en ? '신뢰 추천함 ✓' : '신뢰 추천');
    eb.type = 'button'; eb.setAttribute('data-act', 'endorse');
    eb.setAttribute('aria-label', (c.nick || '이웃') + ' 님 신뢰 추천');
    if (en || comm.sqlMissing) eb.disabled = true;
    eb.addEventListener('click', function () { endorseAuthor(c.author_id); });
    box.appendChild(eb);
  }

  var cmtBusy = false;
  function submitComment(e) {
    if (e && e.preventDefault) e.preventDefault();
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) return;
    if (!requireLoginForEdit()) return;   // 비로그인: 저장·토스트 없이 로그인 모달
    var input = $('cmtInput');
    var text = input.value.trim();
    var msg = $('cmtMsg');
    var res = moderateText(text, { maxLen: 80 });
    if (!res.ok) {
      msg.hidden = false; msg.className = 'cmt-msg err'; msg.textContent = res.reason;
      return;
    }
    var arr = readComments(it.id);
    var now = Date.now();
    // 15초 도배 방지 (SQL의 15초 제한과 같은 규칙)
    var last = arr[arr.length - 1];
    if (last && now - (last.at || 0) < 15000 && isOwnComment(last)) {
      msg.hidden = false; msg.className = 'cmt-msg err'; msg.textContent = '같은 교차로에는 15초에 한 번만 제보할 수 있어요.';
      return;
    }
    if (cmtBusy) return;
    if (!sb || !auth.user) {
      msg.hidden = false; msg.className = 'cmt-msg err'; msg.textContent = '지금은 서버에 연결할 수 없어 제보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
      return;
    }
    /* 진짜 클라우드 저장: signal_comments 에 insert → 서버가 돌려준 comment_id 를 로컬에도 반영(수정·삭제가 DB 와 이어짐) */
    cmtBusy = true;
    var btn = $('cmtSend'); if (btn) btn.disabled = true;
    msg.hidden = false; msg.className = 'cmt-msg'; msg.textContent = '제보를 저장하고 있어요…';
    var nick = String(currentNick() || auth.nick || '이웃').slice(0, 20);
    var p;
    try {
      p = Promise.resolve(sb.from('signal_comments').insert({
        signal_id: it.id, author_id: auth.user.id, author_nick: nick, body: text
      }).select('comment_id,signal_id,author_id,author_nick,body,moderation_status,report_count,created_at').single());
    } catch (err) { p = Promise.reject(err); }
    p.then(function (r) {
      cmtBusy = false; if (btn) btn.disabled = false;
      if (!r || r.error || !r.data) {
        var er = (r && r.error) || {};
        var em = String(er.message || '');
        var code = String(er.code || '');
        var honest;
        if (/RATE_LIMITED/i.test(em)) honest = em.replace(/^[\s\S]*RATE_LIMITED:\s*/i, '').trim() || '같은 교차로에는 15초에 한 번만 제보할 수 있어요. 잠시 후 다시 시도해 주세요.';
        else if (code === '42501' || /row-level security|permission denied/i.test(em)) honest = '제보를 저장하지 못했어요 · 로그인 상태를 확인한 뒤 다시 시도해 주세요.';
        else if (/violates|constraint|check/i.test(em)) honest = '제보 내용이 서버 규칙에 맞지 않아 저장되지 않았어요. 내용을 바꿔 다시 시도해 주세요.';
        else honest = '네트워크 문제로 제보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
        msg.hidden = false; msg.className = 'cmt-msg err'; msg.textContent = honest;
        toast('제보를 저장하지 못했어요');
        return;
      }
      upsertLocalCloudComment(it.id, r.data, true);
      rememberSig(it);
      input.value = '';
      msg.hidden = false; msg.className = 'cmt-msg ok'; msg.textContent = '제보를 남겼어요. 모두에게 실시간으로 보여요.';
      cmtEdit = null; cmtDel = null; commentNotice = ''; cmtEditErr = '';
      updateCommentCount(it);
      if (sheetMode === 'detail' && sheetTab === 'comments') renderComments();
      /* 초록 P 적립: 현장 제보 +5 P (하루 25 P 상한) */
      var cpr = ptsEarn('comment', '현장 제보 · ' + (it.title || '교차로'));
      if (cpr.ok) toast('+' + cpr.amt + ' P · 현장 제보 적립!', null, 'pts');
      else if (cpr.reason === 'daily_cap') toast('제보를 남겼어요 · 오늘 제보 포인트 상한(' + PTS_DAILY_CAP.comment + ' P)에 도달했어요', null, 'info');
      if ($('sheetMy')) renderMyPane();
      addActivity((it.title || '교차로') + '에 현장 제보: ' + text.slice(0, 28));
    }, function () {
      cmtBusy = false; if (btn) btn.disabled = false;
      msg.hidden = false; msg.className = 'cmt-msg err'; msg.textContent = '네트워크 문제로 제보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
      toast('제보를 저장하지 못했어요');
    });
  }


  /* ─────────── 커뮤니티 Phase 2: 신뢰 등급 · 친구 · 내 길/위치 공유 · 공감 ───────────
     · 신뢰 등급(일반·신뢰·주의)과 친구 코드는 get_my_community_summary RPC 로 읽는다.
     · 친구·길·위치·공감은 community_phase2.sql 의 테이블 + RLS 로 동작한다.
     · SQL 이 아직 적용되지 않았으면(42P01·42703·PGRST202·42501) 앱을 깨뜨리지 않고
       "커뮤니티 기능은 DB 업데이트 후 열려요" 안내 배지를 보여 준다. */
  var COMMUNITY_SQL_NOTICE = '커뮤니티 기능은 DB 업데이트 후 열려요';
  var COMM_INVITE_LS = 'kr_invite_ref', COMM_INVITE_DONE_LS = 'kr_invite_done';
  var COMM_SENSITIVE_SRC = '(우리\\s*집|우리집|집|자택|홈|home|house|아파트|빌라|오피스텔|숙소|거주)';
  var COMM_SENSITIVE_RE = new RegExp(COMM_SENSITIVE_SRC, 'i');
  var TRUST_LABELS = { normal: '일반', trusted: '✓ 신뢰 회원', caution: '주의' };
  var ACT_BADGES = [
    { id: 'first', name: '첫 측정', desc: '첫 신호 시간을 맞추면 획득', test: function (s) { return (s.edit_count || 0) >= 1; } },
    { id: 'pioneer', name: '초록불 개척자', desc: '신호 5곳 이상 측정하면 획득', test: function (s) { return (s.edit_count || 0) >= 5; } },
    { id: 'trusted', name: '신뢰 측정러', desc: '신뢰 회원이거나 추천 3개를 받으면 획득', test: function (s) { return s.trust_level === 'trusted' || (s.endorsement_count || 0) >= 3; } },
    { id: 'inviter', name: '초대왕', desc: '친구 3명을 초대하면 획득', test: function (s) { return (s.invite_count || 0) >= 3; } }
  ];
  var COMM_PING_TTL = { once: 3 * 60 * 1000, m15: 15 * 60 * 1000, m30: 30 * 60 * 1000 };
  var comm = {
    sqlMissing: false,
    summary: null, summaryUser: '', summaryAt: 0, summaryLoading: false, summaryErr: false,
    friends: [], friendsUser: '', friendsAt: 0, friendsLoading: false, friendsErr: false, friendsLoaded: false,
    shared: [], sharedUser: '', sharedAt: 0, sharedLoading: false, sharedErr: false, sharedLoaded: false,
    pings: [], pingsAt: 0, pingsLoading: false, pingsLoaded: false,
    endorsed: {}, endorsedAt: 0, endorsedLoaded: false,
    likes: {}, likesAt: {}, likesLoading: {},
    lookup: { code: '', busy: false, state: 'idle', user: null, msg: '' },
    frTarget: '', frView: '', routePick: '', busy: '',
    inviteRef: '', _inviteBusy: false, lastPingViewed: null
  };
  /* 지도 위 친구 위치 핀(CustomOverlay) + 하단 배너 상태 */
  var friendPin = { overlay: null, el: null, labelLeft: null, timer: 0, token: 0, pingId: null, lat: null, lon: null, nick: '', expiresAt: '', expiresMs: 0 };
  var commRemoteTimer = 0, commRemoteTables = {};

  function commErrIsSqlMissing(res) {
    var e = (res && res.error) || res || {};
    var code = String(e.code || '');
    var msg = String(e.message || '');
    if (/SELF_ENDORSE|FORBIDDEN_COLUMN|BAD_TARGET|BAD_RECIPIENT|BAD_TITLE|BAD_EXPIRES|BAD_STATUS|ALREADY_HANDLED|COMMENT_NOT_FOUND|INVITE_NOT_FOUND|ADMIN_ONLY|AUTH_REQUIRED/.test(msg)) return false;
    if (code === '42P01' || code === '42703' || code === 'PGRST202' || code === 'PGRST205' || code === 'PGRST204' || code === '42501') return true;
    return /could not find the function|does not exist|permission denied|row-level security|not authorized|insufficient privilege/i.test(msg);
  }
  function commMarkSqlMissing() {
    if (comm.sqlMissing) return;
    comm.sqlMissing = true;
    commAfterChange();
  }
  function commReset() {
    comm.sqlMissing = false;
    comm.summary = null; comm.summaryUser = ''; comm.summaryAt = 0; comm.summaryLoading = false; comm.summaryErr = false;
    comm.friends = []; comm.friendsUser = ''; comm.friendsAt = 0; comm.friendsLoading = false; comm.friendsErr = false; comm.friendsLoaded = false;
    comm.shared = []; comm.sharedUser = ''; comm.sharedAt = 0; comm.sharedLoading = false; comm.sharedErr = false; comm.sharedLoaded = false;
    comm.pings = []; comm.pingsAt = 0; comm.pingsLoading = false; comm.pingsLoaded = false;
    comm.endorsed = {}; comm.endorsedAt = 0; comm.endorsedLoaded = false;
    comm.likes = {}; comm.likesAt = {}; comm.likesLoading = {};
    comm.lookup = { code: '', busy: false, state: 'idle', user: null, msg: '' };
    comm.frTarget = ''; comm.frView = ''; comm.routePick = ''; comm.busy = '';
    clearFriendPingMarker();
  }
  function commAfterChange() {
    if (sheetMode === 'my') { renderTrustCard(); renderCommunityFriends(); }
    if ($('profileModal') && !$('profileModal').hidden) renderProfileCommunity();
    if (sheetMode === 'detail' && sheetTab === 'comments') renderComments();
  }
  function commIsPromotionCandidate(s) {
    return !!(s && s.trust_level === 'normal' && ((s.endorsement_count || 0) >= 2 || (s.edit_count || 0) >= 10));
  }
  function trustBadgeEl(level, small) {
    var lvl = (level === 'trusted' || level === 'caution') ? level : 'normal';
    var b = ce('span', 'trust-badge ' + lvl + (small ? ' sm' : ''), TRUST_LABELS[lvl] || TRUST_LABELS.normal);
    b.setAttribute('data-trust', lvl);
    return b;
  }
  function renderActBadges(box, s) {
    if (!box) return;
    clearNode(box);
    ACT_BADGES.forEach(function (b) {
      var on = !!(s && b.test(s));
      var chip = ce('span', 'act-badge ' + (on ? 'on' : 'off'));
      chip.setAttribute('data-badge', b.id);
      chip.setAttribute('data-on', on ? '1' : '0');
      chip.setAttribute('aria-label', b.name + (on ? ' 획득' : ' 아직 미획득'));
      chip.title = b.desc;
      chip.appendChild(ce('i', 'ab-ico', on ? '✓' : ''));
      chip.appendChild(ce('span', '', b.name));
      box.appendChild(chip);
    });
  }

  /* ── 신뢰 등급 카드(MY 탭) ── */
  function renderTrustCard() {
    var badge = $('myTrustBadge');
    if (!badge) return;
    var logged = !!(sb && auth.user);
    var s = logged ? comm.summary : null;
    var cand = $('myTrustCand'), desc = $('myTrustDesc'), codeEl = $('myFriendCode');
    var stats = $('myTrustStats'), badges = $('myActBadges'), notice = $('myCommNotice');
    var cp = $('myCodeCopy'), ip = $('myInviteCopy');
    if (notice) { notice.hidden = !comm.sqlMissing; notice.textContent = COMMUNITY_SQL_NOTICE; }
    var lvl = s ? (s.trust_level || 'normal') : 'normal';
    badge.className = 'trust-badge ' + (lvl === 'trusted' || lvl === 'caution' ? lvl : 'normal');
    badge.textContent = TRUST_LABELS[lvl] || TRUST_LABELS.normal;
    badge.hidden = !logged;
    var isCand = !!(s && commIsPromotionCandidate(s));
    if (cand) cand.hidden = !isCand;
    if (desc) desc.textContent = !logged ? '로그인하면 내 신뢰 등급과 친구 코드를 확인할 수 있어요.'
      : (comm.sqlMissing && !s) ? COMMUNITY_SQL_NOTICE
      : !s ? '내 신뢰 등급을 불러오는 중…'
      : lvl === 'trusted' ? '신뢰 회원이에요 · 다른 회원 추천과 교차 측정 일치가 높아요.'
      : lvl === 'caution' ? '주의 등급이에요 · 운영팀이 확인 중이에요.'
      : isCand ? '추천과 측정이 쌓여 승급 후보예요 · 최고관리자가 확인 후 신뢰 회원으로 바꿔요.'
      : '교차 측정 일치와 다른 회원 추천이 쌓이면 신뢰 회원 승급 후보가 돼요.';
    var code = s && s.friend_code ? s.friend_code : '';
    if (codeEl) codeEl.textContent = code || (logged && !comm.sqlMissing ? '발급 중…' : '—');
    if (cp) { cp.disabled = !code; cp.hidden = !logged || !code; }
    if (ip) { ip.disabled = !code; ip.hidden = !logged || !code; }
    if (stats) {
      clearNode(stats);
      stats.hidden = !s;
      if (s) {
        [['추천', s.endorsement_count || 0], ['초대', s.invite_count || 0], ['보정', s.edit_count || 0], ['댓글', s.comment_count || 0]].forEach(function (p) {
          var d = ce('div', 'mt-stat');
          d.appendChild(ce('b', '', String(p[1])));
          d.appendChild(ce('small', '', p[0]));
          stats.appendChild(d);
        });
      }
    }
    renderActBadges(badges, s);
  }

  /* ── 프로필 모달: 신뢰 배지 · 활동 배지 ── */
  function renderProfileCommunity() {
    var row = $('pmTrustRow');
    if (!row) return;
    var logged = !!(sb && auth.user);
    var s = logged ? comm.summary : null;
    row.hidden = !logged;
    var actBox = $('pmActBadges');
    if (!logged) { if (actBox) clearNode(actBox); return; }
    var lvl = s ? (s.trust_level || 'normal') : 'normal';
    var badge = $('pmTrust');
    if (badge) {
      badge.className = 'trust-badge ' + (lvl === 'trusted' || lvl === 'caution' ? lvl : 'normal');
      badge.textContent = TRUST_LABELS[lvl] || TRUST_LABELS.normal;
    }
    var cand = $('pmTrustCand');
    if (cand) cand.hidden = !(s && commIsPromotionCandidate(s));
    var code = $('pmCode');
    var codeStr = (s && s.friend_code) ? s.friend_code : '';
    if (code) code.textContent = codeStr || '—';
    var pmCb = $('pmCodeBtn'); if (pmCb) pmCb.disabled = !codeStr;
    renderActBadges(actBox, s);
  }

  /* ── 친구 코드 복사 · 초대 링크 복사 ── */
  function commCopyText(text, okMsg, did) {
    if (!text) return;
    copyText(text, function (ok) { toast(ok ? okMsg : '복사하지 못했어요 · 길게 눌러 직접 복사해 주세요'); if (did) did(ok); });
  }
  function commCopyFriendCode(opts) {
    opts = opts || {};
    if (!comm.sqlMissing && !(sb && auth.user)) { openLoginModal(); return; }
    if (comm.sqlMissing) { toast(COMMUNITY_SQL_NOTICE); return; }
    var s = comm.summary;
    if (!s || !s.friend_code) { toast('친구 코드를 아직 받지 못했어요 · 잠시 후 다시 시도해 주세요'); return; }
    commCopyText(s.friend_code, '친구 코드를 복사했어요 · ' + s.friend_code, opts.onDone);
  }
  function commCopyInviteLink() {
    if (comm.sqlMissing) { toast(COMMUNITY_SQL_NOTICE); return; }
    if (!(sb && auth.user)) { openLoginModal(); return; }
    var s = comm.summary;
    if (!s || !s.friend_code) { toast('초대 링크를 만들지 못했어요 · 잠시 후 다시 시도해 주세요'); return; }
    var url = location.origin + location.pathname + '?ref=' + encodeURIComponent(s.friend_code);
    commCopyText(url, '초대 링크를 복사했어요 · 친구가 링크로 들어와 로그인하면 자동으로 친구 요청이 생겨요');
  }

  /* ── ?ref= 초대 코드 감지 · 1회 자동 등록 ── */
  function commCaptureInviteRef() {
    try {
      var q = new URLSearchParams(location.search);
      var ref = String(q.get('ref') || '').trim().toUpperCase().replace(/\s+/g, '');
      if (/^KR-U-[A-Z0-9]{4,6}$/.test(ref)) {
        comm.inviteRef = ref;
        writeJson(COMM_INVITE_LS, ref);
      } else {
        var saved = String(readJson(COMM_INVITE_LS, '') || '').trim().toUpperCase();
        if (/^KR-U-[A-Z0-9]{4,6}$/.test(saved)) comm.inviteRef = saved;
      }
    } catch (e) {}
  }
  function commTryInviteRef() {
    if (!sb || !auth.user || !comm.inviteRef || comm._inviteBusy) return Promise.resolve(false);
    var code = comm.inviteRef;
    var doneKey = String(auth.user.id || '') + ':' + code;
    var done = readJson(COMM_INVITE_DONE_LS, {});
    if (!done || typeof done !== 'object') done = {};
    if (done[doneKey]) { comm.inviteRef = ''; return Promise.resolve(false); }
    comm._inviteBusy = true;
    var p;
    try { p = Promise.resolve(sb.rpc('accept_invite_ref', { p_code: code })); } catch (e) { p = Promise.reject(e); }
    return p.then(function (res) {
      comm._inviteBusy = false;
      if (res && res.error) {
        if (commErrIsSqlMissing(res)) commMarkSqlMissing();
        return false;
      }
      var d = res && res.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = null; } }
      if (Array.isArray(d)) d = d[0];
      if (!d || d.ok === false) { comm.inviteRef = ''; return false; }
      done[doneKey] = Date.now();
      writeJson(COMM_INVITE_DONE_LS, done);
      comm.inviteRef = '';
      try { localStorage.removeItem(COMM_INVITE_LS); } catch (e) {}
      var nick = String(d.inviter_nickname || '친구');
      if (d.status === 'requested') toast(nick + ' 님에게 친구 요청이 생겼어요 · MY 탭에서 확인해 보세요');
      else if (d.status === 'accepted' || d.status === 'friend') toast(nick + ' 님과 친구가 됐어요');
      loadCommunity(true);
      return true;
    }, function () { comm._inviteBusy = false; return false; });
  }

  /* ── 불러오기 ── */
  function loadCommunity(force) {
    if (!sb || !auth.user) return Promise.resolve(false);
    var uid = auth.user.id;
    if (comm.summaryUser && comm.summaryUser !== uid) commReset();
    comm.summaryUser = uid; comm.friendsUser = uid; comm.sharedUser = uid;
    loadCommSummary(force);
    loadCommFriends(force);
    loadCommShared(force);
    loadCommPings(force);
    loadCommEndorsed(force);
    return Promise.resolve(true);
  }
  function loadCommSummary(force) {
    if (!sb || !auth.user) return Promise.resolve(false);
    var now = Date.now();
    if (!force && comm.summaryAt && now - comm.summaryAt < 12000) return Promise.resolve(true);
    if (comm.summaryLoading) return Promise.resolve(false);
    comm.summaryLoading = true;
    var p;
    try { p = Promise.resolve(sb.rpc('get_my_community_summary')); } catch (e) { p = Promise.reject(e); }
    return p.then(function (res) {
      comm.summaryLoading = false;
      if (res && res.error) {
        comm.summaryAt = 0; comm.summaryErr = true;
        if (commErrIsSqlMissing(res)) commMarkSqlMissing();
        commAfterChange(); return false;
      }
      var d = res && res.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = null; } }
      if (Array.isArray(d)) d = d[0];
      if (!d || !d.user_id) { comm.summaryErr = true; comm.summaryAt = 0; commAfterChange(); return false; }
      comm.summary = {
        user_id: String(d.user_id), nickname: String(d.nickname || '이웃'),
        trust_level: (d.trust_level === 'trusted' || d.trust_level === 'caution') ? d.trust_level : 'normal',
        friend_code: String(d.friend_code || ''),
        endorsement_count: Number(d.endorsement_count) || 0, invite_count: Number(d.invite_count) || 0,
        edit_count: Number(d.edit_count) || 0, comment_count: Number(d.comment_count) || 0
      };
      comm.summaryAt = Date.now(); comm.summaryErr = false;
      commAfterChange(); return true;
    }, function () { comm.summaryLoading = false; comm.summaryAt = 0; comm.summaryErr = true; commAfterChange(); return false; });
  }
  function loadCommFriends(force) {
    if (!sb || !auth.user) return Promise.resolve(false);
    var now = Date.now();
    if (!force && comm.friendsAt && now - comm.friendsAt < 10000) return Promise.resolve(true);
    if (comm.friendsLoading) return Promise.resolve(false);
    comm.friendsLoading = true;
    var p;
    try { p = Promise.resolve(sb.rpc('list_my_friends')); } catch (e) { p = Promise.reject(e); }
    return p.then(function (res) {
      comm.friendsLoading = false;
      if (res && res.error) {
        comm.friendsAt = 0; comm.friendsErr = true;
        if (commErrIsSqlMissing(res)) commMarkSqlMissing();
        commAfterChange(); return false;
      }
      var rows = Array.isArray(res && res.data) ? res.data : [];
      comm.friends = rows.filter(function (r) { return r && r.friendship_id != null; }).map(function (r) {
        return {
          id: Number(r.friendship_id), direction: r.direction === 'in' ? 'in' : 'out', status: String(r.status || 'pending'),
          other_user_id: String(r.other_user_id || ''), nickname: String(r.nickname || '이웃').slice(0, 20),
          friend_code: String(r.friend_code || ''), trust_level: String(r.trust_level || 'normal'), created_at: String(r.created_at || '')
        };
      });
      comm.friendsAt = Date.now(); comm.friendsLoaded = true; comm.friendsErr = false;
      commAfterChange(); return true;
    }, function () { comm.friendsLoading = false; comm.friendsAt = 0; comm.friendsErr = true; commAfterChange(); return false; });
  }
  function loadCommShared(force) {
    if (!sb || !auth.user) return Promise.resolve(false);
    var now = Date.now();
    if (!force && comm.sharedAt && now - comm.sharedAt < 10000) return Promise.resolve(true);
    if (comm.sharedLoading) return Promise.resolve(false);
    comm.sharedLoading = true;
    var p;
    try {
      p = Promise.resolve(sb.from('shared_routes').select('id,sender_id,recipient_id,title,stops,pace_mode,created_at').eq('recipient_id', auth.user.id).order('created_at', { ascending: false }).limit(30));
    } catch (e) { p = Promise.reject(e); }
    return p.then(function (res) {
      comm.sharedLoading = false;
      if (res && res.error) {
        comm.sharedAt = 0; comm.sharedErr = true;
        if (commErrIsSqlMissing(res)) commMarkSqlMissing();
        commAfterChange(); return false;
      }
      comm.shared = ((res && res.data) || []).filter(function (r) { return r && r.id != null; });
      comm.sharedAt = Date.now(); comm.sharedLoaded = true; comm.sharedErr = false;
      commAfterChange(); return true;
    }, function () { comm.sharedLoading = false; comm.sharedAt = 0; comm.sharedErr = true; commAfterChange(); return false; });
  }
  function loadCommPings(force) {
    if (!sb || !auth.user) return Promise.resolve(false);
    var now = Date.now();
    if (!force && comm.pingsAt && now - comm.pingsAt < 8000) return Promise.resolve(true);
    if (comm.pingsLoading) return Promise.resolve(false);
    comm.pingsLoading = true;
    var uid = auth.user.id;
    var cols = 'id,user_id,recipient_id,lat,lon,expires_at,active,created_at';
    var p1, p2;
    try {
      p1 = Promise.resolve(sb.from('location_pings').select(cols).eq('recipient_id', uid).eq('active', true).order('created_at', { ascending: false }).limit(30));
      p2 = Promise.resolve(sb.from('location_pings').select(cols).eq('user_id', uid).eq('active', true).order('created_at', { ascending: false }).limit(30));
    } catch (e) { comm.pingsLoading = false; return Promise.resolve(false); }
    return Promise.all([p1, p2]).then(function (rs) {
      comm.pingsLoading = false;
      var e = (rs[0] && rs[0].error) || (rs[1] && rs[1].error);
      if (e) {
        comm.pingsAt = 0;
        if (commErrIsSqlMissing({ error: e })) commMarkSqlMissing();
        commAfterChange(); return false;
      }
      var map = {};
      ((rs[0] && rs[0].data) || []).concat((rs[1] && rs[1].data) || []).forEach(function (r) { if (r && r.id != null) map[r.id] = r; });
      comm.pings = Object.keys(map).map(function (k) { return map[k]; });
      comm.pingsAt = Date.now(); comm.pingsLoaded = true;
      frSyncViewedPing();
      commAfterChange(); return true;
    }, function () { comm.pingsLoading = false; comm.pingsAt = 0; commAfterChange(); return false; });
  }
  function loadCommEndorsed(force) {
    if (!sb || !auth.user) return Promise.resolve(false);
    var now = Date.now();
    if (!force && comm.endorsedAt && now - comm.endorsedAt < 15000) return Promise.resolve(true);
    var p;
    try { p = Promise.resolve(sb.from('trust_endorsements').select('target_user_id').eq('endorser_id', auth.user.id)); } catch (e) { p = Promise.reject(e); }
    return p.then(function (res) {
      if (res && res.error) { if (commErrIsSqlMissing(res)) commMarkSqlMissing(); return false; }
      comm.endorsed = {};
      ((res && res.data) || []).forEach(function (r) { if (r && r.target_user_id) comm.endorsed[String(r.target_user_id)] = true; });
      comm.endorsedAt = Date.now(); comm.endorsedLoaded = true;
      if (sheetMode === 'detail' && sheetTab === 'comments') renderComments();
      return true;
    }, function () { return false; });
  }
  function commRemoteReload(table) {
    if (!sb || !auth.user) return;
    commRemoteTables[table] = true;
    if (commRemoteTimer) return;
    commRemoteTimer = setTimeout(function () {
      commRemoteTimer = 0;
      var t = commRemoteTables; commRemoteTables = {};
      if (!sb || !auth.user) return;
      if (t.friendships) loadCommFriends(true);
      if (t.shared_routes) loadCommShared(true);
      if (t.location_pings) loadCommPings(true);
    }, 350);
  }
  function commRemoteLikes(payload) {
    if (!sb || !auth.user || !selectedId) return;
    var row = (payload && (payload.new || payload.old)) || null;
    if (!row || row.comment_id == null) return;
    if (comm.likes[row.comment_id] == null) return;
    loadCommentLikes(selectedId, true);
  }

  /* ── 친구 코드 검색 · 요청 · 수락 ── */
  function commRelationWith(uid) {
    for (var i = 0; i < comm.friends.length; i++) {
      var f = comm.friends[i];
      if (f.other_user_id === uid) {
        if (f.status === 'accepted') return 'accepted';
        if (f.status === 'blocked') return 'blocked';
        return f.direction === 'out' ? 'out' : 'in';
      }
    }
    return '';
  }
  function commFriendRow(uid) {
    for (var i = 0; i < comm.friends.length; i++) if (comm.friends[i].other_user_id === uid) return comm.friends[i];
    return null;
  }
  function commFriendOf(uid) {
    var f = commFriendRow(uid);
    return (f && f.status === 'accepted') ? f : null;
  }
  function commFriendNick(uid) {
    var f = commFriendRow(uid);
    return f ? f.nickname : '';
  }
  function commAvatar(nick) {
    return ce('span', 'fr-ava', String(nick || '이웃').slice(0, 1));
  }
  function commSecTitle(text, n) {
    var d = ce('div', 'fr-sec-t');
    d.appendChild(ce('b', '', text));
    if (n != null) d.appendChild(ce('span', 'fr-sec-n', String(n)));
    return d;
  }
  function frSearch() {
    if (!sb || !auth.user) { requireLoginForEdit('로그인하면 친구를 찾을 수 있어요'); return; }
    if (comm.sqlMissing) { toast(COMMUNITY_SQL_NOTICE); return; }
    if (comm.lookup.busy) return;
    var inp = $('frCodeInput');
    var code = String((inp ? inp.value : comm.lookup.code) || '').trim().toUpperCase().replace(/\s+/g, '');
    comm.lookup.code = code;
    if (code && !/^KR-U-/.test(code) && /^[A-Z0-9]{4,6}$/.test(code)) code = 'KR-U-' + code;
    if (!/^KR-U-[A-Z0-9]{4,6}$/.test(code)) {
      comm.lookup.state = 'error'; comm.lookup.user = null;
      comm.lookup.msg = '친구 코드 형식을 확인해 주세요 (예: KR-U-AB12)';
      renderCommunityFriends(); return;
    }
    comm.lookup.code = code;
    comm.lookup.busy = true; comm.lookup.state = 'loading'; comm.lookup.msg = '';
    renderCommunityFriends();
    var p;
    try { p = Promise.resolve(sb.rpc('lookup_friend_by_code', { p_code: code })); } catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      comm.lookup.busy = false;
      if (res && res.error) {
        if (commErrIsSqlMissing(res)) { commMarkSqlMissing(); return; }
        comm.lookup.state = 'error'; comm.lookup.user = null;
        comm.lookup.msg = '친구를 찾지 못했어요. 잠시 후 다시 시도해 주세요.';
        renderCommunityFriends(); return;
      }
      var row = Array.isArray(res && res.data) ? res.data[0] : (res && res.data);
      if (!row || !row.user_id) {
        comm.lookup.state = 'notfound'; comm.lookup.user = null;
        comm.lookup.msg = '그 코드의 친구를 찾지 못했어요 · 코드를 다시 확인해 주세요.';
        renderCommunityFriends(); return;
      }
      if (String(row.user_id) === String(auth.user.id)) {
        comm.lookup.state = 'notfound'; comm.lookup.user = null;
        comm.lookup.msg = '내 친구 코드예요 · 친구에게 복사해 보내 주세요.';
        renderCommunityFriends(); return;
      }
      comm.lookup.state = 'found';
      comm.lookup.user = {
        user_id: String(row.user_id), nickname: String(row.nickname || '이웃').slice(0, 20),
        friend_code: String(row.friend_code || code), trust_level: String(row.trust_level || 'normal')
      };
      comm.lookup.msg = '';
      renderCommunityFriends();
    }, function () {
      comm.lookup.busy = false; comm.lookup.state = 'error'; comm.lookup.user = null;
      comm.lookup.msg = '네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
      renderCommunityFriends();
    });
  }
  function frSendRequest(targetUid) {
    if (!requireLoginForEdit('로그인하면 친구 요청을 보낼 수 있어요')) return;
    if (comm.sqlMissing) { toast(COMMUNITY_SQL_NOTICE); return; }
    if (comm.busy) return;
    comm.busy = 'req:' + targetUid;
    renderCommunityFriends();
    var p;
    try {
      p = Promise.resolve(sb.from('friendships').insert({ requester_id: auth.user.id, addressee_id: targetUid, status: 'pending' })
        .select('id,requester_id,addressee_id,status,created_at'));
    } catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      comm.busy = '';
      if (res && res.error) {
        var code = String(res.error.code || '');
        if (code === '23505') { toast('이미 친구 요청을 보냈거나 친구예요'); loadCommFriends(true); }
        else if (commErrIsSqlMissing(res)) { commMarkSqlMissing(); return; }
        else toast('친구 요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
        renderCommunityFriends(); return;
      }
      var nick = (comm.lookup.user && comm.lookup.user.nickname) || '친구';
      toast(nick + ' 님에게 친구 요청을 보냈어요');
      loadCommFriends(true);
      loadCommSummary(true);
      renderCommunityFriends();
    }, function () { comm.busy = ''; toast('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); renderCommunityFriends(); });
  }
  function frRespond(fid, action) {
    if (!sb || !auth.user) return;
    if (comm.busy) return;
    comm.busy = 'fr:' + action + ':' + fid;
    renderCommunityFriends();
    var p;
    try {
      if (action === 'accept') {
        p = Promise.resolve(sb.from('friendships').update({ status: 'accepted' }).eq('id', fid).eq('addressee_id', auth.user.id).select('id,status'));
      } else {
        p = Promise.resolve(sb.from('friendships').delete().eq('id', fid).select('id'));
      }
    } catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      comm.busy = '';
      if (res && res.error) {
        if (commErrIsSqlMissing(res)) { commMarkSqlMissing(); return; }
        toast(action === 'accept' ? '친구 요청을 수락하지 못했어요' : '친구 요청을 처리하지 못했어요');
        renderCommunityFriends(); return;
      }
      if (action === 'accept' && (!Array.isArray(res && res.data) || !res.data.length)) {
        toast('이미 처리된 친구 요청이에요');
        loadCommFriends(true); renderCommunityFriends(); return;
      }
      if (action === 'accept') toast('친구가 됐어요 · 이제 내 길과 위치를 나눌 수 있어요');
      else if (action === 'reject') toast('친구 요청을 거절했어요');
      else toast('친구 요청을 취소했어요');
      comm.frTarget = ''; comm.frView = ''; comm.routePick = '';
      loadCommFriends(true);
      renderCommunityFriends();
    }, function () { comm.busy = ''; toast('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); renderCommunityFriends(); });
  }

  /* ── 내 길 공유: 민감한 이름(집·우리집 등)은 '출발지'/'도착지'로 가린다 ── */
  function commPaceMode() { return GW.pace <= 1.0 ? 'slow' : (GW.pace >= 1.4 ? 'fast' : 'normal'); }
  function commMaskPlaceLabel(label, role) {
    var s = String(label == null ? '' : label).trim();
    if (!s) return role === 'dest' ? '도착지' : '출발지';
    if (COMM_SENSITIVE_RE.test(s)) return role === 'dest' ? '도착지' : '출발지';
    return s.slice(0, 24);
  }
  function commMaskTitle(name, oLab, dLab) {
    var s = String(name == null ? '' : name).trim();
    var oRaw = String(oLab == null ? '' : oLab).trim(), dRaw = String(dLab == null ? '' : dLab).trim();
    var oMasked = commMaskPlaceLabel(oRaw, 'origin'), dMasked = commMaskPlaceLabel(dRaw, 'dest');
    if (!s) s = oMasked + ' → ' + dMasked;
    if (oRaw && oRaw !== oMasked) s = s.split(oRaw).join('출발지');
    if (dRaw && dRaw !== dMasked) s = s.split(dRaw).join('도착지');
    s = s.replace(new RegExp(COMM_SENSITIVE_SRC, 'gi'), '출발지');
    s = s.replace(/\s+/g, ' ').trim().slice(0, 40);
    return s || '공유한 길';
  }
  function commBuildTitle(r) {
    return commMaskTitle(r && r.name, (r && r.origin && r.origin.label) || '', (r && r.dest && r.dest.label) || '');
  }
  function commBuildStopText(r) {
    return commMaskPlaceLabel(r && r.origin && r.origin.label, 'origin') + ' → ' + commMaskPlaceLabel(r && r.dest && r.dest.label, 'dest');
  }
  function commBuildSharedRoute(r) {
    var o = (r && r.origin) || {}, d = (r && r.dest) || {};
    var sigs = ((r && r.signals) || []).map(function (s) {
      return { id: String(s.id), title: String(s.title || '횡단보도').slice(0, 40), road: String(s.road || '').slice(0, 60), lat: +s.lat, lon: +s.lon, region: String(s.region || '') };
    });
    var stops = {
      v: 1,
      origin: { label: commMaskPlaceLabel(o.label, 'origin'), lat: +o.lat, lon: +o.lon },
      dest: { label: commMaskPlaceLabel(d.label, 'dest'), lat: +d.lat, lon: +d.lon },
      signals: sigs,
      path: (r && r.path && r.path.length >= 2) ? r.path : null,
      road: (r && r.road) ? { src: 'osm-foot', distM: Math.round(+r.road.distM || 0), durSec: Math.round(+r.road.durSec || 0), at: +r.road.at || 0 } : null
    };
    return { title: commBuildTitle(r).slice(0, 40) || '공유한 길', stops: stops, pace_mode: commPaceMode() };
  }
  function frTogglePanel(uid, view) {
    if (comm.frTarget === uid && comm.frView === view) { comm.frTarget = ''; comm.frView = ''; }
    else { comm.frTarget = uid; comm.frView = view; }
    comm.routePick = '';
    renderCommunityFriends();
  }
  function frSendRoute(friendUid, routeId) {
    if (!requireLoginForEdit('로그인해야 친구에게 길을 보낼 수 있어요')) return;
    if (comm.sqlMissing) { toast(COMMUNITY_SQL_NOTICE); return; }
    if (comm.busy) return;
    var r = null;
    GW.routes.forEach(function (x) { if (x.id === routeId) r = x; });
    if (!r) { toast('보낼 내 길을 골라 주세요'); return; }
    var payload = commBuildSharedRoute(r);
    comm.busy = 'route';
    renderCommunityFriends();
    var p;
    try {
      p = Promise.resolve(sb.from('shared_routes').insert({
        sender_id: auth.user.id, recipient_id: friendUid, title: payload.title, stops: payload.stops, pace_mode: payload.pace_mode
      }).select('id,title,created_at'));
    } catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      comm.busy = '';
      if (res && res.error) {
        if (commErrIsSqlMissing(res)) { commMarkSqlMissing(); return; }
        toast('길을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
        renderCommunityFriends(); return;
      }
      var nick = commFriendNick(friendUid) || '친구';
      toast(nick + ' 님에게 ‘' + payload.title + '’을 보냈어요');
      comm.frTarget = ''; comm.frView = ''; comm.routePick = '';
      renderCommunityFriends();
    }, function () { comm.busy = ''; toast('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); renderCommunityFriends(); });
  }
  function commSharedSub(row) {
    var st = (row && row.stops) || {};
    if (typeof st === 'string') { try { st = JSON.parse(st); } catch (e) { st = {}; } }
    var o = (st.origin && st.origin.label) || '출발지', d = (st.dest && st.dest.label) || '도착지';
    var n = Array.isArray(st.signals) ? st.signals.length : 0;
    var t = o + ' → ' + d;
    if (n) t += ' · 신호 ' + n + '곳';
    if (row.pace_mode === 'slow') t += ' · 느리게 걷기';
    else if (row.pace_mode === 'fast') t += ' · 빠르게 걷기';
    return t;
  }
  function frAdoptShared(id) {
    var row = null;
    comm.shared.forEach(function (x) { if (String(x.id) === String(id)) row = x; });
    if (!row) { toast('공유받은 길을 찾지 못했어요'); return; }
    var st = row.stops || {};
    if (typeof st === 'string') { try { st = JSON.parse(st); } catch (e) { st = {}; } }
    var o = st.origin, d = st.dest;
    if (!gwValidLL(o) || !gwValidLL(d)) { toast('길 정보를 읽지 못했어요'); return; }
    var sigs = [];
    (Array.isArray(st.signals) ? st.signals : []).forEach(function (s) {
      if (s && s.id && isNum(+s.lat) && isNum(+s.lon)) sigs.push({ id: String(s.id), title: String(s.title || '횡단보도').slice(0, 60), road: String(s.road || ''), lat: +s.lat, lon: +s.lon, region: String(s.region || '') });
    });
    var rec = {
      id: gwUid('r'), name: String(row.title || '공유받은 길').slice(0, 30),
      origin: { label: String(o.label || '출발지').slice(0, 24), lat: +o.lat, lon: +o.lon },
      dest: { label: String(d.label || '도착지').slice(0, 24), lat: +d.lat, lon: +d.lon },
      signals: sigs, updatedAt: Date.now()
    };
    var pth = gwReadPath(st.path);
    if (pth) {
      rec.path = pth;
      if (st.road && isNum(+st.road.distM)) rec.road = { src: 'osm-foot', distM: Math.round(+st.road.distM || 0), durSec: Math.round(+st.road.durSec || 0), at: Date.now() };
    }
    GW.routes.push(rec);
    gwSaveRoutes();
    if (sheetMode === 'trips') gwRenderTrips();
    addActivity('친구가 공유한 길을 담음: ' + rec.name);
    toast('내 길에 담았어요 · ‘내 길’ 탭에서 확인해 보세요');
  }

  /* ── 한시적 위치 알리기: 1회(3분) / 15분 / 30분 · 원클릭 끄기 ── */
  function commPingValid(p) {
    if (!p) return false;
    if (p.active === false) return false;
    var t = Date.parse(p.expires_at);
    return isFinite(t) && t > Date.now();
  }
  function commFmtLeft(expiresAt) {
    var t = Date.parse(expiresAt);
    if (!isFinite(t)) return '곧 만료';
    var ms = t - Date.now();
    if (ms <= 0) return '만료됨';
    return Math.ceil(ms / 60000) + '분 남음';
  }
  function frSendLocation(friendUid, mode) {
    if (!sb || !auth.user) { requireLoginForEdit('로그인하면 위치를 보낼 수 있어요'); return; }
    if (comm.sqlMissing) { toast(COMMUNITY_SQL_NOTICE); return; }
    if (comm.busy) return;
    var ttl = COMM_PING_TTL[mode] || COMM_PING_TTL.once;
    comm.busy = 'loc:' + mode;
    renderCommunityFriends();
    geoLocate(function (pos) {
      var lat = +Number(pos.lat).toFixed(6), lon = +Number(pos.lon).toFixed(6);
      if (!isNum(lat) || !isNum(lon)) { comm.busy = ''; toast('위치를 확인하지 못했어요'); renderCommunityFriends(); return; }
      var exp = new Date(Date.now() + ttl).toISOString();
      var p;
      try {
        p = Promise.resolve(sb.from('location_pings').insert({ user_id: auth.user.id, recipient_id: friendUid, lat: lat, lon: lon, expires_at: exp, active: true })
          .select('id,user_id,recipient_id,lat,lon,expires_at,active,created_at'));
      } catch (e) { p = Promise.reject(e); }
      p.then(function (res) {
        comm.busy = '';
        if (res && res.error) {
          if (commErrIsSqlMissing(res)) { commMarkSqlMissing(); return; }
          toast('위치를 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
          renderCommunityFriends(); return;
        }
        var nick = commFriendNick(friendUid) || '친구';
        if (mode === 'once') toast(nick + ' 님에게 지금 위치를 보냈어요 · 3분 뒤 자동 만료');
        else if (mode === 'm15') toast(nick + ' 님에게 15분 공유를 시작했어요 · ‘공유 끄기’로 언제든 중단');
        else toast(nick + ' 님에게 30분 공유를 시작했어요 · ‘공유 끄기’로 언제든 중단');
        comm.frTarget = ''; comm.frView = '';
        loadCommPings(true);
        renderCommunityFriends();
      }, function () { comm.busy = ''; toast('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); renderCommunityFriends(); });
    }, function (err) {
      comm.busy = '';
      toast(geoErrMessage(err || {}));
      renderCommunityFriends();
    });
  }
  function frTurnOffLocation() {
    if (!sb || !auth.user) return;
    if (comm.busy) return;
    comm.busy = 'loc:off';
    renderCommunityFriends();
    var p;
    try { p = Promise.resolve(sb.from('location_pings').update({ active: false }).eq('user_id', auth.user.id).eq('active', true).select('id')); }
    catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      comm.busy = '';
      if (res && res.error) {
        if (commErrIsSqlMissing(res)) { commMarkSqlMissing(); return; }
        toast('위치 공유를 끄지 못했어요. 잠시 후 다시 시도해 주세요.');
        renderCommunityFriends(); return;
      }
      toast('위치 공유를 껐어요 · 이제 친구에게 내 위치가 보이지 않아요');
      loadCommPings(true);
      renderCommunityFriends();
    }, function () { comm.busy = ''; toast('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); renderCommunityFriends(); });
  }
  /* ── 친구가 보낸 위치: 지도 위 커스텀 핀 + 하단 배너(friendPingBanner) ── */
  function frNickOfPing(p) { return commFriendNick(p && p.user_id) || '친구'; }
  function frFmtAway(lat, lon) {
    if (!lastPos || !isNum(lastPos.lat) || !isNum(lastPos.lon)) return '';
    var d = haversine(lastPos.lat, lastPos.lon, lat, lon);
    if (!isFinite(d) || d < 0) return '';
    if (d < 1000) return '약 ' + Math.max(10, Math.round(d / 10) * 10) + 'm';
    return '약 ' + (d / 1000).toFixed(1) + 'km';
  }
  function frLeftLabel(expMs) {
    var ms = expMs - Date.now();
    if (!(ms > 0)) return '만료됨';
    return Math.ceil(ms / 60000) + '분 남음';
  }
  function frPingTick() {
    if (!friendPin.pingId) return;
    if (!(friendPin.expiresMs > Date.now())) {
      clearFriendPingMarker();
      toast('친구 위치 공유가 만료됐어요');
      return;
    }
    var left = frLeftLabel(friendPin.expiresMs);
    if (friendPin.labelLeft) setText(friendPin.labelLeft, left);
    var t = $('fpbTitle');
    if (t) setText(t, friendPin.nick + '님 위치 · ' + left);
    var sub = $('fpbSub');
    if (sub) {
      var away = frFmtAway(friendPin.lat, friendPin.lon);
      if (away) { sub.hidden = false; setText(sub, '내 위치에서 ' + away); }
      else { sub.hidden = true; setText(sub, ''); }
    }
  }
  function clearFriendPingMarker() {
    friendPin.token++;
    if (friendPin.timer) { clearInterval(friendPin.timer); friendPin.timer = 0; }
    try { if (friendPin.overlay) friendPin.overlay.setMap(null); } catch (e) {}
    friendPin.overlay = null; friendPin.el = null; friendPin.labelLeft = null;
    friendPin.pingId = null; friendPin.lat = null; friendPin.lon = null; friendPin.nick = ''; friendPin.expiresAt = ''; friendPin.expiresMs = 0;
    var b = $('friendPingBanner');
    if (b) { b.hidden = true; b.removeAttribute('data-ping'); }
    comm.lastPingViewed = null;
  }
  function frShowFriendPing(p, lat, lon, nick) {
    friendPin.pingId = p.id; friendPin.lat = lat; friendPin.lon = lon; friendPin.nick = nick;
    friendPin.expiresAt = p.expires_at; friendPin.expiresMs = Date.parse(p.expires_at) || 0;
    friendPin.labelLeft = null;

    /* 1) 지도 위 핀: CustomOverlay(펄스 링 + 배지 + 말풍선 라벨 · zIndex 90으로 신호 마커보다 위) */
    if (mapReady && map && window.kakao && kakao.maps && kakao.maps.CustomOverlay) {
      try {
        var el = ce('div', 'fr-pin');
        el.setAttribute('data-ping-id', String(p.id));
        el.setAttribute('aria-hidden', 'true');
        var lb = ce('div', 'fr-pin-label');
        lb.appendChild(ce('span', 'fpl-nick', nick + '님 위치'));
        lb.appendChild(ce('span', 'fpl-dot', ' · '));
        friendPin.labelLeft = ce('span', 'fpl-left', frLeftLabel(friendPin.expiresMs));
        lb.appendChild(friendPin.labelLeft);
        var body = ce('div', 'fr-pin-body');
        body.appendChild(ce('span', 'fr-pin-ring'));
        body.appendChild(ce('span', 'fr-pin-ring d2'));
        body.appendChild(ce('span', 'fr-pin-badge', String(nick || '친').slice(0, 1)));
        el.appendChild(lb); el.appendChild(body); el.appendChild(ce('span', 'fr-pin-tail'));
        var ov = new kakao.maps.CustomOverlay({
          position: new kakao.maps.LatLng(lat, lon), content: el,
          xAnchor: 0.5, yAnchor: 1, zIndex: 90, clickable: false
        });
        ov.setMap(map);
        friendPin.overlay = ov; friendPin.el = el;
        /* 오버레이 래퍼가 마커 레이어 아래 깔리지 않게 z-index를 올린다 (내 위치 파란 점과 같은 방식) */
        try {
          var pn = el.parentElement, hop = 0;
          while (pn && hop < 4 && pn.id !== 'map') {
            var stl = pn.getAttribute && (pn.getAttribute('style') || '');
            if (stl.indexOf('position: absolute') >= 0) pn.style.zIndex = '95';
            pn = pn.parentElement; hop++;
          }
        } catch (e) {}
      } catch (e) { friendPin.overlay = null; friendPin.el = null; friendPin.labelLeft = null; }
    }

    /* 2) 지도 위 하단 배너 */
    var b = $('friendPingBanner');
    if (b) {
      b.hidden = false; b.setAttribute('data-ping', String(p.id));
      var t = $('fpbTitle'); if (t) t.textContent = nick + '님 위치 · ' + frLeftLabel(friendPin.expiresMs);
      var sub = $('fpbSub');
      var away = frFmtAway(lat, lon);
      if (sub) {
        if (away) { sub.hidden = false; sub.textContent = '내 위치에서 ' + away; }
        else { sub.hidden = true; sub.textContent = ''; }
      }
    }
    if (friendPin.timer) clearInterval(friendPin.timer);
    friendPin.timer = setInterval(frPingTick, 1000);
  }
  /* 친구가 공유를 꺼서 핑이 사라지면(목록 새로고침) 열려 있던 핀·배너도 자동 해제 */
  function frSyncViewedPing() {
    if (!friendPin.pingId) return;
    var found = null;
    for (var i = 0; i < comm.pings.length; i++) {
      if (String(comm.pings[i].id) === String(friendPin.pingId) && commPingValid(comm.pings[i])) { found = comm.pings[i]; break; }
    }
    if (!found) { clearFriendPingMarker(); return; }
    var ne = Date.parse(found.expires_at);
    if (isFinite(ne) && ne !== friendPin.expiresMs) { friendPin.expiresMs = ne; friendPin.expiresAt = found.expires_at; frPingTick(); }
  }
  function frFriendPingAgain() {
    if (!friendPin.pingId || !isNum(friendPin.lat) || !isNum(friendPin.lon)) return;
    try { if (mapReady && map && map.relayout) map.relayout(); } catch (e) {}
    try {
      var lv = (map && map.getLevel) ? map.getLevel() : null;
      centerMapOnPoint(friendPin.lat, friendPin.lon, (lv == null || lv > 5) ? 3 : null);
    } catch (e) {}
  }
  function frViewPingOnMap(p) {
    if (!p) return;
    var lat = +p.lat, lon = +p.lon;
    if (!isNum(lat) || !isNum(lon)) return;
    var expMs = Date.parse(p.expires_at);
    if (!isFinite(expMs) || expMs <= Date.now()) { toast('만료된 위치예요'); return; }
    if (p.active === false) { toast('친구가 위치 공유를 꺼서 볼 수 없어요'); return; }
    var nick = frNickOfPing(p);
    clearFriendPingMarker();
    var token = friendPin.token;
    comm.lastPingViewed = { id: p.id, lat: lat, lon: lon, nick: nick, expiresAt: p.expires_at };
    backToHomeSheet('min');
    toast('친구가 보낸 위치를 지도에 표시했어요 · ' + frLeftLabel(expMs));
    /* 시트가 접힘(min) 높이로 다 내려온 뒤(≈0.28s) 지도 크기를 다시 잡고 핀을 그린다 */
    setTimeout(function () {
      if (token !== friendPin.token) return;
      try { if (mapReady && map && map.relayout) map.relayout(); } catch (e) {}
      try { centerMapOnPoint(lat, lon, 3); } catch (e) {}
      frShowFriendPing(p, lat, lon, nick);
    }, 320);
  }

  /* ── 댓글 공감(👍 맞아요) · 신뢰 추천 ── */
  function commentLikeCount(cid) { var l = cid != null ? comm.likes[cid] : null; return l ? l.count : 0; }
  function commentLikedByMe(cid) { var l = cid != null ? comm.likes[cid] : null; return !!(l && l.mine); }
  function loadCommentLikes(sigId, force) {
    if (!sb || !sigId) return Promise.resolve(false);
    if (comm.sqlMissing) return Promise.resolve(false);
    var now = Date.now();
    if (!force && comm.likesAt[sigId] && now - comm.likesAt[sigId] < 8000) return Promise.resolve(true);
    if (comm.likesLoading[sigId]) return comm.likesLoading[sigId];
    var arr = readComments(sigId).filter(function (c) { return c && c.comment_id != null; });
    var ids = arr.map(function (c) { return c.comment_id; });
    if (!ids.length) { comm.likesAt[sigId] = now; return Promise.resolve(true); }
    comm.likesAt[sigId] = now;
    var p;
    try { p = Promise.resolve(sb.from('comment_likes').select('comment_id,user_id').in('comment_id', ids)); }
    catch (e) { delete comm.likesLoading[sigId]; return Promise.resolve(false); }
    p = p.then(function (res) {
      delete comm.likesLoading[sigId];
      if (res && res.error) {
        comm.likesAt[sigId] = 0;
        if (commErrIsSqlMissing(res)) commMarkSqlMissing();
        return false;
      }
      var map = {};
      ((res && res.data) || []).forEach(function (r) {
        var cid = Number(r.comment_id);
        if (!map[cid]) map[cid] = { count: 0, mine: false };
        map[cid].count += 1;
        if (auth.user && r.user_id === auth.user.id) map[cid].mine = true;
      });
      ids.forEach(function (cid) { comm.likes[cid] = map[cid] || { count: 0, mine: false }; });
      if (sheetMode === 'detail' && sheetTab === 'comments' && selectedId === sigId) renderComments();
      return true;
    }, function () { delete comm.likesLoading[sigId]; comm.likesAt[sigId] = 0; return false; });
    comm.likesLoading[sigId] = p;
    return p;
  }
  function toggleCommentLike(cid) {
    if (cid == null) return;
    if (!requireLoginForEdit('로그인하면 제보에 공감할 수 있어요')) return;
    if (!sb || !auth.user) return;
    if (comm.sqlMissing) { toast(COMMUNITY_SQL_NOTICE); return; }
    var cur = comm.likes[cid] || { count: 0, mine: false };
    var next = { count: Math.max(0, cur.count + (cur.mine ? -1 : 1)), mine: !cur.mine };
    comm.likes[cid] = next;
    commAfterChange();
    var p;
    try {
      if (cur.mine) p = Promise.resolve(sb.from('comment_likes').delete().eq('comment_id', cid).eq('user_id', auth.user.id).select('comment_id'));
      else p = Promise.resolve(sb.from('comment_likes').insert({ comment_id: cid, user_id: auth.user.id }).select('comment_id'));
    } catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      if (res && res.error) {
        comm.likes[cid] = cur;
        var code = String(res.error.code || '');
        if (code === '23505' && !cur.mine) comm.likes[cid] = { count: Math.max(cur.count, 1), mine: true };
        else if (commErrIsSqlMissing(res)) { commMarkSqlMissing(); return; }
        else toast('공감을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
        commAfterChange(); return;
      }
      loadCommentLikes(selectedId, true);
    }, function () { comm.likes[cid] = cur; toast('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); commAfterChange(); });
  }
  function endorseAuthor(targetUid) {
    if (!targetUid) return;
    if (!requireLoginForEdit('로그인하면 다른 회원을 신뢰 추천할 수 있어요')) return;
    if (auth.user && String(targetUid) === String(auth.user.id)) { toast('본인은 추천할 수 없어요'); return; }
    if (comm.endorsed[targetUid]) return;
    if (comm.sqlMissing) { toast(COMMUNITY_SQL_NOTICE); return; }
    comm.endorsed[targetUid] = true;
    commAfterChange();
    var p;
    try { p = Promise.resolve(sb.from('trust_endorsements').insert({ target_user_id: targetUid, endorser_id: auth.user.id }).select('target_user_id')); }
    catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      if (res && res.error) {
        var code = String(res.error.code || '');
        if (code === '23505') { comm.endorsed[targetUid] = true; commAfterChange(); return; }
        delete comm.endorsed[targetUid];
        if (commErrIsSqlMissing(res)) { commMarkSqlMissing(); return; }
        toast('신뢰 추천을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
        commAfterChange(); return;
      }
      toast('신뢰 추천을 보냈어요 · 운영팀이 승급 후보로 확인해요');
      commAfterChange();
    }, function () { delete comm.endorsed[targetUid]; toast('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); commAfterChange(); });
  }

  /* ── MY 탭 「친구 · 공유」 카드 ── */
  function buildLookupBox() {
    var box = ce('div', 'fr-lookup'); box.id = 'frLookupBox';
    var L = comm.lookup;
    if (L.state === 'loading') { box.appendChild(ce('div', 'fr-empty', '친구 코드를 찾고 있어요…')); return box; }
    if (L.state === 'notfound' || L.state === 'error') { box.appendChild(ce('div', 'fr-lookup-msg', L.msg || '친구를 찾지 못했어요')); return box; }
    if (L.state === 'found' && L.user) {
      var u = L.user;
      var row = ce('div', 'fr-row fr-lookup-row');
      row.appendChild(commAvatar(u.nickname));
      var mid = ce('div', 'fr-mid');
      var nm = ce('div', 'fr-name');
      nm.appendChild(ce('b', '', u.nickname || '이웃'));
      nm.appendChild(trustBadgeEl(u.trust_level, true));
      mid.appendChild(nm);
      mid.appendChild(ce('span', 'fr-sub', u.friend_code || ''));
      row.appendChild(mid);
      var rel = commRelationWith(u.user_id);
      if (rel === 'accepted') row.appendChild(ce('span', 'fr-rel', '이미 친구'));
      else if (rel === 'out') row.appendChild(ce('span', 'fr-rel', '요청 보냄'));
      else if (rel === 'blocked') row.appendChild(ce('span', 'fr-rel', '연결할 수 없음'));
      else if (rel === 'in') {
        var f = commFriendRow(u.user_id);
        var ok = ce('button', 'tk-btn ok fr-accept', '수락'); ok.type = 'button'; ok.setAttribute('data-act', 'fr-accept-lookup');
        ok.disabled = !!comm.busy;
        ok.addEventListener('click', function () { if (f) frRespond(f.id, 'accept'); });
        row.appendChild(ok);
      } else {
        var rb = ce('button', 'tk-btn primary fr-request', comm.busy === 'req:' + u.user_id ? '보내는 중…' : '친구 요청');
        rb.type = 'button'; rb.setAttribute('data-act', 'fr-request');
        rb.disabled = !!comm.busy;
        rb.addEventListener('click', function () { frSendRequest(u.user_id); });
        row.appendChild(rb);
      }
      box.appendChild(row);
    }
    return box;
  }
  function buildFriendPanel(f) {
    var panel = ce('div', 'fr-panel'); panel.setAttribute('data-panel', comm.frView); panel.setAttribute('data-uid', f.other_user_id);
    if (comm.frView === 'route') {
      panel.appendChild(ce('div', 'fr-panel-t', f.nickname + ' 님에게 내 길 보내기'));
      if (!GW.routes.length) {
        panel.appendChild(ce('div', 'fr-empty', '저장된 내 길이 없어요 · ‘내 길’ 탭에서 먼저 길을 만들어 주세요.'));
      } else {
        var list = ce('div', 'fr-route-list');
        GW.routes.forEach(function (r) {
          var on = comm.routePick === r.id;
          var b = ce('button', 'fr-route-pick' + (on ? ' on' : ''), ''); b.type = 'button'; b.setAttribute('data-route', r.id);
          b.appendChild(ce('b', '', commBuildTitle(r)));
          b.appendChild(ce('span', '', commBuildStopText(r) + ' · 신호 ' + (r.signals ? r.signals.length : 0) + '곳'));
          b.addEventListener('click', function () { comm.routePick = on ? '' : r.id; renderCommunityFriends(); });
          list.appendChild(b);
        });
        panel.appendChild(list);
        panel.appendChild(ce('p', 'fr-note', '‘집’·‘우리집’ 같은 민감한 이름은 ‘출발지’로 가려서 보내요.'));
        var picked = null;
        GW.routes.forEach(function (x) { if (x.id === comm.routePick) picked = x; });
        if (picked) {
          var send = ce('button', 'tk-btn ok fr-send-route', comm.busy === 'route' ? '보내는 중…' : '‘' + commBuildTitle(picked) + '’ 보내기');
          send.type = 'button'; send.id = 'frSendRouteBtn'; send.setAttribute('data-act', 'fr-send-route');
          send.disabled = !!comm.busy;
          send.addEventListener('click', function () { frSendRoute(f.other_user_id, picked.id); });
          panel.appendChild(send);
        }
      }
    } else if (comm.frView === 'loc') {
      panel.appendChild(ce('div', 'fr-panel-t', f.nickname + ' 님에게 지금 위치 알리기'));
      var opts = ce('div', 'fr-loc-opts');
      [['once', '1회 보내기', '지금 한 번 · 3분 뒤 자동 만료'], ['m15', '15분 공유', '15분 동안만 보여요'], ['m30', '30분 공유', '30분 동안만 보여요']].forEach(function (o) {
        var b = ce('button', 'fr-loc-opt' + (comm.busy === 'loc:' + o[0] ? ' on' : ''), ''); b.type = 'button'; b.setAttribute('data-mode', o[0]);
        b.appendChild(ce('b', '', o[1]));
        b.appendChild(ce('span', '', o[2]));
        b.disabled = !!comm.busy;
        b.addEventListener('click', function () { frSendLocation(f.other_user_id, o[0]); });
        opts.appendChild(b);
      });
      panel.appendChild(opts);
      panel.appendChild(ce('p', 'fr-note', '한시적이에요 · 상시 추적 없음 · 보낸 뒤 ‘공유 끄기’로 바로 중단할 수 있어요'));
    }
    var close = ce('button', 'fr-panel-close', '닫기'); close.type = 'button'; close.setAttribute('data-act', 'fr-panel-close');
    close.addEventListener('click', function () { comm.frTarget = ''; comm.frView = ''; comm.routePick = ''; renderCommunityFriends(); });
    panel.appendChild(close);
    return panel;
  }
  function renderCommunityFriends() {
    var body = $('myFriendsBody');
    if (!body) return;
    clearNode(body);
    if (comm.sqlMissing) {
      body.appendChild(ce('div', 'comm-notice', COMMUNITY_SQL_NOTICE));
      var dotS = $('myFriendsDot'); if (dotS) dotS.hidden = true;
      return;
    }
    if (!(sb && auth.user)) {
      var gate = ce('div', 'fr-gate');
      var gtop = ce('div', 'fr-gate-top');
      gtop.appendChild(ce('span', 'fr-gate-ico', '🤝'));
      var gt = ce('div', 'fr-gate-t');
      gt.appendChild(ce('b', '', '친구 추가는 여기서'));
      gt.appendChild(ce('span', '', '로그인하면 내 친구 코드가 바로 발급돼요'));
      gtop.appendChild(gt);
      gate.appendChild(gtop);
      var gd = ce('p', 'fr-gate-d');
      gd.appendChild(document.createTextNode('로그인하면 '));
      gd.appendChild(ce('b', '', '내 친구 코드(KR-U-XXXX)'));
      gd.appendChild(document.createTextNode('로 친구를 추가하고 길·위치를 나눌 수 있어요.'));
      gate.appendChild(gd);
      var lb = ce('button', 'fr-login-btn', '로그인하기'); lb.type = 'button'; lb.id = 'frLoginBtn';
      lb.addEventListener('click', function () { openLoginModal(); });
      gate.appendChild(lb);
      body.appendChild(gate);
      var dot0 = $('myFriendsDot'); if (dot0) dot0.hidden = true;
      return;
    }
    var uid = auth.user.id;
    var sub = $('myFrSub');
    if (sub) sub.textContent = (comm.friends.filter(function (f) { return f.status === 'accepted'; }).length ? '친구 ' + comm.friends.filter(function (f) { return f.status === 'accepted'; }).length + '명 · ' : '') + '친구 코드로 친구를 맺고 내 길·위치를 나눠요';

    /* 친구 코드 검색 */
    var sr = ce('div', 'fr-search');
    var inp = ce('input', 'fr-input'); inp.type = 'text'; inp.id = 'frCodeInput'; inp.maxLength = 14;
    inp.placeholder = '친구 코드 (예: KR-U-AB12)'; inp.autocomplete = 'off'; inp.setAttribute('aria-label', '친구 코드');
    inp.value = comm.lookup.code || '';
    inp.addEventListener('input', function () { comm.lookup.code = inp.value; });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); frSearch(); } });
    var goB = ce('button', 'tk-btn primary fr-go', comm.lookup.busy ? '찾는 중…' : '찾기'); goB.type = 'button'; goB.id = 'frSearchBtn';
    goB.disabled = !!comm.lookup.busy;
    goB.addEventListener('click', function () { frSearch(); });
    sr.appendChild(inp); sr.appendChild(goB);
    body.appendChild(sr);
    if (comm.lookup.state !== 'idle') body.appendChild(buildLookupBox());

    var accepted = comm.friends.filter(function (f) { return f.status === 'accepted'; });
    var incoming = comm.friends.filter(function (f) { return f.status === 'pending' && f.direction === 'in'; });
    var outgoing = comm.friends.filter(function (f) { return f.status === 'pending' && f.direction === 'out'; });
    var fdot = $('myFriendsDot'); if (fdot) fdot.hidden = !incoming.length;

    /* 받은 요청 */
    if (incoming.length) {
      body.appendChild(commSecTitle('받은 친구 요청', incoming.length));
      var inList = ce('div', 'fr-list');
      incoming.forEach(function (f) {
        var row = ce('div', 'fr-row'); row.setAttribute('data-fid', f.id); row.setAttribute('data-uid', f.other_user_id);
        row.appendChild(commAvatar(f.nickname));
        var mid = ce('div', 'fr-mid');
        var nm = ce('div', 'fr-name'); nm.appendChild(ce('b', '', f.nickname)); nm.appendChild(trustBadgeEl(f.trust_level, true));
        mid.appendChild(nm); mid.appendChild(ce('span', 'fr-sub', '친구 요청을 보냈어요'));
        row.appendChild(mid);
        var acts = ce('div', 'fr-acts');
        var ok = ce('button', 'tk-btn ok fr-accept', '수락'); ok.type = 'button'; ok.setAttribute('data-act', 'fr-accept'); ok.disabled = !!comm.busy;
        ok.addEventListener('click', function () { frRespond(f.id, 'accept'); });
        var no = ce('button', 'tk-btn fr-reject', '거절'); no.type = 'button'; no.setAttribute('data-act', 'fr-reject'); no.disabled = !!comm.busy;
        no.addEventListener('click', function () { frRespond(f.id, 'reject'); });
        acts.appendChild(ok); acts.appendChild(no);
        row.appendChild(acts);
        inList.appendChild(row);
      });
      body.appendChild(inList);
    }

    /* 보낸 요청 */
    if (outgoing.length) {
      body.appendChild(commSecTitle('보낸 친구 요청', outgoing.length));
      var outList = ce('div', 'fr-list');
      outgoing.forEach(function (f) {
        var row = ce('div', 'fr-row'); row.setAttribute('data-fid', f.id); row.setAttribute('data-uid', f.other_user_id);
        row.appendChild(commAvatar(f.nickname));
        var mid = ce('div', 'fr-mid');
        var nm = ce('div', 'fr-name'); nm.appendChild(ce('b', '', f.nickname)); nm.appendChild(trustBadgeEl(f.trust_level, true));
        mid.appendChild(nm); mid.appendChild(ce('span', 'fr-sub', '수락을 기다리는 중'));
        row.appendChild(mid);
        var can = ce('button', 'tk-btn fr-cancel', '취소'); can.type = 'button'; can.setAttribute('data-act', 'fr-cancel'); can.disabled = !!comm.busy;
        can.addEventListener('click', function () { frRespond(f.id, 'cancel'); });
        row.appendChild(can);
        outList.appendChild(row);
      });
      body.appendChild(outList);
    }

    /* 친구 목록 */
    body.appendChild(commSecTitle('친구', accepted.length));
    if (!accepted.length) {
      body.appendChild(ce('div', 'fr-empty', comm.friendsLoading ? '친구 목록을 불러오는 중…' : '아직 친구가 없어요 · 위에서 친구 코드를 찾아 요청하거나 초대 링크를 보내 보세요.'));
    } else {
      var fl = ce('div', 'fr-list');
      accepted.forEach(function (f) {
        var row = ce('div', 'fr-row fr-friend'); row.setAttribute('data-uid', f.other_user_id);
        row.appendChild(commAvatar(f.nickname));
        var mid = ce('div', 'fr-mid');
        var nm = ce('div', 'fr-name'); nm.appendChild(ce('b', '', f.nickname)); nm.appendChild(trustBadgeEl(f.trust_level, true));
        mid.appendChild(nm);
        mid.appendChild(ce('span', 'fr-sub', '친구' + (f.friend_code ? ' · ' + f.friend_code : '')));
        row.appendChild(mid);
        var acts = ce('div', 'fr-acts');
        var rb = ce('button', 'fr-act-btn' + (comm.frTarget === f.other_user_id && comm.frView === 'route' ? ' on' : ''), '내 길 공유');
        rb.type = 'button'; rb.setAttribute('data-act', 'fr-share-route');
        rb.addEventListener('click', function () { frTogglePanel(f.other_user_id, 'route'); });
        var lb2 = ce('button', 'fr-act-btn' + (comm.frTarget === f.other_user_id && comm.frView === 'loc' ? ' on' : ''), '위치 보내기');
        lb2.type = 'button'; lb2.setAttribute('data-act', 'fr-share-loc');
        lb2.addEventListener('click', function () { frTogglePanel(f.other_user_id, 'loc'); });
        acts.appendChild(rb); acts.appendChild(lb2);
        row.appendChild(acts);
        fl.appendChild(row);
        if (comm.frTarget === f.other_user_id && comm.frView) fl.appendChild(buildFriendPanel(f));
      });
      body.appendChild(fl);
    }

    /* 내 위치 공유 중 (원클릭 끄기) */
    var myPings = comm.pings.filter(function (p) { return p.user_id === uid && commPingValid(p); });
    if (myPings.length) {
      body.appendChild(commSecTitle('내 위치 공유 중', myPings.length));
      var pl = ce('div', 'fr-list');
      myPings.forEach(function (p) {
        var row = ce('div', 'fr-row fr-ping mine'); row.setAttribute('data-ping', p.id);
        row.appendChild(ce('span', 'fr-ping-ico', '📍'));
        var mid = ce('div', 'fr-mid');
        var nm = ce('div', 'fr-name'); nm.appendChild(ce('b', '', commFriendNick(p.recipient_id) || '친구')); nm.appendChild(ce('span', 'fr-sub-inline', '님에게'));
        mid.appendChild(nm);
        mid.appendChild(ce('span', 'fr-sub', commFmtLeft(p.expires_at) + ' · ' + Number(p.lat).toFixed(4) + ', ' + Number(p.lon).toFixed(4)));
        row.appendChild(mid);
        pl.appendChild(row);
      });
      body.appendChild(pl);
      var offB = ce('button', 'fr-off-btn', comm.busy === 'loc:off' ? '끄는 중…' : '공유 끄기'); offB.type = 'button'; offB.id = 'frLocOff';
      offB.disabled = !!comm.busy;
      offB.addEventListener('click', function () { frTurnOffLocation(); });
      body.appendChild(offB);
      body.appendChild(ce('p', 'fr-note', '위치는 수락된 친구에게만 보이고, 시간이 지나면 자동으로 사라져요 · 상시 추적 없음'));
    }

    /* 친구가 보낸 위치 */
    var recvPings = comm.pings.filter(function (p) { return p.recipient_id === uid && commPingValid(p); });
    if (recvPings.length) {
      body.appendChild(commSecTitle('친구가 보낸 위치', recvPings.length));
      var rpl = ce('div', 'fr-list');
      recvPings.forEach(function (p) {
        var row = ce('div', 'fr-row fr-ping'); row.setAttribute('data-ping', p.id);
        row.appendChild(ce('span', 'fr-ping-ico', '📡'));
        var mid = ce('div', 'fr-mid');
        var nm = ce('div', 'fr-name'); nm.appendChild(ce('b', '', commFriendNick(p.user_id) || '친구')); nm.appendChild(ce('span', 'fr-sub-inline', '님이 보냄'));
        mid.appendChild(nm);
        mid.appendChild(ce('span', 'fr-sub', commFmtLeft(p.expires_at) + ' · ' + Number(p.lat).toFixed(4) + ', ' + Number(p.lon).toFixed(4)));
        row.appendChild(mid);
        var vb = ce('button', 'tk-btn fr-viewmap', '지도에서 보기'); vb.type = 'button'; vb.setAttribute('data-act', 'fr-view-ping');
        vb.addEventListener('click', function () { frViewPingOnMap(p); });
        row.appendChild(vb);
        rpl.appendChild(row);
      });
      body.appendChild(rpl);
    }

    /* 받은 내 길 */
    body.appendChild(commSecTitle('받은 내 길', comm.shared.length));
    if (!comm.shared.length) {
      body.appendChild(ce('div', 'fr-empty', comm.sharedLoading ? '받은 길을 불러오는 중…' : '친구가 보낸 길이 여기에 모여요 · ‘내 길에 담기’를 누르면 바로 추가돼요.'));
    } else {
      var shl = ce('div', 'fr-list');
      comm.shared.forEach(function (row2) {
        var card = ce('div', 'fr-shared'); card.setAttribute('data-shared', row2.id);
        var top = ce('div', 'fr-sh-top');
        top.appendChild(ce('b', 'fr-sh-title', String(row2.title || '공유받은 길')));
        top.appendChild(ce('span', 'fr-sh-when', fmtWhen(Date.parse(row2.created_at) || Date.now())));
        card.appendChild(top);
        card.appendChild(ce('span', 'fr-sh-sub', (commFriendNick(row2.sender_id) || '친구') + ' 님이 보냄 · ' + commSharedSub(row2)));
        var ab = ce('button', 'tk-btn ok fr-adopt', '내 길에 담기'); ab.type = 'button'; ab.setAttribute('data-act', 'fr-adopt');
        ab.addEventListener('click', function () { frAdoptShared(row2.id); });
        card.appendChild(ab);
        shl.appendChild(card);
      });
      body.appendChild(shl);
    }

    body.appendChild(ce('p', 'fr-note', '🔒 수락된 친구에게만 보여요 · 이메일은 서로에게 보이지 않아요 · 위치는 한시적이며 언제든 끌 수 있어요'));
  }

  /* ─────────── 내 문의 (support_tickets) — 조회 · 수정 · 삭제 · 운영팀 답장 알림 ───────────
     · 로그인한 본인 문의만 읽는다(user_id = auth.user.id · RLS support_tickets_select_own).
     · 수정 · 삭제는 support_tickets_self_service_and_replies.sql 적용 후 열린다.
       컬럼/권한이 아직 없으면(42703 · 42501 등) 목록은 그대로 보여 주고 안내 문구로 부드럽게 막는다.
     · 운영팀 답장 읽음(user_reply_read_at)이 실패하면 이 기기 localStorage(LS.tkRead)에 읽음 시각을 보관한다. */
  var TICKETS_SQL_NOTICE = '답장·수정·삭제 기능은 DB 업데이트 후 열려요';
  var TICKET_FULL_COLS = 'ticket_no,ticket_type,description,signal_id,region,status,created_at,updated_at,admin_reply,admin_replied_at,user_reply_read_at';
  var TICKET_BASE_COLS = 'ticket_no,ticket_type,description,signal_id,region,status,created_at';
  var TICKET_TYPES = ['신호 위치·누락', '시간 오차', 'API 잠금 신호 오류', '댓글·악용 신고', '기능 건의'];
  var TICKET_DESC_PLACEHOLDER = '예: 이 교차로 신호등이 지도에 없어요';
  var TICKET_STATUS = {
    open: { cls: 'open', label: '접수' },
    in_review: { cls: 'review', label: '처리 중' },
    resolved: { cls: 'done', label: '완료' },
    closed: { cls: 'closed', label: '종료' }
  };
  var myTickets = [], myTicketsLoaded = false, myTicketsLoading = false, myTicketsAt = 0, myTicketsNeedSql = false, myTicketsErr = false, myTicketsUser = '';
  var tkEdit = null, tkEditErr = '', tkDel = null, tkNotice = '', tkBusy = false, tkLocalRead = null;

  function tkReadMap() {
    if (!tkLocalRead || typeof tkLocalRead !== 'object') {
      var o = readJson(LS.tkRead, {});
      tkLocalRead = (o && typeof o === 'object') ? o : {};
    }
    return tkLocalRead;
  }
  function ticketStatusOf(status) { return TICKET_STATUS[status] || TICKET_STATUS.open; }
  function ticketWhen(iso) { var ts = Date.parse(iso); return isFinite(ts) ? fmtWhen(ts) : ''; }
  function ticketNormalize(row) {
    if (!row || !row.ticket_no) return null;
    return {
      ticket_no: String(row.ticket_no),
      ticket_type: String(row.ticket_type || '기능 건의'),
      description: String(row.description || ''),
      signal_id: row.signal_id ? String(row.signal_id) : '',
      region: row.region ? String(row.region) : '',
      status: String(row.status || 'open'),
      created_at: row.created_at ? String(row.created_at) : new Date().toISOString(),
      updated_at: row.updated_at ? String(row.updated_at) : '',
      admin_reply: row.admin_reply ? String(row.admin_reply) : '',
      admin_replied_at: row.admin_replied_at ? String(row.admin_replied_at) : '',
      user_reply_read_at: row.user_reply_read_at ? String(row.user_reply_read_at) : ''
    };
  }
  function ticketSort(list) {
    list.sort(function (a, b) { return (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0); });
    return list;
  }
  function findMyTicket(no) {
    for (var i = 0; i < myTickets.length; i++) if (myTickets[i].ticket_no === no) return myTickets[i];
    return null;
  }
  function upsertMyTicket(row) {
    var t = ticketNormalize(row); if (!t) return null;
    for (var i = 0; i < myTickets.length; i++) {
      if (myTickets[i].ticket_no === t.ticket_no) { myTickets[i] = t; ticketSort(myTickets); return t; }
    }
    myTickets.push(t); ticketSort(myTickets);
    if (myTickets.length > 50) myTickets = myTickets.slice(0, 50);
    return t;
  }
  function ticketIsSqlMissing(res) {
    var e = (res && res.error) || res || {};
    var code = String(e.code || '');
    var msg = String(e.message || '');
    if (/TICKET_LOCKED_AFTER_REPLY|FORBIDDEN_COLUMN/.test(msg)) return false;
    if (code === '42703' || code === '42P01' || code === '42501' || code === 'PGRST204' || code === 'PGRST205') return true;
    return /column .* does not exist|permission denied|row-level security|not authorized|insufficient privilege/i.test(msg);
  }
  function ticketReadAt(t) {
    if (!t) return 0;
    var a = t.user_reply_read_at ? Date.parse(t.user_reply_read_at) : 0;
    var m = tkReadMap()[t.ticket_no];
    var b = m ? Date.parse(m) : 0;
    return Math.max(isFinite(a) ? a : 0, isFinite(b) ? b : 0);
  }
  function ticketUnread(t) {
    if (!t || !t.admin_reply || !t.admin_replied_at) return false;
    var rep = Date.parse(t.admin_replied_at); if (!isFinite(rep)) return false;
    return ticketReadAt(t) < rep;
  }
  function unreadTicketCount() {
    var n = 0;
    for (var i = 0; i < myTickets.length; i++) if (ticketUnread(myTickets[i])) n++;
    return n;
  }
  function setTkBadge(el, n) {
    if (!el) return;
    if (n > 0) { el.textContent = n > 9 ? '9+' : String(n); el.hidden = false; }
    else { el.hidden = true; el.textContent = ''; }
  }
  /* 안 읽은 답장 배지: ① 하단 MY 탭 ② MY 탭 내 문의 카드 헤더 ③ AI 도우미 버튼 ④ 도우미 패널 내 문의 버튼 */
  function updateTicketBadges() {
    var n = unreadTicketCount();
    setTkBadge($('btabMyBadge'), n); setTkBadge($('myTkBadge'), n); setTkBadge($('assistBtnBadge'), n); setTkBadge($('assistMyTkBadge'), n);
    var tab = $('btabMy'); if (tab) tab.classList.toggle('has-reply', n > 0);
    var ab = $('assistBtn');
    if (ab) ab.setAttribute('aria-label', n > 0 ? ('AI 도우미 열기 · 안 읽은 문의 답장 ' + n + '개') : 'AI 도우미 열기');
  }
  function resetMyTickets() {
    myTickets = []; myTicketsLoaded = false; myTicketsLoading = false; myTicketsAt = 0; myTicketsNeedSql = false; myTicketsErr = false; myTicketsUser = '';
    tkEdit = null; tkEditErr = ''; tkDel = null; tkNotice = ''; tkBusy = false;
    updateTicketBadges();
    if (sheetMode === 'my') renderMyTickets();
  }
  function loadMyTickets(force) {
    if (!sb || !auth.user) { resetMyTickets(); return Promise.resolve(false); }
    var uid = auth.user.id;
    if (myTicketsUser && myTicketsUser !== uid) {
      myTickets = []; myTicketsLoaded = false; myTicketsNeedSql = false; myTicketsErr = false; tkEdit = null; tkDel = null; tkNotice = '';
    }
    myTicketsUser = uid;
    var now = Date.now();
    if (!force && myTicketsLoaded && now - myTicketsAt < 12000) return Promise.resolve(true);
    if (myTicketsLoading) return Promise.resolve(false);
    myTicketsLoading = true; myTicketsErr = false;
    var cols = myTicketsNeedSql ? TICKET_BASE_COLS : TICKET_FULL_COLS;
    var p;
    try {
      p = Promise.resolve(sb.from('support_tickets').select(cols).eq('user_id', uid).order('created_at', { ascending: false }).limit(50));
    } catch (e) { p = Promise.reject(e); }
    return p.then(function (res) {
      if (res && res.error) {
        // SQL 미적용(새 컬럼 없음) → 예전 컬럼만으로 한 번 더 읽는다
        if (!myTicketsNeedSql && ticketIsSqlMissing(res)) {
          myTicketsNeedSql = true; myTicketsLoading = false;
          return loadMyTickets(true);
        }
        myTicketsLoading = false; myTicketsAt = 0; myTicketsErr = true;
        if (sheetMode === 'my') renderMyTickets();
        return false;
      }
      myTicketsLoading = false; myTicketsAt = Date.now(); myTicketsLoaded = true; myTicketsErr = false;
      if (cols === TICKET_FULL_COLS) myTicketsNeedSql = false;
      var rows = (res && res.data) || [];
      myTickets = ticketSort(rows.map(ticketNormalize).filter(function (x) { return !!x; }));
      if (tkEdit && !findMyTicket(tkEdit)) { tkEdit = null; tkEditErr = ''; }
      if (tkDel && !findMyTicket(tkDel)) tkDel = null;
      updateTicketBadges();
      if (sheetMode === 'my') renderMyTickets();
      return true;
    }, function () {
      myTicketsLoading = false; myTicketsAt = 0; myTicketsErr = true;
      if (sheetMode === 'my') renderMyTickets();
      return false;
    });
  }
  /* 실시간 postgres_changes(support_tickets) — 본인 문의의 INSERT/UPDATE/DELETE 를 바로 반영 */
  function applyRemoteTicket(payload) {
    if (!sb || !auth.user || !payload) return;
    var uid = auth.user.id;
    var ev = payload.eventType || payload.event || '';
    var row = payload.new || null;
    var old = payload.old || null;
    if (ev === 'DELETE') {
      var delNo = old && old.ticket_no ? String(old.ticket_no) : '';
      if (!delNo || !findMyTicket(delNo)) return;
      afterTicketDeleted(delNo, true);
      return;
    }
    if (!row || !row.ticket_no) return;
    if (row.user_id && String(row.user_id) !== uid) return;
    var no = String(row.ticket_no);
    var prev = findMyTicket(no);
    var next = ticketNormalize(row);
    if (!next) return;
    // 예전(SQL 미적용) 구독 payload 에 답장 컬럼이 없어도 이미 알고 있는 값을 지우지 않는다
    if (prev) {
      if (!next.admin_reply && prev.admin_reply) next.admin_reply = prev.admin_reply;
      if (!next.admin_replied_at && prev.admin_replied_at) next.admin_replied_at = prev.admin_replied_at;
      if (!next.user_reply_read_at && prev.user_reply_read_at) next.user_reply_read_at = prev.user_reply_read_at;
    }
    upsertMyTicket(next);
    var cur = findMyTicket(no);
    var isNewReply = !!(cur && cur.admin_reply && cur.admin_replied_at) &&
      (!prev || prev.admin_reply !== cur.admin_reply || prev.admin_replied_at !== cur.admin_replied_at);
    if (isNewReply && tkEdit === no) { tkEdit = null; tkEditErr = ''; }
    updateTicketBadges();
    if (sheetMode === 'my') renderMyTickets();
    if (ev !== 'DELETE' && isNewReply && ticketUnread(cur)) {
      toast('운영팀이 문의에 답장했어요 · 눌러서 확인', function () { openMyTickets(); });
      notifyTicketReply(cur);
    }
  }
  /* 이미 알림 권한(Notification.permission === 'granted')이 있을 때만 조용히 발송 — 권한을 억지로 요청하지 않는다 */
  function notifyTicketReply(t) {
    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      var n = new Notification('초록불 지도 · 운영팀이 문의에 답장했어요', { body: String(t.admin_reply || '').slice(0, 80), tag: 'kr-signal-ticket-' + t.ticket_no });
      n.onclick = function () { try { window.focus(); } catch (e) {} openMyTickets(); try { n.close(); } catch (e2) {} };
    } catch (e) {}
  }
  function renderMyTickets() {
    var list = $('myTicketsList');
    if (!list) return;
    clearNode(list);
    var sub = $('myTkSub');
    var logged = !!(sb && auth.user);
    if (!logged) {
      if (sub) sub.textContent = '로그인 후 확인';
      list.appendChild(ce('div', 'tk-gate-msg', '로그인하면 내가 보낸 문의와 답장을 확인할 수 있어요'));
      var lb = ce('button', 'tk-btn primary tk-login', '로그인');
      lb.type = 'button';
      lb.addEventListener('click', function () { openLoginModal(); });
      list.appendChild(lb);
      return;
    }
    var n = unreadTicketCount();
    if (sub) sub.textContent = n > 0 ? ('안 읽은 답장 ' + n + '개') : (myTickets.length ? (myTickets.length + '건') : '보낸 문의와 운영팀 답장');
    var notice = tkNotice || (myTicketsNeedSql ? TICKETS_SQL_NOTICE : '');
    if (notice) list.appendChild(ce('div', 'tk-notice', notice));
    if (!myTickets.length) {
      if (myTicketsErr) {
        list.appendChild(ce('div', 'tk-empty', '내 문의를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'));
        var rb = ce('button', 'tk-btn tk-retry', '다시 시도');
        rb.type = 'button';
        rb.addEventListener('click', function () { loadMyTickets(true); });
        list.appendChild(rb);
      } else {
        list.appendChild(ce('div', 'tk-empty', myTicketsLoaded ? '아직 보낸 문의가 없어요 · 오류·수정 문의를 보내면 여기에 쌓여요.' : '내 문의를 불러오는 중…'));
      }
      return;
    }
    myTickets.forEach(function (t) { list.appendChild(buildTicketCard(t)); });
  }
  function buildTicketCard(t) {
    var st = ticketStatusOf(t.status);
    var unread = ticketUnread(t);
    var editable = t.status === 'open' && !t.admin_reply;
    var card = ce('article', 'tk-item' + (unread ? ' unread' : ''));
    card.setAttribute('data-ticket', t.ticket_no);

    var top = ce('div', 'tk-top');
    top.appendChild(ce('span', 'tk-st ' + st.cls, st.label));
    top.appendChild(ce('span', 'tk-type', t.ticket_type));
    card.appendChild(top);

    var whenTxt = '접수 ' + ticketWhen(t.created_at);
    var cAt = Date.parse(t.created_at), uAt = Date.parse(t.updated_at);
    if (isFinite(cAt) && isFinite(uAt) && uAt - cAt > 2000) whenTxt += ' · 수정 ' + ticketWhen(t.updated_at);
    var noLine = ce('div', 'tk-no');
    noLine.appendChild(ce('span', 'tk-code', '접수번호 ' + t.ticket_no));
    noLine.appendChild(document.createTextNode(' · ' + whenTxt + (t.region ? ' · ' + t.region : '')));
    card.appendChild(noLine);

    if (t.signal_id) {
      var sbtn = ce('button', 'tk-sig', '연결 신호 보기 · ' + t.signal_id);
      sbtn.type = 'button'; sbtn.setAttribute('data-act', 'signal');
      sbtn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        closeAssist();
        var sid = t.signal_id;
        if (isSignalCode(sid)) jumpToSignalCode(sid); else openSignalById(sid);
      });
      card.appendChild(sbtn);
    }

    card.appendChild(ce('div', 'tk-desc', t.description));

    if (t.admin_reply) {
      var rb = ce('div', 'tk-reply' + (unread ? ' unread' : ''));
      var rh = ce('div', 'tk-reply-head');
      rh.appendChild(ce('b', '', '운영팀 답장'));
      rh.appendChild(ce('span', 'tk-reply-when', '· ' + ticketWhen(t.admin_replied_at)));
      if (unread) rh.appendChild(ce('span', 'tk-new', 'NEW'));
      rb.appendChild(rh);
      rb.appendChild(ce('div', 'tk-reply-body', t.admin_reply));
      if (unread) {
        var okB = ce('button', 'tk-btn ok tk-read', '확인함');
        okB.type = 'button'; okB.setAttribute('data-act', 'read');
        okB.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); markTicketRead(t.ticket_no); });
        rb.appendChild(okB);
      }
      rb.addEventListener('click', function (e) {
        if (!unread) return;
        if (e.target && e.target.closest && e.target.closest('button')) return;
        markTicketRead(t.ticket_no);
      });
      card.appendChild(rb);
    }

    var editing = tkEdit === t.ticket_no;
    var deleting = tkDel === t.ticket_no;
    if (editing) {
      card.appendChild(buildTicketEditForm(t));
      return card;
    }
    if (deleting) {
      var conf = ce('div', 'tk-confirm');
      conf.appendChild(ce('span', 'tk-confirm-t', '정말 삭제할까요?'));
      var yb = ce('button', 'tk-btn danger', '삭제'); yb.type = 'button'; yb.setAttribute('data-act', 'confirm-delete');
      yb.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); deleteTicket(t.ticket_no); });
      var nb = ce('button', 'tk-btn', '취소'); nb.type = 'button'; nb.setAttribute('data-act', 'cancel-delete');
      nb.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); cancelDeleteTicket(); });
      conf.appendChild(yb); conf.appendChild(nb);
      card.appendChild(conf);
      return card;
    }

    if (!myTicketsNeedSql) {
      var acts = ce('div', 'tk-acts');
      if (editable) {
        var eb = ce('button', 'tk-btn', '수정'); eb.type = 'button'; eb.setAttribute('data-act', 'edit');
        eb.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); beginTicketEdit(t.ticket_no); });
        acts.appendChild(eb);
      } else {
        acts.appendChild(ce('span', 'tk-lock', t.admin_reply ? '답장이 달려 수정할 수 없어요' : '처리가 시작돼 수정할 수 없어요'));
      }
      var db = ce('button', 'tk-btn danger', '삭제'); db.type = 'button'; db.setAttribute('data-act', 'delete');
      db.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); askDeleteTicket(t.ticket_no); });
      acts.appendChild(db);
      card.appendChild(acts);
    }

    card.addEventListener('click', function (e) {
      if (!unread) return;
      if (e.target && e.target.closest && e.target.closest('button, select, textarea, input, a, .tk-edit, .tk-confirm')) return;
      markTicketRead(t.ticket_no);
    });
    return card;
  }
  function buildTicketEditForm(t) {
    var form = ce('div', 'tk-edit');
    var fl = ce('label', 'tk-field');
    fl.appendChild(ce('span', '', '유형'));
    var sel = ce('select', 'tk-select'); sel.setAttribute('data-edit-type', '1');
    sel.setAttribute('aria-label', '문의 유형');
    TICKET_TYPES.forEach(function (ty) {
      var o = ce('option', '', ty); o.value = ty;
      if (ty === t.ticket_type) o.selected = true;
      sel.appendChild(o);
    });
    if (TICKET_TYPES.indexOf(t.ticket_type) < 0) {
      var o0 = ce('option', '', t.ticket_type); o0.value = t.ticket_type; o0.selected = true; sel.appendChild(o0);
    }
    fl.appendChild(sel);
    form.appendChild(fl);

    var fl2 = ce('label', 'tk-field');
    var lab = ce('span', 'tk-lab-row', '설명');
    var cnt = ce('em', 'tk-len', '');
    lab.appendChild(cnt);
    fl2.appendChild(lab);
    var ta = ce('textarea', 'tk-textarea');
    ta.maxLength = 120; ta.rows = 3; ta.value = t.description;
    ta.setAttribute('data-edit-desc', '1'); ta.setAttribute('aria-label', '문의 설명');
    ta.placeholder = '문의 내용을 3~120자로 적어 주세요';
    function upd() { cnt.textContent = String(ta.value.trim().length) + '/120'; }
    ta.addEventListener('input', upd); upd();
    ta.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelTicketEdit(); } });
    sel.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); cancelTicketEdit(); } });
    fl2.appendChild(ta);
    form.appendChild(fl2);

    var errP = ce('p', 'tk-err', tkEditErr || '');
    errP.setAttribute('role', 'alert');
    errP.hidden = !tkEditErr;
    form.appendChild(errP);

    var btns = ce('div', 'tk-edit-btns');
    var sbB = ce('button', 'tk-btn primary', '저장'); sbB.type = 'button'; sbB.setAttribute('data-act', 'save');
    sbB.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); saveTicketEdit(t.ticket_no, sel.value, ta.value, errP); });
    var cb = ce('button', 'tk-btn', '취소'); cb.type = 'button'; cb.setAttribute('data-act', 'cancel');
    cb.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); cancelTicketEdit(); });
    btns.appendChild(sbB); btns.appendChild(cb);
    form.appendChild(btns);
    setTimeout(function () { try { ta.focus(); } catch (e) {} }, 20);
    return form;
  }
  function showTicketEditErr(el, msg) {
    if (el && el.parentNode) { el.hidden = !msg; el.textContent = msg || ''; }
  }
  function beginTicketEdit(no) { tkEdit = no; tkEditErr = ''; tkDel = null; tkNotice = ''; renderMyTickets(); }
  function cancelTicketEdit() { tkEdit = null; tkEditErr = ''; renderMyTickets(); }
  function askDeleteTicket(no) { tkDel = no; tkEdit = null; tkEditErr = ''; tkNotice = ''; renderMyTickets(); }
  function cancelDeleteTicket() { tkDel = null; renderMyTickets(); }
  function saveTicketEdit(no, type, raw, errP) {
    var t = findMyTicket(no);
    if (!t) { tkEdit = null; tkEditErr = ''; renderMyTickets(); return; }
    if (!isLoggedIn() || !sb) { requireLoginForEdit(); return; }
    if (tkBusy) return;
    var desc = String(raw || '').trim();
    if (desc.length < 3) { tkEditErr = '설명을 세 글자 이상 적어 주세요.'; showTicketEditErr(errP, tkEditErr); return; }
    var chk = moderateText(desc, { maxLen: 120 });
    if (!chk.ok && !/두 글자 이상/.test(chk.reason)) { tkEditErr = chk.reason; showTicketEditErr(errP, tkEditErr); return; }
    if (TICKET_TYPES.indexOf(type) < 0) type = t.ticket_type;
    tkBusy = true; tkEditErr = '';
    var nowIso = new Date().toISOString();
    var p;
    try {
      p = Promise.resolve(sb.from('support_tickets')
        .update({ ticket_type: type, description: desc, updated_at: nowIso })
        .eq('ticket_no', no).eq('user_id', auth.user.id)
        .select(myTicketsNeedSql ? TICKET_BASE_COLS : TICKET_FULL_COLS));
    } catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      tkBusy = false;
      if (res && res.error) {
        var e = res.error, em = String(e.message || '');
        if (/TICKET_LOCKED_AFTER_REPLY/.test(em)) {
          tkEdit = null; tkEditErr = ''; tkNotice = '';
          toast('답장이 달려 수정할 수 없어요');
          renderMyTickets();
          loadMyTickets(true);
          return;
        }
        if (ticketIsSqlMissing(res)) {
          myTicketsNeedSql = true;
          tkEdit = null; tkEditErr = ''; tkNotice = TICKETS_SQL_NOTICE;
          toast(TICKETS_SQL_NOTICE);
          renderMyTickets();
          return;
        }
        if (String(e.code) === '23514' || /violates|constraint|check/i.test(em)) tkEditErr = '문의 내용이 서버 규칙에 맞지 않아 저장되지 않았어요. 내용을 바꿔 다시 시도해 주세요.';
        else tkEditErr = '문의를 수정하지 못했어요. 잠시 후 다시 시도해 주세요.';
        showTicketEditErr(errP, tkEditErr);
        return;
      }
      var row = Array.isArray(res && res.data) ? res.data[0] : (res && res.data);
      if (row) { upsertMyTicket(row); }
      else { t.ticket_type = type; t.description = desc; t.updated_at = new Date().toISOString(); }
      tkEdit = null; tkEditErr = ''; tkNotice = ''; tkDel = null;
      updateTicketBadges();
      renderMyTickets();
      toast('문의를 수정했어요');
    }, function () {
      tkBusy = false;
      tkEditErr = '네트워크에 연결하지 못해 수정하지 못했어요. 잠시 후 다시 시도해 주세요.';
      showTicketEditErr(errP, tkEditErr);
    });
  }
  function deleteTicket(no) {
    var t = findMyTicket(no);
    if (!t) { tkDel = null; renderMyTickets(); return; }
    if (!isLoggedIn() || !sb) { requireLoginForEdit(); return; }
    if (tkBusy) return;
    tkBusy = true;
    var p;
    try {
      p = Promise.resolve(sb.from('support_tickets').delete().eq('ticket_no', no).eq('user_id', auth.user.id).select('ticket_no'));
    } catch (e) { p = Promise.reject(e); }
    p.then(function (res) {
      tkBusy = false;
      if (res && res.error) {
        if (ticketIsSqlMissing(res)) {
          myTicketsNeedSql = true; tkDel = null; tkNotice = TICKETS_SQL_NOTICE;
          toast(TICKETS_SQL_NOTICE);
          renderMyTickets();
          return;
        }
        toast('문의를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.');
        return;
      }
      var rows = Array.isArray(res && res.data) ? res.data : [];
      if (!rows.length) {
        // RLS DELETE 정책이 없으면 0행 삭제로 조용히 성공한다 → SQL 미적용으로 안내
        myTicketsNeedSql = true; tkDel = null; tkNotice = TICKETS_SQL_NOTICE;
        toast(TICKETS_SQL_NOTICE);
        renderMyTickets();
        return;
      }
      afterTicketDeleted(no, false);
    }, function () {
      tkBusy = false;
      toast('네트워크에 연결하지 못해 문의를 삭제하지 못했어요.');
    });
  }
  /* 문의 삭제 후처리: 목록·로컬 접수 기록·같은 ticketNo 의 위치 제안 미리보기 정리 */
  function afterTicketDeleted(no, fromRemote) {
    myTickets = myTickets.filter(function (x) { return x.ticket_no !== no; });
    tkDel = null; tkEdit = null; tkEditErr = ''; tkNotice = '';
    try {
      var arr = getTickets();
      var left = arr.filter(function (x) { return !(x && (x.no === no || x.ticket_no === no)); });
      if (left.length !== arr.length) writeJson(LS.tickets, left.slice(0, 40));
    } catch (e) {}
    try {
      var props = getPosProposals(), changed = false, keys = Object.keys(props);
      for (var i = 0; i < keys.length; i++) {
        if (props[keys[i]] && props[keys[i]].ticketNo === no) { delete props[keys[i]]; changed = true; }
      }
      if (changed) {
        writeJson(LS.posProp, props);
        var selIt = selectedId ? itemById[selectedId] : null;
        if (selIt && isParcelApprox(selIt)) { renderLocBox(selIt); syncPosPreview(selIt); }
      }
    } catch (e2) {}
    updateTicketBadges();
    if (sheetMode === 'my') renderMyTickets();
    if (!fromRemote) toast('문의를 삭제했어요');
  }
  /* 운영팀 답장 읽음 처리: DB user_reply_read_at = now → 실패(또는 SQL 미적용)면 이 기기 localStorage 로 대체 */
  function markTicketRead(no) {
    var t = findMyTicket(no);
    if (!t || !ticketUnread(t)) return;
    var nowIso = new Date().toISOString();
    function localDone() {
      var m = tkReadMap(); m[no] = nowIso; writeJson(LS.tkRead, m);
      updateTicketBadges();
      renderMyTickets();
    }
    if (sb && auth.user && !myTicketsNeedSql) {
      var p;
      try {
        p = Promise.resolve(sb.from('support_tickets').update({ user_reply_read_at: nowIso })
          .eq('ticket_no', no).eq('user_id', auth.user.id).select('ticket_no'));
      } catch (e) { p = Promise.reject(e); }
      p.then(function (res) {
        if (res && res.error) {
          if (ticketIsSqlMissing(res)) myTicketsNeedSql = true;
          localDone(); return;
        }
        var data = res && Array.isArray(res.data) ? res.data : [];
        if (!data.length) { localDone(); return; }   // RLS 로 0행 갱신 → 로컬 대체
        t.user_reply_read_at = nowIso;
        updateTicketBadges();
        renderMyTickets();
      }, function () { localDone(); });
      return;
    }
    localDone();
  }
  /* 접수 카드의 「내 문의에서 보기」·도우미 「내 문의」 버튼 → MY 탭 내 문의 카드로 이동 */
  function openMyTickets() {
    savedPrevTab = activeBottomTab === 'my' ? savedPrevTab : activeBottomTab;
    sheetOpen = true;
    sheetEl.classList.add('open');
    sheetEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    closeTransient('my');
    setSheetMode('my');
    applySheetSnap('full');
    setActiveTab('my');
    renderMyPane();
    if (sb && auth.user) loadMyTickets(true);
    setTimeout(function () {
      var card = $('myTicketsCard');
      if (card && card.scrollIntoView) {
        try { card.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
        catch (e) { try { card.scrollIntoView(); } catch (e2) {} }
      }
    }, 80);
  }

  /* ─────────── 즐겨찾기 ─────────── */
  function toggleFav(id) {
    var it = itemById[id];
    if (!it) return;
    if (favs[id]) {
      delete favs[id];
      toast('즐겨찾기에서 뺐어요');
    } else {
      favs[id] = { id: id, title: it.title || '신호', region: it.region, lat: it.lat, lon: it.lon, type: it.type, addedAt: Date.now() };
      toast('즐겨찾기에 추가했어요');
    }
    saveFavs();
    updateFavButton(it);
    refreshMarkerVisual(id);
    if (favOnly) rebuildActiveMarkers();
    syncChipUI();
    updateNearbyList();
    if (sheetMode === 'saved') renderSavedPane();
    if (sheetMode === 'my') renderMyPane();
    if (homeSeg === 'nation' && sheetMode === 'home') updateNationPane();
    if (!$('profileModal').hidden) renderProfile();
  }
  function openFavorite(f) {
    if (!REGION_BY_CODE[f.region]) return;
    closeTransient('profile');
    focusCode = f.region;
    var r = REGION_BY_CODE[f.region];
    try {
      map.setLevel(levelForBBox(r));
      map.setCenter(new kakao.maps.LatLng(r.center[0], r.center[1]));
    } catch (e) {}
    scheduleViewport(80);
    getShard(f.region).then(function () { scheduleViewport(60); }).catch(function () {});
    var tries = 0;
    (function waitItem() {
      if (itemById[f.id]) {
        selectItem(f.id, { pan: true });
        return;
      }
      if (tries++ < 30) setTimeout(waitItem, 120);
      else toast('즐겨찾기한 지점을 불러오지 못했어요.');
    })();
  }

  /* ─────────── 프로필 모달 ─────────── */
  function hasProfileNow() {
    return !!(CFG.ready && auth.user) || (!CFG.ready && profile.named);
  }
  function profileNickNow() {
    if (CFG.ready && auth.user) return auth.nick || '이웃';
    return profile.nick || '';
  }
  function updateAuthUI() {
    var has = hasProfileNow();
    var nick = has ? profileNickNow() : '';
    var ava = $('myTabAva'), lab = $('myTabLab');
    if (ava) {
      if (has && nick) {
        ava.textContent = nick.slice(0, 1);
        ava.classList.add('has-nick');
      } else {
        ava.classList.remove('has-nick');
        ava.innerHTML = has
          ? '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.2" r="3.6"/><path d="M4.8 20.2c.8-3.4 3.6-5.4 7.2-5.4s6.4 2 7.2 5.4"/></svg>'
          : '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 4.5h4A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5h-4"/><path d="M4.8 12h10.4M11.4 8l4 4-4 4"/></svg>';
      }
    }
    if (lab) lab.textContent = has ? 'MY' : '로그인';
    var myTab = $('btabMy');
    if (myTab) {
      myTab.setAttribute('data-auth', has ? 'in' : 'out');
      myTab.setAttribute('aria-label', has ? '내 정보 · ' + nick : '로그인 · 로그인 또는 회원가입');
    }
    updateTicketBadges();
    syncChipUI();
  }
  function syncModalClass() {
    var nm = $('noticeModal');
    var sm = $('shopModal');
    var scm = $('savedCardModal');
    var any = !$('loginModal').hidden || !$('profileModal').hidden || !!(nm && !nm.hidden) || !!($('gwModal') && !$('gwModal').hidden) || !!(sm && !sm.hidden) || !!(scm && !scm.hidden) || GUIDE.obOpen || GUIDE.wnOpen;
    document.body.classList.toggle('modal-open', any);
  }
  function openProfile() {
    closeTransient('profile');
    renderProfile();
    $('profileModal').hidden = false;
    syncModalClass();
    if (sb && auth.user) loadCommunity(false);
  }
  function closeProfile() {
    $('profileModal').hidden = true;
    syncModalClass();
    if (activeBottomTab === 'my') syncBottomTab();
  }
  var BADGE_DEFS = [
    { id: 'first', name: '첫 발자국', desc: '첫 신호를 맞춤', ico: 'M5 12h3l2-5 4 10 2-5h3' },
    { id: 'eco', name: '동네 신호 지킴이', desc: '한 지역에서 3곳 이상 맞춤', ico: 'M12 21s6.5-5.3 6.5-10.4A6.5 6.5 0 0 0 5.5 10.6C5.5 15.7 12 21 12 21Z' },
    { id: 'full', name: '풀 사이클 마스터', desc: '풀 사이클 3회 이상', ico: 'M4.7 15.1a8.3 8.3 0 1 0 1.35-9.2L3.6 9.6M3.6 4.6v5h5' },
    { id: 'cmt', name: '동네 제보왕', desc: '현장 제보 3개', ico: 'M4.6 5.4h14.8a1.6 1.6 0 0 1 1.6 1.6v8.2a1.6 1.6 0 0 1-1.6 1.6H10l-4.4 3.2v-3.2H4.6A1.6 1.6 0 0 1 3 15.2V7a1.6 1.6 0 0 1 1.6-1.6Z' },
    { id: 'ticket', name: '문의 접수 헬퍼', desc: '오류·수정 문의 1회', ico: 'M4 8.5h16v7H4zM8 8.5V6h8v2.5M9 12h6' },
    { id: 'today', name: '오늘의 측정러', desc: '오늘 1곳 이상 맞춤', ico: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z' }
  ];
  function renderProfile() {
    var cloudUser = CFG.ready && auth.user;
    var nick = cloudUser ? (auth.nick || '이웃') : (profile.nick || '나');
    setText($('pmTitle'), cloudUser ? (nick + '님') : (profile.named ? nick + '님' : '내 프로필'));
    setText($('pmAvatar'), nick.slice(0, 1));
    var modeEl = $('pmMode');
    modeEl.className = 'pm-mode' + (cloudUser ? ' cloud' : '');
    modeEl.textContent = cloudUser ? '로그인됨 · 이메일 비공개' : '로컬 미리보기(내 폰 저장)';
    var nickInput = $('pmNick');
    if (document.activeElement !== nickInput) nickInput.value = cloudUser ? (auth.nick || '') : (profile.nick || '');
    var st = collectStats();
    var stats = $('pmStats'); clearNode(stats);
    [['맞춘 신호', st.measured], ['풀 사이클', st.full], ['즐겨찾기', st.favs], ['제보', st.comments]].forEach(function (p) {
      var d = ce('div', 'pm-stat');
      d.appendChild(ce('b', '', String(p[1])));
      d.appendChild(ce('small', '', p[0]));
      stats.appendChild(d);
    });
    var badgeBox = $('pmBadges'); clearNode(badgeBox);
    var on = { first: st.measured >= 1, eco: st.eco >= 3, full: st.full >= 3, cmt: st.comments >= 3, ticket: st.tickets >= 1, today: st.measuredToday >= 1 };
    BADGE_DEFS.forEach(function (b) {
      var d = ce('div', 'pm-badge' + (on[b.id] ? ' on' : ''));
      var ico = ce('span', 'b-ico');
      ico.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + b.ico + '"/></svg>';
      var txt = ce('span', '');
      txt.appendChild(ce('b', '', b.name));
      txt.appendChild(ce('small', '', b.desc));
      d.appendChild(ico); d.appendChild(txt);
      badgeBox.appendChild(d);
    });
    var favBox = $('pmFavs'); clearNode(favBox);
    var fkeys = Object.keys(favs);
    setText($('pmFavN'), fkeys.length ? String(fkeys.length) : '');
    if (!fkeys.length) favBox.appendChild(ce('div', 'pm-empty', '아직 즐겨찾기가 없어요. 신호 시트의 별을 눌러 저장해 보세요.'));
    else {
      fkeys.sort(function (a, b) { return (favs[b].addedAt || 0) - (favs[a].addedAt || 0); }).slice(0, 12).forEach(function (k) {
        var f = favs[k];
        var r = REGION_BY_CODE[f.region];
        var row = ce('button', 'pm-row');
        row.type = 'button';
        row.appendChild(ce('b', '', f.title || '신호'));
        row.appendChild(ce('span', '', (r ? r.label.replace(' (실시간 데모)', '') : '') + ' · ' + fmtWhen(f.addedAt || Date.now())));
        row.addEventListener('click', function () { openFavorite(f); });
        favBox.appendChild(row);
      });
    }
    var actBox = $('pmActs'); clearNode(actBox);
    var acts = readJson(LS.act, []);
    if (!Array.isArray(acts) || !acts.length) actBox.appendChild(ce('div', 'pm-empty', '아직 기여 기록이 없어요. 신호를 맞추거나 제보를 남기면 여기에 쌓여요.'));
    else {
      acts.slice(0, 8).forEach(function (a) {
        var row = ce('div', 'pm-row');
        row.appendChild(ce('b', '', String(a.text || '')));
        row.appendChild(ce('span', '', fmtWhen(a.t || Date.now())));
        actBox.appendChild(row);
      });
    }
    var lo = $('pmLogout');
    lo.hidden = !cloudUser;
    renderProfileCommunity();
  }
  function saveNickname() {
    var v = $('pmNick').value.trim().slice(0, 12);
    if (!v) { toast('닉네임을 입력해 주세요.'); return; }
    var chk = moderateText(v, { maxLen: 12 });
    // 닉네임은 '관리자' 같은 단어 차단, 링크/전화/이메일도 차단
    if (!chk.ok && !/두 글자 이상/.test(chk.reason)) { toast(chk.reason); return; }
    if (BAD_WORDS.test(v) || PHONE_RE.test(v) || EMAIL_RE.test(v) || LINK_RE.test(v) || IMPERSON_RE.test(v)) { toast('사용할 수 없는 닉네임이에요.'); return; }
    var cloudUser = CFG.ready && auth.user;
    if (cloudUser && sb && sb.auth && sb.auth.updateUser) {
      sb.auth.updateUser({ data: { nickname: v } }).catch(function () {});
      auth.nick = v;
    } else {
      profile.nick = v; profile.named = true; saveProfile();
    }
    $('pmNick').blur();
    updateAuthUI(); renderProfile(); updateAssistCtx(); updateNationPane(); updateNearbyList();
    toast('닉네임을 저장했어요 · 이메일은 비공개예요');
  }

  /* ─────────── 주변 신호 목록 · 전국 현황 · 저장 · HUD ─────────── */
  function originInfo() {
    if (lastPos) return { lat: lastPos.lat, lon: lastPos.lon, hasPos: true, acc: lastPos.acc || null };
    if (map && mapReady) {
      try { var c = map.getCenter(); return { lat: c.getLat(), lon: c.getLng(), hasPos: false, acc: null }; } catch (e) {}
    }
    if (focusCode && REGION_BY_CODE[focusCode]) {
      var r = REGION_BY_CODE[focusCode];
      return { lat: r.center[0], lon: r.center[1], hasPos: false, acc: null };
    }
    return null;
  }
  function nearbyCandidates() {
    var seen = {}, arr = [];
    // 지금 화면에 보여야 하는 지역(desiredCodes)만 — 캐시로 남아 있는 화면 밖 지역은 제외한다
    desiredCodes.forEach(function (code) {
      var e = markersByCode[code];
      if (!e) return;
      e.items.forEach(function (it) { if (!seen[it.id]) { seen[it.id] = 1; arr.push(it); } });
    });
    if (LIVE.enabled && filt.live && LIVE.items.length) {
      LIVE.items.forEach(function (it) { if (!seen[it.id]) { seen[it.id] = 1; arr.push(it); } });
    }
    if (LIVE.enabled && filt.pedlive && PED.items.length) {
      PED.items.forEach(function (it) { if (!seen[it.id]) { seen[it.id] = 1; arr.push(it); } });
    }
    if (!arr.length && focusCode && shardCache.has(focusCode)) {
      shardCache.get(focusCode).items.forEach(function (it) { if (!seen[it.id]) { seen[it.id] = 1; arr.push(it); } });
    }
    return arr;
  }
  function listStateLabel(it) {
    var st = itemState(it);
    if (!it.timer && !it.locked) return '확인 전';
    if (st === 'measured') return '실측';
    if (st === 'demo') return '연동 예시';
    if (st === 'live') return '실시간';
    if (st === 'stale') return '연동 지연';
    if (st === 'idle') return '조회 전';
    return '예시';
  }
  function syncNearFilterUI() {
    var chips = document.querySelectorAll('.near-chips .nchia[data-nf]');
    for (var i = 0; i < chips.length; i++) {
      var on = chips[i].getAttribute('data-nf') === nearFilter;
      chips[i].classList.toggle('on', on);
      chips[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  /* 남은 초 요약 (내 주변 카드·즐겨찾기·도보 판정 공용) */
  function remainInfoOf(it, now) {
    if (!it) return null;
    if (it.vehicleLive) {
      var pk = liveHighlight(it, now);
      if (!pk) return null;
      return { text: (pk.state === 'go' ? '진행 ' : (pk.state === 'clear' ? '전환 ' : '정지 ')) + (pk.sec != null ? pk.sec + '초' : ''), stage: pk.state === 'go' ? 'green' : 'red', sec: pk.sec, state: pk.state };
    }
    if (it.pedLive) {
      if (itemState(it) === 'idle') return null;
      var pp = pedHighlight(it, now);
      if (!pp || pp.sec == null) return null;
      return { text: (pp.state === 'go' ? '초록 ' : (pp.state === 'clear' ? '점멸 ' : '빨강 ')) + pp.sec + '초', stage: pp.state === 'go' ? 'green' : (pp.state === 'clear' ? 'blink' : 'red'), sec: pp.sec, state: pp.state };
    }
    if (it.locked || !it.timer) return null;   // API 예시·차량신호·보행신호 없음은 남은 초를 지어내지 않는다
    var st = stateAt(getCfg(it), now);
    return { text: (st.stage === 'green' ? '초록 ' : (st.stage === 'blink' ? '점멸 ' : '빨강 ')) + Math.ceil(st.remainMs / 1000) + '초', stage: st.stage, sec: Math.ceil(st.remainMs / 1000), phase: st.phase };
  }
  /* 내 주변·저장·자주 건너는 곳 공용 컴팩트 카드 (제목 1줄 + 상태·남은 초·거리 1줄) */
  function buildSignalCard(it, o) {
    o = o || {};
    var card = ce('button', 'near-card');
    card.type = 'button';
    card.setAttribute('data-kr', it.id);
    var st = itemState(it);
    var stCls = st === 'demo' ? 'demo' : (st === 'live' ? 'live' : (st === 'stale' ? 'stale' : (st === 'measured' ? 'measured' : (st === 'idle' ? 'idle' : 'example'))));
    var ri = remainInfoOf(it, Date.now());
    card.setAttribute('aria-label', (it.title || '보행신호') + ' · ' + listStateLabel(it) + (ri ? ' · ' + ri.text : '') + (o.dist != null ? ' · ' + fmtDist(o.dist) : ''));
    if (o.num != null) card.appendChild(ce('span', 'nc-num', String(o.num)));
    var main = ce('span', 'nc-main');
    main.appendChild(ce('span', 'nc-title', it.title || '보행신호'));
    var meta = ce('span', 'nc-meta');
    meta.appendChild(ce('span', 'nc-state ' + stCls, listStateLabel(it)));
    var cd = ce('span', 'nc-cd' + (ri ? '' : ' empty'), ri ? ri.text : '');
    if (ri) cd.setAttribute('data-stage', ri.stage);
    meta.appendChild(cd);
    if (o.dist != null) meta.appendChild(ce('span', 'nc-dist', fmtDist(o.dist)));
    main.appendChild(meta);
    card.appendChild(main);
    if (o.fav !== false) {
      var favB = ce('span', 'nc-fav' + (favs[it.id] ? ' on' : ''));
      favB.setAttribute('role', 'button');
      favB.setAttribute('tabindex', '0');
      favB.setAttribute('aria-label', favs[it.id] ? '즐겨찾기 해제' : '즐겨찾기 추가');
      favB.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.3l2.66 5.66 6.14.76-4.54 4.23 1.19 6.07L12 16.98l-5.45 3.04 1.19-6.07L3.2 9.72l6.14-.76z"/></svg>';
      favB.addEventListener('click', function (e) { e.stopPropagation(); toggleFav(it.id); });
      favB.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleFav(it.id); } });
      card.appendChild(favB);
    }
    card.addEventListener('click', function () { if (o.onClick) o.onClick(); else selectItem(it.id, { pan: true }); });
    return card;
  }
  function updateNearCounts(now) {
    var scope = null;
    if (sheetMode === 'home' && homeSeg === 'near') scope = $('nearList');
    else if (sheetMode === 'saved') scope = $('savedList');
    else if (sheetMode === 'my') scope = $('myFavs');
    if (!scope) return;
    var els = scope.querySelectorAll('[data-kr]');
    for (var i = 0; i < els.length; i++) {
      var it = itemById[els[i].getAttribute('data-kr')];
      if (!it) continue;
      var cd = els[i].querySelector('.nc-cd');
      if (!cd) continue;
      var ri = remainInfoOf(it, now);
      if (ri) { setText(cd, ri.text); if (cd.getAttribute('data-stage') !== ri.stage) cd.setAttribute('data-stage', ri.stage); }
    }
  }
  function updateNearbyList() {
    var listEl = $('nearList');
    if (!listEl) return;
    updateConquestGauge();
    // 내 주변 목록이 화면에 없을 때(상세 시트·전국 탭 등)는 DOM을 만들지 않고 표시만 남겨 둔다
    var paneNearEl = $('paneNear');
    if (!(sheetMode === 'home' && homeSeg === 'near') || !paneNearEl || paneNearEl.hidden) { nearDirty = true; return; }
    nearDirty = false;
    syncNearFilterUI();
    var subEl = $('nearSub');
    var dateEl = $('nearDate');
    var items = nearbyCandidates();
    var origin = originInfo();
    var rFocus = (focusCode && REGION_BY_CODE[focusCode]) || null;
    if (dateEl) {
      var dtxt = '';
      if (rFocus && rFocus.baseDate) dtxt = '기준 ' + String(rFocus.baseDate).replace(/-/g, '.');
      else if (INDEX && INDEX.generatedAt) dtxt = '기준 ' + String(INDEX.generatedAt).slice(0, 10).replace(/-/g, '.');
      setText(dateEl, dtxt);
    }
    if (subEl) {
      if (origin && origin.hasPos) {
        subEl.textContent = tracking ? (followMode ? '실시간 추적 중 · 가까운 순' : '추적 중 (지도 고정) · 가까운 순') : '최근 위치 기준 · 가까운 순';
      } else if (rFocus) {
        subEl.textContent = '지도 중심 가까운 순';
      } else if (!items.length) {
        subEl.textContent = '내 위치를 켜면 가까운 신호부터 보여드려요';
      } else {
        subEl.textContent = '지도 중심 가까운 순';
      }
    }
    var scored = [];
    if (origin) {
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.layer === 'nosig' && !filt.nosig) continue;
        if (!passFilter(it)) continue;
        var st = itemState(it);
        if (nearFilter === 'measured' && st !== 'measured') continue;
        if (nearFilter === 'live' && !it.locked) continue;
        if (nearFilter === 'fav' && !favs[it.id]) continue;
        scored.push({ item: it, d: haversine(origin.lat, origin.lon, it.lat, it.lon) });
      }
      scored.sort(function (a, b) { return a.d - b.d; });
    }
    var pane = paneNearEl;
    var sc = pane ? pane.scrollTop : 0;
    var sigParts = [];
    for (var si = 0; si < scored.length && si < 10; si++) {
      sigParts.push(scored[si].item.id + ':' + Math.round(scored[si].d) + '|' + itemState(scored[si].item) + (favs[scored[si].item.id] ? 'f' : ''));
    }
    var nearKey = (rFocus ? rFocus.code : '') + '/' + nearFilter + '/' + (origin && origin.hasPos ? 'p' : 'c') + '/' + items.length + '/' + scored.length + '/' + sigParts.join(',');
    if (nearKey === nearSig) return;
    nearSig = nearKey;
    clearNode(listEl);
    if (!items.length) {
      var loading = !!(rFocus && !shardCache.has(rFocus.code) && !shardFailed[rFocus.code]);
      var box = ce('div', 'near-empty');
      var ico = ce('span', 'ne-ico');
      ico.innerHTML = loading
        ? '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5l3 1.8"/></svg>'
        : '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6.2-5.2 6.2-10.2A6.2 6.2 0 0 0 5.8 10.8C5.8 15.8 12 21 12 21Z"/><circle cx="12" cy="10.6" r="2.2"/></svg>';
      box.appendChild(ico);
      box.appendChild(ce('b', '', loading ? '주변 신호를 불러오는 중이에요' : '내 주변 보행신호를 찾아볼까요?'));
      box.appendChild(ce('p', '', loading ? '잠시만 기다려 주세요.' : '내 위치를 켜면 지금 서 있는 곳에서 가장 가까운 보행신호를 초 단위로 보여드려요.'));
      if (!loading) {
        var acts = ce('div', 'ne-actions');
        var b1 = ce('button', 'ne-btn primary', tracking ? '추적 중지' : '내 위치 켜기');
        b1.type = 'button';
        b1.addEventListener('click', function () { if (tracking || watchId != null) stopTracking(true); else startTracking(); });
        acts.appendChild(b1);
        var b2 = ce('button', 'ne-btn', '전국 지도 둘러보기');
        b2.type = 'button';
        b2.addEventListener('click', function () { flyToKorea(); });
        acts.appendChild(b2);
        box.appendChild(acts);
      }
      listEl.appendChild(box);
      if (pane) pane.scrollTop = sc;
      updateScrollFade();
      return;
    }
    if (!scored.length) {
      var box2 = ce('div', 'near-empty');
      var ico2 = ce('span', 'ne-ico');
      ico2.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>';
      box2.appendChild(ico2);
      box2.appendChild(ce('b', '', '조건에 맞는 신호가 없어요'));
      box2.appendChild(ce('p', '', '가까운 순으로 돌아가거나 다른 지역을 선택해 보세요.'));
      var acts2 = ce('div', 'ne-actions');
      var b3 = ce('button', 'ne-btn primary', '전체 보기');
      b3.type = 'button';
      b3.addEventListener('click', function () { nearFilter = 'near'; updateNearbyList(); });
      acts2.appendChild(b3);
      box2.appendChild(acts2);
      listEl.appendChild(box2);
      if (pane) pane.scrollTop = sc;
      updateScrollFade();
      return;
    }
    scored.slice(0, 10).forEach(function (x, idx) {
      listEl.appendChild(buildSignalCard(x.item, { num: idx + 1, dist: x.d }));
    });
    if (pane) pane.scrollTop = sc;
    updateScrollFade();
  }
  function updateNationPane() {
    var statsEl = $('nationStats');
    if (!statsEl || !INDEX) return;
    updateConquestGauge();
    var T = INDEX.totals || {};
    setText($('nationSub'), '전국 ' + fmtN(T.regions || 0) + '개 지역 · ' + fmtN(T.items || 0) + '곳');
    clearNode(statsEl);
    [['전체 지점', fmtCompact(T.items || 0), fmtN(T.items || 0)], ['횡단보도', fmtCompact(T.crosswalks || 0), fmtN(T.crosswalks || 0)], ['신호등', fmtCompact(T.signalPoints || 0), fmtN(T.signalPoints || 0)]].forEach(function (p, i) {
      var d = ce('div', 'stat-card' + (i === 0 ? ' em' : ''));
      d.title = p[2] + '곳';
      d.appendChild(ce('b', '', p[1]));
      d.appendChild(ce('small', '', p[0]));
      statsEl.appendChild(d);
    });
    var regEl = $('nationRegions');
    if (regEl) {
      clearNode(regEl);
      var picks = [{ code: '', label: '대한민국 전체', total: T.items || 0 }];
      visibleFeaturedCodes().forEach(function (c) {
        var r = REGION_BY_CODE[c];
        if (!r) return;
        picks.push({ code: r.code, label: regionCleanLabel(r), total: r.total, demo: !!r.lockedDemo });
      });
      picks.forEach(function (p) {
        var b = ce('button', 'region-card' + (((p.code === '' && !focusCode) || (p.code !== '' && focusCode === p.code)) ? ' on' : ''));
        b.type = 'button';
        var top = ce('span', 'rc-top');
        top.appendChild(ce('span', 'rc-name', p.label));
        b.appendChild(top);
        b.appendChild(ce('span', 'rc-cnt', p.demo ? '연동 예시 1곳' : fmtN(p.total) + '곳'));
        b.addEventListener('click', function () {
          if (p.code === '') flyToKorea(); else flyToRegion(p.code);
          setActiveTab('map');
        });
        regEl.appendChild(b);
      });
    }
    var st = collectStats();
    setText($('nationMeasSub'), '클라우드 보정 ' + Object.keys(cloudRows).length + '건');
    var measEl = $('nationMeas');
    if (measEl) {
      clearNode(measEl);
      [['내 실측', String(st.measured), ''], ['풀 사이클', String(st.full), ''], ['오늘 측정', String(st.measuredToday), 'em']].forEach(function (p) {
        var d = ce('div', 'stat-card' + (p[2] ? ' ' + p[2] : ''));
        d.appendChild(ce('b', '', p[1]));
        d.appendChild(ce('small', '', p[0]));
        measEl.appendChild(d);
      });
    }
    var lc = $('nationLiveCard');
    if (lc) {
      var hasDemo = !!(REGION_BY_CODE['31140'] && REGION_BY_CODE['31140'].lockedDemo);
      var showLive = LIVE.enabled || hasDemo;
      lc.hidden = !showLive;
      if (showLive) {
        clearNode(lc);
        var ltxt = ce('div', 'lc-txt');
        if (LIVE.enabled) {
          ltxt.appendChild(ce('b', '', '실시간 차량신호 · 참고용'));
          ltxt.appendChild(ce('span', '', '울산광역시 ' + fmtN(LIVE.activeCount || LIVE.items.length || 394) + '곳 · 보행신호 아님(직진·좌회전 기준)'));
        } else {
          ltxt.appendChild(ce('b', '', '실시간 연동 준비 중'));
          ltxt.appendChild(ce('span', '', '울산 남구 테스트 예시 1곳 · 실제 API 아님'));
        }
        lc.appendChild(ltxt);
        var lb = ce('button', '', LIVE.enabled ? '실시간 보기' : '예시 보기');
        lb.type = 'button';
        lb.addEventListener('click', openLiveDemo);
        lc.appendChild(lb);
      }
    }
    var pc = $('nationPedCard');
    if (pc) {
      var showPed = LIVE.enabled && PED.items.length > 0;
      pc.hidden = !showPed;
      if (showPed) {
        clearNode(pc);
        var ptxt = ce('div', 'lc-txt');
        ptxt.appendChild(ce('b', '', '실시간 보행신호 · 참고용'));
        ptxt.appendChild(ce('span', '', '서울 T-Data ' + PED.items.length + '곳(망원역 등) · 열면 그 교차로만 실시간 조회 · 실제 신호등 확인'));
        pc.appendChild(ptxt);
        var pb = ce('button', '', '보행신호 보기');
        pb.type = 'button';
        pb.addEventListener('click', function () { openSeoulPed(); });
        pc.appendChild(pb);
      }
    }
    var actEl = $('nationActs');
    if (actEl) {
      clearNode(actEl);
      var acts = readJson(LS.act, []);
      if (!Array.isArray(acts) || !acts.length) {
        actEl.appendChild(ce('div', 'pm-empty', '아직 기여 기록이 없어요. 신호를 맞추거나 제보를 남기면 여기에 쌓여요.'));
      } else {
        acts.slice(0, 4).forEach(function (a) {
          var row = ce('div', 'mini-row');
          row.appendChild(ce('b', '', String(a.text || '')));
          row.appendChild(ce('span', '', fmtWhen(a.t || Date.now())));
          actEl.appendChild(row);
        });
      }
    }
    updateScrollFade();
  }
  function renderSavedPane() {
    var wrap = $('savedList');
    if (!wrap) return;
    var keys = Object.keys(favs);
    setText($('savedSub'), keys.length ? '별표한 신호 ' + keys.length + '곳 · 탭하면 바로 열려요' : '별표한 신호를 모아 두었어요.');
    clearNode(wrap);
    if (!keys.length) {
      var box = ce('div', 'near-empty');
      var ico = ce('span', 'ne-ico');
      ico.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.3l2.66 5.66 6.14.76-4.54 4.23 1.19 6.07L12 16.98l-5.45 3.04 1.19-6.07L3.2 9.72l6.14-.76z"/></svg>';
      box.appendChild(ico);
      box.appendChild(ce('b', '', '저장한 신호가 없어요'));
      box.appendChild(ce('p', '', '신호 카드나 상세 시트의 별을 누르면 여기에 모여요.'));
      var acts = ce('div', 'ne-actions');
      var b = ce('button', 'ne-btn', '지도 둘러보기');
      b.type = 'button';
      b.addEventListener('click', function () { setSheetMode('home'); applySheetSnap('mid'); setActiveTab('map'); });
      acts.appendChild(b);
      box.appendChild(acts);
      wrap.appendChild(box);
      updateScrollFade();
      return;
    }
    keys.sort(function (a, b) { return (favs[b].addedAt || 0) - (favs[a].addedAt || 0); });
    keys.forEach(function (k, idx) {
      var f = favs[k];
      var it = itemById[k];
      if (it) {
        wrap.appendChild(buildSignalCard(it, { num: idx + 1, onClick: function () { openFavorite(f); } }));
        return;
      }
      // 아직 지역 데이터를 불러오지 않았을 때: 저장해 둔 정보로 카드 표시
      var r = REGION_BY_CODE[f.region];
      var card = ce('button', 'near-card');
      card.type = 'button';
      card.appendChild(ce('span', 'nc-num', String(idx + 1)));
      var main = ce('span', 'nc-main');
      main.appendChild(ce('span', 'nc-title', f.title || '신호'));
      var meta = ce('span', 'nc-meta');
      meta.appendChild(ce('span', 'nc-state example', '저장됨'));
      meta.appendChild(ce('span', 'nc-sub', (r ? regionCleanLabel(r) : '') + ' · 탭하면 열기'));
      main.appendChild(meta);
      card.appendChild(main);
      var rm = ce('span', 'nc-fav on');
      rm.setAttribute('role', 'button');
      rm.setAttribute('tabindex', '0');
      rm.setAttribute('aria-label', '즐겨찾기 해제');
      rm.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.3l2.66 5.66 6.14.76-4.54 4.23 1.19 6.07L12 16.98l-5.45 3.04 1.19-6.07L3.2 9.72l6.14-.76z"/></svg>';
      rm.addEventListener('click', function (e) { e.stopPropagation(); delete favs[k]; saveFavs(); syncChipUI(); updateNearbyList(); renderSavedPane(); });
      card.appendChild(rm);
      card.addEventListener('click', function () { openFavorite(f); });
      wrap.appendChild(card);
    });
  }
  /* ─────────── MY 탭 대시보드 ─────────── */
  var savedOrigin = 'saved';
  function isMySheetMode(m) { return m === 'my' || m === 'myfix' || m === 'mycmt'; }
  function collectMyFixes() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(LS.cfg) === 0) {
          var c = readJson(k, null);
          if (c && c.anchored) {
            var id = k.slice(LS.cfg.length);
            var it = itemById[id];
            var m = sigMeta(id);
            out.push({
              id: id, cfg: c,
              title: (it && it.title) || m.title || id,
              region: (it && it.region) || m.region || '',
              updatedAt: c.updatedAt || ''
            });
          }
        }
      }
    } catch (e) {}
    out.sort(function (a, b) { return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0); });
    return out;
  }
  function collectMyComments() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(LS.cmt) === 0) {
          var sid = k.slice(LS.cmt.length);
          var arr = readJson(k, []);
          if (Array.isArray(arr)) {
            arr.forEach(function (c) { if (isOwnComment(c) && visibleComment(c)) out.push({ signalId: sid, c: c }); });
          }
        }
      }
    } catch (e) {}
    out.sort(function (a, b) { return ((b.c && b.c.at) || 0) - ((a.c && a.c.at) || 0); });
    return out;
  }
  function signalTitleOf(id) {
    var it = itemById[id];
    if (it && it.title) return it.title;
    var m = sigMeta(id);
    if (m.title) return m.title;
    if (favs[id] && favs[id].title) return favs[id].title;
    return '신호 ' + id;
  }
  function renderMyPane() {
    if (!$('sheetMy')) return;
    var logged = !!(auth && auth.user);
    var nick = logged ? (profile.nick || '나') : (profile.nick || '');
    setText($('myAva'), nick ? nick.slice(0, 1) : '나');
    $('myAva').classList.toggle('has', !!nick);
    ptsApplyLook();   // 장착한 스킨·배경·칭호를 프로필 카드에 즉시 반영
    if (logged || profile.named) {
      setText($('myNick'), (nick || '내 기록') + '님');
      setText($('mySub'), logged ? '로그인됨 · 보정과 댓글이 계정에 저장돼요' : '이 기기에 저장 중 · 로그인하면 계정에 모여요');
    } else {
      setText($('myNick'), '로그인하고 내 기록 모으기');
      setText($('mySub'), '보정·댓글·즐겨찾기를 계정에 저장해요');
    }
    setText($('myFixN'), String(collectMyFixes().length));
    setText($('myCmtN'), String(collectMyComments().length));
    setText($('myFavN2'), String(Object.keys(favs).length));
    renderPointsCard();
    renderWalkReport();
    renderSavedReport();
    renderPinsCard();
    renderMyTickets();
    if (sb && auth.user) loadMyTickets(false);
    renderTrustCard();
    renderCommunityFriends();
    if (sb && auth.user) loadCommunity(false);
    var wrap = $('myFavs');
    if (!wrap) return;
    clearNode(wrap);
    var keys = Object.keys(favs).sort(function (a, b) { return (favs[b].addedAt || 0) - (favs[a].addedAt || 0); });
    if (!keys.length) {
      var empty = ce('div', 'my-empty', '아직 즐겨찾기가 없어요 · 신호 상세의 별표를 누르면 여기에 모여요.');
      wrap.appendChild(empty);
      return;
    }
    keys.slice(0, 3).forEach(function (k) {
      var f = favs[k], it = itemById[k];
      if (it) {
        wrap.appendChild(buildSignalCard(it, { onClick: function () { openFavorite(f); } }));
      } else {
        var card = ce('button', 'near-card');
        card.type = 'button';
        var main = ce('span', 'nc-main');
        main.appendChild(ce('span', 'nc-title', f.title || '신호'));
        var meta = ce('span', 'nc-meta');
        var r = REGION_BY_CODE[f.region];
        meta.appendChild(ce('span', 'nc-state example', '저장됨'));
        meta.appendChild(ce('span', 'nc-sub', r ? regionCleanLabel(r) : ''));
        main.appendChild(meta);
        card.appendChild(main);
        card.addEventListener('click', function () { openFavorite(f); });
        wrap.appendChild(card);
      }
    });
  }
  /* ─────────── MY 하위 목록: 내 보정 목록 · 내 댓글 목록 ─────────── */
  function renderMyFixes() {
    var list = $('subBody');
    if (!list) return;
    clearNode(list);
    var arr = collectMyFixes();
    if (!arr.length) {
      list.appendChild(ce('div', 'my-empty', '아직 보정한 신호가 없어요 · 지도에서 신호를 골라 ‘신호 맞추기’로 시간을 맞추면 여기에 모여요.'));
      return;
    }
    arr.forEach(function (f) {
      var card = ce('button', 'fix-item');
      card.type = 'button'; card.setAttribute('data-fix', f.id);
      var main = ce('span', 'fix-main');
      main.appendChild(ce('span', 'fix-title', f.title));
      var r = REGION_BY_CODE[f.region];
      var parts = [f.cfg.fullCycle ? '풀 사이클' : '숫자 입력', '초록 ' + f.cfg.green + '초', '빨강 ' + f.cfg.red + '초'];
      if (r) parts.push(regionCleanLabel(r));
      if (f.updatedAt) { var d = new Date(f.updatedAt); if (!isNaN(d.getTime())) parts.push(fmtWhen(d.getTime())); }
      main.appendChild(ce('span', 'fix-sub', parts.join(' · ')));
      card.appendChild(main);
      card.appendChild(ce('span', 'fix-go', '보기'));
      card.addEventListener('click', function () { openSignalById(f.id); });
      list.appendChild(card);
    });
  }
  function renderMyComments() {
    var list = $('subBody');
    if (!list) return;
    clearNode(list);
    if (commentNotice) list.appendChild(ce('div', 'cmt-notice', commentNotice));
    var arr = collectMyComments();
    if (!arr.length) {
      list.appendChild(ce('div', 'my-empty', '아직 남긴 댓글이 없어요 · 신호 상세의 댓글·제보 탭에서 첫 현장 제보를 남겨 보세요.'));
      return;
    }
    arr.forEach(function (row) { list.appendChild(buildMyCommentCard(row.signalId, row.c)); });
  }
  function buildMyCommentCard(sid, c) {
    var item = ce('div', 'mc-item');
    item.setAttribute('data-sig', sid); item.setAttribute('data-cid', c.id);
    var top = ce('div', 'mc-top');
    var sigB = ce('button', 'mc-sig', signalTitleOf(sid)); sigB.type = 'button';
    sigB.addEventListener('click', function () { openSignalById(sid, { comments: true }); });
    top.appendChild(sigB);
    top.appendChild(ce('span', 'mc-when', fmtWhen(c.at || Date.now()) + (c.editedAt ? ' · 수정됨' : '')));
    item.appendChild(top);
    var editing = !!(cmtEdit && cmtEdit.sig === sid && cmtEdit.id === c.id);
    var deleting = !!(cmtDel && cmtDel.sig === sid && cmtDel.id === c.id);
    if (editing) {
      item.appendChild(makeCommentEditBlock(sid, c));
    } else if (deleting) {
      item.appendChild(makeCommentConfirmBlock(sid, c));
      item.appendChild(ce('div', 'mc-text', c.text || ''));
    } else {
      var tx = ce('div', 'mc-text', c.text || '');
      tx.addEventListener('click', function () { openSignalById(sid, { comments: true }); });
      item.appendChild(tx);
      var acts = ce('div', 'mc-acts');
      var eb = ce('button', 'mc-act', '수정'); eb.type = 'button'; eb.setAttribute('data-act', 'edit');
      eb.addEventListener('click', function () { beginCommentEdit(sid, c.id); });
      var db = ce('button', 'mc-act danger', '삭제'); db.type = 'button'; db.setAttribute('data-act', 'delete');
      db.addEventListener('click', function () { askDeleteComment(sid, c.id); });
      var gb = ce('button', 'mc-act', '신호 보기'); gb.type = 'button'; gb.setAttribute('data-act', 'go');
      gb.addEventListener('click', function () { openSignalById(sid, { comments: true }); });
      acts.appendChild(eb); acts.appendChild(db); acts.appendChild(gb);
      item.appendChild(acts);
    }
    return item;
  }
  function openSubView(kind) {
    sheetOpen = true;
    sheetEl.classList.add('open');
    sheetEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    setSheetMode(kind === 'mycmt' ? 'mycmt' : 'myfix');
    applySheetSnap('mid');
    var sb = $('subBody'); if (sb) sb.scrollTop = 0;
  }
  /* 목록에서 신호를 누르면 지도로 이동해 그 신호 상세를 연다 (샤드가 아직 없으면 불러온 뒤에는 선택) */
  function openSignalById(id, opts) {
    opts = opts || {};
    var existing = itemById[id];
    if (existing) {
      selectItem(id, { pan: true, snap: opts.snap || 'mid' });
      if (opts.comments) setTab('comments');
      return;
    }
    var m = sigMeta(id);
    var region = m.region || (favs[id] && favs[id].region) || '';
    if (!region || !REGION_BY_CODE[region] || !map) { toast('신호 정보를 불러오지 못했어요.'); return; }
    closeTransient('list');
    focusCode = region;
    var r = REGION_BY_CODE[region];
    try {
      map.setLevel(levelForBBox(r));
      map.setCenter(new kakao.maps.LatLng(r.center[0], r.center[1]));
    } catch (e) {}
    scheduleViewport(80);
    getShard(region).then(function () { scheduleViewport(60); }).catch(function () {});
    var tries = 0;
    (function waitItem() {
      if (itemById[id]) {
        selectItem(id, { pan: true, snap: opts.snap || 'mid' });
        if (opts.comments) setTab('comments');
        return;
      }
      if (tries++ < 30) setTimeout(waitItem, 120);
      else toast('신호를 불러오지 못했어요.');
    })();
  }
  function openSavedList(snap) {
    sheetOpen = true;
    sheetEl.classList.add('open');
    sheetEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    setSheetMode('saved');
    applySheetSnap(snap || 'mid');
  }
  function openFavListFromMy() { savedOrigin = 'my'; openSavedList('mid'); }
  function openAskFromMy() {
    savedPrevTab = 'map';
    if (sheetMode !== 'home') setSheetMode('home');
    if (sheetOpen) applySheetSnap('min');
    openAssist();
    openTicketForm();
    setActiveTab('report');
  }
  function openNotice() {
    closeTransient('notice');
    var m = $('noticeModal'); if (!m) return;
    m.hidden = false;
    syncModalClass();
  }
  function closeNotice() {
    var m = $('noticeModal'); if (!m || m.hidden) return;
    m.hidden = true;
    syncModalClass();
  }
  /* ─────────── 실시간 차량신호 레이어 (Cloudflare Worker 프록시) ───────────
     · LIVE.base(meta[name=live-api-base]) 가 있을 때만 동작한다.
     · 울산광역시 399개 교차로 중 값이 있는 394곳을 api-ulsan-{crsrdId} 로 표시한다.
     · 보행신호가 아닌 차량신호(직진·좌회전)이므로 항상 「실시간 차량신호 · 참고용」으로 표시한다. */
  var LIVE_DIR_LABEL = { nt: '북', ne: '북동', et: '동', se: '남동', st: '남', sw: '남서', wt: '서', nw: '북서' };
  var LIVE_DIR_ORDER = ['nt', 'ne', 'et', 'se', 'st', 'sw', 'wt', 'nw'];
  var LIVE_MOVE_LABEL = { straight: '직진', left: '좌회전', uturn: '유턴', ped: '보행', bs: 'Bssg', bc: 'Bcsg' };
  var LIVE_MOVE_ORDER = ['straight', 'left', 'ped', 'uturn', 'bs', 'bc'];
  var LIVE_STATE_LABEL = { go: '진행', clear: '전환', stop: '정지', caution: '주의', dark: '꺼짐' };
  function liveStateLabel(s) { return LIVE_STATE_LABEL[s] || s || '—'; }
  function readLiveConfig() {
    var el = document.querySelector('meta[name="live-api-base"]');
    var raw = el ? String(el.getAttribute('content') || '').trim() : '';
    if (!raw || raw.indexOf('__') >= 0 || !/^https?:\/\//i.test(raw)) return '';
    return raw.replace(/\/+$/, '');
  }
  function initLiveConfig() {
    LIVE.base = readLiveConfig();
    LIVE.enabled = !!LIVE.base;
  }
  function liveFetchJson(path, timeoutMs) {
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || LIVE_FETCH_TIMEOUT_MS) : 0;
    var opt = { method: 'GET', cache: 'no-store' };
    if (ctrl) opt.signal = ctrl.signal;
    return fetch(LIVE.base + path, opt).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        if (timer) clearTimeout(timer);
        if (!r.ok) { var e = new Error((j && j.error) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        if (!j || j.ok === false) throw new Error((j && j.error) || 'BAD_PAYLOAD');
        return j;
      });
    }, function (err) { if (timer) clearTimeout(timer); throw err; });
  }
  function buildLiveItems(crossPayload, livePayload) {
    var mapById = {};
    ((crossPayload && crossPayload.crossroads) || []).forEach(function (c) { if (c && c.id) mapById[c.id] = c; });
    LIVE.mapById = mapById;
    LIVE.items = []; LIVE.byId = {};
    var src = (livePayload && livePayload.crossroads) || [];
    var active = 0;
    src.forEach(function (c) {
      if (!c || !c.id || !c.dirs) return;
      if (!Object.keys(c.dirs).length) return;      // 신호 값이 비어 있는 5곳은 표시하지 않는다 → 394곳
      var m = mapById[c.id];
      if (!m || !isNum(m.lat) || !isNum(m.lon)) return;
      active++;
      var it = {
        id: c.id, crsrdId: c.crsrdId, type: 'sg', layer: 'live', locked: true, timer: true, demo: false, vehicleLive: true,
        title: (m.name || ('울산 교차로 ' + c.crsrdId)) + ' 차량신호',
        road: m.name || '', jibun: '실시간 차량신호 지점 · 참고용',
        lat: m.lat, lon: m.lon, flags: 1 | 64, veh: 1, ped: 0, other: 0, time: '',
        lockSource: '행안부 15157604 · 울산광역시 실시간 차량신호(C-ITS)',
        lockGreen: 0, lockWarn: 0, lockRed: 0,
        apiLastAt: 0, apiStale: false, live: null,
        baseDate: '', region: '31140', osm: false
      };
      LIVE.items.push(it); LIVE.byId[it.id] = it; itemById[it.id] = it;
    });
    LIVE.totalCount = src.length;
    LIVE.activeCount = active;
  }
  function applyLivePayload(payload, receivedAt) {
    if (!payload || payload.ok === false) return false;
    var now = receivedAt || Date.now();
    var served = isNum(payload.servedAtMs) ? payload.servedAtMs : now;
    var skew = served - now;
    var list = payload.crossroads || [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i], it = LIVE.byId[c && c.id];
      if (!it) continue;
      it.live = { regAtMs: c.regAtMs, regDt: c.regDt, dirs: c.dirs || {}, servedAtMs: served, serverSkew: skew };
      it.apiLastAt = now;
      it.apiStale = !!payload.stale;
      it._liveDirSig = '';
    }
    LIVE.lastFetchAt = now; LIVE.lastError = ''; LIVE.failCount = 0; LIVE.lastPayload = payload; LIVE.loaded = true;
    refreshLiveVisuals();
    return true;
  }
  function refreshLiveVisuals() {
    if (!LIVE.enabled) return;
    if (mapReady) updateMarkerStates(true);
    updateNearbyList();
    updateSignalHud();
    updateLiveBanner();
    if (selectedId && (LIVE.byId[selectedId] || PED.byId[selectedId])) { updateSheetLive(Date.now()); updateSourceLine(LIVE.byId[selectedId] || PED.byId[selectedId]); }
  }
  function buildLiveMarkers() {
    if (!(window.kakao && kakao.maps && kakao.maps.Marker)) return;
    Object.keys(LIVE.markers).forEach(function (id) {
      var m = LIVE.markers[id];
      try { if (clusterer) clusterer.removeMarkers([m]); m.setMap(null); } catch (e) {}
    });
    LIVE.markers = {};
    LIVE.items.forEach(function (it) {
      var m = new kakao.maps.Marker({ position: new kakao.maps.LatLng(it.lat, it.lon), clickable: true });
      (function (item) {
        kakao.maps.event.addListener(m, 'click', function () {
          if (Date.now() - lastDragEndAt < 350) return;
          lastMarkerClickAt = Date.now();
          selectItem(item.id, { pan: true });
        });
      })(it);
      var stv = itemState(it);
      try { m.setImage(getMarkerImage(it, stv, false)); m.setZIndex(1); m._krVk = stv + (favs[it.id] ? '|f' : ''); } catch (e) {}
      LIVE.markers[it.id] = m;
    });
    if (viewMode === 'shards') rebuildActiveMarkers();
    else if (mapReady) refreshOverviewLive();
  }
  /* 개요(버블) 모드에서 실시간 레이어 마커를 새로 만든 뒤 클러스터에 다시 붙인다 */
  function refreshOverviewLive() {
    if (!clusterer || viewMode !== 'overview') return;
    var drop = [], dropIds = {};
    for (var i = 0; i < activeItems.length; i++) {
      if (activeItems[i].vehicleLive || activeItems[i].pedLive) { drop.push(activeMarkers[i]); dropIds[activeItems[i].id] = 1; }
    }
    if (drop.length) {
      try { clusterer.removeMarkers(drop); } catch (e) {}
      var keepItems = [], keepMarkers = [];
      for (var k = 0; k < activeItems.length; k++) {
        if (dropIds[activeItems[k].id]) continue;
        keepItems.push(activeItems[k]); keepMarkers.push(activeMarkers[k]);
      }
      activeItems = keepItems; activeMarkers = keepMarkers;
      Object.keys(dropIds).forEach(function (id) { delete activeIds[id]; delete markers[id]; });
    }
    var before = activeMarkers.length;
    addLiveOverlayMarkers();
    var added = activeMarkers.slice(before);
    if (added.length) {
      try { clusterer.addMarkers(added); } catch (e) {}
      updateMarkerStates();
    }
  }
  function startLiveLayer() {
    if (!LIVE.enabled || LIVE.started) return;
    LIVE.started = true;
    buildPedItems();
    buildPedMarkers();
    startPedPolling();
    LIVE.loading = Promise.all([
      liveFetchJson('/api/live/crossroads', 9000),
      liveFetchJson('/api/live/ulsan', 9000)
    ]).then(function (res) {
      buildLiveItems(res[0], res[1]);
      applyLivePayload(res[1], Date.now());
      buildLiveMarkers();
      updateNationPane();
      updateLiveBanner();
      if (filt.pedlive) rebuildActiveMarkers();
      return true;
    }).catch(function (e) {
      LIVE.lastError = String((e && e.message) || e || 'live init failed');
      LIVE.started = false;
      updateNationPane();
      updateLiveBanner();
      return false;
    });
    if (LIVE.pollTimer) clearInterval(LIVE.pollTimer);
    LIVE.pollTimer = setInterval(function () { livePollTick(false); }, LIVE_POLL_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden && LIVE.enabled) livePollTick(false); });
    window.addEventListener('online', function () { if (LIVE.enabled) livePollTick(false); });
  }
  function livePollTick(force) {
    if (!LIVE.enabled || !LIVE.started) return Promise.resolve(false);
    if (!force && document.hidden) return Promise.resolve(false);
    var liveVisible = !!filt.live || !!(selectedId && LIVE.byId[selectedId]);
    if (!force && !liveVisible) return Promise.resolve(false);
    if (LIVE.pollInFlight) return LIVE.pollInFlight;
    var p = liveFetchJson('/api/live/ulsan', LIVE_FETCH_TIMEOUT_MS).then(function (j) {
      LIVE.pollInFlight = false;
      if (!LIVE.items.length) {
        return liveFetchJson('/api/live/crossroads', 9000).then(function (cross) {
          buildLiveItems(cross, j); applyLivePayload(j, Date.now()); buildLiveMarkers(); updateNationPane();
          return true;
        }).catch(function () { return false; });
      }
      return applyLivePayload(j, Date.now());
    }).catch(function (e) {
      LIVE.pollInFlight = false;
      LIVE.failCount++;
      LIVE.lastError = String((e && e.message) || e || 'poll failed');
      // 응답이 끊기면 마지막 수신 시각만 유지 → 60초 뒤 itemState 가 'stale'(연동 지연)로 바뀐다.
      liveStaleSweep(Date.now(), true);
      return false;
    });
    LIVE.pollInFlight = p;
    return p;
  }
  function liveStaleSweep(now, force) {
    if (!LIVE.enabled) return;
    if ((!LIVE.items.length && !PED.items.length)) return;
    if (!force && now - LIVE.lastSweepAt < 1000) return;
    LIVE.lastSweepAt = now;
    var changed = false;
    var all = LIVE.items.concat(PED.items);
    for (var i = 0; i < all.length; i++) {
      var it = all[i];
      var stale = isApiStale(it, now);
      if (it._staleShown !== stale) {
        it._staleShown = stale;
        changed = true;
        if (markers[it.id]) refreshMarkerVisual(it.id);
      }
    }
    if (changed) {
      updateNearbyList();
      updateSignalHud();
      var sel = selectedId ? (LIVE.byId[selectedId] || PED.byId[selectedId]) : null;
      if (sel) { updateSheetLive(now); updateSourceLine(sel); }
    }
  }
  function liveServerNow(it, now) { return now + ((it.live && isNum(it.live.serverSkew)) ? it.live.serverSkew : 0); }
  function liveMovements(it, now) {
    var out = [];
    if (!it || !it.live || !it.live.dirs) return out;
    var sn = liveServerNow(it, now), reg = it.live.regAtMs;
    var elapsed = isNum(reg) ? Math.max(0, sn - reg) : 0;
    for (var di = 0; di < LIVE_DIR_ORDER.length; di++) {
      var d = LIVE_DIR_ORDER[di], mv = it.live.dirs[d];
      if (!mv) continue;
      for (var mi = 0; mi < LIVE_MOVE_ORDER.length; mi++) {
        var m = LIVE_MOVE_ORDER[mi], v = mv[m];
        if (!v) continue;
        var remMs = Math.max(0, (isNum(v.remMs) ? v.remMs : 0) - elapsed);
        out.push({ dir: d, dirLabel: LIVE_DIR_LABEL[d] || d, move: m, moveLabel: LIVE_MOVE_LABEL[m] || m, state: v.state, remMs: remMs, sec: Math.ceil(remMs / 1000) });
      }
    }
    return out;
  }
  function liveHighlight(it, now) {
    var ms = liveMovements(it, now);
    if (!ms.length) return null;
    var pick = null, i;
    for (i = 0; i < ms.length; i++) { if (ms[i].state === 'go') { pick = ms[i]; break; } }
    if (!pick) for (i = 0; i < ms.length; i++) { if (ms[i].state === 'clear') { pick = ms[i]; break; } }
    if (!pick) for (i = 0; i < ms.length; i++) { if (!pick || ms[i].remMs < pick.remMs) pick = ms[i]; }
    return pick;
  }
  function liveBoard(it, now) {
    var stale = itemState(it) === 'stale';
    var pk = liveHighlight(it, now);
    var sub = '보행신호 아님(직진·좌회전 기준) · 차량신호 참고용' + (stale ? ' · 연동 지연' : '');
    if (!pk) return { stage: 'live', phase: 'red', count: '—', next: '방향별 차량신호 값 없음', sub: sub, soon: false };
    var phase = pk.state === 'go' ? 'green' : 'red';
    var nextTxt = pk.state === 'go' ? '지금 ' + pk.dirLabel + ' 방향 ' + pk.moveLabel + ' 진행'
      : (pk.state === 'clear' ? pk.dirLabel + ' ' + pk.moveLabel + ' 전환 중' : pk.dirLabel + ' ' + pk.moveLabel + ' 정지 · 가장 빠른 변경');
    return { stage: 'live', phase: phase, count: String(pk.sec), next: nextTxt, sub: sub, soon: false };
  }
  function renderVehicleLiveSheet(it, now) {
    var b = liveBoard(it, now);
    var stale = itemState(it) === 'stale';
    var board = $('board');
    setData(board, 'stage', b.stage);
    setData(board, 'phase', b.phase);
    board.classList.toggle('stale', stale);
    var pk = liveHighlight(it, now);
    var stageTxt;
    if (stale) stageTxt = '연동 지연 · 마지막 값';
    else if (pk) stageTxt = pk.state === 'go' ? '실시간 차량신호 · ' + pk.dirLabel + ' ' + pk.moveLabel + ' 진행' : '실시간 차량신호 · ' + pk.dirLabel + ' ' + pk.moveLabel + ' ' + liveStateLabel(pk.state);
    else stageTxt = '실시간 차량신호 · 참고용';
    setText($('shStage'), stageTxt);
    setText($('shCount'), b.count);
    setText($('shNext'), b.next);
    setText($('shSub'), b.sub);
    setHidden($('soonBadge'), true);
    if (stale) {
      setBadge($('shBadge'), 'stale', '연동 지연');
      setText($('shMeta'), '마지막 수신 ' + fmtWhen(it.apiLastAt || now) + ' · 응답 지연 중(마지막 값 표시) · 보행신호 아님(직진·좌회전 기준) · 수정 불가');
    } else {
      setBadge($('shBadge'), 'live', '실시간 차량신호 · 참고용');
      setText($('shMeta'), '마지막 수신 방금 전 · 보행신호 아님(직진·좌회전 기준) · 로그인해도 수정 불가');
    }
    renderLiveDirs(it, now);
  }
  function renderLiveDirs(it, now) {
    var box = $('shLiveDirs');
    if (!box) return;
    if (isPedLive(it)) { renderPedLiveDirs(it, now, box); return; }
    if (!isVehicleLive(it)) { box.hidden = true; box._sig = ''; clearNode(box); return; }
    box.hidden = false;
    var stale = itemState(it) === 'stale';
    var ms = liveMovements(it, now);
    var sig = it.id + '|' + (stale ? 'S' : 'L') + '|' + ms.map(function (x) { return x.dir + x.move + x.state + x.sec; }).join(',');
    if (box._sig === sig) return;
    box._sig = sig;
    box.className = 'live-dirs' + (stale ? ' stale' : '');
    clearNode(box);
    var head = ce('div', 'live-dirs-head');
    head.appendChild(ce('b', '', '방향별 차량신호 · 참고용'));
    head.appendChild(ce('span', '', '보행신호 아님(직진·좌회전 기준)'));
    box.appendChild(head);
    if (!ms.length) {
      box.appendChild(ce('div', 'live-dirs-foot', '이 교차로는 방향별 차량신호 값이 아직 없어요.'));
      return;
    }
    var grid = ce('div', 'ld-grid');
    LIVE_DIR_ORDER.forEach(function (d) {
      var list = ms.filter(function (x) { return x.dir === d; });
      if (!list.length) return;
      var row = ce('div', 'ld-row');
      row.setAttribute('data-dir', d);
      row.appendChild(ce('span', 'ld-dir', LIVE_DIR_LABEL[d] || d));
      var moves = ce('span', 'ld-moves');
      list.forEach(function (x) {
        var chip = ce('span', 'ld-chip ' + x.state);
        chip.setAttribute('data-move', x.move);
        chip.setAttribute('data-state', x.state);
        chip.appendChild(ce('i', ''));
        var txt = x.remMs <= 0 ? (x.moveLabel + ' 갱신 대기') : (x.moveLabel + ' ' + liveStateLabel(x.state) + ' ' + x.sec + '초');
        chip.appendChild(document.createTextNode(txt));
        moves.appendChild(chip);
      });
      row.appendChild(moves);
      grid.appendChild(row);
    });
    box.appendChild(grid);
    box.appendChild(ce('div', 'live-dirs-foot', stale
      ? '연동 지연 · 마지막 수신 값 기준입니다. 실제 횡단 전 반드시 차량 정지 여부를 눈으로 확인하세요.'
      : '차량신호 참고용 값입니다. 보행신호가 아니므로 실제 횡단 전 반드시 차량 정지 여부를 눈으로 확인하세요.'));
  }
  function updateLiveBanner() {
    var b = $('liveBanner');
    if (!b) return;
    var it = selectedId ? itemById[selectedId] : null;
    var liveFilter = filterKey === 'live' || filterKey === 'all';
    var inUlsanView = viewMode === 'shards' && (desiredCodes.indexOf('31140') >= 0 || focusCode === '31140');
    var inPed = LIVE.enabled && ((!!(it && it.pedLive)) || (liveFilter && !(it && it.vehicleLive) && filterKey === 'live' && !inUlsanView));
    var inLive = LIVE.enabled && !inPed && ((!!(it && it.vehicleLive)) || (liveFilter && inUlsanView));
    var inDemo = !LIVE.enabled && ((!!(it && it.demo)) || (liveFilter && focusCode === '31140'));
    var show = (inPed || inLive || inDemo) && !liveBannerHidden && !((isMySheetMode(sheetMode) || sheetMode === 'trips') && !isDesktopPanel());
    b.hidden = !show;
    if (show) {
      if (inPed) {
        setText($('liveBannerTitle'), '실시간 보행신호 · 참고용');
        setText($('liveBannerText'), '서울 T-Data · 지금 보는 교차로만 실시간 조회 · 실제 신호등 확인');
      } else if (inLive) {
        setText($('liveBannerTitle'), '실시간 차량신호 · 참고용');
        setText($('liveBannerText'), '울산 ' + fmtN(LIVE.activeCount || LIVE.items.length) + '곳 · 보행신호 아님(직진·좌회전 기준)');
      } else {
        setText($('liveBannerTitle'), '실시간 연동 준비 중');
        setText($('liveBannerText'), '울산 남구 예시 1곳 · 실제 API 아님');
      }
    }
  }
  function openLiveDemo() {
    if (!REGION_BY_CODE['31140'] || !map) return;
    if (sheetMode !== 'home') { setSheetMode('home'); applySheetSnap('min'); }
    liveBannerHidden = false;
    autoDemoFilter = false;
    applyFilterKey('live');
    if (LIVE.enabled) {
      flyToRegion('31140', { silent: true, keepSeg: true, keepFilter: true });
      rebuildActiveMarkers();
      updateLiveBanner();
      toast('울산 실시간 차량신호 · 참고용 ' + fmtN(LIVE.activeCount || LIVE.items.length) + '곳');
      getShard('31140').then(function () { scheduleViewport(80); }).catch(function () {});
      if (!LIVE.started) startLiveLayer();
      return;
    }
    flyToRegion('31140', { silent: true, keepSeg: true, keepFilter: true });
    rebuildActiveMarkers();
    updateLiveBanner();
    toast('실시간 연동 준비 중 · 울산 예시로 이동했어요');
    getShard('31140').then(function () { scheduleViewport(80); }).catch(function () {});
    var tries = 0;
    (function waitDemo() {
      if (itemById['api-ulsan-demo-1']) {
        selectItem('api-ulsan-demo-1', { pan: true, snap: 'mid' });
        scheduleViewport(100);
        return;
      }
      if (tries++ < 50) setTimeout(waitDemo, 100);
      else toast('울산 남구 연동 예시를 불러오지 못했어요.');
    })();
  }

  /* ─────────── 서울 T-Data 10381 실시간 보행신호 (온디맨드) ───────────
     · 지도에는 SEOUL_PED_SEEDS(실제 crsrd_map_info 좌표·이름)만 먼저 띄우고,
       실시간 값은 「지금 보고 있는 교차로 1곳」만 Worker /api/live/seoul?itstId=… 로 10초마다 조회한다.
     · 개발계정 1,000회/일 한도 보호: 보고 있는 동안만 폴링 + 기기당 하루 요청 상한(SEOUL_PED_DAILY_MAX). */
  function pedDayKey() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function pedCallsToday() {
    var o = readJson(SEOUL_PED_LS, null);
    if (!o || o.date !== pedDayKey()) return 0;
    return Math.max(0, Number(o.n) || 0);
  }
  function notePedRequest() {
    var n = pedCallsToday() + 1;
    writeJson(SEOUL_PED_LS, { date: pedDayKey(), n: n });
    return n;
  }
  function pedBudgetLeft() { return Math.max(0, SEOUL_PED_DAILY_MAX - pedCallsToday()); }
  function buildPedItems() {
    if (PED.items.length) return;
    SEOUL_PED_SEEDS.forEach(function (s) {
      var it = {
        id: 'api-seoul-' + s.itstId, itstId: s.itstId, type: 'sg', layer: 'pedlive', locked: true, timer: true, demo: false,
        pedLive: true, vehicleLive: false,
        title: s.name + ' 보행신호', road: s.name, jibun: '서울 T-Data 실시간 보행신호 · 참고용',
        lat: s.lat, lon: s.lon, flags: 1, veh: 1, ped: 1, other: 0, time: '',
        lockSource: '서울 T-Data 10381 · (실시간) 신호제어기 신호정보 및 잔여시간 현시 정보',
        lockGreen: 0, lockWarn: 0, lockRed: 0,
        apiLastAt: 0, apiStale: false, apiFetching: false, apiErr: '', live: null,
        baseDate: '', region: '11', osm: false
      };
      PED.items.push(it); PED.byId[it.id] = it; itemById[it.id] = it;
    });
  }
  function buildPedMarkers() {
    if (!(window.kakao && kakao.maps && kakao.maps.Marker)) return;
    if (Object.keys(PED.markers).length) return;
    PED.items.forEach(function (it) {
      var m = new kakao.maps.Marker({ position: new kakao.maps.LatLng(it.lat, it.lon), clickable: true });
      (function (item) {
        kakao.maps.event.addListener(m, 'click', function () {
          if (Date.now() - lastDragEndAt < 350) return;
          lastMarkerClickAt = Date.now();
          selectItem(item.id, { pan: true });
        });
      })(it);
      var stp = itemState(it);
      try { m.setImage(getMarkerImage(it, stp, false)); m.setZIndex(1); m._krVk = stp + (favs[it.id] ? '|f' : ''); } catch (e) {}
      PED.markers[it.id] = m;
    });
    if (filt.pedlive) rebuildActiveMarkers();
  }
  function applySeoulPedPayload(it, j, now) {
    if (!it || !j || j.ok === false) return false;
    var served = isNum(j.servedAtMs) ? j.servedAtMs : now;
    it.live = {
      itstId: j.itstId || it.itstId, eqmnId: j.eqmnId || '',
      regAtMs: j.trsmUtcTime, regDt: j.trsmLocal || '',
      dirs: j.dirs || {}, servedAtMs: served, serverSkew: served - now
    };
    it.apiLastAt = now; it.apiStale = !!j.stale; it.apiErr = ''; it._liveDirSig = '';
    PED.lastFetchAt = now; PED.loaded = true; PED.lastError = ''; PED.limitReached = pedBudgetLeft() <= 0;
    refreshLiveVisuals();
    return true;
  }
  function fetchSeoulPed(it, opts) {
    opts = opts || {};
    if (!LIVE.enabled || !it || !it.pedLive) return Promise.resolve(false);
    if (PED.pollInFlight) return PED.pollInFlight;
    if (pedBudgetLeft() <= 0) {
      PED.limitReached = true;
      it.apiErr = 'DAILY_LIMIT';
      updateSheetLive(Date.now()); updateSourceLine(it); updateSignalHud();
      return Promise.resolve(false);
    }
    notePedRequest();
    it.apiFetching = true;
    updateSheetLive(Date.now());
    var p = liveFetchJson('/api/live/seoul?itstId=' + encodeURIComponent(it.itstId), LIVE_FETCH_TIMEOUT_MS).then(function (j) {
      PED.pollInFlight = null; it.apiFetching = false;
      return applySeoulPedPayload(it, j, Date.now());
    }).catch(function (e) {
      PED.pollInFlight = null; it.apiFetching = false;
      PED.failCount++;
      var msg = String((e && e.message) || e || 'seoul ped fetch failed');
      it.apiErr = msg;
      PED.lastError = msg;
      liveStaleSweep(Date.now(), true);
      updateSheetLive(Date.now()); updateSourceLine(it); updateSignalHud();
      return false;
    });
    PED.pollInFlight = p;
    return p;
  }
  function startPedPolling() {
    if (PED.started) return;
    PED.started = true;
    if (PED.pollTimer) clearInterval(PED.pollTimer);
    PED.pollTimer = setInterval(function () { pedPollTick(false); }, SEOUL_PED_POLL_MS);
  }
  function pedPollTick(force) {
    if (!LIVE.enabled) return Promise.resolve(false);
    if (document.hidden && !force) return Promise.resolve(false);
    var it = selectedId ? itemById[selectedId] : null;
    if (!it || !it.pedLive) return Promise.resolve(false);
    if (sheetMode !== 'detail' && !force) return Promise.resolve(false);
    // Worker 캐시(10초)와 같거나 짧은 간격의 중복 조회는 건너뛴다(한도 보호).
    if (!force && PED.lastFetchAt > 0 && (Date.now() - PED.lastFetchAt) < (SEOUL_PED_POLL_MS - 500)) return Promise.resolve(false);
    return fetchSeoulPed(it, { force: !!force });
  }
  function pedLiveLists(it, now) {
    var ped = [], veh = [];
    if (!it || !it.live || !it.live.dirs) return { ped: ped, veh: veh };
    var sn = liveServerNow(it, now), reg = it.live.regAtMs;
    var elapsed = isNum(reg) ? Math.max(0, sn - reg) : 0;
    for (var di = 0; di < LIVE_DIR_ORDER.length; di++) {
      var d = LIVE_DIR_ORDER[di], mv = it.live.dirs[d];
      if (!mv) continue;
      if (mv.ped) {
        var pv = mv.ped;
        var pRem = (pv.remMs == null || !isNum(pv.remMs)) ? null : Math.max(0, pv.remMs - elapsed);
        ped.push({ dir: d, dirLabel: LIVE_DIR_LABEL[d] || d, state: pv.state, remMs: pRem, sec: pRem == null ? null : Math.ceil(pRem / 1000) });
      }
      if (mv.veh) {
        for (var mi = 0; mi < LIVE_MOVE_ORDER.length; mi++) {
          var m = LIVE_MOVE_ORDER[mi], v = mv.veh[m];
          if (!v || m === 'ped') continue;
          var vRem = (v.remMs == null || !isNum(v.remMs)) ? null : Math.max(0, v.remMs - elapsed);
          veh.push({ dir: d, dirLabel: LIVE_DIR_LABEL[d] || d, move: m, moveLabel: LIVE_MOVE_LABEL[m] || m, state: v.state, remMs: vRem, sec: vRem == null ? null : Math.ceil(vRem / 1000) });
        }
      }
    }
    return { ped: ped, veh: veh };
  }
  function pedHighlight(it, now) {
    var ms = pedLiveLists(it, now).ped;
    if (!ms.length) return null;
    var pick = null, i;
    for (i = 0; i < ms.length; i++) { if (ms[i].state === 'go') { pick = ms[i]; break; } }
    if (!pick) for (i = 0; i < ms.length; i++) { if (ms[i].state === 'clear') { pick = ms[i]; break; } }
    if (!pick) for (i = 0; i < ms.length; i++) {
      if (ms[i].state !== 'stop') continue;
      if (pick === null || (ms[i].remMs != null && (pick.remMs == null || ms[i].remMs < pick.remMs))) pick = ms[i];
    }
    if (!pick) pick = ms[0];
    return pick;
  }
  function renderPedLiveSheet(it, now) {
    var board = $('board');
    var stt = itemState(it);
    var stale = stt === 'stale';
    var pk = pedHighlight(it, now);
    var phase = pk && pk.state === 'go' ? 'green' : 'red';
    setData(board, 'stage', 'live');
    setData(board, 'phase', phase);
    board.classList.toggle('stale', stale);
    var stageTxt, nextTxt, countTxt;
    var sub = '보행신호 참고용 · 실제 신호등과 차량 정지 여부를 눈으로 확인' + (stale ? ' · 연동 지연' : '');
    if (stt === 'idle') {
      setData(board, 'phase', 'red');
      stageTxt = it.apiFetching ? '실시간 조회 중…' : '실시간 조회 준비';
      countTxt = '—';
      nextTxt = it.apiFetching ? '서울 T-Data에 지금 신호를 묻는 중' : '탭하면 이 교차로를 실시간 조회해요';
    } else if (stale) {
      stageTxt = '연동 지연 · 마지막 값';
      countTxt = (pk && pk.sec != null) ? String(pk.sec) : '—';
      nextTxt = pk ? (pk.dirLabel + '쪽 보행신호 ' + liveStateLabel(pk.state) + (pk.sec != null ? ' · ' + pk.sec + '초' : '')) : '방향별 보행신호 값 없음';
    } else if (!pk) {
      stageTxt = '실시간 보행신호 · 참고용';
      countTxt = '—';
      nextTxt = '방향별 보행신호 값 없음';
    } else {
      stageTxt = '실시간 보행신호 · ' + pk.dirLabel + '쪽 ' + liveStateLabel(pk.state);
      countTxt = pk.sec != null ? String(pk.sec) : '—';
      if (pk.state === 'go') nextTxt = pk.dirLabel + '쪽 횡단보도 초록 · 남은 ' + (pk.sec != null ? pk.sec + '초' : '시간 정보 없음');
      else if (pk.state === 'clear') nextTxt = pk.dirLabel + '쪽 횡단보도 전환(깜빡임) · ' + (pk.sec != null ? pk.sec + '초' : '남은 시간 정보 없음');
      else if (pk.state === 'stop') nextTxt = pk.dirLabel + '쪽 보행신호 빨강 · 다음 초록까지 ' + (pk.sec != null ? pk.sec + '초' : '시간 정보 없음');
      else nextTxt = pk.dirLabel + '쪽 보행신호 ' + liveStateLabel(pk.state) + (pk.sec != null ? ' · ' + pk.sec + '초' : '');
    }
    setText($('shStage'), stageTxt);
    setText($('shCount'), countTxt);
    setText($('shNext'), nextTxt);
    setText($('shSub'), sub);
    setHidden($('soonBadge'), true);
    if (stt === 'idle') {
      setBadge($('shBadge'), 'demo', it.apiFetching ? '실시간 조회 중…' : '실시간 조회 전');
      setText($('shMeta'), (it.apiErr === 'DAILY_LIMIT' ? '오늘 조회 한도(' + SEOUL_PED_DAILY_MAX + '회)를 다 썼어요 · 내일 다시 조회 · ' : '서울 T-Data 10381 · ') + '로그인해도 수정 불가');
    } else if (stale) {
      setBadge($('shBadge'), 'stale', '연동 지연');
      setText($('shMeta'), it.live ? ('마지막 수신 ' + fmtWhen(it.apiLastAt || now) + ' · 응답 지연 중(마지막 값 표시) · 보행신호 참고용 · 수정 불가') : ('실시간 응답을 받지 못했어요 · 잠시 후 다시 시도 · 수정 불가'));
    } else {
      setBadge($('shBadge'), 'live', '실시간 보행신호 · 참고용');
      setText($('shMeta'), (PED.limitReached || it.apiErr === 'DAILY_LIMIT'
        ? '오늘 조회 한도(' + SEOUL_PED_DAILY_MAX + '회) 도달 · 내일 다시 조회 · '
        : '마지막 수신 방금 전 · ') + '로그인해도 수정 불가');
    }
    renderLiveDirs(it, now);
  }
  function renderPedLiveDirs(it, now, box) {
    var stt = itemState(it);
    if (stt === 'idle' && !it.live) {
      box.hidden = false;
      var sigI = it.id + '|I|' + (it.apiFetching ? 'F' : 'N') + '|' + (it.apiErr || '');
      if (box._sig === sigI) return;
      box._sig = sigI;
      box.className = 'live-dirs ped';
      clearNode(box);
      var hi = ce('div', 'live-dirs-head');
      hi.appendChild(ce('b', '', '방향별 보행신호 · 참고용'));
      hi.appendChild(ce('span', '', '서울 T-Data 10381 · 온디맨드'));
      box.appendChild(hi);
      box.appendChild(ce('div', 'live-dirs-foot', it.apiFetching ? '서울 T-Data에 이 교차로의 실시간 보행신호를 묻는 중이에요…'
        : (it.apiErr === 'DAILY_LIMIT' ? '오늘 실시간 조회 한도를 다 썼어요. 내일 다시 조회할 수 있어요.'
          : (it.apiErr ? '실시간 응답을 받지 못했어요. 잠시 후 다시 시도해 주세요.' : '아직 조회하지 않은 교차로예요. 이 교차로를 열면 실시간 보행신호를 받아와요.'))));
      return;
    }
    var stale = stt === 'stale';
    var lists = pedLiveLists(it, now);
    var sig = it.id + '|' + (stale ? 'S' : 'L') + '|' + lists.ped.map(function (x) { return 'p' + x.dir + x.state + x.sec; }).join(',') + '|' +
      lists.veh.map(function (x) { return 'v' + x.dir + x.move + x.state + x.sec; }).join(',');
    if (box._sig === sig) return;
    box._sig = sig;
    box.hidden = false;
    box.className = 'live-dirs ped' + (stale ? ' stale' : '');
    clearNode(box);
    var head = ce('div', 'live-dirs-head');
    head.appendChild(ce('b', '', '방향별 보행신호 · 참고용'));
    head.appendChild(ce('span', '', '초록·빨강 남은 초 · 실제 신호등 확인'));
    box.appendChild(head);
    if (!lists.ped.length) {
      box.appendChild(ce('div', 'live-dirs-foot', '이 교차로는 방향별 보행신호 값이 없어요.'));
      return;
    }
    var grid = ce('div', 'ld-grid');
    LIVE_DIR_ORDER.forEach(function (d) {
      var list = lists.ped.filter(function (x) { return x.dir === d; });
      if (!list.length) return;
      var row = ce('div', 'ld-row');
      row.setAttribute('data-dir', d);
      row.appendChild(ce('span', 'ld-dir', LIVE_DIR_LABEL[d] || d));
      var moves = ce('span', 'ld-moves');
      list.forEach(function (x) {
        var chip = ce('span', 'ld-chip ped ' + x.state);
        chip.setAttribute('data-move', 'ped');
        chip.setAttribute('data-state', x.state);
        chip.setAttribute('data-dir', d);
        chip.appendChild(ce('i', ''));
        var txt = x.remMs == null ? ('보행 ' + liveStateLabel(x.state) + ' (남은 시간 없음)') : ('보행 ' + liveStateLabel(x.state) + ' ' + x.sec + '초');
        chip.appendChild(document.createTextNode(txt));
        moves.appendChild(chip);
      });
      row.appendChild(moves);
      grid.appendChild(row);
    });
    box.appendChild(grid);
    if (lists.veh.length) {
      box.appendChild(ce('div', 'ld-sub-head', '같은 교차로 차량신호 · 참고용(보행신호 아님)'));
      var grid2 = ce('div', 'ld-grid');
      LIVE_DIR_ORDER.forEach(function (d) {
        var list = lists.veh.filter(function (x) { return x.dir === d; });
        if (!list.length) return;
        var row = ce('div', 'ld-row veh-row');
        row.setAttribute('data-dir', d);
        row.appendChild(ce('span', 'ld-dir', LIVE_DIR_LABEL[d] || d));
        var moves = ce('span', 'ld-moves');
        list.forEach(function (x) {
          var chip = ce('span', 'ld-chip veh ' + x.state);
          chip.setAttribute('data-move', x.move);
          chip.setAttribute('data-state', x.state);
          chip.setAttribute('data-dir', d);
          chip.appendChild(ce('i', ''));
          var txt = x.remMs == null ? (x.moveLabel + ' ' + liveStateLabel(x.state) + ' (남은 시간 없음)') : (x.moveLabel + ' ' + liveStateLabel(x.state) + ' ' + x.sec + '초');
          chip.appendChild(document.createTextNode(txt));
          moves.appendChild(chip);
        });
        row.appendChild(moves);
        grid2.appendChild(row);
      });
      box.appendChild(grid2);
    }
    box.appendChild(ce('div', 'live-dirs-foot', stale
      ? '연동 지연 · 마지막 수신 값 기준입니다. 실제 횡단 전 반드시 신호등과 차량 정지 여부를 눈으로 확인하세요.'
      : '서울 T-Data 실시간 보행신호 참고용 값입니다. 실제 횡단 전 반드시 신호등을 눈으로 확인하세요.'));
  }
  function openSeoulPed(itstId) {
    if (!LIVE.enabled || !PED.items.length) {
      toast('서울 실시간 보행신호는 Worker 주소를 연결한 뒤 열려요');
      return null;
    }
    var it = itstId ? PED.byId['api-seoul-' + itstId] : PED.items[0];
    if (!it || !map) return null;
    liveBannerHidden = false;
    autoDemoFilter = false;
    applyFilterKey('live');
    focusCode = null;
    closeTransient('search');
    if ($('searchInput')) { $('searchInput').value = it.road || '서울'; updateSearchClear(); }
    try { map.setLevel(5); map.setCenter(new kakao.maps.LatLng(it.lat, it.lon)); } catch (e) {}
    syncRegionChipUI();
    rebuildActiveMarkers();
    scheduleViewport(80);
    updateLiveBanner();
    selectItem(it.id, { pan: true, snap: 'mid' });
    toast('서울 실시간 보행신호 · 참고용 · ' + (it.road || it.itstId));
    return it.id;
  }
  function pickHudItem() {
    var arr = activeItems && activeItems.length ? activeItems : [];
    if (!arr.length) return null;
    var origin = originInfo();
    var best = null, bd = Infinity;
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i];
      if (it.layer === 'nosig') continue;
      if (!it.timer && !it.locked) continue;
      if (!passFilter(it)) continue;
      var d = origin ? haversine(origin.lat, origin.lon, it.lat, it.lon) : i;
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  function updateSignalHud() {
    var el = $('signalHud');
    if (!el) return;
    // 모바일에서 MY 탭(내 보정·내 댓글 목록 포함)을 보는 동안에는 지도 위 HUD 를 숨긴다
    if (isMySheetMode(sheetMode) && !isDesktopPanel()) { el.hidden = true; return; }
    // 실시간 신호(차량 · 보행)를 보고 있을 때는 HUD 도 그 신호를 보여 준다.
    var selLive = selectedId ? itemById[selectedId] : null;
    if (selLive && (selLive.vehicleLive || selLive.pedLive)) hudItemId = selectedId;
    var it = hudItemId ? itemById[hudItemId] : null;
    var active = false;
    if (it) {
      for (var i = 0; i < activeItems.length; i++) if (activeItems[i].id === hudItemId) { active = true; break; }
    }
    if (!it || !active) {
      var ogn = originInfo();
      var pkey = activeItems.length + '|' + (activeItems[0] ? activeItems[0].id : '') + '|' + (activeItems.length ? activeItems[activeItems.length - 1].id : '') + '|' +
        (ogn ? ogn.lat.toFixed(4) + ',' + ogn.lon.toFixed(4) : '') + '|' +
        (filt.ped ? 1 : 0) + (filt.sig ? 1 : 0) + (filt.live ? 1 : 0) + (filt.pedlive ? 1 : 0) + (filt.nosig ? 1 : 0);
      var next;
      if (!favOnly && pkey === hudPickKey) next = hudPickId ? itemById[hudPickId] : null;
      else { next = pickHudItem(); hudPickKey = pkey; hudPickId = next ? next.id : null; }
      hudItemId = next ? next.id : null;
      it = next;
    }
    if (!it) { setData(el, 'kind', ''); el.hidden = true; return; }
    el.hidden = false;
    // 아이콘 구분: 차량신호(울산)는 신호등 아이콘, 보행신호는 보행자 아이콘
    setData(el, 'kind', it.vehicleLive ? 'vehicle' : 'ped');
    var hudLabel = it.vehicleLive ? ('가장 가까운 실시간 차량신호 ' + (it.title || '') + ' · 탭하면 상세 열기')
      : (it.pedLive ? ('가장 가까운 실시간 보행신호 ' + (it.title || '') + ' · 탭하면 상세 열기')
        : ('가장 가까운 보행신호 ' + (it.title || '') + ' · 탭하면 상세 열기'));
    el.setAttribute('aria-label', hudLabel);
    el.setAttribute('title', hudLabel);
    updateSignalHudTick();
  }
  function updateSignalHudTick() {
    var el = $('signalHud');
    if (!el || el.hidden) return;
    var it = hudItemId ? itemById[hudItemId] : null;
    if (!it) return;
    if (it.vehicleLive) {
      var nowL = Date.now();
      var pkL = liveHighlight(it, nowL);
      var sttL = itemState(it);
      var stageL = pkL && pkL.state === 'go' ? 'green' : 'red';
      setText($('hudCount'), pkL ? String(pkL.sec) : '—');
      setText($('hudState'), sttL === 'stale' ? '차량 지연' : '차량 실시간');
      if (hudLastStage !== stageL) { hudLastStage = stageL; el.dataset.stage = stageL; }
      if (hudLastState !== sttL) { hudLastState = sttL; el.dataset.state = sttL; }
      return;
    }
    if (it.pedLive) {
      var nowP = Date.now();
      var sttP = itemState(it);
      var pkP = pedHighlight(it, nowP);
      var stageP = pkP && pkP.state === 'go' ? 'green' : 'red';
      setText($('hudCount'), (pkP && pkP.sec != null) ? String(pkP.sec) : '—');
      setText($('hudState'), sttP === 'idle' ? '보행 조회 전' : sttP === 'stale' ? '보행 지연' : '보행 실시간');
      if (hudLastStage !== stageP) { hudLastStage = stageP; el.dataset.stage = stageP; }
      if (hudLastState !== sttP) { hudLastState = sttP; el.dataset.state = sttP; }
      return;
    }
    var cfg = getCfg(it);
    var st = stateAt(cfg, Date.now());
    var stage;
    if (it.locked) stage = st.phase === 'red' ? 'red' : (st.stage === 'blink' ? 'blink' : 'green');
    else stage = st.stage;
    var stt = itemState(it);
    var label = stt === 'measured' ? '실측' : stt === 'demo' ? '연동 예시' : stt === 'live' ? '실시간' : stt === 'stale' ? '연동 지연' : '예시';
    setText($('hudCount'), String(Math.ceil(st.remainMs / 1000)));
    setText($('hudState'), label);
    if (hudLastStage !== stage) { hudLastStage = stage; el.dataset.stage = stage; }
    if (hudLastState !== stt) { hudLastState = stt; el.dataset.state = stt; }
  }

  /* ─────────── 도보 도착 판정 · 5초 전 알림 · 공유 링크 ─────────── */
  function walkJudge(it, now) {
    if (!it || it.vehicleLive || !it.timer) return null;
    var st = itemState(it);
    // 예시값·연동 예시는 실제 신호가 아니므로 억지로 판정하지 않는다 (실측·실시간만)
    if (!(st === 'measured' || st === 'live')) return null;
    if (!lastPos) return { cls: 'hint', text: '위치를 켜면 도보 판정을 해드려요', sub: '' };
    var d = haversine(lastPos.lat, lastPos.lon, it.lat, it.lon);
    if (d > 3000) return { cls: 'hint', text: '신호에서 ' + fmtDist(d) + ' 떨어져 있어요', sub: '가까이 있을 때 도보 판정을 보여드려요' };
    var slow = d / 1.2, fast = d / 1.7;
    var stt;
    if (it.pedLive) {
      var pp = pedHighlight(it, now);
      if (!pp || pp.remMs == null) return null;
      if (pp.state === 'go' || pp.state === 'clear') stt = { phase: 'green', remainMs: pp.remMs };
      else stt = { phase: 'red', remainMs: pp.remMs };
    } else {
      stt = stateAt(getCfg(it), now);
    }
    if (!stt) return null;
    var detail = '약 ' + fmtDist(d) + ' · 보통 걸음 ' + Math.max(1, Math.round(slow)) + '초 · 빠른 걸음 ' + Math.max(1, Math.round(fast)) + '초';
    if (stt.phase === 'red') {
      return { cls: 'wait', text: '이번엔 기다렸다 다음 초록불 추천', sub: '지금 빨강 · 다음 초록까지 ' + Math.ceil(stt.remainMs / 1000) + '초 · ' + detail };
    }
    var greenSec = stt.remainMs / 1000;
    detail += ' · 남은 초록 ' + Math.max(0, Math.ceil(greenSec)) + '초';
    if (slow <= greenSec - 1) return { cls: 'go', text: '여유롭게 건널 수 있어요', sub: detail };
    if (fast <= greenSec - 0.5) return { cls: 'hurry', text: '서두르면 가능해요', sub: detail };
    return { cls: 'wait', text: '이번엔 기다렸다 다음 초록불 추천', sub: detail };
  }
  function updateWalkJudge(it, now) {
    var el = $('walkJudge'); if (!el) return;
    var j = walkJudge(it, now);
    if (!j) { if (!el.hidden) el.hidden = true; walkJudgeSig = ''; return; }
    var sig = j.cls + '|' + j.text + '|' + (j.sub || '');
    if (walkJudgeSig === sig && !el.hidden) return;
    walkJudgeSig = sig;
    el.hidden = false;
    el.className = 'walk-judge ' + j.cls;
    clearNode(el);
    el.appendChild(ce('b', '', j.text));
    if (j.sub) el.appendChild(ce('span', '', j.sub));
  }
  function ensureAlertAudio() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!alertAudio) alertAudio = new AC();
      if (alertAudio.state === 'suspended') { try { alertAudio.resume(); } catch (e) {} }
      return alertAudio;
    } catch (e) { return null; }
  }
  function beepAlert() {
    var ac = ensureAlertAudio(); if (!ac) return false;
    try {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.09, ac.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.22);
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + 0.24);
      return true;
    } catch (e) { return false; }
  }
  function fireAlert() {
    try { if (navigator.vibrate) navigator.vibrate([80, 40, 80]); } catch (e) {}
    beepAlert();
    toast('5초 뒤 신호가 바뀌어요');
  }
  function updateAlertBtn() {
    var b = $('alertBtn'); if (!b) return;
    var on = !!(alertOn && selectedId && alertForId === selectedId && sheetMode === 'detail');
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function resetAlert() {
    alertOn = false; alertForId = null; alertArmed = true;
    updateAlertBtn();
  }
  function toggleAlert() {
    if (!selectedId) return;
    if (alertOn && alertForId === selectedId) { resetAlert(); toast('5초 전 알림을 껐어요'); return; }
    alertOn = true; alertForId = selectedId; alertArmed = true;
    var beep = beepAlert();
    updateAlertBtn();
    var hasVib = !!(navigator.vibrate);
    toast((beep || hasVib) ? '5초 전 알림을 켰어요 · 신호가 5초 남으면 알려드려요' : '5초 전 알림을 켰어요 · 이 기기에서는 소리·진동 대신 화면으로 알려드려요');
  }
  function alertRemainingMs(it, now) {
    if (!it || it.vehicleLive) return null;
    if (it.locked && !it.pedLive) return null;   // 연동 예시·API 차량신호는 시간을 지어내지 않는다
    if (it.pedLive) {
      if (itemState(it) === 'idle') return null;
      var pp = pedHighlight(it, now); if (!pp) return null;
      return pp.remMs != null ? Math.max(0, pp.remMs) : (pp.sec != null ? pp.sec * 1000 : null);
    }
    if (!it.timer) return null;
    var st = stateAt(getCfg(it), now);
    return st.phase === 'green' ? st.toRedMs : st.toGreenMs;
  }
  function alertTick(now) {
    if (!alertOn || !alertForId || alertForId !== selectedId || sheetMode !== 'detail') return;
    var it = itemById[selectedId]; if (!it) return;
    var rem = alertRemainingMs(it, now);
    if (rem == null) return;
    if (rem > 6500) { alertArmed = true; return; }
    if (alertArmed && rem > 0 && rem <= 5000) { alertArmed = false; fireAlert(); }
  }
  function shareUrlFor(it) {
    /* 짧은 공유 링크: ?signal=<id> (예전 ?lat&lng&id=… 링크도 계속 열린다) */
    return location.origin + location.pathname + '?signal=' + encodeURIComponent(it.id);
  }
  /* 주소창의 ?signal=<id> 를 맞춘다 — 새 방문 기록을 남기지 않는 replaceState 라 뒤로가기 동작은 그대로다. */
  function replaceSignalUrl(id) {
    try {
      var want = location.pathname + (id ? '?signal=' + encodeURIComponent(id) : '') + (location.hash || '');
      if ((location.pathname + location.search + location.hash) !== want) history.replaceState(history.state, '', want);
    } catch (e) {}
  }
  function clearSignalUrl() {
    if (/[?&](?:signal|id)=/.test(location.search)) replaceSignalUrl('');
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta); ta.select(); try { ta.setSelectionRange(0, text.length); } catch (e) {}
      var ok = false; try { ok = document.execCommand && document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }
  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext !== false) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
    } else done(fallbackCopy(text));
  }
  function shareSelected() {
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) return;
    copyText(shareUrlFor(it), function (ok) {
      if (ok) toast('이 신호 링크를 복사했어요');
      else toast('링크를 복사하지 못했어요 · 주소창의 주소를 복사해 주세요');
    });
  }
  /* ─────────── 공유 링크(딥링크) ───────────
     · 새 형식: ?signal=<id>  (짧은 링크)
     · 예전 형식 호환: ?lat=&lng=&id=<id>  ·  좌표만 있는 ?lat=&lng= 링크는 그 위치로 이동만 한다.
     · ID 접두사에 시군구 코드가 들어 있다: osm-<코드>-… · tgis-<코드>-… · cw-<코드>-… · sg-<코드>-…
       (레거시 c-·s-·o- 는 지역 코드 'eco', api-ulsan-* 는 울산 남구 31140)
     · 시군구 bbox 는 사각형이라 서로 겹친다 → 좌표로 지역을 추측하면 이웃 시군구로 잘못 가기 쉬움.
       그래서 가능하면 항상 ID에서 지역을 뽑고, 좌표 추정은 ID에 코드가 없는 경우(서울 보행 시드·옛 좌표 링크)에만 쓴다. */
  function regionCodeFromSignalId(id) {
    if (!id) return '';
    var m = String(id).match(/^(?:osm|tgis|cw|sg)-([A-Za-z0-9]+)-/);
    if (m && REGION_BY_CODE[m[1]]) return m[1];
    if (/^[cso]-/.test(id) && REGION_BY_CODE['eco']) return 'eco';
    if (/^api-ulsan-/.test(id) && REGION_BY_CODE['31140']) return '31140';
    return '';
  }
  /* 점을 포함하는 지역들 중 '지역 중심'이 가장 가까운 곳 (bbox 면적 비교보다 경계 부근에서 정확) */
  function guessRegionForPoint(lat, lon) {
    if (!isNum(lat) || !isNum(lon) || !REGIONS || !REGIONS.length) return null;
    var pool = REGIONS.filter(function (r) { return bboxContains(r, lat, lon); });
    if (!pool.length) pool = REGIONS;
    var best = null, bd = Infinity;
    for (var i = 0; i < pool.length; i++) {
      var r = pool[i];
      if (!r.center) continue;
      var d = haversine(lat, lon, r.center[0], r.center[1]);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }
  function parseDeepLink() {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { return null; }
    var id = String(q.get('signal') || q.get('id') || '').trim();
    var latS = q.get('lat'), lngS = q.get('lng');
    var lat = (latS == null || latS === '') ? NaN : parseFloat(latS);
    var lng = (lngS == null || lngS === '') ? NaN : parseFloat(lngS);
    var hasLL = isNum(lat) && isNum(lng);
    if (!id && !hasLL) return null;
    return { id: id, lat: hasLL ? lat : null, lng: hasLL ? lng : null };
  }
  function deepLinkNotFound() {
    if (deepLinkState.status === 'opened') return;
    deepLinkState.status = 'not-found';
    toast('해당 신호등을 찾지 못했어요');
  }
  /* 공유된 ID의 실제 항목을 찾는다. 샤드 파싱은 즉시, 서울 보행 시드·울산 실시간은 비동기라 잠깐 기다린다. */
  function resolveSharedSignal(d, done) {
    var id = d.id;
    var settled = false;
    function finish(it) { if (settled) return; settled = true; done(it || null); }
    if (!id) { finish(null); return; }
    if (itemById[id]) { finish(itemById[id]); return; }
    if (/^api-seoul-/.test(id)) {
      var t0 = Date.now();
      (function waitPed() {
        if (itemById[id]) return finish(itemById[id]);
        if (Date.now() - t0 > 3000) return finish(null);
        setTimeout(waitPed, 80);
      })();
      return;
    }
    if (/^api-ulsan-/.test(id)) {
      /* Worker 응답이 늦어 첫 로딩이 실패하면 한 번 더 시도한다(최대 2회) */
      var liveTries = 0;
      var afterLive = function () {
        if (itemById[id]) return finish(itemById[id]);
        if (!LIVE.enabled || liveTries >= 1) return finish(null);
        liveTries++;
        try { LIVE.started = false; startLiveLayer(); } catch (e) { return finish(null); }
        if (LIVE.loading && LIVE.loading.then) LIVE.loading.then(afterLive, afterLive);
        else finish(null);
      };
      if (LIVE.loading && LIVE.loading.then) LIVE.loading.then(afterLive, afterLive);
      else if (LIVE.enabled) afterLive();
      else setTimeout(function () { finish(itemById[id] || null); }, 800);
      return;
    }
    var code = regionCodeFromSignalId(id);
    if (!code && d.lat != null) { var rr = guessRegionForPoint(d.lat, d.lng); if (rr) code = rr.code; }
    if (!code) { finish(null); return; }
    getShard(code).then(function () { finish(itemById[id] || null); }, function () { finish(null); });
  }
  /* 찾은 신호등을 화면에 띄운다: 숨은 유형 필터 자동 ON → 지역 포커스 → 선택·상세 시트 → L4 확대 + 시트 높이 보정 센터 */
  function openSharedSignal(it) {
    if (!it || !mapReady || !map) return;
    deepLinkState.status = 'opened';
    deepLinkState.region = it.region || '';
    if (deepLinkSyncUrl) { deepLinkSyncUrl = false; replaceSignalUrl(it.id); }   // 검색 코드로 찾은 경우 주소창도 공유 링크로 맞춤
    if (it.layer && Object.prototype.hasOwnProperty.call(filt, it.layer) && !filt[it.layer]) {
      ensureLayerVisible(it);     // 「확인 전」·「실시간」 등 가려진 유형이면 필요한 칩으로 자동 전환 → 마커가 항상 보인다
    }
    var code = (it.region && REGION_BY_CODE[it.region] && !it.vehicleLive) ? it.region : '';
    if (!code) { var rr = guessRegionForPoint(it.lat, it.lon); if (rr && REGION_BY_CODE[rr.code]) code = rr.code; }   // 서울 보행 시드· 울산 실시간은 시군구 코드가 없거나 고정값이라 좌표로 추정
    if (code && REGION_BY_CODE[code]) {
      focusCode = code; deepLinkState.region = code;
      liveBannerHidden = false;
      syncRegionChipUI(); updateLiveBanner();
    }
    var ready = code ? getShard(code).catch(function () {}) : Promise.resolve();
    ready.then(function () {
      if (deepLinkState.status !== 'opened') return;
      if (!itemById[it.id]) { deepLinkNotFound(); return; }
      selectItem(it.id, { pan: false, snap: 'mid' });
      if (viewMode === 'shards') rebuildActiveMarkers();
      centerMapOnPoint(it.lat, it.lon, DEEP_LINK_LEVEL);
      scheduleViewport(80);
      /* 바텀 시트가 올라오는 전환이 끝난 뒤(약 .3s) 실제 시트 높이로 한 번 더 보정 → 마커가 시트에 가리지 않음 */
      setTimeout(function () {
        if (selectedId !== it.id) return;
        if (code && REGION_BY_CODE[code] && focusCode !== code) { focusCode = code; syncRegionChipUI(); }
        centerMapOnPoint(it.lat, it.lon, null);
        scheduleViewport(60);
        if (viewMode === 'shards') rebuildActiveMarkers();
      }, 430);
    });
  }
  /* 공유 링크(?signal=)와 검색창 신호 코드가 함께 쓰는 이동 경로.
     opts.syncUrl 이면 실제로 찾아 열었을 때 주소창도 ?signal=<id> 로 맞춘다. */
  function runDeepLink(d, opts) {
    opts = opts || {};
    var seq = ++deepLinkSeq;
    deepLinkState.id = d.id || '';
    deepLinkState.status = 'pending';
    deepLinkState.region = '';
    deepLinkStartedAt = Date.now();
    deepLinkSyncUrl = !!opts.syncUrl;
    /* 좌표만 있는 옛 링크: 그 위치로 이동만 (선택 없음) */
    if (!d.id) {
      var rr0 = guessRegionForPoint(d.lat, d.lng);
      if (rr0 && REGION_BY_CODE[rr0.code]) {
        focusCode = rr0.code; liveBannerHidden = false; syncRegionChipUI(); updateLiveBanner();
        getShard(rr0.code).then(function () { if (seq === deepLinkSeq) scheduleViewport(60); }).catch(function () {});
      }
      centerMapOnPoint(d.lat, d.lng, 4);
      scheduleViewport(80);
      deepLinkState.status = 'coords';
      return;
    }
    var guardMs = /^api-ulsan-/.test(d.id) ? 24000 : 12000;   // 울산 실시간은 Worker 응답을 기다리느라 조금 더 준다
    var guard = setInterval(function () {
      if (seq !== deepLinkSeq || deepLinkState.status !== 'pending') { clearInterval(guard); guard = 0; return; }
      if (Date.now() - deepLinkStartedAt >= guardMs) { clearInterval(guard); guard = 0; deepLinkNotFound(); }
    }, 400);
    resolveSharedSignal(d, function (it) {
      if (guard) { clearInterval(guard); guard = 0; }
      if (seq !== deepLinkSeq) return;
      if (deepLinkState.status === 'not-found' || deepLinkState.status === 'opened') return;
      if (!it) { deepLinkNotFound(); return; }
      openSharedSignal(it);
    });
  }
  function handleDeepLink() {
    if (deepLinkHandled) return; deepLinkHandled = true;
    var d = parseDeepLink();
    if (!d) return;
    runDeepLink(d);
  }
  /* 검색창에 입력·붙여넣은 신호 코드로 바로 찾아 연다 — 다른 탭(내 길·MY 등)에 있어도 지도·상세 시트로 전환 */
  function jumpToSignalCode(id) {
    var code = normalizeSignalCode(id);
    if (!isSignalCode(code)) { toast('신호 코드 형식을 확인해 주세요'); return false; }
    runDeepLink({ id: code, lat: null, lng: null }, { syncUrl: true });
    return true;
  }
  /* ─────────── AI 도우미 (초록불 도우미 · Workers AI /api/ai/help) ─────────── */
  var assistOpen = false;
  var aiHelp = { lastAskAt: 0, inflight: false, history: [], lastKind: '' };
  function assistMsg(role, text, opts) {
    opts = opts || {};
    var box = $('assistMsgs');
    var m = ce('div', 'msg ' + role + (opts.loading ? ' loading' : ''));
    fillAssistMsg(m, text, opts);
    box.appendChild(m);
    box.scrollTop = box.scrollHeight;
    return m;
  }
  function fillAssistMsg(m, text, opts) {
    opts = opts || {};
    clearNode(m);
    if (opts.loading && opts.ava !== false) {
      m.classList.add('has-ava');
      var av = document.createElement('img');
      av.className = 'choroki msg-ava'; av.src = CHOROKI_AVA; av.alt = ''; av.setAttribute('aria-hidden', 'true');
      m.appendChild(av);
    }
    if (opts.badge) m.appendChild(ce('span', 'msg-badge ' + (opts.badge === 'AI 답변' ? 'ai' : 'basic'), opts.badge));
    m.appendChild(document.createTextNode(text));
    if (opts.note) m.appendChild(ce('span', 'msg-note', opts.note));
    if (opts.src) m.appendChild(ce('span', 'msg-src', opts.src));
    if (opts.action) {
      var btn = ce('button', 'msg-act', opts.action.label);
      btn.type = 'button';
      btn.addEventListener('click', opts.action.fn);
      m.appendChild(btn);
    }
    return m;
  }
  function assistFill(el, text, opts) {
    if (!el) return null;
    el.classList.remove('loading');
    el.classList.remove('has-ava');
    fillAssistMsg(el, text, opts || {});
    var box = $('assistMsgs');
    if (box) box.scrollTop = box.scrollHeight;
    return el;
  }
  function assistNote(text) {
    var box = $('assistMsgs');
    if (!box) return null;
    var n = ce('div', 'as-note', text);
    box.appendChild(n);
    box.scrollTop = box.scrollHeight;
    return n;
  }
  /* AI 질문 사용량(기기당 하루 30회 · localStorage) */
  function aiHelpUsage() {
    var today = fmtDateYmd(new Date());
    var u = readJson(AI_HELP_LS, null);
    if (!u || typeof u !== 'object' || u.d !== today || !(u.n >= 0)) u = { d: today, n: 0 };
    return { d: today, n: Math.floor(u.n) };
  }
  function aiHelpBumpUsage() {
    var u = aiHelpUsage();
    u.n += 1;
    writeJson(AI_HELP_LS, u);
    return u.n;
  }
  function aiHelpHistory() {
    var out = [], turns = aiHelp.history.slice(-AI_HELP_TURNS);
    for (var i = 0; i < turns.length; i++) {
      out.push({ role: 'user', content: String(turns[i].q).slice(0, AI_HELP_MAX_MSG) });
      out.push({ role: 'assistant', content: String(turns[i].a).slice(0, 300) });
    }
    return out;
  }
  function aiHelpPushTurn(q, a) {
    aiHelp.history.push({ q: String(q || '').slice(0, AI_HELP_MAX_MSG), a: String(a || '').slice(0, 600) });
    if (aiHelp.history.length > AI_HELP_TURNS) aiHelp.history = aiHelp.history.slice(-AI_HELP_TURNS);
  }
  function aiHelpClean(t) {
    return String(t || '').replace(/\r\n/g, '\n').replace(/\*\*/g, '').replace(/^\s{0,3}#{1,6}\s*/gm, '').replace(/```/g, '').trim().slice(0, 1200);
  }
  /* 현재 화면 요약(≤2,000자): 선택 신호명·지역·상태·남은 초·실시간/예시·내 위치 거리 */
  function aiHelpContext() {
    var lines = [];
    lines.push('서비스: 초록불 지도 — 대한민국 전국 보행신호 지도(카카오맵 기반).');
    var it = selectedId ? itemById[selectedId] : null;
    var reg = it ? REGION_BY_CODE[it.region] : (focusCode ? REGION_BY_CODE[focusCode] : null);
    var regLabel = reg ? regionCleanLabel(reg) : '';
    lines.push('보고 있는 지역: ' + (regLabel || (viewMode === 'overview' ? '대한민국 전체 개요' : '선택 없음')));
    if (it) {
      var st = itemState(it);
      var lbl = st === 'live' ? '실시간 연동(API)'
        : st === 'stale' ? '연동 지연(API 마지막 값)'
          : st === 'demo' ? '연동 예시(테스트 시뮬레이션 · 실제 API 아님)'
            : st === 'measured' ? '주민 실측'
              : st === 'idle' ? '실시간 조회 전(서울 T-Data)'
                : '예시값(공공데이터 기반 추정 · 실측 아님)';
      var s = '현재 선택한 신호: ' + (it.title || '신호') + (it.id ? ' (' + it.id + ')' : '');
      if (it.road) s += ' · 도로명: ' + String(it.road).slice(0, 60);
      s += ' · 상태: ' + lbl;
      if (it.vehicleLive) s += ' · 실시간 차량신호(보행신호 아님 · 직진·좌회전 기준)';
      if (it.pedLive) s += ' · 서울 T-Data 실시간 보행신호';
      var ri = remainInfoOf(it, Date.now());
      if (ri && ri.text) s += ' · 남은 시간: ' + ri.text;
      if (lastPos) s += ' · 내 위치에서 약 ' + fmtDist(haversine(lastPos.lat, lastPos.lon, it.lat, it.lon));
      lines.push(s);
    } else {
      lines.push('현재 선택한 신호 없음');
    }
    if (lastPos) {
      var nr = nearestLoaded();
      if (nr && (!it || nr.item.id !== it.id)) lines.push('내 위치 주변 가장 가까운 신호: ' + (nr.item.title || '신호') + ' · 약 ' + fmtDist(nr.dist) + ' · ' + stateLabel(itemState(nr.item)));
      else lines.push('내 위치: 확인됨(기기 위치 기준)');
    } else {
      lines.push('내 위치: 아직 확인 전(위치 권한 미허용 또는 추적 전)');
    }
    var d = new Date();
    lines.push('현재 시각: ' + d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()));
    lines.push('화면 기능: 지도·검색·주변 신호·신호 맞추기(주민 실측)·댓글·「오류·수정 문의」 폼. 실시간 API 연동 신호는 로그인해도 수정할 수 없음(잠금).');
    return lines.join('\n').slice(0, AI_HELP_MAX_CTX);
  }
  function aiHelpFallbackNote(res) {
    var code = (res && res.code) || '', status = (res && res.status) || 0;
    if (status === 429 || code === 'RATE_LIMITED') {
      var m = res && res.message ? String(res.message).trim() : '';
      return (m ? m + ' ' : '') + '기본 안내로 답변했어요.';
    }
    if (code === 'TIMEOUT') return 'AI 응답이 늦어 기본 안내로 답변했어요.';
    if (code === 'NETWORK') return '지금 연결이 원활하지 않아 기본 안내로 답변했어요.';
    return 'AI 답변을 불러오지 못해 기본 안내로 답변했어요.';
  }
  /* POST {LIVE.base}/api/ai/help — { message ≤300, context ≤2,000, history 최근 4턴 } */
  function aiHelpFetch(q, cb) {
    var done = false, timer = 0;
    function finish(r) {
      if (done) return;
      done = true;
      if (timer) { clearTimeout(timer); timer = 0; }
      cb(r);
    }
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    if (ctrl) timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, AI_HELP_TIMEOUT_MS);
    var opt = { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: '' };
    try {
      opt.body = JSON.stringify({ message: String(q).slice(0, AI_HELP_MAX_MSG), context: aiHelpContext(), history: aiHelpHistory() });
    } catch (e) { finish({ ok: false, status: 0, code: 'ENCODE_ERROR', message: '' }); return; }
    if (ctrl) opt.signal = ctrl.signal;
    try {
      fetch(LIVE.base + '/api/ai/help', opt).then(function (r) {
        return r.text().then(function (t) {
          var j = null;
          try { j = t ? JSON.parse(t) : null; } catch (e) {}
          if (r.ok && j && j.ok !== false && typeof j.answer === 'string' && j.answer.trim()) {
            finish({ ok: true, answer: j.answer, model: j.model || '' });
          } else {
            finish({ ok: false, status: r.status, code: (j && j.error) || ('HTTP_' + r.status), message: (j && j.message) || '' });
          }
        }, function () {
          finish({ ok: false, status: r.status, code: 'HTTP_' + r.status, message: '' });
        });
      }, function (err) {
        var aborted = false;
        try { aborted = !!(err && (err.name === 'AbortError' || /abort/i.test(String(err)))); } catch (e) {}
        finish({ ok: false, status: 0, code: aborted ? 'TIMEOUT' : 'NETWORK', message: '' });
      });
    } catch (e) {
      finish({ ok: false, status: 0, code: 'NETWORK', message: '' });
    }
  }
  function currentSourceText() {
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) return '현재 선택한 신호 없음 · 데이터 출처: 공공데이터 표준(예시값)';
    var st = itemState(it);
    var lbl = it.vehicleLive
      ? (st === 'stale' ? '연동 지연(실시간 차량신호 마지막 값)' : '실시간 차량신호 · 참고용(보행신호 아님 · 직진·좌회전 기준)')
      : it.pedLive
        ? (st === 'stale' ? '연동 지연(실시간 보행신호 마지막 값)' : st === 'idle' ? '실시간 조회 전(서울 T-Data 보행신호)' : '실시간 보행신호 · 참고용(서울 T-Data 10381)')
        : (st === 'live' ? '실시간 연동(API)' : st === 'stale' ? '연동 지연(API 마지막 값)' : st === 'demo' ? '연동 예시(테스트 시뮬레이션 · 실제 API 아님)' : st === 'measured' ? '주민 실측' : '예시값');
    return '현재 신호: ' + (it.title || '신호') + ' (' + it.id + ') · 데이터 출처: ' + lbl;
  }
  function updateAssistCtx() {
    var el = $('assistCtx');
    if (!el) return;
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) {
      var r = (focusCode && REGION_BY_CODE[focusCode]) || (viewMode === 'shards' && activeItems[0] ? REGION_BY_CODE[activeItems[0].region] : null);
      el.hidden = false;
      el.textContent = r ? ('보고 있는 지역: ' + r.label.replace(' (실시간 데모)', '') + ' · 선택한 신호 없음') : '대한민국 전체 개요 · 선택한 신호 없음';
      return;
    }
    el.hidden = false;
    var st = itemState(it);
    el.textContent = '현재 선택: ' + (it.title || '신호') + ' · ' + (st === 'live' ? '실시간 연동' : st === 'stale' ? '연동 지연' : st === 'demo' ? '연동 예시(테스트)' : st === 'measured' ? '주민 실측' : '예시값');
  }
  function openAssist() {
    closeTransient('assist');
    if (sheetOpen && sheetSnap !== 'min') applySheetSnap('min');   // 선택한 신호 컨텍스트는 유지한 채 시트만 접는다
    assistOpen = true;
    $('assistPanel').hidden = false;
    $('assistBtn').setAttribute('aria-expanded', 'true');
    document.body.classList.add('assist-open');
    updateAssistCtx();
    if (!$('assistMsgs').children.length) {
      assistMsg('bot', '안녕하세요! 초록불 지도 도우미 초록이예요. 지역·신호·측정·출처·보행 안전에 대해 자유롭게 물어보세요. 아래 빠른 버튼을 눌러도 돼요.', { src: currentSourceText() });
    }
  }
  function closeAssist() {
    if (!assistOpen) return;
    assistOpen = false;
    $('assistPanel').hidden = true;
    $('assistBtn').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('assist-open');
    $('assistTicket').hidden = true;
    if (activeBottomTab === 'report' && !(selectedId && sheetMode === 'detail' && sheetTab === 'comments')) setActiveTab('map');
  }
  function nearestLoaded() {
    if (!lastPos) return null;
    var arr = activeItems && activeItems.length ? activeItems : nearbyCandidates();
    var best = null, bd = Infinity;
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i];
      if (it.layer === 'nosig') continue;
      if (!passFilter(it)) continue;
      var d = haversine(lastPos.lat, lastPos.lon, it.lat, it.lon);
      if (d < bd) { bd = d; best = it; }
    }
    return best ? { item: best, dist: bd } : null;
  }

  /* ─────────── 위치 표시 · 실시간 위치 추적(watchPosition) ─────────── */
  function bboxContains(r, lat, lon) {
    return !!(r && r.bbox && lat >= r.bbox[0] && lat <= r.bbox[2] && lon >= r.bbox[1] && lon <= r.bbox[3]);
  }
  function nearestRegionFor(lat, lon) {
    var containing = REGIONS.filter(function (r) { return bboxContains(r, lat, lon); });
    if (containing.length) {
      containing.sort(function (a, b) {
        var aa = (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]);
        var bb = (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]);
        return aa - bb;
      });
      return containing[0];
    }
    var best = null, bd = Infinity;
    for (var i = 0; i < REGIONS.length; i++) {
      var r = REGIONS[i];
      if (!r.center) continue;
      var d = haversine(lat, lon, r.center[0], r.center[1]);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }
  function setLastPosFromCoords(c) {
    if (!c || !isNum(c.latitude) || !isNum(c.longitude)) return;
    lastPos = {
      lat: c.latitude, lon: c.longitude,
      acc: (c.accuracy != null && isFinite(c.accuracy)) ? Number(c.accuracy) : null,
      heading: (c.heading != null && isFinite(c.heading)) ? Number(c.heading) : null,
      speed: (c.speed != null && isFinite(c.speed)) ? Number(c.speed) : null,
      at: Date.now()
    };
    lastPosAcc = lastPos.acc;
  }
  function removeMeMarker() {
    try { if (meOverlay) meOverlay.setMap(null); } catch (e) {}
    try { if (meCircle) meCircle.setMap(null); } catch (e) {}
    meOverlay = null; meCircle = null; meEl = null; meMarker = null;
  }
  function updateMeMarker() {
    if (!lastPos || !map || !mapReady) return;
    try {
      var ll = new kakao.maps.LatLng(lastPos.lat, lastPos.lon);
      if (!meOverlay && kakao.maps.CustomOverlay) {
        meEl = ce('div', 'me-wrap');
        meEl.innerHTML = '<span class="me-cone" aria-hidden="true"></span><span class="me-pulse" aria-hidden="true"></span><span class="me-core" aria-hidden="true"></span>';
        meOverlay = new kakao.maps.CustomOverlay({ position: ll, content: meEl, xAnchor: 0.5, yAnchor: 0.5, zIndex: 60, clickable: false });
        meOverlay.setMap(map);
        // 오버레이 레이어가 마커·타일 아래로 깔리지 않게 감싸는 노드의 z-index를 올린다 (파란 점이 가려지는 문제 방지)
        try {
          var pn = meEl.parentElement, hop = 0;
          while (pn && hop < 4 && pn.id !== 'map') {
            var stl = pn.getAttribute && (pn.getAttribute('style') || '');
            if (stl.indexOf('position: absolute') >= 0) { pn.style.zIndex = '70'; }
            pn = pn.parentElement; hop++;
          }
        } catch (e) {}
      }
      if (meOverlay) meOverlay.setPosition(ll);
      if (meEl) {
        meEl.classList.toggle('not-tracking', !(tracking && watchId != null));
        updateMeHeading();
      }
      var acc = lastPos.acc;
      if (kakao.maps.Circle && acc && acc > 0) {
        var rad = Math.min(Math.max(acc, 8), 3000);
        if (!meCircle) {
          meCircle = new kakao.maps.Circle({
            map: map, center: ll, radius: rad,
            strokeWeight: 1, strokeColor: '#03C75A', strokeOpacity: 0.38, strokeStyle: 'solid',
            fillColor: '#03C75A', fillOpacity: 0.10
          });
        } else {
          try { if (meCircle.setPosition) meCircle.setPosition(ll); } catch (e) {}
          try { if (meCircle.setRadius) meCircle.setRadius(rad); } catch (e) {}
        }
      } else if (meCircle && !acc) {
        try { meCircle.setMap(null); } catch (e) {}
        meCircle = null;
      }
    } catch (e) {}
  }
  function syncLocUI() {
    var b = $('locBtn');
    if (!b) return;
    b.setAttribute('data-loc-mode', locMode);
    b.classList.toggle('on', locMode !== 'off');
    b.setAttribute('aria-pressed', locMode !== 'off' ? 'true' : 'false');
    var lbl = locMode === 'heading'
      ? '진행 방향 추적 중 · 가는 방향으로 회전 · 탭하면 북쪽 위로'
      : locMode === 'follow'
        ? '내 위치 추적 중 · 북쪽 위 · 탭하면 진행 방향으로 회전'
        : (tracking || watchId != null)
          ? '내 위치 표시 중(지도 고정) · 탭하면 내 위치로 이동'
          : '내 위치 · 탭하면 내 위치로 이동';
    if (b.getAttribute('aria-label') !== lbl) b.setAttribute('aria-label', lbl);
    b.title = lbl;
  }
  /* 내 파란 점의 방향 콘: 진행 방향 모드에서는 화면 위(기기가 보는 방향)를 가리킨다 */
  function updateMeHeading() {
    if (!meEl) return;
    var hd = null;
    if (locMode === 'heading' && headingDeg != null) hd = headingDeg;
    else if (lastPos && lastPos.heading != null && isFinite(lastPos.heading)) hd = lastPos.heading;
    if (hd != null) {
      meEl.classList.add('has-heading');
      meEl.style.setProperty('--heading', (Number(hd) || 0).toFixed(1) + 'deg');
    } else {
      meEl.classList.remove('has-heading');
    }
  }
  function updateLocationStatus() {
    syncLocUI();
    updateNearbyList();
    updateSignalHud();
  }
  function geoErrMessage(err) {
    if (window.isSecureContext === false) return '보안 연결(HTTPS)이 아니라 위치를 쓸 수 없어요. https 주소로 열어 주세요.';
    if (!navigator.geolocation) return '이 브라우저에서는 위치 기능을 지원하지 않아요.';
    var c = err && err.code;
    if (c === 1) return '위치 권한이 거부됐어요 · 브라우저 설정에서 이 사이트의 위치 권한을 허용해 주세요.';
    if (c === 2) return '지금은 위치를 확인할 수 없어요 · 기기의 위치 서비스(GPS)가 켜져 있는지 확인해 주세요.';
    if (c === 3) return '위치 확인이 오래 걸려요 · 잠시 후 다시 시도하거나 창가로 이동해 보세요.';
    return '위치를 확인하지 못했어요 · 잠시 후 다시 시도해 주세요.';
  }
  /* 바텀 시트·상단바를 뺀 '실제로 보이는 지도 영역' */
  function mapVisibleMetrics() {
    var W = window.innerWidth || 390, H = window.innerHeight || 844;
    if (isDesktopPanel()) return { left: 380, right: W, top: 0, bottom: H, W: W, H: H };
    var top = 96;
    try { var tb = $('topbar'); if (tb) top = Math.round(tb.getBoundingClientRect().bottom) + 6; } catch (e) {}
    var sheetH = 0;
    try { if (sheetOpen && sheetEl) sheetH = sheetEl.getBoundingClientRect().height || 0; } catch (e) {}
    var bottom = Math.max(top + 140, H - sheetH - 6);
    return { left: 0, right: W, top: top, bottom: bottom, W: W, H: H };
  }
  /* 지정 좌표가 바텀 시트에 가리지 않는 가시 영역 중앙에 오도록 지도를 옮긴다 (회전 상태 보정 포함) */
  function centerMapOnPoint(lat, lon, level) {
    if (!map || !mapReady) return;
    try {
      if (level) map.setLevel(level);
      map.setCenter(new kakao.maps.LatLng(lat, lon));
      var m = mapVisibleMetrics();
      var cx = (m.left + m.right) / 2, cy = (m.top + m.bottom) / 2;
      var dx = cx - m.W / 2, dy = cy - m.H / 2;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      var proj = map.getProjection();
      var S = (stageEl && stageEl.offsetWidth) || 942;
      var r = rotDeg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
      var qx = dx * cs + dy * sn, qy = -dx * sn + dy * cs;   // 화면 오프셋 → 컨테이너(px) 오프셋
      var tx = S / 2 + qx, ty = S / 2 + qy;
      map.setCenter(proj.coordsFromContainerPoint(new kakao.maps.Point(S - tx, S - ty)));
    } catch (e) {}
  }
  /* 내 주변 목록을 지도와 함께 한눈에: 홈 시트 '내 주변' 탭 + 중간 높이 */
  function showNearbyHome() {
    if (selectedId) { var old = selectedId; selectedId = null; refreshMarkerVisual(old); updateMarkerStates(); }
    sheetOpen = true;
    if (sheetEl) { sheetEl.classList.add('open'); sheetEl.setAttribute('aria-hidden', 'false'); }
    document.body.classList.add('sheet-open');
    setSheetMode('home');
    setHomeSeg('near');
    applySheetSnap(GW.nav ? 'min' : 'mid');
    updateAssistCtx(); updateSignalHud(); updateLiveBanner();
  }
  function geoLocate(onOk, onErr) {
    if (window.isSecureContext === false) { onErr({ code: -1, message: 'insecure' }); return; }
    if (!navigator.geolocation || !navigator.geolocation.getCurrentPosition) { onErr({ code: 0 }); return; }
    navigator.geolocation.getCurrentPosition(function (p) {
      geoFailCount = 0;
      setLastPosFromCoords(p.coords);
      updateMeMarker();
      updateNearbyList();
      updateSignalHud();
      onOk(lastPos);
    }, function (err) { onErr(err || {}); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
  }
  function focusOnPosition(pos, first) {
    if (!map || !mapReady) return;
    var reg = nearestRegionFor(pos.lat, pos.lon);
    if (reg) {
      var changed = focusCode !== reg.code || viewMode !== 'shards';
      if (changed) {
        focusCode = reg.code;
        liveBannerHidden = false;
        centerMapOnPoint(pos.lat, pos.lon, first ? 4 : null);
        scheduleViewport(80);
        getShard(reg.code).then(function () { scheduleViewport(60); updateNearbyList(); updateSignalHud(); }).catch(function () {});
      } else {
        centerMapOnPoint(pos.lat, pos.lon, first ? 4 : null);
        scheduleViewport(60);
      }
      syncRegionChipUI();
      updateLiveBanner();
    } else {
      centerMapOnPoint(pos.lat, pos.lon, first ? 4 : null);
      scheduleViewport(120);
    }
  }
  function cleanupWatch() {
    if (watchId != null) {
      try { if (navigator.geolocation && navigator.geolocation.clearWatch) navigator.geolocation.clearWatch(watchId); } catch (e) {}
      watchId = null;
    }
    if (geoWarnTimer) { clearTimeout(geoWarnTimer); geoWarnTimer = 0; }
    geoWarned = false;
  }
  function startTracking(mode) {
    if (tracking && watchId != null) return;
    if (window.isSecureContext === false) { toast(geoErrMessage({ code: -1 })); return; }
    if (!navigator.geolocation || !navigator.geolocation.watchPosition) {
      toast('이 브라우저에서는 실시간 위치 추적을 지원하지 않아요.');
      return;
    }
    if (geoBusy) return;
    geoBusy = true;
    tracking = true;
    followMode = true;
    locMode = (mode === 'heading') ? 'heading' : 'follow';
    geoWarned = false;
    syncLocUI();
    if (locMode === 'follow' && isRotated()) {
      animateRot(0, 300);
      setTimeout(function () {
        if (locMode === 'follow' && lastPos && mapReady) centerMapOnPoint(lastPos.lat, lastPos.lon, null);
      }, 340);
    }
    updateNearbyList();
    var firstFix = true;
    geoWarnTimer = setTimeout(function () {
      if (tracking && firstFix && !geoWarned) {
        geoWarned = true;
        toast('위치를 확인하고 있어요 · 잠시만 기다려 주세요');
      }
    }, 8000);
    try {
      watchId = navigator.geolocation.watchPosition(function (p) {
        geoBusy = false;
        if (!tracking) return;
        setLastPosFromCoords(p.coords);
        updateMeMarker();
        if (locMode === 'heading') maybeFeedGpsHeading(p.coords);
        if (firstFix) {
          firstFix = false;
          geoFailCount = 0;
          if (geoWarnTimer) { clearTimeout(geoWarnTimer); geoWarnTimer = 0; }
          focusOnPosition(lastPos, true);
          showNearbyHome();
          if (!(GW && GW._ptsToastAt && (Date.now() - GW._ptsToastAt) < 2500)) toast('내 위치를 찾았어요 · 주변 신호를 가까운 순으로 보여드려요');
        } else if (followMode && map) {
          centerMapOnPoint(lastPos.lat, lastPos.lon, null);
          scheduleViewport(80);
        }
        updateNearbyList();
        updateSignalHud();
        syncLocUI();
      }, function (err) {
        if (!tracking) return;
        var code = err && err.code;
        if (code === 1) {
          geoBusy = false;
          cleanupWatch();
          tracking = false; followMode = false; locMode = 'off';
          clearHeadingLock();
          removeMeMarker();
          updateLocationStatus();
          toast('위치 권한이 거부됐어요. 브라우저 설정에서 위치 권한을 허용해 주세요.');
          return;
        }
        // code 2/3: 브라우저가 위치를 갱신하는 도중 잠깐 실패할 수 있다. 추적은 유지하고 다음 fix를 기다린다.
        geoBusy = false;
        geoFailCount++;
        if (firstFix && geoFailCount >= 2) {
          if (geoWarnTimer) { clearTimeout(geoWarnTimer); geoWarnTimer = 0; }
          toast(geoErrMessage(err));
          geoWarned = true;
          return;
        }
        if (firstFix && !geoWarned && !geoWarnTimer) {
          geoWarnTimer = setTimeout(function () {
            if (tracking && firstFix && !geoWarned) {
              geoWarned = true;
              toast('위치를 확인하고 있어요 · 잠시만 기다려 주세요');
            }
          }, 4000);
        }
      }, { enableHighAccuracy: true, maximumAge: 4000, timeout: 15000 });
      // 최근 위치를 알고 있으면 GPS 첫 응답을 기다리지 않고 바로 보여 준다
      if (lastPos && Date.now() - (lastPos.at || 0) < 60000) {
        updateMeMarker();
        focusOnPosition(lastPos, true);
        if (!GW.nav && sheetMode === 'home') { setHomeSeg('near'); if (sheetSnap === 'min') applySheetSnap('mid'); }
      }
    } catch (e) {
      geoBusy = false; tracking = false; followMode = false; locMode = 'off';
      clearHeadingLock();
      cleanupWatch();
      updateLocationStatus();
      toast('위치 추적을 시작하지 못했어요.');
    }
  }
  function stopTracking(showToast) {
    var was = tracking || watchId != null;
    cleanupWatch();
    tracking = false; followMode = false; locMode = 'off'; geoBusy = false;
    clearHeadingLock();
    removeMeMarker();
    updateLocationStatus();
    if (showToast !== false && was) toast('위치 추적을 멈췄어요');
  }

  /* ─────────── 3단계 내 위치 모드: off → follow(북쪽 위) → heading(진행 방향 회전) ─────────── */
  var HEADING_DEADBAND = 1.5;       // 이보다 작은 나침반 흔들림은 무시 (지도 떨림 방지)
  var HEADING_SMOOTH = 0.32;        // 원형 최단각 저역 통과 계수
  var HEADING_GPS_MIN_SPEED = 0.8;  // m/s — 이보다 느리면 GPS heading 값을 믿지 않는다
  function compassSupported() { return typeof window.DeviceOrientationEvent !== 'undefined'; }
  function compassNeedsPermission() {
    return compassSupported() && typeof window.DeviceOrientationEvent.requestPermission === 'function';
  }
  /* 진행 방향 회전은 지도를 보고 있는 '지도' 탭 + '내 주변'일 때만 작동 (MY · 전국 현황 · 백그라운드에서는 쉼) */
  function headingIsActive() {
    return locMode === 'heading' && !document.hidden && activeBottomTab === 'map' && homeSeg !== 'nation';
  }
  function clearHeadingNoEventTimer() {
    if (headingNoEventTimer) { clearTimeout(headingNoEventTimer); headingNoEventTimer = 0; }
  }
  function clearHeadingLock() {
    clearHeadingNoEventTimer();
    stopCompassListening();
    if (headingRaf) { try { cancelAnimationFrame(headingRaf); } catch (e) {} headingRaf = 0; }
    headingRaw = null; headingTarget = null; headingDeg = null; headingSource = null;
    headingFallbackShown = false;
  }
  function startCompassListening() {
    if (compassEventsOn) return;
    compassEventsOn = true;
    window.addEventListener('deviceorientationabsolute', onDeviceOrientation, true);
    window.addEventListener('deviceorientation', onDeviceOrientation, true);
  }
  function stopCompassListening() {
    if (!compassEventsOn) return;
    compassEventsOn = false;
    window.removeEventListener('deviceorientationabsolute', onDeviceOrientation, true);
    window.removeEventListener('deviceorientation', onDeviceOrientation, true);
  }
  function onDeviceOrientation(e) {
    if (locMode !== 'heading' || !headingIsActive()) return;
    var h = null;
    if (typeof e.webkitCompassHeading === 'number' && isFinite(e.webkitCompassHeading)) {
      // iOS: webkitCompassHeading 은 0=북, 90=동 (시계 방향) · accuracy -1 은 보정 불가
      if (e.webkitCompassAccuracy == null || e.webkitCompassAccuracy >= 0) h = e.webkitCompassHeading;
    } else if (e.alpha != null && isFinite(e.alpha) && (e.absolute === true || e.type === 'deviceorientationabsolute')) {
      // Android 절대 방향: alpha 는 북쪽 기준 반시계 방향 → heading = 360 - alpha
      h = 360 - Number(e.alpha);
    }
    if (h == null || !isFinite(h)) return;
    compassLastAt = Date.now();
    if (compassState !== 'granted') compassState = 'granted';
    clearHeadingNoEventTimer();
    feedHeading(h, 'compass');
  }
  function showHeadingFallbackToast() {
    if (headingFallbackShown || locMode !== 'heading') return;
    headingFallbackShown = true;
    toast('나침반 권한이 꺼져 있어요. 걸어 이동하면 진행 방향으로 자동 맞춰 드려요');
  }
  function feedHeading(raw, source) {
    if (raw == null || !isFinite(raw)) return;
    raw = ((Number(raw) % 360) + 360) % 360;
    headingRaw = raw;
    headingSource = source || 'compass';
    if (locMode !== 'heading') return;
    if (headingDeg == null) {
      // 첫 값: 지금 지도 회전각에서 출발해 짧은 최단각으로 부드럽게 맞춘다
      headingDeg = normDeg(-rotDeg);
      headingTarget = raw;
      if (Math.abs(normDeg(headingTarget - headingDeg)) < HEADING_DEADBAND) headingDeg = headingTarget;
      scheduleHeadingFrame();
      return;
    }
    if (Math.abs(normDeg(raw - headingDeg)) < HEADING_DEADBAND) return;   // 미세 흔들림 무시
    headingTarget = raw;
    scheduleHeadingFrame();
  }
  function maybeFeedGpsHeading(c) {
    if (locMode !== 'heading' || !c) return;
    var hd = (c.heading != null && isFinite(c.heading)) ? Number(c.heading) : null;
    var sp = (c.speed != null && isFinite(c.speed)) ? Number(c.speed) : null;
    if (hd == null || sp == null || sp < HEADING_GPS_MIN_SPEED) return;
    if (compassLastAt && Date.now() - compassLastAt < 2500) return;   // 살아 있는 나침반 우선
    clearHeadingNoEventTimer();
    feedHeading(hd, 'gps');
  }
  function scheduleHeadingFrame() {
    if (headingRaf) return;
    if (!headingIsActive()) return;
    headingRaf = requestAnimationFrame(headingFrame);
  }
  function headingFrame() {
    headingRaf = 0;
    if (!headingIsActive() || headingTarget == null) return;
    if (headingDeg == null) headingDeg = headingTarget;
    var d = normDeg(headingTarget - headingDeg);
    if (Math.abs(d) > 0.05) {
      headingDeg = normDeg(headingDeg + d * HEADING_SMOOTH);
      if (Math.abs(normDeg(headingTarget - headingDeg)) < 0.15) headingDeg = headingTarget;
    } else {
      headingDeg = headingTarget;
    }
    applyHeadingRotation();
    if (headingDeg !== headingTarget) scheduleHeadingFrame();
  }
  function applyHeadingRotation() {
    if (locMode !== 'heading' || headingDeg == null) return;
    applyRot(-headingDeg);
    if (lastPos && mapReady) centerMapOnPoint(lastPos.lat, lastPos.lon, null);
    updateMeHeading();
  }
  function syncHeadingActivity() {
    if (headingIsActive()) {
      if (compassState === 'granted') startCompassListening();
      if (headingTarget != null && headingDeg != null) scheduleHeadingFrame();
    } else {
      stopCompassListening();
      if (headingRaf) { try { cancelAnimationFrame(headingRaf); } catch (e) {} headingRaf = 0; }
    }
  }
  function armCompass() {
    if (locMode !== 'heading') return;
    compassState = 'granted';
    syncHeadingActivity();
    clearHeadingNoEventTimer();
    headingNoEventTimer = setTimeout(function () {
      headingNoEventTimer = 0;
      if (locMode !== 'heading') return;
      var fresh = compassLastAt && (Date.now() - compassLastAt < 3000);
      if (!fresh && headingSource !== 'gps') showHeadingFallbackToast();
    }, 1400);
  }
  function enterFollowMode(showToastMsg) {
    clearHeadingLock();
    locMode = 'follow'; followMode = true;
    if (!tracking && watchId == null) {
      startTracking('follow');
    } else {
      if (lastPos && mapReady) centerMapOnPoint(lastPos.lat, lastPos.lon, null);
      if (isRotated()) {
        animateRot(0, 300);
        setTimeout(function () {
          if (locMode === 'follow' && lastPos && mapReady) centerMapOnPoint(lastPos.lat, lastPos.lon, null);
        }, 340);
      }
      syncLocUI();
      updateMeMarker();
    }
    if (showToastMsg) toast('내 위치로 이동했어요');
  }
  function enterHeadingMode() {
    // iOS 13+ Safari: requestPermission 은 사용자 클릭과 같은 태스크에서 동기 호출해야 한 번에 뜬다
    var permPromise = null;
    if (compassNeedsPermission()) {
      try { permPromise = window.DeviceOrientationEvent.requestPermission(); }
      catch (e) { compassState = 'unavailable'; }
    } else if (!compassSupported()) {
      compassState = 'unavailable';
    } else {
      compassState = 'granted';
    }
    if (!tracking && watchId == null) startTracking('heading');
    locMode = 'heading'; followMode = true;
    headingRaw = null; headingTarget = null; headingDeg = null; headingSource = null; headingFallbackShown = false;
    if (lastPos) {
      var sp = (lastPos.speed != null && isFinite(lastPos.speed)) ? lastPos.speed : null;
      if (lastPos.heading != null && isFinite(lastPos.heading) && sp != null && sp >= HEADING_GPS_MIN_SPEED) {
        feedHeading(lastPos.heading, 'gps');
      }
      if (mapReady) centerMapOnPoint(lastPos.lat, lastPos.lon, null);
    }
    syncLocUI();
    updateMeMarker();
    syncHeadingActivity();
    toast('가는 방향으로 지도를 맞춰요');
    if (permPromise && typeof permPromise.then === 'function') {
      permPromise.then(function (res) {
        if (locMode !== 'heading') return;
        if (res === 'granted') armCompass();
        else { compassState = 'denied'; showHeadingFallbackToast(); syncHeadingActivity(); }
      }, function () {
        if (locMode !== 'heading') return;
        compassState = 'denied'; showHeadingFallbackToast(); syncHeadingActivity();
      });
    } else if (compassState === 'granted') {
      armCompass();
    } else if (compassState !== 'unknown') {
      showHeadingFallbackToast();
    }
  }
  function exitHeadingToFollow() {
    clearHeadingLock();
    locMode = 'follow'; followMode = true;
    updateMeMarker();
    animateRot(0, 320);
    setTimeout(function () {
      if (locMode === 'follow' && tracking && lastPos && mapReady) centerMapOnPoint(lastPos.lat, lastPos.lon, null);
    }, 350);
    syncLocUI();
    toast('북쪽 위로 맞췄어요');
  }
  /* 사용자가 지도를 직접 끌거나 돌리면: 추적은 유지하되 위치 고정·진행 방향 회전만 해제하고, 지금 보이는 위치·각도는 그대로 둔다 */
  function dropLocToOff(showToastMsg) {
    if (locMode === 'off') return;
    clearHeadingLock();
    locMode = 'off'; followMode = false;
    syncLocUI();
    updateLocationStatus();
    updateMeMarker();
    if (showToastMsg) toast('지도 따라가기를 해제했어요 · 위치 추적은 계속돼요');
  }
  function onLocBtnClick() {
    if (locMode === 'off') enterFollowMode(true);
    else if (locMode === 'follow') enterHeadingMode();
    else exitHeadingToFollow();
  }
  document.addEventListener('visibilitychange', function () { syncHeadingActivity(); });
  function findNearest() {
    var frame = function (pos) {
      if (!map || !mapReady) return;
      try { updateMeMarker(); } catch (e) {}
      var reg = nearestRegionFor(pos.lat, pos.lon);
      if (reg) {
        focusCode = reg.code;
        liveBannerHidden = false;
        syncRegionChipUI(); updateLiveBanner();
        centerMapOnPoint(pos.lat, pos.lon, 4);
        scheduleViewport(80);
        getShard(reg.code).then(function () { scheduleViewport(60); updateNearbyList(); updateSignalHud(); }).catch(function () {});
      } else {
        centerMapOnPoint(pos.lat, pos.lon, 4);
        scheduleViewport(120);
      }
      showNearbyHome();
      // 샤드가 로드되면 거리순 목록을 다시 그린다
      setTimeout(function () { updateNearbyList(); updateSignalHud(); }, 350);
      setTimeout(function () { updateNearbyList(); updateSignalHud(); }, 900);
      toast('현재 위치 기준으로 가까운 신호를 보여드려요');
    };
    var onFail = function (err) { toast(geoErrMessage(err)); };
    if (lastPos && Date.now() - (lastPos.at || 0) < 60000) { frame(lastPos); return; }
    geoLocate(function (pos) { frame(pos); }, onFail);
  }

  function openTicketForm(prefill, descText) {
    $('assistTicket').hidden = false;
    $('asTicketMsg').hidden = true;
    setText($('asTicketTitle'), '오류·수정 문의');
    var it = selectedId ? itemById[selectedId] : null;
    var r = it ? REGION_BY_CODE[it.region] : (focusCode ? REGION_BY_CODE[focusCode] : null);
    $('asTicketCtx').textContent = it ? ('대상: ' + it.id + ' · ' + (r ? r.label.replace(' (실시간 데모)', '') : '')) : ('대상: 선택한 신호 없음' + (r ? ' · ' + r.label.replace(' (실시간 데모)', '') : ''));
    if (prefill) $('asTicketType').value = prefill;
    $('asTicketDesc').placeholder = TICKET_DESC_PLACEHOLDER;
    if (descText != null) $('asTicketDesc').value = String(descText).slice(0, 120);
    $('asTicketDesc').focus();
  }
  var ticketBusy = false;
  function finishTicket(t, outcome, err) {
    /* outcome: 'cloud' 서버 접수 완료 · 'local' 비로그인/미설정으로 기기에만 · 'failed' 서버 전송 실패로 기기에만 */
    var head, tail, toastTxt, botTxt;
    if (outcome === 'cloud') {
      t.status = '접수 완료';
      head = '문의가 접수됐어요. 내 문의에서 처리 상태와 운영팀 답장을 확인할 수 있어요.';
      tail = '접수 완료 — 운영자에게 전달됐어요. 답장이 오면 알려드려요.';
      botTxt = '문의 접수 완료 · 내 문의에서 확인할 수 있어요';
    } else if (outcome === 'failed') {
      t.status = '로컬 보관(전송 실패)';
      head = '운영 서버로 보내지 못했어요. 이 기기에만 보관했어요.';
      tail = '전송 실패 — 기기에만 보관했어요. 잠시 후 다시 접수해 주세요.';
      botTxt = '문의를 서버로 보내지 못했어요 · 기기에만 보관했어요';
    } else {
      t.status = '접수(로컬)';
      head = '문의가 기기에 접수됐어요. 로그인하면 운영 서버로도 전달돼요.';
      tail = '기기에만 보관됨 — 로그인하면 운영 서버로 접수됩니다.';
      botTxt = '문의 접수 완료(기기 저장) · ' + t.no;
    }
    var arr = getTickets(); arr.unshift(t); writeJson(LS.tickets, arr);
    $('assistTicket').hidden = true;
    $('asTicketDesc').value = '';
    $('asTicketMsg').hidden = true;
    var card = ce('div', 'ticket-card');
    var tcTop = ce('div', 'tc-head');
    tcTop.appendChild(ce('b', '', t.no));
    if (outcome === 'cloud') tcTop.appendChild(ce('span', 'tk-st open', '접수'));
    card.appendChild(tcTop);
    card.appendChild(ce('div', 'tc-meta', '유형: ' + t.type + ' · 대상: ' + (t.signalId || '선택 없음') + (t.region ? ' (' + t.region + ')' : '')));
    card.appendChild(ce('div', 'tc-desc', t.desc));
    card.appendChild(ce('div', 'tc-tail', tail));
    var goBtn = ce('button', 'msg-act tc-go', '내 문의에서 보기');
    goBtn.type = 'button'; goBtn.setAttribute('data-act', 'my-tickets');
    goBtn.addEventListener('click', function () { openMyTickets(); });
    card.appendChild(goBtn);
    var m = assistMsg('bot', head, { src: currentSourceText() });
    m.appendChild(card);
    addActivity('오류·수정 문의 접수 ' + t.no + ' (' + t.type + ')');
    if (outcome === 'cloud' && auth.user) {
      upsertMyTicket({ ticket_no: t.no, ticket_type: t.type, description: t.desc, signal_id: t.signalId || '', region: t.region || '', status: 'open', created_at: t.createdAt, updated_at: t.createdAt });
      updateTicketBadges();
      loadMyTickets(true);
    }
    toast(botTxt);
  }
  function submitTicket(e) {
    if (e && e.preventDefault) e.preventDefault();
    var type = $('asTicketType').value;
    var desc = $('asTicketDesc').value.trim();
    var msg = $('asTicketMsg');
    if (desc.length < 3) { msg.hidden = false; msg.textContent = '설명을 세 글자 이상 적어 주세요.'; return; }
    var chk = moderateText(desc, { maxLen: 120 });
    if (!chk.ok && !/두 글자 이상/.test(chk.reason)) { msg.hidden = false; msg.textContent = chk.reason; return; }
    if (ticketBusy) return;
    var now = new Date();
    var rand = '';
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (var i = 0; i < 4; i++) rand += chars.charAt(Math.floor(Math.random() * chars.length));
    var no = 'KR-' + fmtDateYmd(now) + '-' + rand;
    var it = selectedId ? itemById[selectedId] : null;
    var r = it ? REGION_BY_CODE[it.region] : (focusCode ? REGION_BY_CODE[focusCode] : null);
    var t = {
      no: no, type: type, desc: desc, signalId: it ? it.id : '', region: r ? r.label.replace(' (실시간 데모)', '') : '',
      createdAt: now.toISOString(), status: '접수(로컬)'
    };
    /* 로그인 상태면 진짜 DB(support_tickets)로 접수 — 관리자 콘솔이 실시간 구독 중 */
    if (sb && auth.user) {
      ticketBusy = true;
      var sendBtn = $('asTicketSend'); if (sendBtn) sendBtn.disabled = true;
      msg.hidden = false; msg.textContent = '접수하고 있어요…';
      var p;
      try {
        p = Promise.resolve(sb.from('support_tickets').insert({
          ticket_no: no, user_id: auth.user.id, ticket_type: type, description: desc,
          signal_id: it ? it.id : null, region: t.region || null, status: 'open'
        }));
      } catch (err) { p = Promise.reject(err); }
      p.then(function (res) {
        ticketBusy = false; if (sendBtn) sendBtn.disabled = false;
        if (res && res.error) { finishTicket(t, 'failed', res.error); return; }
        finishTicket(t, 'cloud', null);
      }, function (err) {
        ticketBusy = false; if (sendBtn) sendBtn.disabled = false;
        finishTicket(t, 'failed', err);
      });
      return;
    }
    finishTicket(t, 'local', null);
  }
  /* 로컬 규칙 도우미 — Worker 실패·오프라인·한도 초과 시 폴백(배지: 기본 안내) 및 빠른 버튼 응답 */
  function answerAssistant(text, opts) {
    opts = opts || {};
    var q = String(text || '').trim();
    if (!q) return;
    var src = currentSourceText();
    var badge = opts.badge || '';
    var note = opts.note || '';
    function say(t, o) {
      var merged = { src: src, badge: badge, note: note };
      if (o) for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) merged[k] = o[k];
      return assistMsg('bot', t, merged);
    }
    if (/(가까운|근처|주변|내 위치)/.test(q)) {
      if (lastPos) {
        var near = nearestLoaded();
        say(near ? ('지금 계신 곳에서 가장 가까운 신호는 ' + near.item.title + ' (' + fmtDist(near.dist) + ')예요. 시트를 열어 확인해 보세요.') : '내 위치 기준으로 주변 신호를 찾고 있어요. 잠시만 기다려 주세요.', {
          action: { label: '가장 가까운 신호 열기', fn: function () { closeAssist(); findNearest(); } }
        });
      } else {
        say('하단의 「가까운 곳」 버튼을 누르면 위치 권한을 묻고, 지금 계신 곳에서 가장 가까운 신호를 찾아 열어드려요. 위치를 허용하지 않아도 검색창에서 지역을 찾을 수 있어요.');
      }
      return;
    }
    if (/(풀\s?사이클|맞추|측정|마법사|스톱워치|신호\s?맞)/.test(q)) {
      say('1) 지도에서 신호를 눌러 시트를 열고 「신호 맞추기」 탭을 누르세요.\n2) 초록이 켜지는 순간 「초록 켜졌어요」\n3) 깜빡이면 「깜빡여요」 (없으면 건너뛰기)\n4) 빨강이 켜지면 「빨강 켜졌어요」\n5) 다시 초록이 켜지면 「다시 초록!」\n→ 초록·점멸·빨강·총 주기가 0.1초 단위(단조 시계)로 계산·저장되고 「주민 실측」으로 바뀌어요. 숫자 입력 탭도 있어요.');
      return;
    }
    if (/(잠금|실시간|api|연동|지연)/i.test(q)) {
      say('실시간 API 연동은 아직 준비 중이에요. 지금은 울산 남구에 잠금·표시 방식을 미리 보여 드리는 테스트 예시 1곳(시뮬레이션 · 실제 API 아님)만 있고, 배지에 「연동 예시」로 표시되며 로그인해도 수정할 수 없어요. 실제로 연동된 신호는 공식 값이 자동 갱신되고, 응답이 ' + Math.round(LOCK_STALE_MS / 1000) + '초 넘게 끊기면 「연동 지연」으로 바뀝니다.');
      return;
    }
    if (/(출처|기준일|데이터|공공|통계|커버|어디까지|왜\s?없)/.test(q)) {
      say('데이터는 공공데이터포털 표준데이터 2종(전국횡단보도 58,852곳 · 전국신호등 78,717행→45,212지점)과 전북 전주시 덕진구 보완 자료 632곳(2021 전북 + OSM 보완), 서울특별시 T-GIS 신호등 위치정보 33,955곳(15113147 · 공공누리 제1유형), OpenStreetMap 보강 76,093곳(© OpenStreetMap contributors · ODbL)이에요. 표준데이터는 지자체 제출 현황이라 부산·대구 0건 · 서울 동작구만이었는데, T-GIS와 OSM으로 전국 시군구 공백을 채워 지금은 253개 지역 · 214,745곳이에요. 공식 자료와 30m 안에 겹치는 지점은 공식 자료를 우선했어요. 자세한 시도별 현황은 상단 i 버튼에 있어요.');
      return;
    }
    if (/(내\s?문의|답장|접수\s?(내역|현황|번호|코드))/.test(q)) {
      say('보낸 문의는 MY 탭의 「내 문의」에서 처리 상태와 운영팀 답장을 확인할 수 있어요. 접수 직후에는 내용을 고치거나 지울 수 있고, 답장이 오면 빨간 배지로 알려드려요.', {
        action: { label: '내 문의 열기', fn: function () { closeAssist(); openMyTickets(); } }
      });
      return;
    }
    if (/(오류|신고|문의|수정|틀렸|오입력|누락|제보)/.test(q)) {
      say('오류·수정 문의는 아래 폼에서 유형을 고르고 한 줄 설명을 남겨 주세요. 현재 선택한 신호 ID와 지역이 자동으로 첨부되고, 접수 번호가 발급돼요.');
      openTicketForm();
      return;
    }
    if (/(전주|전북|덕진)/.test(q)) {
      say('전북 전주시 덕진구에는 전북특별자치도 2021 자료와 OSM 보완 632곳(횡단보도 556 · 신호등 그룹 66 · OSM 보완 10)이 수록돼 있어요. 검색창에 「전주」를 입력해 이동하세요.');
      return;
    }
    if (/(회전|나침반|돌려|북쪽)/.test(q)) {
      say('두 손가락으로 비틀면(모바일) 또는 Shift+드래그(PC)로 지도를 360° 돌릴 수 있어요. 오른쪽 나침반을 누르면 정북으로 돌아오고, ⟲/⟳ 버튼은 30°씩 회전해요. 마커와 클러스터 숫자는 항상 정방향이에요.');
      return;
    }
    say('지도에서 지역을 검색하거나 주요 지역 칩을 눌러 샤드를 불러오면, 신호를 눌러 시간을 맞추고 한 줄 제보를 남길 수 있어요. 「가까운 신호」·「풀 사이클 맞추는 법」·「실시간 API 잠금 이유」·「오류·수정 문의」를 물어보세요.');
  }
  /* 자유 질문: Workers AI(/api/ai/help) 우선 → 실패·오프라인·한도 초과 시 로컬 규칙 도우미로 폴백 */
  function sendAssistantInput(e) {
    if (e && e.preventDefault) e.preventDefault();
    var input = $('assistInput');
    var q = input.value.trim();
    if (!q) return;
    var chk = moderateText(q, { maxLen: AI_HELP_MAX_MSG });
    if (!chk.ok && !/두 글자 이상/.test(chk.reason)) { toast(chk.reason); return; }
    if (aiHelp.inflight) { toast('앞선 질문의 답변을 준비하고 있어요'); return; }
    var usage = aiHelpUsage();
    var canAi = LIVE.enabled && usage.n < AI_HELP_DAILY_MAX;
    if (canAi) {
      var now = Date.now();
      var gap = now - aiHelp.lastAskAt;
      if (aiHelp.lastAskAt && gap < AI_HELP_COOLDOWN_MS) {
        var waitSec = Math.max(1, Math.ceil((AI_HELP_COOLDOWN_MS - gap) / 1000));
        assistNote('잠시만요 — 질문은 3초에 한 번까지 보낼 수 있어요. (' + waitSec + '초 뒤에 다시 보내 주세요)');
        toast('질문은 3초에 한 번까지 보낼 수 있어요');
        return;   // 입력값은 그대로 남겨 둔다
      }
      aiHelp.lastAskAt = now;
      aiHelpBumpUsage();
    }
    input.value = '';
    assistMsg('user', q);
    if (!canAi) {
      aiHelp.lastKind = 'basic';
      answerAssistant(q, {
        badge: '기본 안내',
        note: (LIVE.enabled && usage.n >= AI_HELP_DAILY_MAX) ? ('오늘 AI 질문 ' + AI_HELP_DAILY_MAX + '회를 모두 사용해 기본 안내로 답변했어요.') : ''
      });
      return;
    }
    aiHelp.inflight = true;
    var loadEl = assistMsg('bot', '초록이가 계산 중…', { loading: true });
    aiHelpFetch(q, function (res) {
      aiHelp.inflight = false;
      if (res.ok) {
        aiHelp.lastKind = 'ai';
        var answer = aiHelpClean(res.answer);
        assistFill(loadEl, answer, { badge: 'AI 답변', src: currentSourceText() });
        aiHelpPushTurn(q, answer);
        return;
      }
      if (loadEl && loadEl.parentNode) loadEl.parentNode.removeChild(loadEl);
      aiHelp.lastKind = 'basic';
      answerAssistant(q, { badge: '기본 안내', note: aiHelpFallbackNote(res) });
    });
  }

  /* ─────────── Supabase(설정 시) ─────────── */
  function readCloudConfig() {
    var mu = document.querySelector('meta[name="supabase-url"]');
    var mk = document.querySelector('meta[name="supabase-anon-key"]');
    var u = mu ? String(mu.content || '').trim() : '';
    var k = mk ? String(mk.content || '').trim() : '';
    if (/^https?:\/\//.test(u) && k.length > 20 && u.indexOf('__') < 0 && k.indexOf('__') < 0) return { url: u, key: k };
    return null;
  }
  function initCloud() {
    var c = readCloudConfig();
    if (!c) { CFG.ready = false; return; }
    CFG.ready = true; CFG.url = c.url; CFG.key = c.key;
    if (!(window.supabase && window.supabase.createClient)) { CFG.libMissing = true; CFG.ready = false; return; }
    try {
      sb = window.supabase.createClient(c.url, c.key);
      sb.auth.getSession().then(function (res) {
        if (res && res.data && res.data.session && res.data.session.user) setCloudUser(res.data.session.user);
        else if (comm.inviteRef) toast('친구 초대 코드가 있어요 · 로그인하면 자동으로 친구 요청이 생겨요');
      }).catch(function () {});
      sb.auth.onAuthStateChange(function (ev, session) {
        if (session && session.user) {
          setCloudUser(session.user);
          if (ev === 'SIGNED_IN') guideMaybeAccountOnboarding(session.user, 520);
        }
        else { auth.user = null; auth.nick = ''; resetMyTickets(); commReset(); updateAuthUI(); }
      });
      cloudStart();
    } catch (e) { CFG.ready = false; }
  }
  function setCloudUser(u) {
    auth.user = u;
    auth.nick = (u.user_metadata && u.user_metadata.nickname) ? String(u.user_metadata.nickname).slice(0, 12) : '이웃';
    updateAuthUI();
    updateNationPane();
    if (!$('profileModal').hidden) renderProfile();
    loadMyTickets(true);
    commTryInviteRef();
    loadCommunity(true);
  }
  function cloudSaveSignal(it, cfg, note) {
    if (!sb || !auth.user || it.locked) return;
    try {
      sb.rpc('save_signal_calibration', {
        p_signal_id: it.id, p_green_sec: cfg.green, p_red_sec: cfg.red, p_warn_sec: cfg.warnSec || 0,
        p_phase_epoch_ms: cfg.anchorMs, p_phase: cfg.anchorPhase, p_nick: auth.nick, p_note: note
      }).then(function (res) {
        if (res && res.error) throw res.error;
      }).catch(function () {
        toast('클라우드 공유에 실패해 내 폰에만 저장했어요.');
      });
    } catch (e) {
      toast('클라우드 공유에 실패해 내 폰에만 저장했어요.');
    }
  }

  /* ─────────── 클라우드 보정값 읽기 · 실시간 동기화 ───────────
     기존 라이브(v3)의 signal_states(공개 읽기)를 그대로 이어받는다.
     · 부팅 후 signal_states 전체를 한 번 읽어 두고(cloudRows)
     · postgres_changes 로 실시간 구독 — 다른 사람이 맞춘 값이 바로 반영된다.
     기존 보정값(초기 c-· s-· o- ID 와 전국 cw-· sg- ID 모두)은 getCfg() 가 클라우드 행을 우선 적용한다. */
  function cloudCfgFromRow(row, def) {
    var g = Number(row.green_sec), r = Number(row.red_sec);
    if (!isFinite(g) || !isFinite(r)) return null;
    return clampCfg({
      green: g, red: r, warnSec: isNum(Number(row.warn_sec)) && row.warn_sec != null ? Number(row.warn_sec) : null,
      anchorMs: Number(row.phase_epoch_ms), anchorPhase: row.phase === 'red' ? 'red' : 'green',
      measured: true, anchored: true, mode: 'cloud',
      syncCount: Math.max(1, Math.round(Number(row.confirm_count) || 1)),
      editorNick: row.editor_nick ? String(row.editor_nick).slice(0, 20) : '',
      updatedAt: row.updated_at ? String(row.updated_at) : ''
    }, def);
  }
  function applyCloudRow(row) {
    if (!row || !row.id) return false;
    cloudRows[row.id] = row;
    var it = itemById[row.id];
    if (!it || it.locked) return false;
    var prev = it.cfg || null;
    delete it.cfg;                      // 다음 getCfg() 가 기기 저장값과 클라우드 행을 다시 비교한다
    var next = getCfg(it);
    var changed = !prev || prev.green !== next.green || prev.red !== next.red || prev.warnSec !== next.warnSec ||
      prev.anchorMs !== next.anchorMs || prev.anchorPhase !== next.anchorPhase;
    if (next.mode === 'cloud') writeJson(LS.cfg + it.id, next);
    refreshMarkerVisual(it.id);
    if (selectedId === it.id) { updateSheetLive(Date.now()); updateSourceLine(it); updateAssistCtx(); }
    return changed;
  }
  function onRemoteState(payload) {
    var row = payload && payload.new;
    if (!row || !row.id) return;
    var isMine = !!(auth.user && row.updated_by === auth.user.id);
    var it0 = itemById[row.id];
    var changed = applyCloudRow(row);
    if (!it0 || isMine || !changed) return;
    toast('방금 ' + (row.editor_nick || '누군가') + '님이 ' + (it0.title || it0.road || '이 신호') + ' 신호를 맞췄어요');
  }
  function cloudStart() {
    if (!sb) return;
    cloudRealtime();
    loadFeaturedRegions();
    if (cloudStatesRequested) return;
    cloudStatesRequested = true;
    try {
      sb.from('signal_states').select('*').then(function (res) {
        if (res && res.error) { cloudStatesRequested = false; return; }
        var rows = (res && res.data) || [];
        for (var i = 0; i < rows.length; i++) applyCloudRow(rows[i]);
        updateNationPane(); updateNearbyList(); updateSignalHud();
      }).catch(function () { cloudStatesRequested = false; });
    } catch (e) { cloudStatesRequested = false; }
  }
  function cloudRealtime() {
    if (!sb || cloudChannel) return;
    try {
      cloudChannel = sb.channel('eco-signal-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'signal_states' }, function (payload) { onRemoteState(payload); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'site_settings' }, function (payload) { onRemoteSetting(payload); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'signal_comments' }, function (payload) { applyRemoteComment(payload); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, function (payload) { applyRemoteTicket(payload); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, function () { commRemoteReload('friendships'); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_routes' }, function () { commRemoteReload('shared_routes'); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'location_pings' }, function () { commRemoteReload('location_pings'); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'comment_likes' }, function (payload) { commRemoteLikes(payload); })
        .subscribe(function (status) { CFG.live = (status === 'SUBSCRIBED'); });
    } catch (e) { cloudChannel = null; }
  }

  /* ─────────── 주요 지역 설정(site_settings) — 관리자 콘솔 저장값 실시간 반영 ───────────
     · 앱 시작 시 site_settings?key=eq.featured_regions 를 한 번 읽어온다.
     · SQL(admin_team_and_regions.sql) 미실행이면 404 오류이지만 조용히 무시하고 기본 5개 도시로 동작한다.
     · 값이 유효한 5자리 시군구 코드 배열일 때만 반영하고, 아니면 기존 값을 그대로 둔다. */
  function visibleFeaturedCodes() {
    var out = [];
    for (var i = 0; i < featuredCodes.length; i++) {
      var c = String(featuredCodes[i]);
      if (REGION_BY_CODE[c] && out.indexOf(c) < 0) out.push(c);
    }
    if (!out.length) {
      FEATURED_DEFAULT.forEach(function (c) { if (REGION_BY_CODE[c] && out.indexOf(c) < 0) out.push(c); });
    }
    return out;
  }
  function sanitizeFeaturedCodes(v) {
    if (!Array.isArray(v)) return null;
    var out = [], seen = {};
    for (var i = 0; i < v.length; i++) {
      var c = String(v[i] == null ? '' : v[i]).trim();
      if (!/^\d{5}$/.test(c) || seen[c]) continue;
      seen[c] = 1; out.push(c);
      if (out.length >= FEATURED_MAX) break;
    }
    return out.length ? out : null;
  }
  function applyFeaturedValue(v) {
    var next = sanitizeFeaturedCodes(v);
    if (!next) return false;
    if (next.join(',') === featuredCodes.join(',')) return false;
    featuredCodes = next;
    if (INDEX) {
      renderRegionChips();
      updateNationPane();
      if (!$('searchDrop').hidden) renderSearchDrop($('searchInput').value);
    }
    return true;
  }
  function onRemoteSetting(payload) {
    var row = payload && (payload.new || payload.old);
    if (!row || row.key !== 'featured_regions') return;
    if (!payload.new) { applyFeaturedValue(FEATURED_DEFAULT); return; }
    applyFeaturedValue(row.value);
  }
  function loadFeaturedRegions() {
    if (featuredRequested || !sb) return;
    featuredRequested = true;
    try {
      sb.from('site_settings').select('value').eq('key', 'featured_regions').limit(1).then(function (res) {
        if (!res || res.error || !Array.isArray(res.data) || !res.data.length) return;
        applyFeaturedValue(res.data[0].value);
      }).catch(function () {});
    } catch (e) {}
  }

  /* ─────────── 로그인 · 프로필 모달 바인딩 ─────────── */
  function focusLoginField(which) {
    try {
      if (window.matchMedia && !window.matchMedia('(pointer: fine)').matches) return;   // 모바일은 키보드가 모달을 가리지 않게 자동 포커스 생략
      var el = which === 'nick' ? $('lmNick') : (which === 'pw' ? $('lmPw') : $('lmEmail'));
      if (el && !el.closest('[hidden]')) setTimeout(function () { try { el.focus(); } catch (e) {} }, 60);
    } catch (e) {}
  }
  function setLoginMode(mode) {
    loginMode = mode === 'up' ? 'up' : 'in';
    var isUp = loginMode === 'up';
    $('lmTabIn').classList.toggle('on', !isUp); $('lmTabIn').setAttribute('aria-selected', !isUp ? 'true' : 'false');
    $('lmTabUp').classList.toggle('on', isUp); $('lmTabUp').setAttribute('aria-selected', isUp ? 'true' : 'false');
    // 로그인: 이메일·비밀번호만 / 회원가입: 닉네임·이메일·비밀번호 모두
    $('lmNickField').hidden = !isUp;
    $('lmEmailField').hidden = false;
    $('lmPwField').hidden = false;
    $('lmPw').setAttribute('autocomplete', isUp ? 'new-password' : 'current-password');
    $('lmTitle').textContent = isUp ? '회원가입' : '로그인';
    $('lmSub').textContent = isUp
      ? '닉네임과 이메일로 계정을 만들면 실측한 신호 시간이 모두에게 실시간으로 공유돼요.'
      : '로그인하면 실측한 신호 시간이 모두에게 실시간으로 공유돼요.';
    $('lmSubmit').textContent = isUp ? '회원가입' : '로그인';
  }
  function isLoggedIn() { return !!(auth && auth.user); }
  /* 신호 수정·뷰제보 저장 전 로그인 확인 — 비로그인이면 저장·토스트 없이 로그인 모달을 띄운다 */
  function requireLoginForEdit(msg) {
    if (isLoggedIn()) return true;
    var t = msg || LOGIN_REQUIRED_MSG;
    toast(t);
    openLoginModal();
    var lm = $('lmMsg');
    if (lm) { lm.hidden = false; lm.className = 'lm-msg ok'; lm.textContent = t; }
    return false;
  }
  function openLoginModal() {
    closeTransient('login');
    loginSeq++;
    $('loginModal').hidden = false;
    syncModalClass();
    $('lmMsg').hidden = true;
    loginBusy = false;
    $('lmSubmit').disabled = false;
    var nick = $('lmNick'); nick.value = profile.nick || '';
    if (CFG.ready) {
      $('lmTabs').hidden = false;
      $('lmLocal').hidden = true;
      $('lmPrivacy').hidden = false;
      $('lmEmail').value = ''; $('lmPw').value = '';
      setLoginMode('in');
      focusLoginField('email');
    } else {
      $('lmTabs').hidden = true;
      $('lmLocal').hidden = false;
      $('lmPrivacy').hidden = true;
      $('lmTitle').textContent = '시작하기';
      $('lmSub').textContent = '닉네임만 정하면 바로 프로필과 기여 배지를 쓸 수 있어요.';
      $('lmEmailField').hidden = true; $('lmPwField').hidden = true; $('lmNickField').hidden = false;
      $('lmSubmit').textContent = '로컬로 계속하기';
      focusLoginField('nick');
    }
  }
  function closeLoginModal() {
    loginSeq++;
    var m = $('loginModal');
    if (m) m.hidden = true;
    loginBusy = false;
    var sbmt = $('lmSubmit');
    if (sbmt) sbmt.disabled = false;
    syncModalClass();
    if (activeBottomTab === 'my') syncBottomTab();
  }
  function submitLogin(e) {
    if (e && e.preventDefault) e.preventDefault();
    var msg = $('lmMsg');
    function fail(t) { msg.hidden = false; msg.className = 'lm-msg err'; msg.textContent = t; }
    msg.hidden = true;
    var nickVal = $('lmNick').value.trim().slice(0, 12);
    if (!CFG.ready) {
      if (!nickVal) { fail('닉네임을 입력해 주세요.'); return; }
      if (nickVal.length < 1 || nickVal.length > 12) { fail('닉네임은 1~12자로 정해 주세요.'); return; }
      if (BAD_WORDS.test(nickVal) || PHONE_RE.test(nickVal) || EMAIL_RE.test(nickVal) || LINK_RE.test(nickVal) || IMPERSON_RE.test(nickVal)) { fail('사용할 수 없는 닉네임이에요.'); return; }
      profile.nick = nickVal; profile.named = true; saveProfile();
      closeLoginModal();
      updateAuthUI(); updateAssistCtx();
      toast('로컬 프로필을 만들었어요 · 내 폰에만 저장돼요');
      openProfile();
      return;
    }
    var email = $('lmEmail').value.trim();
    var pw = $('lmPw').value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { fail('이메일 주소를 확인해 주세요.'); return; }
    if (pw.length < 6) { fail('비밀번호는 6자 이상이어야 해요.'); return; }
    if (loginMode === 'up') {
      if (!nickVal) { fail('닉네임을 입력해 주세요.'); return; }
      if (nickVal.length > 12) { fail('닉네임은 1~12자로 정해 주세요.'); return; }
      if (BAD_WORDS.test(nickVal) || PHONE_RE.test(nickVal) || EMAIL_RE.test(nickVal) || LINK_RE.test(nickVal) || IMPERSON_RE.test(nickVal)) { fail('사용할 수 없는 닉네임이에요.'); return; }
    }
    if (!sb) { fail('지금은 로그인 서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'); return; }
    if (loginBusy) return;
    var seq = loginSeq;
    loginBusy = true; $('lmSubmit').disabled = true;
    var p = loginMode === 'up'
      ? sb.auth.signUp({ email: email, password: pw, options: { data: { nickname: nickVal } } })
      : sb.auth.signInWithPassword({ email: email, password: pw });
    Promise.resolve(p).then(function (res) {
      loginBusy = false; $('lmSubmit').disabled = false;
      if (res && res.error) { if (seq === loginSeq) fail(translateAuthError(res.error)); return; }
      var session = res && res.data ? res.data.session : null;
      if (session && session.user) {
        setCloudUser(session.user);
        if (seq !== loginSeq) return;
        closeLoginModal();
        if (guideMaybeAccountOnboarding(session.user, 420)) {
          toast(loginMode === 'up' ? '회원가입 완료 · 이메일은 비공개예요' : '로그인했어요 · 이메일은 비공개예요');
          return;
        }
        toast('로그인했어요 · 이메일은 비공개예요');
        openProfile();
      } else {
        if (seq !== loginSeq) return;
        setLoginMode('in');
        $('lmEmail').value = email;
        $('lmPw').value = '';
        $('lmEmailField').hidden = false; $('lmPwField').hidden = false; $('lmNickField').hidden = true;
        msg.hidden = false; msg.className = 'lm-msg ok'; msg.textContent = '가입 확인 메일을 보냈어요. 메일함을 확인한 뒤 로그인해 주세요. (메일이 늦게 올 수 있어요)';
      }
    }).catch(function () {
      loginBusy = false; $('lmSubmit').disabled = false;
      if (seq === loginSeq) fail('네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
    });
  }
  function translateAuthError(err) {
    var m = String((err && err.message) || '');
    if (/invalid login credentials/i.test(m)) return '이메일 또는 비밀번호가 맞지 않아요.';
    if (/email not confirmed/i.test(m)) return '이메일 인증이 아직 안 됐어요. 메일함을 확인해 주세요.';
    if (/already registered|already exists|user already/i.test(m)) return '이미 가입된 이메일이에요. 로그인해 주세요.';
    if (/rate limit|too many/i.test(m)) return '요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.';
    if (/invalid email|unable to validate email/i.test(m)) return '이메일 주소를 확인해 주세요.';
    if (/password should be|at least 6/i.test(m)) return '비밀번호는 6자 이상이어야 해요.';
    if (/network|fetch|failed to fetch/i.test(m)) return '네트워크에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
    return '로그인하지 못했어요. 잠시 후 다시 시도해 주세요.';
  }
  function doLogout() {
    if (sb) { try { sb.auth.signOut().catch(function () {}); } catch (e) {} }
    loginSeq++;
    auth.user = null; auth.nick = '';
    resetMyTickets();
    commReset();
    closeProfile();
    updateAuthUI();
    if (sheetMode === 'my') { renderTrustCard(); renderCommunityFriends(); }
    updateNationPane(); updateNearbyList();
    toast('로그아웃했어요');
  }

  /* ─────────── 상호 배타 팝오버 ─────────── */
  function closeTransient(except) {
    if (except !== 'info') setInfoPop(false);
    if (except !== 'search') closeSearch();
    if (except !== 'assist') closeAssist();
    if (except !== 'profile') closeProfile();
    if (except !== 'login') closeLoginModal();
    if (except !== 'notice') closeNotice();
    if (except !== 'onboard') closeOnboarding();
    if (except !== 'whatsnew') closeWhatsNew();
    if (except !== 'shop') closeShopModal();
    if (except !== 'savedcard') closeSavedCardModal();
    if (except !== 'ticket' && except !== 'assist') { /* noop */ }
  }
  function setInfoPop(open) {
    var pop = $('infoPop'), btn = $('infoBtn'), nb = $('nearInfo');
    if (!pop || !btn) return;
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (nb) nb.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function renderInfoPopover() {
    if (!INDEX) return;
    setText($('ipTotals'), '전국 ' + INDEX.totals.regions + '개 지역 · ' + fmtN(INDEX.totals.items) + '곳 (횡단보도 ' + fmtN(INDEX.totals.crosswalks) + ' · 신호등 지점 ' + fmtN(INDEX.totals.signalPoints) + ')');
    var cov = $('ipCoverage'); clearNode(cov);
    var have = {};
    (INDEX.coverageBySido || []).forEach(function (c) {
      have[c.sido] = c;
      var row = ce('div', 'ip-cov-row');
      row.appendChild(ce('b', '', c.short));
      row.appendChild(ce('span', '', fmtCompact(c.items) + ' · ' + c.regions + '지역'));
      row.title = c.sido + ' · 횡단보도 ' + fmtN(c.crosswalks) + ' · 신호등 ' + fmtN(c.signalPoints);
      cov.appendChild(row);
    });
    [['부산광역시', '부산'], ['대구광역시', '대구']].forEach(function (p) {
      if (!have[p[0]]) {
        var row = ce('div', 'ip-cov-row zero');
        row.appendChild(ce('b', '', p[1]));
        row.appendChild(ce('span', '', '0 · 표준데이터 없음'));
        cov.appendChild(row);
      }
    });
    setText($('ipGap'), '표준데이터 공백(부산·대구 0건 · 서울은 동작구만)을 서울특별시 T-GIS 신호등 위치정보(15113147 · 공공누리 제1유형)와 © OpenStreetMap contributors(ODbL)로 보강해 전국 시군구를 수록했어요. 공식 자료와 30m 안에 겹치는 지점은 공식 자료를 우선하고, OSM은 태그가 있는 지점만 담아요. 보행신호 정보가 없는 지점(OSM 신호 태그 없음·표준데이터 미기재)은 「확인 전」 칩에서 볼 수 있어요. 실제 신호등이 있어도 데이터에만 빠져 있을 수 있으니 현장에서 꼭 확인해 주세요.');
    var src = $('ipSources'); clearNode(src);
    var rows = [
      ['전국횡단보도표준데이터 (15028201)', '58,852건 · 최신 기준일 2026-11-19 · 공공데이터포털 이용허락범위 안내(출처표시 권장)'],
      ['전국신호등표준데이터 (15028198)', '78,717행 → 좌표 5자리 그룹 45,212지점 · 최신 기준일 2026-11-25 · 동일 라이선스'],
      ['서울 T-GIS 신호등 위치정보 (15113147)', '93,102행 → 좌표 5자리(≈1m) 그룹 34,620곳 중 33,955곳 추가 · 기준일 2026-11-10 · 공공누리 제1유형(출처표시) · 기존 동작구·실시간 씨앗과 30m 내 겹치면 기존 유지'],
      ['OpenStreetMap 전국 보강', 'highway=crossing 62,589곳 + traffic_signals 13,504곳 = 76,093곳 추가(원본 100,377곳 중 30m 중복 24,284곳 제외) · 스냅샷 2027-01-01 · © OpenStreetMap contributors(ODbL)'],
      ['전북 전주시 덕진구 보완 자료', '632곳(횡단보도 556 · 신호등 66 · OSM 10) · 전북특별자치도 2021(제2유형) + © OpenStreetMap contributors(ODbL)'],
      ['실시간 API 연동', '서울 T-Data 10381 실시간 보행신호(보고 있는 교차로 1곳씩 조회) · 행안부 15157604 울산 차량신호(직진·좌회전 기준 · 보행신호 아님) · 모두 참고용이며 로그인해도 수정 불가']
    ];
    rows.forEach(function (p) {
      var d = ce('div', 'ip-src-row');
      d.appendChild(ce('b', '', p[0]));
      d.appendChild(document.createTextNode(p[1]));
      src.appendChild(d);
    });
  }

  /* ─────────── 라이브 틱 ─────────── */
  function tick() {
    var now = Date.now();
    if (selectedId) {
      updateSheetLive(now);
      updateWizardClock(performance.now());
    }
    updateSignalHudTick();
    updateNearCounts(now);
    alertTick(now);
    pinTick(now);
    gwTick(now);
    bigClockTick(now);
    if (LIVE.enabled) liveStaleSweep(now);
    updateAssistCtxTick(now);
  }
  var lastCtxTick = 0;
  function updateAssistCtxTick(now) {
    if (!sheetOpen || now - lastCtxTick < 1000) return;
    lastCtxTick = now;
    var it = selectedId ? itemById[selectedId] : null;
    if (it && it.locked) {
      // 연동 지연 규칙: 45초 넘게 응답이 없으면 배지·마커가 '연동 지연'으로 바뀐다
      var stale = isApiStale(it, now);
      if (!!it._staleShown !== stale) {
        it._staleShown = stale;
        refreshMarkerVisual(it.id);
        updateSourceLine(it);
        updateAssistCtx();
      }
    }
  }
  function startTick() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(tick, 250);
  }

  /* ─────────── 토스트 · 오류 ─────────── */
  var toastClickFn = null;
  function toast(msg, clickFn, kind) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    toastClickFn = typeof clickFn === 'function' ? clickFn : null;
    t.classList.toggle('act', !!toastClickFn);
    t.classList.toggle('pts', kind === 'pts');
    t.classList.toggle('info', kind === 'info');
    t.onclick = toastClickFn ? function () {
      var f = toastClickFn;
      toastClickFn = null;
      t.classList.remove('show'); t.classList.remove('act'); t.classList.remove('pts'); t.classList.remove('info'); t.onclick = null;
      clearTimeout(toastTimer);
      try { f(); } catch (e) {}
    } : null;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); t.classList.remove('act'); t.classList.remove('pts'); t.classList.remove('info'); t.onclick = null; toastClickFn = null; }, toastClickFn ? 4500 : 2600);
  }
  function hideBoot() { var b = $('boot'); if (b) b.hidden = true; }
  function showAppError(msg) {
    var e = $('appError');
    if (e) { $('appErrorMsg').textContent = msg; e.hidden = false; }
    hideBoot();
  }

  /* ─────────── UI 바인딩 ─────────── */
  function updateTopVar() {
    var tb = $('topbar');
    if (!tb) return;
    var b = tb.getBoundingClientRect().bottom;
    document.documentElement.style.setProperty('--top-h', Math.round(b) + 'px');
  }
  function quickMeasure() {
    var it = selectedId ? itemById[selectedId] : null;
    if (it && (it.timer || it.locked)) {
      // MY 탭 등 다른 시트 화면에서 눌렀다면 먼저 그 신호의 상세로 전환한다
      if (sheetMode !== 'detail') selectItem(it.id, { pan: true, snap: it.locked ? 'mid' : 'full' });
      setTab('measure');
      if (it.locked) { openSheet('mid'); setActiveTab('measure'); }
      else openSheet('full');
      return;
    }
    var pickEligible = function () {
      var arr = nearbyCandidates();
      var origin = originInfo();
      var best = null, bd = Infinity;
      for (var i = 0; i < arr.length; i++) {
        var x = arr[i];
        if (x.locked) continue;
        if (!x.timer) continue;
        if (x.layer === 'nosig') continue;
        if (!filt[x.layer]) continue;
        var d = origin ? haversine(origin.lat, origin.lon, x.lat, x.lon) : i;
        if (d < bd) { bd = d; best = x; }
      }
      return best;
    };
    var target = pickEligible();
    if (target) {
      selectItem(target.id, { pan: true });
      setTab('measure');
      openSheet('full');
      setActiveTab('measure');
      return;
    }
    if (!focusCode) {
      var defR = null;
      for (var di = 0; di < REGIONS.length; di++) {
        var rr = REGIONS[di];
        if (!rr || rr.locked || rr.legacy || !rr.code) continue;
        if (!defR || (rr.total || 0) > (defR.total || 0)) defR = rr;
      }
      if (defR) {
        flyToRegion(defR.code, { silent: true, keepSeg: true });
        getShard(defR.code).then(function () { scheduleViewport(60); }).catch(function () {});
        var tries = 0;
        (function waitPick() {
          var t = pickEligible();
          if (t) {
            selectItem(t.id, { pan: true });
            setTab('measure');
            openSheet('full');
            setActiveTab('measure');
          } else if (tries++ < 40) setTimeout(waitPick, 100);
          else { toast('측정할 신호를 찾지 못했어요'); leaveSheetToMap(); }
        })();
        return;
      }
    }
    toast('측정할 보행신호를 찾지 못했어요 · 지도에서 신호를 선택해 주세요');
    leaveSheetToMap();
  }
  /* 측정 대상이 없을 때 MY 등 다른 시트 화면이 남아 하단 탭과 어긋나지 않도록 지도 홈으로 되돌린다 */
  function leaveSheetToMap() {
    if (sheetMode !== 'home') { setSheetMode('home'); applySheetSnap('min'); }
    setActiveTab('map');
    updateSignalHud();
    updateLiveBanner();
  }
  /* ── MY 탭 「친구 · 공유」로 바로 이동: 부드럽게 스크롤 + 잠깐 하이라이트 ──
     · MY 바로가기 [친구] 버튼과 프로필 모달 [친구 추가·관리 →] 버튼이 같이 쓴다 */
  var myFriendsFlashT = 0, myCodeHintT = 0;
  function myScrollToFriends() {
    var sheet = $('sheetMy'), card = $('myFriendsCard');
    if (!sheet || !card || sheet.hidden) return false;
    var rs = sheet.getBoundingClientRect(), rc = card.getBoundingClientRect();
    var target = Math.max(0, sheet.scrollTop + (rc.top - rs.top) - 10);
    var reduce = false;
    try { reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
    try { sheet.scrollTo({ top: target, behavior: reduce ? 'auto' : 'smooth' }); }
    catch (e) { sheet.scrollTop = target; }
    card.classList.remove('fr-flash');
    void card.offsetWidth;
    card.classList.add('fr-flash');
    clearTimeout(myFriendsFlashT);
    myFriendsFlashT = setTimeout(function () { card.classList.remove('fr-flash'); }, 1800);
    return true;
  }
  function goMyFriends() {
    if (!$('profileModal').hidden) closeProfile();
    if (!(activeBottomTab === 'my' && sheetMode === 'my' && sheetOpen)) handleBottomTab('my');
    else if (sheetSnap === 'min') applySheetSnap('mid');
    setTimeout(function () { myScrollToFriends(); }, 120);
  }
  function handleBottomTab(tab) {
    savedPrevTab = activeBottomTab === 'my' ? (savedPrevTab || 'map') : activeBottomTab;
    if (tab === 'map') {
      if (selectedId || sheetMode === 'detail') { backToHomeSheet('min'); setActiveTab('map'); return; }
      if (sheetMode !== 'home') { setSheetMode('home'); applySheetSnap('min'); setActiveTab('map'); return; }
      applySheetSnap(sheetSnap === 'min' ? 'mid' : 'min');
      setActiveTab('map');
      return;
    }
    if (tab === 'measure') { quickMeasure(); return; }
    if (tab === 'report') {
      var it = selectedId ? itemById[selectedId] : null;
      if (it && sheetMode === 'detail') { setTab('comments'); openSheet('mid'); setActiveTab('report'); }
      else {
        savedPrevTab = 'map';
        if (sheetMode !== 'home') setSheetMode('home');
        openAssist(); openTicketForm(); setActiveTab('report');
      }
      return;
    }
    if (tab === 'trips') {
      if (sheetMode === 'trips' && sheetOpen && activeBottomTab === 'trips') {
        applySheetSnap(sheetSnap === 'full' ? 'mid' : 'full');
        return;
      }
      gwOpenTripsSheet();
      return;
    }
    if (tab === 'my') {
      savedPrevTab = activeBottomTab === 'my' ? savedPrevTab : activeBottomTab;
      sheetOpen = true;
      sheetEl.classList.add('open');
      sheetEl.setAttribute('aria-hidden', 'false');
      document.body.classList.add('sheet-open');
      closeTransient('my');
      setSheetMode('my');
      applySheetSnap('mid');
      setActiveTab('my');
      return;
    }
  }
  function bindUI() {
    // 검색
    var si = $('searchInput');
    si.addEventListener('focus', function () { openSearch(); });
    si.addEventListener('click', function () { if (!searchOpen) openSearch(); });
    si.addEventListener('input', function () { updateSearchClear(); renderSearchDrop(si.value); });
    si.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeSearch(); si.blur(); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (searchResults.length) { chooseSearchEntry(searchResults[searchIdx >= 0 ? searchIdx : 0]); return; }
        var direct = extractSignalCode(si.value);
        if (direct && direct.valid) { closeSearch(); blurInputsAndPinShell(); jumpToSignalCode(direct.id); return; }
        if (looksLikeSignalCode(si.value)) { closeSearch(); blurInputsAndPinShell(); toast('신호 코드 형식을 확인해 주세요'); }
        return;
      }
      if (!searchResults.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var dir = e.key === 'ArrowDown' ? 1 : -1;
        searchIdx = (searchIdx + dir + searchResults.length) % searchResults.length;
        var nodes = $('searchDrop').querySelectorAll('.sdi');
        for (var i = 0; i < nodes.length; i++) nodes[i].classList.toggle('on', i === searchIdx);
        if (nodes[searchIdx]) nodes[searchIdx].scrollIntoView({ block: 'nearest' });
      }
    });
    $('searchClear').addEventListener('click', function (e) {
      e.stopPropagation();
      si.value = ''; updateSearchClear(); renderSearchDrop(''); si.focus();
    });

    // 필터 칩 · 지역 칩
    $('chips').addEventListener('click', function (e) {
      var chip = e.target.closest ? e.target.closest('.chip[data-f]') : null;
      if (!chip) return;
      var f = chip.getAttribute('data-f');
      if (f === filterKey) return;            // 단일 선택 칩: 이미 켜져 있으면 그대로
      selectFilterChip(f);
    });

    // 지도 조작
    $('zoomIn').addEventListener('click', function () { if (!map) return; focusCode = null; map.setLevel(Math.max(1, map.getLevel() - 1)); syncRegionChipUI(); updateLiveBanner(); scheduleViewport(140); });
    $('zoomOut').addEventListener('click', function () { if (!map) return; focusCode = null; map.setLevel(Math.min(14, map.getLevel() + 1)); syncRegionChipUI(); updateLiveBanner(); scheduleViewport(140); });
    $('rotLeft').addEventListener('click', function () { if (locMode !== 'off') dropLocToOff(false); animateRot(rotDeg - 30, 260); });
    $('rotRight').addEventListener('click', function () { if (locMode !== 'off') dropLocToOff(false); animateRot(rotDeg + 30, 260); });
    var rotBtn = $('rotBtn'), cmpDrag = null;
    rotBtn.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      var r = rotBtn.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      cmpDrag = { id: e.pointerId, cx: cx, cy: cy, sx: e.clientX, sy: e.clientY, a: Math.atan2(e.clientY - cy, e.clientX - cx), moved: false };
      try { rotBtn.setPointerCapture(e.pointerId); } catch (err) {}
    });
    rotBtn.addEventListener('pointermove', function (e) {
      if (!cmpDrag || e.pointerId !== cmpDrag.id) return;
      if (!cmpDrag.moved && Math.hypot(e.clientX - cmpDrag.sx, e.clientY - cmpDrag.sy) < 5) return;
      cmpDrag.moved = true;
      if (locMode !== 'off') dropLocToOff(false);
      var a = Math.atan2(e.clientY - cmpDrag.cy, e.clientX - cmpDrag.cx);
      var da = normDeg((a - cmpDrag.a) * 180 / Math.PI);
      cmpDrag.a = a;
      cancelRotAnim();
      requestRot(rotWant - da);
      e.preventDefault();
    });
    function cmpEnd(e) {
      if (!cmpDrag || e.pointerId !== cmpDrag.id) return;
      if (cmpDrag.moved) lastDragEndAt = Date.now();
      cmpDrag = null;
      endRotatingSoon();
    }
    rotBtn.addEventListener('pointerup', cmpEnd);
    rotBtn.addEventListener('pointercancel', cmpEnd);
    rotBtn.addEventListener('click', function () {
      if (Date.now() - lastDragEndAt < 350) return;
      var wasHeading = locMode === 'heading';
      if (wasHeading) {
        // 나침반(정북 복귀)을 누르면 진행 방향 고정을 풀고 북쪽 위로 돌아간다
        clearHeadingLock();
        locMode = 'follow'; followMode = true;
        updateMeMarker();
        syncLocUI();
        setTimeout(function () {
          if (locMode === 'follow' && tracking && lastPos && mapReady) centerMapOnPoint(lastPos.lat, lastPos.lon, null);
        }, 350);
      }
      if (!isRotated()) { toast(wasHeading ? '정북 방향으로 맞췄어요' : '이미 정북 방향이에요'); return; }
      animateRot(0, 320);
      toast('정북 방향으로 맞췄어요');
    });
    bindRotGestures();
    $('mapTypeBtn').addEventListener('click', function () {
      if (!map) return;
      var next = !mapSky;
      try {
        map.setMapTypeId(next ? (kakao.maps.MapTypeId.SKYVIEW || 'SKYVIEW') : kakao.maps.MapTypeId.ROADMAP);
        mapSky = next;
        $('mapTypeBtn').classList.toggle('sky', mapSky);
        $('mapTypeBtn').setAttribute('aria-pressed', mapSky ? 'true' : 'false');
        $('mapTypeBtn').setAttribute('aria-label', mapSky ? '일반 지도로 전환' : '스카이뷰로 전환');
        toast(mapSky ? '스카이뷰로 전환했어요' : '일반 지도로 전환했어요');
      } catch (e) { toast('지도 종류를 바꾸지 못했어요.'); }
    });

    // 정보 팝오버
    $('infoBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      var open = $('infoPop').hidden;
      if (open) closeTransient('info');
      setInfoPop(open);
    });
    $('infoClose').addEventListener('click', function () { setInfoPop(false); });
    $('infoPop').addEventListener('click', function (e) { e.stopPropagation(); });

    // 원형 버튼 · 도우미
    $('locBtn').addEventListener('click', onLocBtnClick);
    $('btnNear').addEventListener('click', findNearest);
    $('assistBtn').addEventListener('click', function () { if (assistOpen) closeAssist(); else openAssist(); });
    $('assistClose').addEventListener('click', closeAssist);
    $('signalHud').addEventListener('click', function () { if (hudItemId) selectItem(hudItemId, { pan: true }); });
    $('liveBannerClose').addEventListener('click', function () { liveBannerHidden = true; updateLiveBanner(); });
    $('fpbAgain').addEventListener('click', frFriendPingAgain);
    $('fpbClose').addEventListener('click', function () { clearFriendPingMarker(); });
    $('nearInfo').addEventListener('click', function (e) {
      e.stopPropagation();
      var open = $('infoPop').hidden;
      if (open) closeTransient('info');
      setInfoPop(open);
    });
    // 바텀 시트 홈 세그먼트 · 주변 필터 · 저장
    $('segNear').addEventListener('click', function () { setHomeSeg('near'); if (sheetSnap === 'min') applySheetSnap('mid'); setActiveTab('map'); });
    $('segNation').addEventListener('click', function () { setHomeSeg('nation'); if (sheetSnap === 'min') applySheetSnap('mid'); setActiveTab('map'); });
    document.querySelector('.near-chips').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.nchia[data-nf]') : null;
      if (!b) return;
      nearFilter = b.getAttribute('data-nf') || 'near';
      updateNearbyList();
    });
    $('savedBack').addEventListener('click', function () {
      if (savedOrigin === 'my') { setSheetMode('my'); applySheetSnap('mid'); setActiveTab('my'); return; }
      setSheetMode('home'); applySheetSnap('mid'); setActiveTab('map');
    });
    $('subBack').addEventListener('click', function () { setSheetMode('my'); applySheetSnap('mid'); setActiveTab('my'); });
    ['sheetBody', 'savedList', 'paneNear', 'paneNation', 'sheetMy', 'subBody'].forEach(function (id) {
      var el = $(id); if (el) el.addEventListener('scroll', updateScrollFade, { passive: true });
    });
    $('assistQuick').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-q]') : null;
      if (!b) return;
      var q = b.getAttribute('data-q');
      if (q === 'ticket') { openTicketForm(); return; }
      if (q === 'mytickets') { closeAssist(); openMyTickets(); return; }
      var qmap = { near: '가까운 신호 찾는 법', wizard: '풀 사이클 맞추는 법', lock: '실시간 API 잠금 이유' };
      assistMsg('user', qmap[q] || q);
      setTimeout(function () { answerAssistant(qmap[q] || q, { badge: '기본 안내' }); }, 120);
    });
    $('assistForm').addEventListener('submit', sendAssistantInput);
    $('assistTicket').addEventListener('submit', submitTicket);
    $('asTicketCancel').addEventListener('click', function () { $('assistTicket').hidden = true; });

    // 시트
    $('shShare').addEventListener('click', shareSelected);
    $('alertBtn').addEventListener('click', toggleAlert);
    $('shClose').addEventListener('click', closeSheet);
    $('shFav').addEventListener('click', function () { if (selectedId) toggleFav(selectedId); });
    $('shPin').addEventListener('click', function () { if (selectedId) togglePin(selectedId); });
    $('shRepTime').addEventListener('click', function () { openReportPrefill('time'); });
    $('shRepNone').addEventListener('click', function () { openReportPrefill('none'); });
    /* 왕큰 신호등 시계 · 아낀 시간 공유 카드 · 확인 전 신호 미션 */
    $('shBigClock').addEventListener('click', function () { bigClockOpen('detail'); });
    $('nhBig').addEventListener('click', function () { bigClockOpen('nav'); });
    $('bcClose').addEventListener('click', function (e) { e.stopPropagation(); bigClockClose(); });
    $('bcTapZone').addEventListener('click', function () { bigClockClose(); });
    document.addEventListener('keydown', function (e) { if (e && (e.key === 'Escape' || e.keyCode === 27) && BIG.open) bigClockClose(); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && BIG.open && !BIG.wake) bigClockWakeAcquire(); });
    $('mySavedPreview').addEventListener('click', function () { openSavedCardModal(); });
    $('mySavedShare').addEventListener('click', function () { openSavedCardModal(); savedCardShare(); });
    $('scmClose').addEventListener('click', closeSavedCardModal);
    $('scmBackdrop').addEventListener('click', closeSavedCardModal);
    $('scmSave').addEventListener('click', function () {
      var ok = savedCardDownload();
      toast(ok ? '카드 이미지를 저장했어요 · 갤러리·다운로드에서 확인해 보세요' : '이 브라우저에서는 자동 저장이 막혀 있어요 · 카드를 길게 눌러 저장해 주세요', null, ok ? 'pts' : 'info');
    });
    $('scmShare').addEventListener('click', savedCardShare);
    $('missionGo').addEventListener('click', function () { openMissionTarget(); });
    $('myWalkGo').addEventListener('click', function () { gwOpenTripsSheet(); });
    $('shPosBtn').addEventListener('click', openPosPropose);
    $('posCancel').addEventListener('click', function () { closePosPropose(false); toast('위치 제안을 취소했어요'); });
    $('posSubmit').addEventListener('click', submitPosPropose);
    $('tabInfo').addEventListener('click', function () { setTab('info'); });
    $('tabMeasure').addEventListener('click', function () { if (!$('tabMeasure').disabled) setTab('measure'); });
    $('tabComments').addEventListener('click', function () { setTab('comments'); });
    $('wzMain').addEventListener('click', wzTap);
    $('wzSkip').addEventListener('click', wzSkip);
    $('wzReset').addEventListener('click', function () { resetWizard(false); renderWizard(); });
    $('wzTabTap').addEventListener('click', function () { setWzTab('tap'); });
    $('wzTabNum').addEventListener('click', function () { setWzTab('num'); });
    $('wzNumSave').addEventListener('click', saveNumericInput);
    $('cmtForm').addEventListener('submit', submitComment);

    // MY 탭 대시보드 — 카드·아이콘 버튼·공지·설정이 각자 정확한 화면으로 이동한다
    $('mySettings').addEventListener('click', function () { if (hasProfileNow()) openProfile(); else openLoginModal(); });
    on($('myCodeCopy'), 'click', function () { commCopyFriendCode(); });
    on($('myInviteCopy'), 'click', function () { commCopyInviteLink(); });
    $('myAva').addEventListener('click', function () { if (hasProfileNow()) openProfile(); else openLoginModal(); });
    $('myCardFix').addEventListener('click', function () { openSubView('myfix'); });
    $('myCardCmt').addEventListener('click', function () { openSubView('mycmt'); });
    $('myCardFav').addEventListener('click', openFavListFromMy);
    $('myActFix').addEventListener('click', quickMeasure);
    $('myActLive').addEventListener('click', openLiveDemo);
    $('myActFav').addEventListener('click', openFavListFromMy);
    on($('myActFriends'), 'click', function () { myScrollToFriends(); });
    $('myActAsk').addEventListener('click', openAskFromMy);
    $('myMoreFav').addEventListener('click', openFavListFromMy);
    $('myNoticeBtn').addEventListener('click', openNotice);
    // 초록 P · 꾸미기 상점 · 쿠폰 교환소 · 우리 동네 정복률 게이지
    on($('conquestCard'), 'click', openConquestMeasure);
    on($('myOpenShop'), 'click', function () { openShopModal('items'); });
    on($('myOpenCoupon'), 'click', function () { openShopModal('coupon'); });
    on($('shopClose'), 'click', closeShopModal);
    on($('shopBackdrop'), 'click', closeShopModal);
    on($('shopTabItems'), 'click', function () { setShopTab('items'); });
    on($('shopTabCoupon'), 'click', function () { setShopTab('coupon'); });
    // 7일 출석 도장판 · 주간 3칸 미션 (MY 탭 + 꾸미기 상점 진입점)
    on($('myAttBtn'), 'click', function () { ptsAttend(); });
    on($('shopAttBtn'), 'click', function () { ptsAttend(); });
    on($('myWeeklyClaim'), 'click', function () { ptsClaimWeekly(); });
    // 공지 모달
    $('nmClose').addEventListener('click', closeNotice);
    $('nmBackdrop').addEventListener('click', closeNotice);
    $('nmOk').addEventListener('click', closeNotice);

    // 하단 5탭 바 · 프로필 · 로그인
    document.querySelectorAll('#tabbar .btab[data-btab]').forEach(function (b) {
      b.addEventListener('click', function () { handleBottomTab(b.getAttribute('data-btab')); });
    });
    $('pmClose').addEventListener('click', closeProfile);
    $('pmBackdrop').addEventListener('click', closeProfile);
    on($('pmCodeBtn'), 'click', function () {
      var hint = $('pmCodeHint');
      commCopyFriendCode({ onDone: function (ok) {
        if (!ok || !hint) return;
        hint.textContent = '복사됨 ✓';
        clearTimeout(myCodeHintT);
        myCodeHintT = setTimeout(function () { if (hint) hint.textContent = '복사'; }, 1500);
      } });
    });
    on($('pmCodeFriends'), 'click', goMyFriends);
    $('pmNickSave').addEventListener('click', saveNickname);
    $('pmNick').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveNickname(); } });
    $('pmLogout').addEventListener('click', doLogout);
    $('lmClose').addEventListener('click', closeLoginModal);
    $('lmBackdrop').addEventListener('click', closeLoginModal);
    $('lmTabIn').addEventListener('click', function () { setLoginMode('in'); $('lmMsg').hidden = true; focusLoginField('email'); });
    $('lmTabUp').addEventListener('click', function () { setLoginMode('up'); $('lmMsg').hidden = true; focusLoginField('nick'); });
    ['lmNick', 'lmEmail', 'lmPw'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('input', function () { var m = $('lmMsg'); if (m && !m.hidden && m.classList.contains('err')) m.hidden = true; });
    });
    $('lmForm').addEventListener('submit', submitLogin);

    // 바깥 클릭 닫기 (상호 배타)
    document.addEventListener('pointerdown', function (e) {
      var t = e.target;
      if (searchOpen && !(t.closest && t.closest('#searchWrap'))) closeSearch();
      if (!$('infoPop').hidden && !(t.closest && (t.closest('#infoPop') || t.closest('#infoBtn') || t.closest('#nearInfo')))) setInfoPop(false);
      if (assistOpen && !(t.closest && (t.closest('#assistPanel') || t.closest('#assistBtn')))) closeAssist();
    }, true);

    // 키보드 Escape · 온보딩 좌우 화살표
    document.addEventListener('keydown', function (e) {
      if (GUIDE.obOpen && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === 'ArrowRight') { e.preventDefault(); obGo(GUIDE.obIndex + 1); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); obGo(GUIDE.obIndex - 1); return; }
      }
      if (e.key !== 'Escape') return;
      if (GUIDE.obOpen) { closeOnboarding(); return; }
      if (GUIDE.wnOpen) { closeWhatsNew(); return; }
      if (cmtEdit) { cancelCommentEdit(); return; }
      if (cmtDel) { cancelDeleteComment(); return; }
      if (tkEdit) { cancelTicketEdit(); return; }
      if (tkDel) { cancelDeleteTicket(); return; }
      if (GW.pick) { gwClosePick(true); toast('위치 찍기를 취소했어요'); return; }
      if (!$('gwModal').hidden) { gwCloseModal(); return; }
      if (!$('noticeModal').hidden) { closeNotice(); return; }
      if (!$('loginModal').hidden) { closeLoginModal(); return; }
      if (!$('profileModal').hidden) { closeProfile(); return; }
      if (posMode) { closePosPropose(false); toast('위치 제안을 취소했어요'); return; }
      if (!$('assistTicket').hidden) { $('assistTicket').hidden = true; return; }
      if (assistOpen) { closeAssist(); return; }
      if (!$('infoPop').hidden) { setInfoPop(false); return; }
      if (searchOpen) { closeSearch(); return; }
      if (sheetOpen) closeSheet();
    });

    // 리사이즈 · 회전
    var rsT = 0;
    function onResize() {
      updateTopVar(); updateStageSize();
      if (sheetOpen) applySheetSnap(sheetSnap);
      clearTimeout(rsT);
      rsT = setTimeout(function () {
        if (map && mapReady && map.relayout) { try { map.relayout(); } catch (e) {} }
        scheduleViewport(160);
        updateTopVar();
      }, 160);
    }
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', function () { setTimeout(onResize, 250); });
    /* iOS Safari: 주소창 접힘/펼침은 resize로 잘 안 오고, 키보드가 닫힌 뒤 문서가 살짝 스크롤된 채 남기도 한다.
       visualViewport 변화를 감지해 스크롤 잔상을 되돌리고 시트 높이를 다시 맞춘다. */
    window.addEventListener('scroll', function () {
      if (window.scrollY || (document.documentElement && document.documentElement.scrollTop) || (document.body && document.body.scrollTop)) {
        try { window.scrollTo(0, 0); } catch (e) {}
      }
    }, { passive: true });
    if (window.visualViewport && window.visualViewport.addEventListener) {
      var vvT = 0;
      var onVVChange = function () {
        clearTimeout(vvT);
        vvT = setTimeout(function () {
          if (window.scrollY || (document.documentElement && document.documentElement.scrollTop) || (document.body && document.body.scrollTop)) {
            try { window.scrollTo(0, 0); } catch (e) {}
          }
          updateTopVar();
          if (sheetOpen) applySheetSnap(sheetSnap);
        }, 90);
      };
      window.visualViewport.addEventListener('resize', onVVChange);
      window.visualViewport.addEventListener('scroll', onVVChange);
    }

    // 온라인/오프라인
    function syncOnline() {
      var off = navigator.onLine === false;
      $('offlineBar').hidden = !off;
    }
    window.addEventListener('online', function () { syncOnline(); toast('다시 연결됐어요'); });
    window.addEventListener('offline', function () { syncOnline(); });
    syncOnline();
  }

  /* ─────────── 업데이트 소식(What's New) · 신규 온보딩 가이드 ───────────
     · 순수 localStorage 기반(DB 변경 0).
     · 자동 표시 우선순위: 신규 온보딩 먼저 → What's New. 같은 화면에 팝업 2개는 절대 동시에 띄우지 않는다.
     · ?signal= 공유 링크로 바로 진입하면 자동 팝업을 띄우지 않는다(지도 보기 방해 금지).
     · ?ref= 초대 링크 진입 시에는 What's New 자동 표시를 미룬다. */
  var GUIDE = {
    obOpen: false, wnOpen: false, obIndex: 0, obAuto: false, obSlides: 4,
    obCloseTimer: 0, wnCloseTimer: 0, drag: null,
    urlSignal: false, urlRef: false, scheduled: false, bootChecked: false,
    accountQueuedUid: '', accountTimer: 0, onboardUid: ''
  };
  function guideGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function guideSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function guideSeenVer() { return guideGet(LS.seenVer) || ''; }
  function wnMuted() { return guideGet(LS.wnMute) === '1'; }
  function guideDeviceDone() { return guideGet(LS.obDone) === '1'; }
  function guideUidDone(uid) { return !!(uid && guideGet(LS.obDoneUid + uid) === '1'); }
  function guideCurUid() { return (auth && auth.user && auth.user.id) ? String(auth.user.id) : ''; }
  /* 기존에 앱을 써 본 기록이 있는지 (첫 방문 판정 — 길·보정·댓글·즐겨찾기·프로필 등) */
  function guideHasRecord() {
    try {
      if (favs && Object.keys(favs).length) return true;
      if (profile && (profile.named || profile.nick)) return true;
      var skip = {};
      skip[LS.seenVer] = 1; skip[LS.obDone] = 1;
      skip['kr_invite_ref'] = 1; skip['kr_invite_done'] = 1; skip['kr_seoulped_calls'] = 1; skip['kr_ai_help'] = 1; skip['kr_tk_read'] = 1;
      skip['kr_gw_pace'] = 1; skip['kr_gw_sound'] = 1; skip['kr_gw_notify'] = 1; skip['kr_gw_wxpace'] = 1;
      skip['kr_gw_voice'] = 1; skip['kr_gw_vib'] = 1; skip['kr_gw_quick'] = 1; skip['kr_gw_last'] = 1; skip['kr_gw_ai'] = 1; skip['kr_gw_wx'] = 1;
      skip['kr_walk_stats_v1'] = 1; skip['kr_pinned_signals'] = 1; skip['kr_whats_new_mute'] = 1;
      skip['kr_saved_time_v1'] = 1; skip['kr_mission_v1'] = 1;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf('kr_') !== 0) continue;
        if (skip[k] || k.indexOf(LS.obDoneUid) === 0) continue;
        if (k === LS.favs || k === LS.profile || k === LS.act || k === LS.tickets || k === LS.posProp || k === LS.meta) {
          var v = readJson(k, null);
          if (v == null) continue;
          if (Array.isArray(v)) { if (v.length) return true; continue; }
          if (typeof v === 'object') { if (Object.keys(v).length) return true; continue; }
          return true;
        }
        if (k === 'kr_gw_places' || k === 'kr_gw_routes') {
          var arr = readJson(k, []);
          if (Array.isArray(arr) && arr.length) return true;
          continue;
        }
        // 빈 댓글·제보 캐시(단순 조회로도 생김)는 기록으로 치지 않음
        if (k.indexOf(LS.cmt) === 0 || k.indexOf(LS.reports) === 0) {
          var ca = readJson(k, null);
          if (Array.isArray(ca) && ca.length) return true;
          continue;
        }
        return true;
      }
    } catch (e) {}
    return false;
  }
  function refreshGuideBadges() {
    var unseen = guideSeenVer() !== APP_VERSION && !wnMuted();
    ['myWhatsNewVer', 'ipWhatsNewVer'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.textContent = 'v' + APP_VERSION;
      el.classList.toggle('new', unseen);
    });
    ['myWhatsNew', 'ipWhatsNew'].forEach(function (id) {
      var el = $(id); if (el) el.classList.toggle('unseen', unseen);
    });
    var wv = $('wnVer'); if (wv) wv.textContent = 'v' + APP_VERSION;
  }

  /* ── 업데이트 소식(What's New) ── */
  function renderWhatsNew() {
    var body = $('wnBody'); if (!body) return;
    clearNode(body);
    var latest = CHANGELOG[0] || { items: [] };
    var wv = $('wnVer'); if (wv) wv.textContent = 'v' + APP_VERSION;
    var sub = $('wnSub'); if (sub) sub.textContent = (latest.title ? latest.title + ' · ' : '') + '새로 생긴 기능을 알려 드려요.';
    var list = ce('div', 'wn-list');
    (latest.items || []).forEach(function (it) {
      var card = ce('div', 'wn-item');
      var row = ce('div', 'wn-row');
      var ic = ce('span', 'wn-ico', it.ico || '✨'); ic.setAttribute('aria-hidden', 'true');
      var tx = ce('div', 'wn-txt');
      tx.appendChild(ce('b', 'wn-item-t', it.title));
      if (it.desc) tx.appendChild(ce('p', 'wn-item-d', it.desc));
      row.appendChild(ic); row.appendChild(tx);
      card.appendChild(row);
      if (it.go) {
        var jb = ce('button', 'wn-jump', (it.goLabel || '바로 가기') + ' ›');
        jb.type = 'button'; jb.setAttribute('data-go', it.go);
        card.appendChild(jb);
      }
      list.appendChild(card);
    });
    body.appendChild(list);
    var old = CHANGELOG.slice(1);
    if (old.length) {
      var tg = ce('button', 'wn-old-toggle', '이전 업데이트 ' + old.length + '개 보기 ▾');
      tg.type = 'button'; tg.id = 'wnOldToggle';
      body.appendChild(tg);
      var wrap = ce('div', 'wn-old-wrap'); wrap.id = 'wnOldWrap'; wrap.hidden = true;
      old.forEach(function (ver) {
        var box = ce('div', 'wn-old');
        var hd = ce('div', 'wn-old-head');
        hd.appendChild(ce('span', 'wn-old-ver', 'v' + ver.ver));
        hd.appendChild(ce('b', 'wn-old-title', ver.title || ''));
        box.appendChild(hd);
        (ver.items || []).forEach(function (it) {
          var li = ce('div', 'wn-old-item');
          var oi = ce('span', 'wn-old-ico', it.ico || '•'); oi.setAttribute('aria-hidden', 'true');
          li.appendChild(oi);
          li.appendChild(ce('span', 'wn-old-name', it.title));
          if (it.go) {
            var g = ce('button', 'wn-old-go', it.goLabel || '보기');
            g.type = 'button'; g.setAttribute('data-go', it.go);
            li.appendChild(g);
          }
          box.appendChild(li);
        });
        wrap.appendChild(box);
      });
      body.appendChild(wrap);
    }
    body.scrollTop = 0;
  }
  function guideHideModal(m, timerKey) {
    clearTimeout(GUIDE[timerKey]);
    m.classList.add('closing');
    GUIDE[timerKey] = setTimeout(function () {
      m.hidden = true;
      m.classList.remove('closing');
    }, 190);
  }
  /* ── 업데이트 소식 자동 알림 on/off (kr_whats_new_mute) ──
     · ‘다시 보지 않기’ = 이 버전 본 것으로 저장 + 앞으로 새 버전이 나와도 자동 팝업 안 띄움
     · MY › 업데이트 소식으로 직접 열면 언제든 볼 수 있고, 토글로 자동 알림을 다시 켤 수 있다 */
  function wnSyncAuto() {
    var muted = wnMuted();
    var tg = $('wnAutoToggle');
    if (tg) {
      tg.classList.toggle('on', !muted);
      tg.setAttribute('aria-checked', muted ? 'false' : 'true');
      tg.setAttribute('aria-label', muted ? '자동 알림 켜기' : '자동 알림 끄기');
    }
    var t = $('wnAutoT'); if (t) t.textContent = muted ? '자동 알림 켜기' : '새 업데이트 자동 알림';
    var s = $('wnAutoS'); if (s) s.textContent = muted ? '지금 꺼짐 · 새 버전이 나와도 자동으로 뜨지 않아요' : '켜짐 · 새 버전이 나오면 한 번 알려 드려요';
    var mb = $('wnMute');
    if (mb) { mb.classList.toggle('on', muted); mb.setAttribute('aria-pressed', muted ? 'true' : 'false'); }
  }
  function wnSetMute(mute, silent) {
    guideSet(LS.wnMute, mute ? '1' : '0');
    if (!mute) guideSet(LS.seenVer, APP_VERSION);   // 지금 보고 있는 버전은 본 것으로
    wnSyncAuto();
    refreshGuideBadges();
    if (!silent) toast(mute ? '업데이트 자동 알림을 꺼요 · MY › 업데이트 소식에서 다시 켤 수 있어요' : '새 업데이트가 나오면 자동으로 알려 드려요');
  }
  function openWhatsNew(opts) {
    opts = opts || {};
    var m = $('wnModal'); if (!m) return;
    if (GUIDE.obOpen) closeOnboarding({ mark: false });
    closeTransient('whatsnew');
    clearTimeout(GUIDE.wnCloseTimer);
    renderWhatsNew();
    wnSyncAuto();
    m.classList.remove('closing');
    m.hidden = false;
    GUIDE.wnOpen = true;
    syncModalClass();
    refreshGuideBadges();
  }
  function closeWhatsNew(opts) {
    opts = opts || {};
    var m = $('wnModal'); if (!m || !GUIDE.wnOpen) return;
    GUIDE.wnOpen = false;
    if (opts.mark !== false) guideSet(LS.seenVer, APP_VERSION);
    refreshGuideBadges();
    guideHideModal(m, 'wnCloseTimer');
    syncModalClass();
    if (opts.go) guideRunAction(opts.go);
  }
  function guidePrimaryGo() {
    var it = (CHANGELOG[0] && CHANGELOG[0].items) || [];
    for (var i = 0; i < it.length; i++) if (it[i].go) return it[i].go;
    return '';
  }

  /* ── 신규 온보딩 가이드 (4단계 스와이프 카드) ── */
  function obRender() {
    var track = $('obTrack'); if (!track) return;
    var n = GUIDE.obSlides, idx = Math.max(0, Math.min(n - 1, GUIDE.obIndex));
    GUIDE.obIndex = idx;
    track.style.transform = 'translateX(' + (-idx * 100) + '%)';
    var dots = $('obDots') ? $('obDots').children : [];
    for (var i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i === idx);
    var slides = track.children;
    for (var j = 0; j < slides.length; j++) slides[j].setAttribute('aria-hidden', j === idx ? 'false' : 'true');
    var last = idx >= n - 1;
    var prev = $('obPrev'), next = $('obNext'), browse = $('obBrowse'), start = $('obStart');
    if (prev) prev.hidden = last || idx === 0;
    if (next) next.hidden = last;
    if (browse) browse.hidden = !last;
    if (start) start.hidden = !last;
    var m = $('obModal');
    if (m) {
      var h = m.querySelector('.ob-slide[data-ob="' + idx + '"] h2');
      if (h && h.id) m.setAttribute('aria-labelledby', h.id);
    }
  }
  function obGo(i) {
    var n = GUIDE.obSlides, next = Math.max(0, Math.min(n - 1, i));
    GUIDE.obIndex = next;
    obRender();
  }
  function openOnboarding(opts) {
    opts = opts || {};
    var m = $('obModal'); if (!m) return;
    if (GUIDE.wnOpen) closeWhatsNew({ mark: false });
    closeTransient('onboard');
    clearTimeout(GUIDE.obCloseTimer);
    GUIDE.obIndex = 0; GUIDE.obAuto = !!opts.auto; GUIDE.obOpen = true; GUIDE.drag = null;
    GUIDE.onboardUid = opts.uid ? String(opts.uid) : '';
    m.classList.remove('closing');
    m.hidden = false;
    var track = $('obTrack'); if (track) track.style.transition = '';
    obRender();
    syncModalClass();
    try { m.querySelector('.guide-card').focus({ preventScroll: true }); } catch (e) {}
  }
  function guideOnboardingDoneMark() {
    var uid = guideCurUid() || GUIDE.onboardUid || '';
    guideSet(LS.obDone, '1');
    if (uid) guideSet(LS.obDoneUid + uid, '1');
    GUIDE.onboardUid = '';
    if (!guideHasRecord()) guideSet(LS.seenVer, APP_VERSION);   // 새 사용자에게는 What's New 가 뒤따라 뜨지 않게
    refreshGuideBadges();
  }
  function closeOnboarding(opts) {
    opts = opts || {};
    var m = $('obModal'); if (!m || !GUIDE.obOpen) return;
    GUIDE.obOpen = false; GUIDE.drag = null;
    if (opts.mark !== false) guideOnboardingDoneMark();
    guideHideModal(m, 'obCloseTimer');
    syncModalClass();
    if (opts.go) guideRunAction(opts.go);
  }
  function guideRunAction(go) {
    if (!go) return;
    if (go === 'trips') { gwOpenTripsSheet(); return; }
    if (go === 'my') { handleBottomTab('my'); return; }
    if (go === 'tickets') { openMyTickets(); return; }
    if (go === 'assist') { handleBottomTab('map'); openAssist(); return; }
    if (go === 'map') { handleBottomTab('map'); return; }
  }
  /* 스와이프(포인터 드래그) — 좌우로 밀어 단계 이동 */
  function obDragStart(e) {
    if (!GUIDE.obOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var vp = $('obViewport'), track = $('obTrack');
    if (!vp || !track) return;
    GUIDE.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, lock: '', w: Math.max(1, vp.offsetWidth) };
    try { vp.setPointerCapture(e.pointerId); } catch (err) {}
    track.style.transition = 'none';
  }
  function obDragMove(e) {
    var d = GUIDE.drag;
    if (!d || e.pointerId !== d.id) return;
    var dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.lock) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      d.lock = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }
    if (d.lock !== 'x') return;
    if (e.cancelable) e.preventDefault();
    d.dx = dx;
    var track = $('obTrack'); if (!track) return;
    var edge = (GUIDE.obIndex <= 0 && dx > 0) || (GUIDE.obIndex >= GUIDE.obSlides - 1 && dx < 0);
    var shift = edge ? dx * 0.3 : dx;
    track.style.transform = 'translateX(calc(' + (-GUIDE.obIndex * 100) + '% + ' + shift + 'px))';
  }
  function obDragEnd(e) {
    var d = GUIDE.drag;
    if (!d || e.pointerId !== d.id) return;
    GUIDE.drag = null;
    var track = $('obTrack'); if (track) track.style.transition = '';
    if (d.lock === 'x' && Math.abs(d.dx) > 44) {
      if (d.dx < 0) obGo(GUIDE.obIndex + 1); else obGo(GUIDE.obIndex - 1);
    } else {
      obRender();
    }
  }
  /* 자동 표시: 완전 첫 방문이면 온보딩 먼저, 아니면 기존 사용자에게 What's New 1회 */
  function guideInitUrl() {
    try {
      var s = location.search || '';
      GUIDE.urlSignal = /[?&](?:signal|id)=/.test(s);
      GUIDE.urlRef = /[?&]ref=/.test(s);
    } catch (e) {}
  }
  function guideAnyBlockingModal() {
    return !$('loginModal').hidden || !$('profileModal').hidden || !$('noticeModal').hidden || !$('gwModal').hidden || !!($('shopModal') && !$('shopModal').hidden) || GUIDE.obOpen || GUIDE.wnOpen;
  }
  function guideAutoCheck() {
    if (GUIDE.bootChecked) return;
    GUIDE.bootChecked = true;
    if (GUIDE.urlSignal) return;                                  // ?signal= 공유 링크: 지도 보기 방해 금지
    if (!$('appError').hidden) return;                             // 지도 오류 화면 위에는 띄우지 않음
    if (guideAnyBlockingModal()) return;                           // 다른 모달과 겹치지 않게
    var hasRec = guideHasRecord();
    var deviceDone = guideDeviceDone();
    var seen = guideSeenVer();
    var existing = hasRec || !!seen;                              // 앱 기록이 있거나 이전 버전을 본 적이 있으면 기존 사용자
    if (!deviceDone && !existing) { openOnboarding({ auto: true }); return; }     // ① 완전 첫 방문 → 온보딩 먼저
    if (seen !== APP_VERSION && existing && !GUIDE.urlRef && !wnMuted()) openWhatsNew({ auto: true });   // ② 기존 사용자 (자동 알림을 끈 사람은 건너뜀)
  }
  function guideScheduleAuto() {
    if (GUIDE.scheduled) return;
    GUIDE.scheduled = true;
    guideInitUrl();
    GUIDE.bootChecked = false;
    var tries = 0;
    (function waitReady() {
      var b = $('boot');
      if (b && !b.hidden && tries++ < 100) { setTimeout(waitReady, 80); return; }
      setTimeout(guideAutoCheck, 800);
    })();
  }
  /* 새 로그인 성공 직후: 이 계정이 아직 온보딩을 안 봤으면 1회 보여 준다 */
  function guideMaybeAccountOnboarding(u, delay) {
    if (!u || !u.id) return false;
    var uid = String(u.id);
    if (guideUidDone(uid)) return false;
    if (GUIDE.accountQueuedUid === uid) return true;
    GUIDE.accountQueuedUid = uid;
    clearTimeout(GUIDE.accountTimer);
    GUIDE.accountTimer = setTimeout(function () {
      if (GUIDE.accountQueuedUid !== uid) return;
      GUIDE.accountQueuedUid = '';
      if (guideUidDone(uid)) return;
      openOnboarding({ auto: true, uid: uid });
    }, delay == null ? 420 : delay);
    return true;
  }
  function guideState() {
    var title = '';
    try {
      var cur = document.querySelector('#obTrack .ob-slide[data-ob="' + GUIDE.obIndex + '"] h2');
      if (cur) title = cur.textContent;
    } catch (e) {}
    var uid = guideCurUid();
    return {
      appVersion: APP_VERSION, seenVer: guideSeenVer(), deviceDone: guideDeviceDone(),
      hasRecord: guideHasRecord(), urlSignal: GUIDE.urlSignal, urlRef: GUIDE.urlRef,
      wnOpen: GUIDE.wnOpen, obOpen: GUIDE.obOpen, obIndex: GUIDE.obIndex, obAuto: GUIDE.obAuto, obTitle: title,
      uid: uid, uidDone: uid ? guideUidDone(uid) : false,
      wnVer: $('wnVer') ? $('wnVer').textContent : '',
      wnItemCount: document.querySelectorAll('#wnBody .wn-item').length,
      wnMuted: wnMuted(),
      wnAutoChecked: $('wnAutoToggle') ? $('wnAutoToggle').getAttribute('aria-checked') : '',
      wnAutoLabel: $('wnAutoT') ? $('wnAutoT').textContent : ''
    };
  }
  function guideBindUI() {
    on($('wnOk'), 'click', function () { closeWhatsNew(); });
    on($('wnClose'), 'click', function () { closeWhatsNew(); });
    on($('wnBackdrop'), 'click', function () { closeWhatsNew(); });
    on($('wnGo'), 'click', function () { closeWhatsNew({ go: guidePrimaryGo() }); });
    on($('wnMute'), 'click', function () {
      guideSet(LS.wnMute, '1');
      closeWhatsNew();                       // kr_seen_app_ver = APP_VERSION 저장 + 닫기
      wnSyncAuto(); refreshGuideBadges();
      toast('업데이트 자동 알림을 꺼요 · MY › 업데이트 소식에서 다시 켤 수 있어요');
    });
    on($('wnAutoToggle'), 'click', function () { wnSetMute(!wnMuted()); });
    on($('wnBody'), 'click', function (e) {
      var t = e.target;
      var tg = t && t.closest ? t.closest('#wnOldToggle') : null;
      if (tg) {
        var wrap = $('wnOldWrap'); if (!wrap) return;
        wrap.hidden = !wrap.hidden;
        tg.textContent = wrap.hidden ? ('이전 업데이트 ' + (CHANGELOG.length - 1) + '개 보기 ▾') : '이전 업데이트 접기 ▴';
        return;
      }
      var b = t && t.closest ? t.closest('[data-go]') : null;
      if (!b) return;
      closeWhatsNew({ go: b.getAttribute('data-go') });
    });
    on($('obSkip'), 'click', function () { closeOnboarding(); });
    on($('obBackdrop'), 'click', function () { closeOnboarding(); });
    on($('obPrev'), 'click', function () { obGo(GUIDE.obIndex - 1); });
    on($('obNext'), 'click', function () { obGo(GUIDE.obIndex + 1); });
    on($('obBrowse'), 'click', function () { closeOnboarding({ go: 'map' }); });
    on($('obStart'), 'click', function () { closeOnboarding({ go: 'trips' }); });
    on($('myWhatsNew'), 'click', function () { openWhatsNew(); });
    on($('myOnboard'), 'click', function () { openOnboarding(); });
    on($('ipWhatsNew'), 'click', function () { setInfoPop(false); openWhatsNew(); });
    on($('ipOnboard'), 'click', function () { setInfoPop(false); openOnboarding(); });
    var vp = $('obViewport');
    if (vp) {
      vp.addEventListener('pointerdown', obDragStart);
      vp.addEventListener('pointermove', obDragMove, { passive: false });
      vp.addEventListener('pointerup', obDragEnd);
      vp.addEventListener('pointercancel', obDragEnd);
    }
    refreshGuideBadges();
  }

  /* ─────────── 초록 P 포인트 · 꾸미기 상점 · 우리 동네 정복률 (kr_points_v1 · 100% localStorage · DB 변경 0) ───────────
     · 실제 행동에서만 적립한다(지어낸 포인트 금지): 신호 실측·보정 +10 P(같은 신호 24시간 쿨다운 · 하루 100 P 상한) ·
       현장 제보 +5 P(하루 25 P 상한) · 내 길 첫 안내 +10 P(하루 1회) · 오늘 출석 +5 P(하루 1회) · 3일차 +20 P · 7일차 +50 P(7일 도장판 사이클마다 각 1회) ·
       주간 3칸 미션 올클리어 +30 P(주 1회, kind 'weekly').
     · 꾸미기 상점: 돈 0원 디지털 아이템(스킨·배경·칭호) — 구매·장착 상태도 이 기기에만 저장한다.
     · 쿠폰 교환소는 제휴 준비 중 안내만 한다(가짜 쿠폰 금지). 추후 서버 동기화·제휴 쿠폰으로 확장하기 쉽게 분리해 둔다. */
  var PTS_LS = 'kr_points_v1';
  var PTS_MEASURE_AMT = 10, PTS_COMMENT_AMT = 5, PTS_TRIP_AMT = 10, PTS_STREAK3_AMT = 20, PTS_STREAK7_AMT = 50, PTS_MISSION_AMT = 20;
  var PTS_ATTEND_AMT = 5, PTS_WEEKLY_AMT = 30;
  var PTS_ATT_CYCLE = 7;   // 7일 한 사이클 → 다음 날 새 도장판
  var PTS_COMBO_LS = 'kr_green_combo_v1';
  var PTS_COMBO_MIN_SEC = 5;   // 초록불 5초 이상 남았을 때 통과해야 콤보 인정
  var PTS_DAILY_CAP = { measure: 100, comment: 25 };
  var PTS_MEASURE_CD_MS = 24 * 60 * 60 * 1000;
  var PTS_LEDGER_SHOW = 10, PTS_LEDGER_MAX = 60;
  var PTS_CATS = [
    { id: 'skin', label: '프로필 아바타 · 신호등 스킨', sub: 'MY 아바타에 바로 적용' },
    { id: 'bg', label: 'MY 프로필 카드 배경', sub: '프로필 카드 배경 테마' },
    { id: 'title', label: '동네 기여 칭호 배지', sub: '닉네임 아래 칭호' }
  ];
  var PTS_SHOP = [
    { id: 'skin_default', cat: 'skin', name: '기본 신호등', ico: '🚦', price: 0, desc: '초록 기본 아바타' },
    { id: 'skin_neon', cat: 'skin', name: '네온 민트', ico: '💚', price: 30, desc: '민트빛 네온 글로우 아바타' },
    { id: 'skin_amber', cat: 'skin', name: '레트로 앰버', ico: '🟠', price: 60, desc: '따뜻한 앰버 신호등 아바타' },
    { id: 'skin_gold', cat: 'skin', name: '황금 신호등', ico: '🏆', price: 120, desc: '반짝이는 황금 신호등 아바타' },
    { id: 'bg_default', cat: 'bg', name: '기본 화이트', ico: '⬜', price: 0, desc: '깔끔한 화이트 프로필 카드' },
    { id: 'bg_navy', cat: 'bg', name: '밤하늘 네이비', ico: '🌌', price: 40, desc: '별이 반짝이는 밤하늘 배경' },
    { id: 'bg_snow', cat: 'bg', name: '눈 오는 겨울', ico: '❄️', price: 60, desc: '눈송이가 내리는 겨울 배경' },
    { id: 'bg_blossom', cat: 'bg', name: '벚꽃 핑크', ico: '🌸', price: 60, desc: '벚꽃잎이 흩날리는 봄 배경' },
    { id: 'title_sprout', cat: 'title', name: '신호 새싹', ico: '🌱', price: 0, desc: '🌱 신호 새싹 칭호' },
    { id: 'title_guardian', cat: 'title', name: '동네 신호 수호자', ico: '🛡️', price: 50, desc: '🛡️ 동네 신호 수호자 칭호' },
    { id: 'title_master', cat: 'title', name: '초록불 장인', ico: '🏅', price: 100, desc: '🏅 초록불 장인 칭호' }
  ];
  var PTS_DEFAULT = { skin: 'skin_default', bg: 'bg_default', title: 'title_sprout' };
  var shopUi = { open: false, tab: 'items' };

  function ptsToday() { return walkDayKey(new Date()); }
  function ptsShopById(id) {
    for (var i = 0; i < PTS_SHOP.length; i++) if (PTS_SHOP[i].id === id) return PTS_SHOP[i];
    return null;
  }
  function ptsLoad() {
    var p = readJson(PTS_LS, null);
    if (!p || typeof p !== 'object' || Array.isArray(p)) p = {};
    p.balance = Math.max(0, Math.round(+p.balance || 0));
    p.earned = Math.max(p.balance, Math.round(+p.earned || 0));
    if (!Array.isArray(p.ledger)) p.ledger = [];
    if (!p.dayEarn || typeof p.dayEarn !== 'object' || Array.isArray(p.dayEarn)) p.dayEarn = {};
    if (!p.cooldown || typeof p.cooldown !== 'object' || Array.isArray(p.cooldown)) p.cooldown = {};
    if (!p.owned || typeof p.owned !== 'object' || Array.isArray(p.owned)) p.owned = {};
    if (!p.equipped || typeof p.equipped !== 'object' || Array.isArray(p.equipped)) p.equipped = {};
    if (!p.milestones || typeof p.milestones !== 'object' || Array.isArray(p.milestones)) p.milestones = {};
    if (!p.missionCd || typeof p.missionCd !== 'object' || Array.isArray(p.missionCd)) p.missionCd = {};
    /* 출석 도장판 기록 · 주간 3칸 미션 기록 (모두 이 기기에만 저장) */
    if (!p.att || typeof p.att !== 'object' || Array.isArray(p.att)) p.att = {};
    if (!Array.isArray(p.att.days)) p.att.days = [];
    p.att.days = p.att.days.map(function (d) { return String(d || ''); }).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); });
    p.att.days.sort();
    p.att.days = p.att.days.filter(function (d, i, a) { return i === 0 || d !== a[i - 1]; });
    if (p.att.days.length > 400) p.att.days = p.att.days.slice(-400);
    if (!p.weekly || typeof p.weekly !== 'object' || Array.isArray(p.weekly)) p.weekly = null;
    var today = ptsToday();
    if (p.day !== today) { p.day = today; p.dayEarn = {}; }   // 날짜가 바뀌면 하루 상한만 새로 센다(24시간 쿨다운은 유지)
    ['skin', 'bg', 'title'].forEach(function (cat) {
      var it = ptsShopById(p.equipped[cat]);
      if (!it || it.cat !== cat || (it.price > 0 && !p.owned[it.id])) p.equipped[cat] = PTS_DEFAULT[cat];
    });
    return p;
  }
  function ptsSave(p) { writeJson(PTS_LS, p); }
  function ptsOwned(p, id) { var it = ptsShopById(id); if (!it) return false; return it.price === 0 || !!p.owned[id]; }
  function ptsEquipped(p) {
    return {
      skin: ptsShopById(p.equipped.skin) || ptsShopById(PTS_DEFAULT.skin),
      bg: ptsShopById(p.equipped.bg) || ptsShopById(PTS_DEFAULT.bg),
      title: ptsShopById(p.equipped.title) || ptsShopById(PTS_DEFAULT.title)
    };
  }
  function ptsAdd(p, amt, kind, label, id) {
    amt = Math.round(amt);
    p.balance = Math.max(0, p.balance + amt);
    if (amt > 0) p.earned = Math.max(0, p.earned) + amt;
    p.ledger.unshift({ t: Date.now(), amt: amt, kind: kind || '', label: String(label || '').slice(0, 60), id: id || '' });
    if (p.ledger.length > PTS_LEDGER_MAX) p.ledger.length = PTS_LEDGER_MAX;
  }
  /* 적립 진입점: 쿨다운·하루 상한·1회 보너스를 모두 통과해야만 포인트가 쌓인다 */
  function ptsEarn(kind, label, opts) {
    opts = opts || {};
    var p = ptsLoad(), now = Date.now(), amt = 0;
    if (kind === 'measure') {
      var sid = opts.id ? String(opts.id) : '';
      if (sid && p.cooldown[sid] && (now - p.cooldown[sid]) < PTS_MEASURE_CD_MS) {
        return { ok: false, reason: 'cooldown', amt: 0, msg: '이 신호는 24시간 안에 이미 포인트를 받았어요', balance: p.balance };
      }
      var used = Math.max(0, Math.round(+p.dayEarn.measure || 0));
      if (PTS_DAILY_CAP.measure - used <= 0) {
        return { ok: false, reason: 'daily_cap', amt: 0, msg: '오늘 실측 포인트 상한(' + PTS_DAILY_CAP.measure + ' P)에 도달했어요', balance: p.balance };
      }
      amt = Math.min(PTS_MEASURE_AMT, PTS_DAILY_CAP.measure - used);
      p.dayEarn.measure = used + amt;
      if (sid) p.cooldown[sid] = now;
      var ck = Object.keys(p.cooldown);
      if (ck.length > 200) { ck.sort(function (a, b) { return p.cooldown[a] - p.cooldown[b]; }); for (var ci = 0; ci < ck.length - 200; ci++) delete p.cooldown[ck[ci]]; }
    } else if (kind === 'comment') {
      var cused = Math.max(0, Math.round(+p.dayEarn.comment || 0));
      if (PTS_DAILY_CAP.comment - cused <= 0) {
        return { ok: false, reason: 'daily_cap', amt: 0, msg: '오늘 제보 포인트 상한(' + PTS_DAILY_CAP.comment + ' P)에 도달했어요', balance: p.balance };
      }
      amt = Math.min(PTS_COMMENT_AMT, PTS_DAILY_CAP.comment - cused);
      p.dayEarn.comment = cused + amt;
    } else if (kind === 'trip') {
      if (p.tripDay === p.day) return { ok: false, reason: 'daily_once', amt: 0, balance: p.balance };
      p.tripDay = p.day; amt = PTS_TRIP_AMT;
    } else if (kind === 'attend') {
      /* 오늘 출석 도장 +5 P — 하루 1회. 출석 기록은 kr_points_v1.att.days 에만 쌓인다 */
      var atk = ptsToday();
      if (p.att.days.indexOf(atk) >= 0) return { ok: false, reason: 'daily_once', amt: 0, msg: '오늘 출석은 이미 완료했어요', balance: p.balance };
      p.att.days.push(atk);
      p.att.days.sort();
      if (p.att.days.length > 400) p.att.days = p.att.days.slice(-400);
      p.att.last = atk;
      ptsWeeklyEnsure(p).attend = true;
      amt = PTS_ATTEND_AMT;
      p.dayEarn.attend = Math.max(0, Math.round(+p.dayEarn.attend || 0)) + amt;
    } else if (kind === 'streak3') {
      /* 3일차 보너스 +20 P — 7일 도장판 사이클(1일차 날짜)마다 1회만. opts.id 없으면 옛 방식(평생 1회 m3) */
      var k3 = opts.id ? ('att3:' + String(opts.id)) : 'm3';
      if (p.milestones[k3]) return { ok: false, reason: 'already', amt: 0, balance: p.balance };
      p.milestones[k3] = p.day; amt = PTS_STREAK3_AMT;
      p.dayEarn.streak = Math.max(0, Math.round(+p.dayEarn.streak || 0)) + amt;
    } else if (kind === 'streak7') {
      /* 7일차 보너스 +50 P — 7일 도장판 사이클마다 1회만 */
      var k7 = opts.id ? ('att7:' + String(opts.id)) : 'm7';
      if (p.milestones[k7]) return { ok: false, reason: 'already', amt: 0, balance: p.balance };
      p.milestones[k7] = p.day; amt = PTS_STREAK7_AMT;
      p.dayEarn.streak = Math.max(0, Math.round(+p.dayEarn.streak || 0)) + amt;
    } else if (kind === 'weekly') {
      /* 주간 3칸 미션 올클리어 보너스 +30 P — 월요일 시작 주간 기준, 주 1회만 (kind:'weekly') */
      var ww = ptsWeeklyEnsure(p);
      if (ww.claimed) return { ok: false, reason: 'already', amt: 0, msg: '이번 주 올클리어 보너스는 이미 받았어요', balance: p.balance };
      var wc = ptsWeeklyCompute(p);
      if (!wc.allDone) return { ok: false, reason: 'incomplete', amt: 0, msg: '이번 주 3칸 미션을 모두 채워야 받을 수 있어요', balance: p.balance };
      ww.attend = wc.attend; ww.guide = wc.guide; ww.measure = wc.measure;
      ww.claimed = true; ww.claimedAt = now;
      amt = PTS_WEEKLY_AMT;
      p.dayEarn.weekly = Math.max(0, Math.round(+p.dayEarn.weekly || 0)) + amt;
    } else if (kind === 'mission') {
      /* 확인 전 신호 미니 미션 보너스 +20 P — 하루 1회 상한 · 같은 신호 24시간 쿨다운 */
      if (p.missionDay === p.day) return { ok: false, reason: 'daily_once', amt: 0, msg: '오늘 확인 전 신호 미션 보너스는 이미 받았어요', balance: p.balance };
      var mid = opts.id ? String(opts.id) : '';
      if (mid && p.missionCd[mid] && (now - p.missionCd[mid]) < PTS_MEASURE_CD_MS) {
        return { ok: false, reason: 'cooldown', amt: 0, msg: '이 신호는 24시간 안에 이미 미션 보너스를 받았어요', balance: p.balance };
      }
      amt = PTS_MISSION_AMT;
      p.missionDay = p.day;
      p.dayEarn.mission = Math.max(0, Math.round(+p.dayEarn.mission || 0)) + amt;
      if (mid) {
        p.missionCd[mid] = now;
        var mk = Object.keys(p.missionCd);
        if (mk.length > 200) { mk.sort(function (a, b) { return p.missionCd[a] - p.missionCd[b]; }); for (var mi = 0; mi < mk.length - 200; mi++) delete p.missionCd[mk[mi]]; }
      }
    } else return { ok: false, reason: 'unknown', amt: 0, balance: p.balance };
    if (kind === 'measure') { var wm = ptsWeeklyEnsure(p); if (wm) wm.measure = true; }   // 주간 3칸 미션 ③ 신호 실측·보정 1회
    ptsAdd(p, amt, kind, label, opts.id);
    ptsSave(p);
    if (sheetMode === 'my') renderPointsCard();
    if (shopUi.open && !$('shopModal').hidden) renderAttendUI();
    return { ok: true, amt: amt, balance: p.balance };
  }

  /* ─────────── 7일 출석 도장판 (kr_points_v1.att.days · 100% localStorage) ───────────
     · 도장은 「오늘 출석하고 +5 P 받기」 버튼을 누른 날에만 찍힌다(하루 1회).
     · 7칸 한 사이클: 3일차에 +20 P, 7일차에 +50 P(사이클마다 각 1회 · 중복 지급 불가).
     · 7칸을 다 채우면 다음 날은 새 7일 판이 되어 1칸부터 다시 찍힌다. 하루를 건너뛰면 판이 새로 시작된다. */
  function ptsDayShift(key, delta) {
    var p = String(key || '').split('-');
    if (p.length !== 3) return key;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    d.setDate(d.getDate() + delta);
    return walkDayKey(d);
  }
  function ptsDayStartMs(key) {
    var p = String(key || '').split('-');
    if (p.length !== 3) return 0;
    return new Date(+p[0], +p[1] - 1, +p[2]).getTime();
  }
  function ptsAttState(p) {
    p = p || ptsLoad();
    var set = {};
    (p.att.days || []).forEach(function (d) { set[String(d)] = 1; });
    var today = ptsToday();
    var attendedToday = !!set[today];
    /* 연속 출석 일수: 오늘 찍었으면 오늘부터, 아직이면 어제부터 거슬러 센다 */
    var cur = attendedToday ? today : ptsDayShift(today, -1);
    var run = 0;
    while (set[cur] && run < 100000) { run++; cur = ptsDayShift(cur, -1); }
    var filled, slotToday;
    if (attendedToday) {
      filled = ((run - 1) % PTS_ATT_CYCLE) + 1;   // 1..7 (오늘 찍은 칸)
      slotToday = filled;
    } else {
      filled = run % PTS_ATT_CYCLE;                // 0..6 (지금까지 찍힌 칸)
      slotToday = filled + 1;                      // 오늘 찍을 칸 (1..7)
    }
    var slot1 = ptsDayShift(today, -(attendedToday ? (filled - 1) : filled));
    return { attendedToday: attendedToday, run: run, filled: filled, slotToday: slotToday, cycleStart: slot1 };
  }
  function renderAttendBoard(box, st) {
    if (!box) return;
    clearNode(box);
    for (var i = 1; i <= PTS_ATT_CYCLE; i++) {
      var state = i <= st.filled ? 'done' : ((!st.attendedToday && i === st.slotToday) ? 'today' : 'todo');
      var slot = ce('div', 'att-slot' + ((i === 3 || i === 7) ? ' bonus' : ''));
      slot.setAttribute('data-day', String(i));
      slot.setAttribute('data-state', state);
      slot.setAttribute('role', 'listitem');
      var lab = i === 3 ? '+20 P' : (i === 7 ? '+50 P' : i + '일');
      slot.setAttribute('aria-label', i + '일차 ' + (state === 'done' ? '출석 완료' : (state === 'today' ? '오늘 도장 찍을 칸' : '미출석')) + (i === 3 ? ' · 3일차 보너스 +20 P' : (i === 7 ? ' · 7일차 보너스 +50 P' : '')));
      slot.appendChild(ce('span', 'att-day', state === 'done' ? '✓' : String(i)));
      slot.appendChild(ce('span', 'att-lab', lab));
      box.appendChild(slot);
    }
  }
  function renderAttendUI() {
    var p = ptsLoad(), st = ptsAttState(p);
    var streakTxt = '연속 ' + st.run + '일';
    var btnTxt = st.attendedToday ? '오늘 출석 완료 ✓' : '오늘 출석하고 +5 P 받기';
    if ($('myAttendCard')) {
      renderAttendBoard($('myAttBoard'), st);
      setText($('myAttStreak'), streakTxt);
      var sub;
      if (st.attendedToday) {
        if (st.filled === PTS_ATT_CYCLE) sub = '7일 사이클 완성! 다음 출석부터 새 도장판이 시작돼요';
        else sub = '오늘 출석 완료 · 내일 출석하면 ' + (st.run + 1) + '일째 · 3일 +20 P · 7일 +50 P';
      } else sub = '매일 한 번 출석하고 초록 P를 받아요 · 3일 +20 P · 7일 +50 P';
      setText($('myAttSub'), sub);
      var b = $('myAttBtn');
      if (b) { b.disabled = st.attendedToday; b.classList.toggle('done', st.attendedToday); b.textContent = btnTxt; }
    }
    if ($('shopAttCard')) {
      renderAttendBoard($('shopAttBoard'), st);
      setText($('shopAttStreak'), streakTxt);
      var sb = $('shopAttBtn');
      if (sb) { sb.disabled = st.attendedToday; sb.classList.toggle('done', st.attendedToday); sb.textContent = btnTxt; }
    }
  }
  /* 오늘 출석 버튼: 도장 + +5 P, 3일차 +20 P · 7일차 +50 P 보너스 동반 지급(중복 불가) */
  function ptsAttend() {
    var p = ptsLoad(), st = ptsAttState(p);
    if (st.attendedToday) {
      toast('오늘 출석은 이미 완료했어요 · 내일 다시 도장을 찍어요');
      renderAttendUI();
      return { ok: false, reason: 'daily_once', balance: p.balance };
    }
    var slot = st.slotToday, cycleStart = st.cycleStart;
    var r = ptsEarn('attend', '오늘 출석 체크');
    if (!r.ok) { renderAttendUI(); return r; }
    var parts = ['오늘 출석 도장! +' + r.amt + ' P'];
    if (slot === 3) {
      var r3 = ptsEarn('streak3', '3일차 출석 보너스', { id: cycleStart });
      if (r3.ok) parts.push('3일차 보너스 +' + r3.amt + ' P');
    }
    if (slot === 7) {
      var r7 = ptsEarn('streak7', '7일차 출석 보너스', { id: cycleStart });
      if (r7.ok) parts.push('7일차 보너스 +' + r7.amt + ' P · 7일 사이클 완성!');
    }
    GW._ptsToastAt = Date.now();
    toast(parts.join(' · '), null, 'pts');
    renderAttendUI();
    if (sheetMode === 'my') renderWeeklyCard();
    if (shopUi.open && !$('shopModal').hidden) renderShopModal();
    return { ok: true, amt: r.amt, slot: slot, balance: ptsLoad().balance };
  }

  /* ─────────── 주간 3칸 미션 (월요일 시작 주간 · 올클리어 보너스 +30 P · 주 1회) ───────────
     · ① 출석 체크하기(이번 주 출석 1회) ② 내 길 · 그린 웨이브 안내 1회 ③ 신호 실측·보정 1회.
     · 진행 상태는 실제 기록(출석 att.days · 내 길 안내 walk.byDay.starts · 실측 포인트 내역)에서만 계산한다. */
  function ptsWeeklyEnsure(p) {
    var wk = walkWeekStartKey();
    if (!p.weekly || typeof p.weekly !== 'object' || Array.isArray(p.weekly) || p.weekly.week !== wk) {
      p.weekly = { week: wk, attend: false, guide: false, measure: false, claimed: false, claimedAt: 0 };
    }
    return p.weekly;
  }
  function ptsWeeklyCompute(p) {
    p = p || ptsLoad();
    var wk = walkWeekStartKey(), today = ptsToday();
    var w = (p.weekly && p.weekly.week === wk) ? p.weekly : null;
    var attend = !!(w && w.attend) || (p.att.days || []).some(function (d) { return d >= wk && d <= today; });
    var guide = !!(w && w.guide);
    if (!guide) { try { guide = walkSummary().weekStarts > 0; } catch (e) {} }
    var measure = !!(w && w.measure);
    if (!measure) {
      var startMs = ptsDayStartMs(wk);
      for (var i = 0; i < p.ledger.length; i++) {
        var e = p.ledger[i];
        if (e && e.kind === 'measure' && (+e.amt || 0) > 0 && (+e.t || 0) >= startMs) { measure = true; break; }
      }
    }
    return { week: wk, attend: attend, guide: guide, measure: measure, claimed: !!(w && w.claimed), allDone: attend && guide && measure };
  }
  function ptsWeekRangeText() {
    var wk = walkWeekStartKey(), p = String(wk).split('-');
    var s = p.length === 3 ? new Date(+p[0], +p[1] - 1, +p[2]) : new Date();
    var e = new Date(s.getTime()); e.setDate(e.getDate() + 6);
    function f(d) { return (d.getMonth() + 1) + '.' + d.getDate(); }
    return f(s) + ' ~ ' + f(e);
  }
  function renderWeeklyCard() {
    if (!$('myWeeklyCard')) return;
    var p = ptsLoad(), w = ptsWeeklyCompute(p);
    setText($('myWeekRange'), ptsWeekRangeText());
    var list = $('myWeeklyList');
    if (list) {
      clearNode(list);
      var rows = [
        { k: 'attend', t: '출석 체크하기', s: '이번 주 1회 출석', done: w.attend },
        { k: 'guide', t: '내 길 · 그린 웨이브 안내 1회', s: '출발 안내를 시작하면 완료', done: w.guide },
        { k: 'measure', t: '신호 실측·보정 1회', s: '신호 맞추기로 보정을 마치면 완료', done: w.measure }
      ];
      rows.forEach(function (r) {
        var row = ce('div', 'wk-row' + (r.done ? ' done' : ''));
        row.setAttribute('data-k', r.k);
        row.setAttribute('data-done', r.done ? '1' : '0');
        row.setAttribute('role', 'listitem');
        row.appendChild(ce('span', 'wk-check', r.done ? '✓' : ''));
        var tx = ce('span', 'wk-txt');
        tx.appendChild(ce('b', '', r.t));
        tx.appendChild(ce('small', '', r.s));
        row.appendChild(tx);
        row.appendChild(ce('span', 'wk-state', r.done ? '완료' : '남음'));
        list.appendChild(row);
      });
    }
    var btn = $('myWeeklyClaim');
    if (btn) {
      var can = w.allDone && !w.claimed;
      btn.disabled = !can;
      btn.classList.toggle('on', can);
      btn.classList.toggle('done', w.claimed);
      btn.textContent = w.claimed ? '이번 주 올클리어 완료 ✓' : '올클리어 보너스 +30 P 받기';
    }
    var left = 3 - (w.attend ? 1 : 0) - (w.guide ? 1 : 0) - (w.measure ? 1 : 0);
    setText($('myWeekHint'), w.claimed ? '이번 주 보너스 받음 · 다음 주 월요일에 새 미션이 열려요' : (w.allDone ? '3칸 모두 완료! 올클리어 보너스를 받아 가세요' : left + '칸 남았어요 · 3칸 모두 채우면 보너스가 열려요'));
  }
  function ptsClaimWeekly() {
    var r = ptsEarn('weekly', '주간 3칸 미션 올클리어 보너스');
    if (r.ok) {
      GW._ptsToastAt = Date.now();
      toast('주간 3칸 미션 올클리어! +' + r.amt + ' P', null, 'pts');
    } else if (r.msg) toast(r.msg, null, 'info');
    renderWeeklyCard();
    return r;
  }
  /* 내 길 안내 시작 → 주간 미션 ② 완료 기록 */
  function pointsWeeklyGuide() {
    var p = ptsLoad(), w = ptsWeeklyEnsure(p);
    if (w.guide) return false;
    w.guide = true;
    ptsSave(p);
    if (sheetMode === 'my') renderWeeklyCard();
    return true;
  }
  /* 내 길 첫 안내 완료 보너스(하루 1회) — gwStartGuidance → walkAddStart 에서 호출 */
  function pointsTripBonus() {
    var r = ptsEarn('trip', '내 길 첫 안내');
    if (r.ok) { GW._ptsToastAt = Date.now(); toast('+' + r.amt + ' P · 내 길 첫 안내 완료!', null, 'pts'); }
    return r;
  }

  /* ── 꾸미기 상점: 구매 · 장착 · 해제 (즉시 반영) ── */
  function ptsBuyItem(id) {
    var item = ptsShopById(id); if (!item) return false;
    var p = ptsLoad();
    if (ptsOwned(p, id)) return ptsEquipItem(id);
    if (p.balance < item.price) {
      toast('포인트가 부족해요 · ' + (item.price - p.balance) + ' P 더 필요해요 · 신호 실측 +' + PTS_MEASURE_AMT + ' P부터 모아 보세요', null, 'info');
      return false;
    }
    p.owned[id] = Date.now();
    ptsAdd(p, -item.price, 'buy', item.name + ' 구매', id);   // ptsAdd 가 잔액에서 차감한다
    p.equipped[item.cat] = id;   // 구매 즉시 장착
    ptsSave(p);
    toast('‘' + item.name + '’ 구매 완료 · 바로 장착했어요', null, 'pts');
    ptsApplyLook();
    if (shopUi.open && !$('shopModal').hidden) renderShopModal();
    if (sheetMode === 'my') renderPointsCard();
    return true;
  }
  function ptsEquipItem(id) {
    var item = ptsShopById(id); if (!item) return false;
    var p = ptsLoad();
    if (!ptsOwned(p, id)) { toast('먼저 상점에서 구매해 주세요', null, 'info'); return false; }
    p.equipped[item.cat] = id; ptsSave(p);
    toast('‘' + item.name + '’ 장착 완료');
    ptsApplyLook();
    if (shopUi.open && !$('shopModal').hidden) renderShopModal();
    if (sheetMode === 'my') renderPointsCard();
    return true;
  }
  function ptsUnequipCat(cat) {
    if (!PTS_DEFAULT[cat]) return false;
    var p = ptsLoad();
    if (p.equipped[cat] === PTS_DEFAULT[cat]) return false;
    p.equipped[cat] = PTS_DEFAULT[cat]; ptsSave(p);
    toast('기본으로 되돌렸어요');
    ptsApplyLook();
    if (shopUi.open && !$('shopModal').hidden) renderShopModal();
    if (sheetMode === 'my') renderPointsCard();
    return true;
  }
  /* 장착한 스킨·배경·칭호를 MY 프로필 카드·프로필 모달 아바타·상점 미리보기에 바로 반영 */
  function ptsApplyLook() {
    var p = ptsLoad(), eq = ptsEquipped(p);
    var head = $('myHead'); if (head) head.setAttribute('data-bg', eq.bg.id);
    var ava = $('myAva'); if (ava) ava.setAttribute('data-skin', eq.skin.id);
    var tb = $('myTitleBadge');
    if (tb) { tb.textContent = eq.title.ico + ' ' + eq.title.name; tb.setAttribute('data-title', eq.title.id); }
    var pmA = $('pmAvatar'); if (pmA) pmA.setAttribute('data-skin', eq.skin.id);
    var pv = $('shopPvCard'); if (pv) pv.setAttribute('data-bg', eq.bg.id);
    var pvA = $('shopPvAva');
    if (pvA) { pvA.setAttribute('data-skin', eq.skin.id); pvA.textContent = String(profileNickNow() || '나').slice(0, 1) || '나'; }
    var pvT = $('shopPvTitle'); if (pvT) { pvT.textContent = eq.title.ico + ' ' + eq.title.name; pvT.setAttribute('data-title', eq.title.id); }
    var pvN = $('shopPvNick'); if (pvN) pvN.textContent = (profileNickNow() || '내 프로필') + '님';
    return eq;
  }
  function renderPointsCard() {
    if (!$('myPointsCard')) return;
    var p = ptsLoad(), eq = ptsEquipped(p);
    setText($('myPtsBal'), fmtN(p.balance));
    var mEarn = Math.max(0, Math.round(+p.dayEarn.measure || 0));
    var cEarn = Math.max(0, Math.round(+p.dayEarn.comment || 0));
    var msEarn = Math.max(0, Math.round(+p.dayEarn.mission || 0));
    var atEarn = Math.max(0, Math.round(+p.dayEarn.attend || 0));
    var stEarn = Math.max(0, Math.round(+p.dayEarn.streak || 0));
    var wkEarn = Math.max(0, Math.round(+p.dayEarn.weekly || 0));
    var tEarn = (p.tripDay === p.day) ? PTS_TRIP_AMT : 0;
    setText($('myPtsSub'), '오늘 +' + fmtN(mEarn + cEarn + msEarn + tEarn + atEarn + stEarn + wkEarn) + ' P · 실측 ' + fmtN(mEarn) + '/' + PTS_DAILY_CAP.measure + ' · 제보 ' + fmtN(cEarn) + '/' + PTS_DAILY_CAP.comment + (msEarn > 0 ? ' · 미션 +' + fmtN(msEarn) : '') + (atEarn > 0 ? ' · 출석 +' + fmtN(atEarn) : '') + (stEarn > 0 ? ' · 연속 보너스 +' + fmtN(stEarn) : '') + (wkEarn > 0 ? ' · 주간 +' + fmtN(wkEarn) : ''));
    setText($('myPtsEquipped'), '장착 중 · ' + eq.skin.ico + ' ' + eq.skin.name + ' · ' + eq.bg.ico + ' ' + eq.bg.name + ' · ' + eq.title.ico + ' ' + eq.title.name);
    renderAttendUI();
    renderWeeklyCard();
    var box = $('myPtsLedger'); if (!box) return;
    clearNode(box);
    var rows = (p.ledger || []).slice(0, PTS_LEDGER_SHOW);
    if (!rows.length) { box.appendChild(ce('div', 'mp-led-empty', '아직 포인트 내역이 없어요 · 신호를 실측하면 +' + PTS_MEASURE_AMT + ' P부터 쌓여요.')); return; }
    rows.forEach(function (e) {
      var amt = Math.round(+e.amt || 0);
      var row = ce('div', 'mp-led');
      row.setAttribute('data-kind', e.kind || '');
      row.appendChild(ce('span', 'mp-led-l', e.label || (e.kind === 'buy' ? '상점 구매' : '포인트')));
      row.appendChild(ce('span', 'mp-led-w', fmtWhen(e.t || Date.now())));
      row.appendChild(ce('b', 'mp-led-a' + (amt < 0 ? ' minus' : ''), (amt > 0 ? '+' : (amt < 0 ? '-' : '')) + fmtN(Math.abs(amt)) + ' P'));
      box.appendChild(row);
    });
  }

  /* ── 상점 모달 (꾸미기 상점 | 쿠폰 교환소 제휴 준비 중) ── */
  function openShopModal(tab) {
    var m = $('shopModal'); if (!m) return;
    closeTransient('shop');
    shopUi.open = true;
    shopUi.tab = tab === 'coupon' ? 'coupon' : 'items';
    m.hidden = false;
    syncModalClass();
    renderShopModal();
  }
  function closeShopModal() {
    var m = $('shopModal'); if (!m || m.hidden) return;
    m.hidden = true; shopUi.open = false;
    syncModalClass();
    if (sheetMode === 'my') renderPointsCard();
  }
  function setShopTab(tab) {
    shopUi.tab = tab === 'coupon' ? 'coupon' : 'items';
    renderShopModal();
  }
  function renderShopModal() {
    var m = $('shopModal'); if (!m || m.hidden) return;
    var p = ptsLoad(), eq = ptsEquipped(p);
    renderAttendUI();   // 상점 모달 진입점: 7일 출석 도장판
    setText($('shopBal'), fmtN(p.balance));
    setText($('shopTitle'), shopUi.tab === 'coupon' ? '쿠폰 교환소' : '꾸미기 상점');
    $('shopTabItems').classList.toggle('on', shopUi.tab === 'items');
    $('shopTabItems').setAttribute('aria-selected', shopUi.tab === 'items' ? 'true' : 'false');
    $('shopTabCoupon').classList.toggle('on', shopUi.tab === 'coupon');
    $('shopTabCoupon').setAttribute('aria-selected', shopUi.tab === 'coupon' ? 'true' : 'false');
    ptsApplyLook();
    var body = $('shopBody'); if (!body) return;
    clearNode(body);
    body.scrollTop = 0;
    if (shopUi.tab === 'coupon') { renderShopCoupon(body); return; }
    PTS_CATS.forEach(function (cat) {
      var g = ce('section', 'sp-group');
      g.setAttribute('data-cat', cat.id);
      var h = ce('div', 'sp-group-t');
      h.appendChild(document.createTextNode(cat.label));
      h.appendChild(ce('span', '', cat.sub));
      g.appendChild(h);
      PTS_SHOP.forEach(function (it) {
        if (it.cat !== cat.id) return;
        var owned = ptsOwned(p, it.id);
        var on = p.equipped[it.cat] === it.id;
        var row = ce('div', 'sp-item' + (on ? ' on' : ''));
        row.setAttribute('data-item', it.id);
        row.setAttribute('data-owned', owned ? '1' : '0');
        row.setAttribute('data-equipped', on ? '1' : '0');
        var ic = ce('span', 'sp-ico', it.ico); ic.setAttribute('aria-hidden', 'true');
        row.appendChild(ic);
        var tx = ce('span', 'sp-txt');
        tx.appendChild(ce('b', '', it.name));
        tx.appendChild(ce('small', '', it.desc));
        row.appendChild(tx);
        var act = ce('span', 'sp-act');
        var btn = null;
        if (on && it.id !== PTS_DEFAULT[it.cat]) {
          act.appendChild(ce('span', 'sp-on', '장착 중'));
          btn = ce('button', 'sp-btn ghost', '해제');
          btn.type = 'button';
          btn.setAttribute('data-buy', it.id);
          btn.addEventListener('click', function () { ptsUnequipCat(it.cat); });
        } else if (on) {
          act.appendChild(ce('span', 'sp-on', '장착 중'));
        } else if (owned) {
          btn = ce('button', 'sp-btn off', '장착');
          btn.type = 'button';
          btn.setAttribute('data-buy', it.id);
          btn.addEventListener('click', function () { ptsEquipItem(it.id); });
        } else {
          var short = p.balance < it.price;
          btn = ce('button', 'sp-btn' + (short ? ' short' : ''), '구매 ' + fmtN(it.price) + 'P');
          btn.type = 'button';
          btn.setAttribute('data-buy', it.id);
          btn.setAttribute('aria-label', it.name + ' 구매 · ' + it.price + ' P');
          btn.addEventListener('click', function () { ptsBuyItem(it.id); });
        }
        if (btn) act.appendChild(btn);
        row.appendChild(act);
        g.appendChild(row);
      });
      body.appendChild(g);
    });
  }
  /* 쿠폰 교환소: 가짜 쿠폰 없이 준비 중임을 정직하게 안내한다 */
  function renderShopCoupon(body) {
    var box = ce('div', 'sp-coupon');
    box.id = 'shopCouponBox';
    box.appendChild(ce('span', 'sp-coupon-badge', '제휴 준비 중'));
    box.appendChild(ce('h3', '', '쿠폰 교환소는 아직 준비 중이에요'));
    box.appendChild(ce('p', '', '추후 지역·브랜드 제휴 및 광고 수익이 생기면 실물 기프티콘 교환이 열려요. 지금은 꾸미기 아이템으로 먼저 즐겨 주세요!'));
    var ul = ce('ul', '');
    ['지금 있는 것 — 초록 P로 바로 쓰는 꾸미기 아이템(스킨·배경·칭호)',
      '준비 중인 것 — 지역·브랜드 제휴와 광고 수익이 생기면 실물 기프티콘 교환',
      '약속 — 아직 없는 쿠폰은 절대 만들지 않아요 · 현재 교환 가능한 쿠폰 0종'].forEach(function (t) { ul.appendChild(ce('li', '', t)); });
    box.appendChild(ul);
    box.appendChild(ce('div', 'sp-coupon-note', '지금 모은 초록 P는 그대로 쌓여 있고, 쿠폰 교환소가 열리면 그대로 쓸 수 있어요.'));
    var go = ce('button', 'mp-btn primary', '꾸미기 상점 둘러보기');
    go.type = 'button';
    go.id = 'shopCouponGoItems';
    go.addEventListener('click', function () { setShopTab('items'); });
    box.appendChild(go);
    body.appendChild(box);
  }

  /* ── 우리 동네 정복률: 지금 지도에 불러온 시군구 샤드의 신호(보행신호 대상) 중 실측·실시간으로 확인된 비율 ── */
  function conquestStats() {
    var codes = [];
    desiredCodes.forEach(function (c) { if (shardCache.has(c)) codes.push(c); });
    if (!codes.length && focusCode && shardCache.has(focusCode)) codes = [focusCode];
    var total = 0, confirmed = 0, byCode = {};
    codes.forEach(function (code) {
      var sh = shardCache.get(code); if (!sh || !sh.items) return;
      var t = 0, cf = 0;
      for (var i = 0; i < sh.items.length; i++) {
        var it = sh.items[i];
        if (!(it.timer || it.locked)) continue;   // 보행신호 확인 대상만(‘신호 정보 없음’ 지점은 제외)
        t++;
        var stt = itemState(it);
        if (stt === 'measured' || stt === 'live') cf++;
      }
      byCode[code] = { total: t, confirmed: cf };
      total += t; confirmed += cf;
    });
    var used = codes.filter(function (c) { return byCode[c] && byCode[c].total > 0; });
    var primary = '';
    if (focusCode && byCode[focusCode] && byCode[focusCode].total) primary = focusCode;
    if (!primary) { var best = 0; used.forEach(function (c) { if (byCode[c].total > best) { best = byCode[c].total; primary = c; } }); }
    if (!primary) primary = focusCode || (codes[0] || '');
    var pct = total > 0 ? (confirmed / total * 100) : 0;
    return { codes: used, total: total, confirmed: confirmed, pct: pct, primary: primary, others: Math.max(0, used.length - 1) };
  }
  function updateConquestGauge() {
    var card = $('conquestCard'); if (!card) return;
    var c = conquestStats();
    var r = c.primary ? REGION_BY_CODE[c.primary] : null;
    var name = r ? regionCleanLabel(r) : '우리 동네';
    if (c.others > 0) name += ' 외 ' + c.others + '개 지역';
    var unit = $('conquestPctUnit');
    var bar = $('conquestBar');
    var wrap = $('conquestBarWrap');
    if (c.total > 0) {
      var pctTxt = c.pct.toFixed(1);
      setText($('conquestRegion'), name);
      setText($('conquestPct'), pctTxt);
      if (unit) unit.hidden = false;
      setText($('conquestSub'), '신호 ' + fmtN(c.confirmed) + '곳 확인됨 · 전체 ' + fmtN(c.total) + '곳');
      if (bar) bar.style.width = Math.max(c.confirmed > 0 ? 1.5 : 0, Math.min(100, c.pct)).toFixed(1) + '%';
      if (wrap) wrap.setAttribute('aria-valuenow', pctTxt);
      card.setAttribute('data-code', c.primary || '');
      card.setAttribute('data-pct', pctTxt);
    } else {
      setText($('conquestRegion'), r ? name : '우리 동네 정복률');
      setText($('conquestPct'), '—');
      if (unit) unit.hidden = true;
      setText($('conquestSub'), r ? '지역 신호를 불러오는 중이에요' : '지도를 확대하면 동네 정복률이 보여요');
      if (bar) bar.style.width = '0%';
      if (wrap) wrap.setAttribute('aria-valuenow', '0');
      card.setAttribute('data-code', c.primary || '');
      card.setAttribute('data-pct', '');
    }
    updateMissionCard();   // 정복률과 같은 샤드·좌표 기준으로 오늘의 확인 전 신호 미션 카드를 갱신
    renderWorstBoards();   // 같은 로드된 샤드 기준으로 극악 신호등 성적표 TOP 5 갱신
  }
  /* ─────────── 우리 동네 극악 신호등 성적표 (TOP 5 · 지금 불러온 샤드의 보행신호 빨강 대기 기준) ───────────
     · conquestStats() 와 같은 ‘지금 메모리에 불러온 샤드’(desiredCodes ∩ shardCache + focusCode)만 본다.
     · 보행신호(timer 또는 locked)만 대상 · 차량신호(vehicleLive) 제외 · 빨강 초는 getCfg(it).red 그대로(가짜 숫자 0).
     · 정렬: 빨강 내림차순 → 같은 값이면 이름·ID 순. 상위 5곳. */
  function worstBoardStats() {
    var codes = [];
    desiredCodes.forEach(function (c) { if (shardCache.has(c)) codes.push(c); });
    if (focusCode && shardCache.has(focusCode) && codes.indexOf(focusCode) < 0) codes.push(focusCode);
    var all = [], seen = {}, byCode = {};
    codes.forEach(function (code) {
      var sh = shardCache.get(code); if (!sh || !sh.items) return;
      var cnt = 0;
      for (var i = 0; i < sh.items.length; i++) {
        var it = sh.items[i];
        if (seen[it.id]) continue;
        if (it.vehicleLive) continue;               // 자동차 신호는 보행신호가 아니다
        if (!(it.timer || it.locked)) continue;     // 보행신호(timer)만
        var cfg = getCfg(it);
        var red = Math.round(cfg.red || 0);
        if (!(red > 0)) continue;
        seen[it.id] = 1; cnt++;
        var b = gwBadgeOf(it);
        all.push({
          it: it, id: it.id, title: it.title || it.road || '횡단보도', road: it.road || '', region: it.region || '',
          red: red, green: Math.round(cfg.green || 0), cls: b.cls, badge: b.label, state: itemState(it)
        });
      }
      byCode[code] = cnt;
    });
    all.sort(function (a, b) {
      if (b.red !== a.red) return b.red - a.red;
      var ta = String(a.title), tb = String(b.title);
      if (ta !== tb) return ta < tb ? -1 : 1;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    });
    var primary = '';
    if (focusCode && byCode[focusCode]) primary = focusCode;
    if (!primary) { var best = 0; codes.forEach(function (c) { if (byCode[c] > best) { best = byCode[c]; primary = c; } }); }
    if (!primary) primary = focusCode || (codes[0] || '');
    var r = primary ? REGION_BY_CODE[primary] : null;
    var regionName = r ? regionCleanLabel(r) : '';
    var others = 0;
    codes.forEach(function (c) { if (c !== primary) others++; });
    if (others > 0) regionName += (regionName ? ' 외 ' : '') + others + '개 지역';
    return { codes: codes, total: all.length, top: all.slice(0, 5), primary: primary, region: regionName };
  }
  function worstShareText(w) {
    if (!w) return '';
    var nm = String(w.title || '이 횡단보도').replace(/\s+/g, ' ').trim().slice(0, 24);
    var tail = /신호등/.test(nm) ? '' : ' 신호등';
    return nm + tail + ' 빨강 ' + w.red + '초 실화냐… 초록불 지도에서 확인';
  }
  function renderWorstBoards() {
    var hosts = [$('worstNation'), $('worstNear')];
    if (!hosts[0] && !hosts[1]) return;
    var st = worstBoardStats();
    hosts.forEach(function (host) {
      if (!host) return;
      clearNode(host);
      host.setAttribute('data-total', String(st.total));
      var card = ce('section', 'worst'); card.id = host.id + 'Card';
      var head = ce('div', 'wr-head');
      head.appendChild(ce('b', 'wr-title', '🔥 우리 동네 극악 신호등 TOP 5'));
      head.appendChild(ce('span', 'wr-region', st.region || '지금 불러온 지역'));
      card.appendChild(head);
      if (!st.top.length) {
        card.appendChild(ce('p', 'wr-empty', '지도를 동네 쪽으로 확대해 신호를 불러오면 빨강 대기가 가장 긴 보행신호 5곳을 뽑아 드려요.'));
        host.appendChild(card);
        return;
      }
      var ol = ce('ol', 'wr-list'); ol.setAttribute('role', 'list');
      st.top.forEach(function (w, i) {
        var li = ce('li', 'wr-row');
        li.setAttribute('data-id', w.id); li.setAttribute('data-rank', String(i + 1)); li.setAttribute('data-red', String(w.red));
        var main = ce('button', 'wr-main'); main.type = 'button'; main.setAttribute('data-worst-open', w.id);
        main.setAttribute('aria-label', (i + 1) + '위 ' + w.title + ' · 빨강 ' + w.red + '초 · ' + w.badge + ' · 신호 상세 열기');
        main.appendChild(ce('span', 'wr-rank' + (i < 3 ? ' top' : ''), (i + 1) + '위'));
        var tx = ce('span', 'wr-tx');
        var nm = ce('b', 'wr-name', w.title);
        tx.appendChild(nm);
        tx.appendChild(ce('span', 'wr-meta', '빨강 ' + w.red + '초 · 초록 ' + w.green + '초'));
        main.appendChild(tx);
        main.appendChild(ce('span', 'gw-badge ' + w.cls, w.badge));
        li.appendChild(main);
        var sh = ce('button', 'wr-share', '공유'); sh.type = 'button'; sh.setAttribute('data-worst-share', w.id);
        sh.setAttribute('aria-label', w.title + ' 빨강 ' + w.red + '초 한 줄 공유 문구 복사');
        li.appendChild(sh);
        ol.appendChild(li);
      });
      card.appendChild(ol);
      card.appendChild(ce('p', 'wr-note', '지금 불러온 지역의 보행신호 빨강 주기 기준 · 공공데이터 예시값과 주민 실측·실시간 값을 그대로 표시해요. 실제 횡단 전 신호등을 꼭 눈으로 확인하세요.'));
      host.appendChild(card);
    });
  }
  function onWorstBoardClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var sh = t.closest('[data-worst-share]');
    if (sh) {
      var id1 = sh.getAttribute('data-worst-share'), w = null;
      worstBoardStats().top.forEach(function (x) { if (x.id === id1) w = x; });
      if (!w) { toast('성적표를 다시 불러왔어요 · 한 번 더 눌러 주세요'); return; }
      copyText(worstShareText(w), function (ok) {
        toast(ok ? '한 줄 문구를 복사했어요 · 어디든 붙여넣어 공유해 보세요' : '복사하지 못했어요');
      });
      return;
    }
    var op = t.closest('[data-worst-open]');
    if (!op) return;
    var id2 = op.getAttribute('data-worst-open');
    if (itemById[id2]) selectItem(id2, { pan: true, snap: 'mid' });
    else openSignalById(id2, { snap: 'mid' });
  }
  /* 정복률 게이지를 누르면 안내 + 측정 탭 유도 */
  function openConquestMeasure() {
    quickMeasure();
    toast('아직 확인 전인 신호를 재 주면 +10 P와 함께 동네 정복률이 올라가요!', null, 'info');
  }

  /* ─────────── 오늘의 보행 리포트 & 연속 출석 (kr_walk_stats_v1 · 100% localStorage) ───────────
     · 지어낸 숫자 없음: 앱을 연 날(스트릭) · 내 길 안내 시작 횟수 · 안내로 아낀 대기(추정) · 초록불 통과만 누적한다.
     · 서버로 아무것도 보내지 않는다(DB 변경 0). */
  function walkLoad() {
    var o = readJson(LS.walk, null);
    if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
    if (!Array.isArray(o.days)) o.days = [];
    if (!o.byDay || typeof o.byDay !== 'object' || Array.isArray(o.byDay)) o.byDay = {};
    return o;
  }
  function walkSave(o) { writeJson(LS.walk, o); }
  function walkDayKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function walkTodayKey() { return walkDayKey(new Date()); }
  function walkDayRec(o, k) {
    var r = o.byDay[k];
    if (!r || typeof r !== 'object') { r = {}; o.byDay[k] = r; }
    r.starts = Math.max(0, Math.round(+r.starts || 0));
    r.savedSec = Math.max(0, Math.round(+r.savedSec || 0));
    r.passed = Math.max(0, Math.round(+r.passed || 0));
    return r;
  }
  function walkRecordVisit() {
    var o = walkLoad(), k = walkTodayKey();
    if (o.days.indexOf(k) < 0) {
      o.days.push(k); o.days.sort();
      if (o.days.length > 400) o.days = o.days.slice(-400);
    }
    walkDayRec(o, k);
    walkSave(o);
    /* 연속 출석 보너스(3일 +20 P · 7일 +50 P)는 v2027.01.06 부터 MY 탭 「7일 출석 도장판」 버튼으로 받는다(하루 1회 · 중복 불가). */
  }
  function walkStreak(o) {
    var set = {};
    (o.days || []).forEach(function (d) { if (d) set[String(d)] = 1; });
    var cur = new Date(); cur.setHours(12, 0, 0, 0);
    var k = walkDayKey(cur);
    if (!set[k]) { cur.setDate(cur.getDate() - 1); k = walkDayKey(cur); if (!set[k]) return 0; }
    var n = 0;
    while (set[k] && n < 1000) { n++; cur.setDate(cur.getDate() - 1); k = walkDayKey(cur); }
    return n;
  }
  function walkWeekStartKey() {
    var d = new Date(); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));   // 월요일 시작
    return walkDayKey(d);
  }
  function walkSummary() {
    var o = walkLoad(), ws = walkWeekStartKey(), tk = walkTodayKey();
    var weekStarts = 0, totalSaved = 0, totalPassed = 0;
    Object.keys(o.byDay).forEach(function (k) {
      var r = o.byDay[k] || {};
      if (k >= ws) weekStarts += Math.max(0, Math.round(+r.starts || 0));
      totalSaved += Math.max(0, Math.round(+r.savedSec || 0));
      totalPassed += Math.max(0, Math.round(+r.passed || 0));
    });
    var today = o.byDay[tk] || { starts: 0, savedSec: 0, passed: 0 };
    return {
      streak: walkStreak(o), weekStarts: weekStarts, savedSec: totalSaved, passed: totalPassed,
      todayStarts: Math.max(0, Math.round(+today.starts || 0)),
      todaySavedSec: Math.max(0, Math.round(+today.savedSec || 0)),
      todayPassed: Math.max(0, Math.round(+today.passed || 0)),
      activity: weekStarts + totalSaved + totalPassed, today: tk
    };
  }
  function walkAddStart(savedWaitSec) {
    var o = walkLoad(), r = walkDayRec(o, walkTodayKey());
    r.starts += 1;
    var s = Math.max(0, Math.round(+savedWaitSec || 0));
    if (s > 0) r.savedSec += s;
    walkSave(o);
    pointsTripBonus();   // 내 길 첫 안내 완료 +10 P (하루 1회)
    pointsWeeklyGuide(); // 주간 3칸 미션 ② 내 길 · 그린 웨이브 안내 1회
    walkRefreshUI();
  }
  function walkAddSaved(savedWaitSec) {
    var s = Math.max(0, Math.round(+savedWaitSec || 0));
    if (s <= 0) return;
    var o = walkLoad(), r = walkDayRec(o, walkTodayKey());
    r.savedSec += s;
    walkSave(o);
    walkRefreshUI();
  }
  function walkAddPassed() {
    var o = walkLoad(), r = walkDayRec(o, walkTodayKey());
    r.passed += 1;
    walkSave(o);
    walkRefreshUI();
  }
  function walkRefreshUI() { if (sheetMode === 'my') renderWalkReport(); }
  function renderWalkReport() {
    if (!$('myWalkReportCard')) return;
    var s = walkSummary();
    setText($('myWalkStreak'), '연속 ' + s.streak + '일');
    setText($('myWalkStarts'), fmtN(s.weekStarts) + '회');
    setText($('myWalkSaved'), '약 ' + fmtN(s.todaySavedSec) + '초');
    setText($('myWalkPassed'), fmtN(s.todayPassed) + '회');
    var empty = s.activity === 0;
    var em = $('myWalkEmpty'); if (em) em.hidden = !empty;
  }

  /* ─────────── 신호등에서 아낀 시간 (kr_saved_time_v1 · 100% localStorage · 지어낸 숫자 0) ───────────
     · ① 그린 웨이브 출발 안내(guide): 안내를 보지 않고 지금 출발했을 때보다 줄인 대기 — 실제 신호 예측값의 차이(초)
       ② 초록불 맞춤 통과(pass): 안내 중 초록불로 통과한 신호 1곳 = 그 신호 빨강 길이의 절반(평균 대기)을 아낀 것으로 추정
     · 기록이 없으면 0초(가짜 기본값 없음) → “첫 길 안내 후 자동 계산돼요”.
     · 서버로 아무것도 보내지 않는다(DB 변경 0) · 집 좌표·실명·닉네임 없음. */
  var SAVED_LS = 'kr_saved_time_v1';
  var savedCardState = { canvas: null };
  function savedTimeLoad() {
    var o = readJson(SAVED_LS, null);
    if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
    if (!o.byDay || typeof o.byDay !== 'object' || Array.isArray(o.byDay)) o.byDay = {};
    return o;
  }
  function savedTimeSave(o) { writeJson(SAVED_LS, o); }
  function savedDayRec(o, k) {
    var r = o.byDay[k];
    if (!r || typeof r !== 'object') { r = {}; o.byDay[k] = r; }
    r.sec = Math.max(0, Math.round(+r.sec || 0));
    r.guideSec = Math.max(0, Math.round(+r.guideSec || 0));
    r.passSec = Math.max(0, Math.round(+r.passSec || 0));
    r.guide = Math.max(0, Math.round(+r.guide || 0));
    r.pass = Math.max(0, Math.round(+r.pass || 0));
    return r;
  }
  /* 아낀 시간 누적: kind 'guide'(출발 안내) | 'pass'(초록불 통과 추정) */
  function savedTimeAdd(sec, kind) {
    sec = Math.round(+sec || 0);
    if (!(sec > 0)) return 0;
    var o = savedTimeLoad(), r = savedDayRec(o, walkTodayKey());
    r.sec += sec;
    if (kind === 'pass') { r.pass += 1; r.passSec += sec; }
    else { r.guide += 1; r.guideSec += sec; }
    savedTimeSave(o);
    savedRefreshUI();
    return sec;
  }
  /* 초록불 통과 1곳의 아낀 대기 추정 = 그 신호 빨강 길이의 절반(평균 대기) */
  function savedPassEstimate(it) {
    try {
      var c = getCfg(it);
      return Math.max(1, Math.round((+c.red || 0) / 2));
    } catch (e) { return 0; }
  }
  function savedTimeSummary() {
    var o = savedTimeLoad(), ws = walkWeekStartKey(), tk = walkTodayKey();
    var weekSec = 0, weekGuide = 0, weekPass = 0, totalSec = 0, days = 0;
    Object.keys(o.byDay).forEach(function (k) {
      var r = o.byDay[k] || {}, s = Math.max(0, Math.round(+r.sec || 0));
      totalSec += s; if (s > 0) days++;
      if (k >= ws) { weekSec += s; weekGuide += Math.max(0, Math.round(+r.guide || 0)); weekPass += Math.max(0, Math.round(+r.pass || 0)); }
    });
    var t = o.byDay[tk] || {};
    return {
      weekSec: weekSec, weekGuide: weekGuide, weekPass: weekPass, totalSec: totalSec, days: days,
      todaySec: Math.max(0, Math.round(+t.sec || 0)), has: weekSec > 0 || totalSec > 0,
      weekStart: ws, today: tk
    };
  }
  /* 'N분 M초' (60초 미만은 'M초', 0은 '0초') */
  function savedFmt(sec) {
    sec = Math.max(0, Math.round(+sec || 0));
    if (sec < 60) return sec + '초';
    var m = Math.floor(sec / 60), s = sec % 60;
    if (m >= 60) { var h = Math.floor(m / 60); m = m % 60; return h + '시간 ' + (m ? m + '분 ' : '') + (s ? s + '초' : ''); }
    return m + '분 ' + s + '초';
  }
  function savedWeekRangeText() {
    var s = savedTimeSummary();
    var p = String(s.weekStart || '').split('-');
    var start = (p.length === 3) ? new Date(+p[0], +p[1] - 1, +p[2]) : new Date();
    var end = new Date(start.getTime()); end.setDate(end.getDate() + 6);
    function f(d) { return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()); }
    return f(start) + ' ~ ' + f(end);
  }
  function renderSavedReport() {
    if (!$('mySavedCard')) return;
    var s = savedTimeSummary();
    setText($('mySavedWeek'), s.has ? savedFmt(s.weekSec) : '0초');
    setText($('mySavedSub'), s.has
      ? ('오늘 ' + savedFmt(s.todaySec) + ' · 출발 안내 ' + fmtN(s.weekGuide) + '번 · 초록 통과 ' + fmtN(s.weekPass) + '회')
      : '첫 길 안내 후 자동 계산돼요');
    var cb = greenComboLoad();
    setText($('mySavedCombo'), cb.best > 0 ? ('🔥 최고 ' + cb.best + '연속 초록 · 대기 없이 연달아 통과') : '🔥 최고 0연속 초록 · 아직 기록 없음');
    var empty = $('mySavedEmpty'); if (empty) empty.hidden = s.has;
    var acts = $('mySavedActs'); if (acts) acts.hidden = !s.has;
    var card = $('mySavedCard'); if (card) card.setAttribute('data-has', s.has ? '1' : '0');
  }
  function savedRefreshUI() { renderSavedReport(); }

  /* ─────────── 연속 초록불 콤보 (kr_green_combo_v1 · 100% localStorage · 지어낸 기록 0) ───────────
     · 내 길 · 그린 웨이브 안내 중 「대기 없이 초록불(≥5초 남음) 통과」가 이어질 때만 현재 연속 수(cur)가 1씩 늘어난다.
     · 빨강·점멸에서 기다렸거나 초록이 5초 미만이면 연속이 끊긴다(cur=0). 최고 기록(best)은 내려가지 않는다.
     · 2연속 이상이면 HUD 배지·토스트로 「N연속 초록불!」을 보여 준다. 서버로는 아무것도 보내지 않는다. */
  function greenComboLoad() {
    var c = readJson(PTS_COMBO_LS, null);
    if (!c || typeof c !== 'object' || Array.isArray(c)) c = {};
    c.best = Math.max(0, Math.round(+c.best || 0));
    c.cur = Math.max(0, Math.round(+c.cur || 0));
    c.at = Math.max(0, Math.round(+c.at || 0));
    return c;
  }
  function greenComboSave(c) { writeJson(PTS_COMBO_LS, c); }
  function gwComboPaintHud() {
    var c = greenComboLoad();
    var el = $('nhCombo');
    if (!el) return;
    var show = !!(GW.nav && c.cur >= 2);
    el.hidden = !show;
    if (show) {
      el.textContent = '🔥 ' + c.cur + '연속 초록불!';
      el.setAttribute('data-n', String(c.cur));
    }
    var cue = $('nhCue');
    if (cue && show) cue.hidden = true;   // 콤보 배지가 보일 땐 큐 문구를 잠시 숨겨 한 줄을 지킨다
  }
  function greenComboCount(remainSec) {
    var c = greenComboLoad();
    var sec = +remainSec || 0;
    if (sec >= PTS_COMBO_MIN_SEC) c.cur += 1;
    else c.cur = 0;
    if (c.cur > c.best) c.best = c.cur;
    c.at = Date.now();
    greenComboSave(c);
    if (c.cur >= 2) {
      GW._comboToastAt = Date.now();
      toast('🔥 ' + c.cur + '연속 초록불! · 대기 없이 통과했어요', null, 'pts');
    }
    gwComboPaintHud();
    renderSavedReport();
    return c;
  }
  function greenComboBreak() {
    var c = greenComboLoad();
    if (c.cur > 0) { c.cur = 0; c.at = Date.now(); greenComboSave(c); }
    gwComboPaintHud();
    return c;
  }
  function greenComboReset() {
    var c = greenComboLoad();
    c.cur = 0; c.at = Date.now();
    greenComboSave(c);
    gwComboPaintHud();
    return c;
  }

  /* ── 아낀 시간 한 장 공유 카드 (canvas 1080×1350 → PNG · Web Share API · 개인정보 0) ── */
  function savedCardDraw(cv) {
    var W = 1080, H = 1350;
    cv.width = W; cv.height = H;
    var g = cv.getContext('2d');
    if (!g) return cv;
    var s = savedTimeSummary();
    var fam = '"Pretendard","Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","Malgun Gothic",sans-serif';
    function rr(x, y, w, h, r) {
      g.beginPath();
      g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
      g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
      g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
    }
    function font(w, size) { g.font = w + ' ' + size + 'px ' + fam; }
    var bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#04140E'); bg.addColorStop(.55, '#06281B'); bg.addColorStop(1, '#0A3A25');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    var gl = g.createRadialGradient(W * .5, H * .45, 30, W * .5, H * .45, 640);
    gl.addColorStop(0, 'rgba(43,245,143,.28)'); gl.addColorStop(1, 'rgba(43,245,143,0)');
    g.fillStyle = gl; g.fillRect(0, 0, W, H);
    /* 장식: 신호등 3등 (초록만 켜짐) */
    rr(W - 158, 86, 88, 232, 44); g.fillStyle = 'rgba(255,255,255,.07)'; g.fill();
    g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 3; g.stroke();
    g.beginPath(); g.arc(W - 114, 132, 22, 0, Math.PI * 2); g.fillStyle = 'rgba(255,92,92,.22)'; g.fill();
    g.beginPath(); g.arc(W - 114, 202, 22, 0, Math.PI * 2); g.fillStyle = 'rgba(255,176,32,.22)'; g.fill();
    var gn = g.createRadialGradient(W - 114, 272, 2, W - 114, 272, 34);
    gn.addColorStop(0, '#B9FFDA'); gn.addColorStop(.55, '#2BF58F'); gn.addColorStop(1, 'rgba(43,245,143,0)');
    g.beginPath(); g.arc(W - 114, 272, 34, 0, Math.PI * 2); g.fillStyle = gn; g.fill();
    g.beginPath(); g.arc(W - 114, 272, 22, 0, Math.PI * 2); g.fillStyle = '#2BF58F'; g.fill();
    /* 상단 브랜드 */
    g.beginPath(); g.arc(96, 118, 15, 0, Math.PI * 2); g.fillStyle = '#2BF58F'; g.fill();
    font('800', 38); g.fillStyle = '#E9FBF1'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillText('초록불 지도', 126, 120);
    font('700', 28); g.fillStyle = 'rgba(159,223,193,.9)'; g.textAlign = 'right';
    g.fillText('이번 주 아낀 시간', W - 192, 120);
    /* 라벨 */
    font('700', 44); g.fillStyle = '#9FDFC1'; g.textAlign = 'left';
    g.fillText('초록불에 딱 맞춰 건넌 시간', 84, 372);
    /* 초대형 숫자 */
    var big = savedFmt(s.weekSec);
    var size = 196;
    do { font('900', size); if (g.measureText(big).width <= 912) break; size -= 8; } while (size > 72);
    g.fillStyle = '#FFFFFF'; g.textBaseline = 'alphabetic';
    g.fillText(big, 76, 590);
    /* 구분선 */
    g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(84, 660, W - 168, 3);
    /* 통계 3칸 */
    var stats = [
      ['출발 안내', fmtN(s.weekGuide) + '번'],
      ['초록불 통과', fmtN(s.weekPass) + '회'],
      ['오늘', savedFmt(s.todaySec)]
    ];
    var colW = (W - 168) / 3;
    stats.forEach(function (st, i) {
      var x = 84 + colW * i;
      font('800', i === 2 ? 54 : 62); g.fillStyle = '#E9FBF1'; g.textAlign = 'left';
      g.fillText(st[1], x, 786);
      font('600', 30); g.fillStyle = 'rgba(159,223,193,.9)';
      g.fillText(st[0], x, 838);
    });
    /* 장식: 횡단보도 띠 (빈 공간을 채우는 은은한 도로 모티프) */
    g.fillStyle = 'rgba(255,255,255,.045)'; g.fillRect(0, 892, W, 84);
    g.fillStyle = 'rgba(255,255,255,.10)';
    for (var bi = 0; bi < 7; bi++) g.fillRect(96 + bi * 132, 904, 62, 60);
    /* 하단 */
    rr(84, 1010, W - 168, 2, 1); g.fillStyle = 'rgba(255,255,255,.1)'; g.fill();
    font('700', 34); g.fillStyle = '#E9FBF1'; g.textAlign = 'left';
    g.fillText('그린 웨이브 출발 안내 · 초록불 맞춤 통과로 아낀 대기', 84, 1096);
    font('500', 28); g.fillStyle = 'rgba(159,223,193,.78)';
    g.fillText('실제 신호 주기 예측값 기반 추정 · 이 기기 기록만', 84, 1152);
    g.fillText(savedWeekRangeText(), 84, 1204);
    font('700', 30); g.fillStyle = '#2BF58F'; g.textAlign = 'right';
    g.fillText('전국 보행신호 지도', W - 84, 1236);
    return cv;
  }
  function savedCardEnsureCanvas() {
    var cv = document.createElement('canvas');
    savedCardDraw(cv);
    savedCardState.canvas = cv;
    return cv;
  }
  function savedCardFileName() {
    var s = savedTimeSummary();
    return '초록불지도-아낀시간-' + String(s.weekStart || walkTodayKey()).replace(/-/g, '') + '.png';
  }
  function savedCardDownload() {
    var cv = savedCardState.canvas || savedCardEnsureCanvas();
    try {
      var a = document.createElement('a');
      a.href = cv.toDataURL('image/png');
      a.download = savedCardFileName();
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { try { if (a.parentNode) a.parentNode.removeChild(a); } catch (e) {} }, 80);
      return true;
    } catch (e) { return false; }
  }
  function openSavedCardModal() {
    var m = $('savedCardModal'); if (!m) return false;
    closeTransient('savedcard');
    var cv = savedCardEnsureCanvas();
    var img = $('scmImg');
    try { if (img) img.src = cv.toDataURL('image/png'); } catch (e) {}
    var s = savedTimeSummary();
    setText($('scmSub'), s.has
      ? ('이번 주 ' + savedFmt(s.weekSec) + ' · 출발 안내 ' + fmtN(s.weekGuide) + '번 · 초록 통과 ' + fmtN(s.weekPass) + '회')
      : '아직 기록이 없어요 · 첫 길 안내 후 자동 계산돼요');
    var canShare = !!(typeof navigator !== 'undefined' && navigator.share && typeof File !== 'undefined' && typeof Blob !== 'undefined');
    setText($('scmNote'), canShare
      ? '공유를 누르면 카드 이미지를 바로 보낼 수 있어요 · 위치·닉네임 같은 개인정보는 담기지 않아요.'
      : '이 브라우저는 바로 공유가 안 될 수 있어요 · 이미지를 저장한 뒤 갤러리·메신저에서 공유해 주세요. 위치·닉네임 같은 개인정보는 담기지 않아요.');
    m.hidden = false;
    syncModalClass();
    return true;
  }
  function closeSavedCardModal() {
    var m = $('savedCardModal'); if (!m || m.hidden) return;
    m.hidden = true;
    syncModalClass();
  }
  function savedCardShare() {
    var cv = savedCardState.canvas || savedCardEnsureCanvas();
    var s = savedTimeSummary();
    var name = savedCardFileName();
    var note = $('scmNote');
    var canShare = !!(typeof navigator !== 'undefined' && navigator.share && cv.toBlob);
    function fallback(msg) {
      var ok = savedCardDownload();
      if (note) note.textContent = msg + ' · ' + (ok ? '대신 카드 이미지를 이 기기에 저장했어요. 갤러리·메신저에서 공유해 주세요.' : '카드를 길게 눌러 이미지로 저장한 뒤 공유해 주세요.');
      toast(ok ? '이 브라우저는 바로 공유가 안 돼요 · 대신 이미지를 저장했어요' : '공유를 지원하지 않아요 · 이미지를 저장한 뒤 공유해 주세요', null, 'info');
      return false;
    }
    if (!canShare) return fallback('이 브라우저는 공유 기능을 지원하지 않아요');
    cv.toBlob(function (blob) {
      if (!blob) return fallback('카드 이미지를 만들지 못했어요');
      var file = null;
      try { file = new File([blob], name, { type: 'image/png' }); } catch (e) { file = null; }
      var data = { title: '초록불 지도 · 이번 주 아낀 시간', text: '이번 주 초록불에서 ' + savedFmt(s.weekSec) + ' 아꼈어요 · 초록불 지도' };
      var withFile = false;
      if (file) {
        try { withFile = !navigator.canShare || navigator.canShare({ files: [file] }); } catch (e) { withFile = false; }
      }
      if (file && withFile) data.files = [file];
      else if (file) return fallback('이 기기는 이미지 파일 공유를 지원하지 않아요');
      try {
        Promise.resolve(navigator.share(data)).then(function () {
          if (note) note.textContent = '공유했어요 · 위치·닉네임 같은 개인정보는 담기지 않았어요';
        }).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          fallback('공유를 열지 못했어요');
        });
      } catch (e) { fallback('공유를 열지 못했어요'); }
    });
  }

  /* ─────────── 우리 동네 ‘확인 전 신호’ 미니 미션 (kr_mission_v1 · 초록 P +20 P 하루 1회) ───────────
     · 근처 로드된 샤드에서 아직 확인 전(예시값 — 실측·실시간 아님)인 보행신호 1곳을 오늘의 미션으로 고른다.
     · 그 신호를 실제로 보정 완료하면 kr_points_v1 에 미션 보너스 +20 P(하루 1회 · 같은 신호 24시간 쿨다운).
     · 이미 오늘 완료했으면 완료 ✓ 로 보여 주고, 근처에 확인 전 신호가 없으면 카드를 숨긴다. */
  var MISSION_REWARD = PTS_MISSION_AMT;
  function missionLoad() {
    var o = readJson(LS.mission, null);
    if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
    return o;
  }
  function missionSave(o) { writeJson(LS.mission, o); }
  function missionCandidates() {
    var codes = [];
    desiredCodes.forEach(function (c) { if (shardCache.has(c)) codes.push(c); });
    if (focusCode && shardCache.has(focusCode) && codes.indexOf(focusCode) < 0) codes.push(focusCode);
    var out = [], seen = {};
    codes.forEach(function (code) {
      var sh = shardCache.get(code); if (!sh || !sh.items) return;
      for (var i = 0; i < sh.items.length; i++) {
        var it = sh.items[i];
        if (seen[it.id]) continue;
        if (it.locked || !it.timer) continue;          // 보행신호 대상(실측 가능)만
        if (itemState(it) !== 'example') continue;      // 이미 실측·실시간으로 확인된 신호는 제외
        seen[it.id] = 1;
        out.push(it);
      }
    });
    return out;
  }
  function missionPick() {
    var m = missionLoad(), tk = walkTodayKey();
    if (m.day !== tk) { m = { day: tk, targetId: '', done: false, doneAt: 0 }; missionSave(m); }
    if (m.done) {
      var td = m.targetId ? (itemById[m.targetId] || null) : null;
      return { state: 'done', it: td, m: m };
    }
    var cur = m.targetId ? (itemById[m.targetId] || null) : null;
    if (cur && cur.timer && !cur.locked && itemState(cur) === 'example') return { state: 'open', it: cur, m: m };
    var cands = missionCandidates();
    if (!cands.length) return { state: 'none', it: null, m: m };
    var ref = originInfo();
    var best = null, bd = Infinity;
    for (var i = 0; i < cands.length; i++) {
      var d = ref ? haversine(ref.lat, ref.lon, cands[i].lat, cands[i].lon) : i;
      if (d < bd) { bd = d; best = cands[i]; }
    }
    m.targetId = best.id; m.done = false; m.doneAt = 0; missionSave(m);
    return { state: 'open', it: best, m: m };
  }
  function updateMissionCard() {
    var card = $('missionCard'); if (!card) return;
    var res = missionPick();
    if (res.state === 'none') { card.hidden = true; card.setAttribute('data-state', 'none'); return; }
    card.hidden = false;
    var done = res.state === 'done', it = res.it;
    card.setAttribute('data-state', done ? 'done' : 'open');
    card.setAttribute('data-id', it ? it.id : '');
    var name = it ? (it.title || '횡단보도') : '확인 전 신호';
    var r = it ? REGION_BY_CODE[it.region] : null;
    var where = r ? regionCleanLabel(r) : '';
    var distTxt = '';
    var ref = originInfo();
    if (it && ref) distTxt = ' · ' + fmtDist(Math.round(haversine(ref.lat, ref.lon, it.lat, it.lon)));
    setText($('missionTitle'), done ? '오늘 미션 완료 ✓' : '근처 확인 전 신호 1곳 재고 +' + MISSION_REWARD + ' P · 동네 정복률 UP!');
    setText($('missionTarget'), done ? '오늘의 확인 전 신호를 확인했어요' : ('📍 ' + name + (where ? ' · ' + where : '') + distTxt));
    setText($('missionReward'), done ? '받음 ✓' : '+' + MISSION_REWARD + ' P');
    var go = $('missionGo'); if (go) go.hidden = done;
    setText($('missionSub'), done ? '내일 다시 새로운 확인 전 신호로' : '아직 실측 전(예시값)');
    card.setAttribute('aria-label', done ? '오늘의 확인 전 신호 미션 완료' : ('우리 동네 확인 전 신호 미니 미션 · ' + name + ' · 지금 측정하러 가기'));
  }
  function openMissionTarget() {
    var res = missionPick();
    if (res.state !== 'open' || !res.it) { updateMissionCard(); return false; }
    var id = res.it.id;
    if (!itemById[id]) { updateMissionCard(); return false; }
    selectItem(id, { pan: true, snap: 'full' });
    setTab('measure');
    openSheet('full');
    setActiveTab('measure');
    toast('확인 전 신호예요 · 초록·빨강이 바뀌는 순간을 눌러 재 주세요', null, 'info');
    return true;
  }
  /* 실제 보정 완료 시: 아직 확인 전(예시값)이던 신호를 처음 잰 것이면 미션 보너스 +20 P 지급 */
  function missionOnMeasured(it, wasUnconfirmed) {
    if (!it || !wasUnconfirmed) return null;
    var m = missionLoad(), tk = walkTodayKey();
    if (m.day !== tk) m = { day: tk, targetId: '', done: false, doneAt: 0 };
    if (m.done) return null;
    var r = ptsEarn('mission', '확인 전 신호 미션 · ' + (it.title || '신호'), { id: it.id });
    if (r && r.ok) { m.targetId = it.id; m.done = true; m.doneAt = Date.now(); missionSave(m); }
    return r;
  }

  /* ─────────── 자주 건너는 신호 1초 핀 (kr_pinned_signals · 최대 3개 · localStorage) ─────────── */
  var PIN_MAX = 3;
  function pinsLoad() {
    var a = readJson(LS.pins, null);
    if (!Array.isArray(a)) a = [];
    var out = [], seen = {};
    a.forEach(function (p) {
      if (!p || !p.id || seen[p.id] || out.length >= PIN_MAX) return;
      seen[p.id] = 1;
      out.push({ id: String(p.id), title: String(p.title || '신호'), region: String(p.region || ''), lat: +p.lat || 0, lon: +p.lon || 0, addedAt: +p.addedAt || 0 });
    });
    return out;
  }
  function pinsSave(a) { writeJson(LS.pins, (a || []).slice(0, PIN_MAX)); }
  function pinsList() { return pinsLoad(); }
  function pinIsPinned(id) {
    var a = pinsLoad();
    for (var i = 0; i < a.length; i++) if (a[i].id === id) return true;
    return false;
  }
  function updatePinButton(it) {
    var b = $('shPin'), tx = $('shPinTxt');
    if (!b || !it) return;
    var on = pinIsPinned(it.id);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', on ? '지도 상단 고정 해제' : '이 신호를 지도 상단에 고정');
    if (tx) tx.textContent = on ? '고정됨' : '고정';
  }
  function pinSyncUI() {
    var it = selectedId ? itemById[selectedId] : null;
    if (it) updatePinButton(it);
    var bar = $('pinBar');
    if (bar) bar._sig = '';   // gwQuickSync 가 다시 계산
    gwQuickSync(true);
    pinTick(Date.now());
    if (sheetMode === 'my') renderPinsCard();
  }
  function unpinSignal(id) {
    var a = pinsLoad();
    var b = a.filter(function (p) { return p.id !== id; });
    if (b.length === a.length) return false;
    pinsSave(b);
    toast('고정을 해제했어요');
    pinSyncUI();
    return true;
  }
  function togglePin(id) {
    var a = pinsLoad();
    for (var i = 0; i < a.length; i++) if (a[i].id === id) return unpinSignal(id);
    var it = itemById[id];
    if (!it) return false;
    if (a.length >= PIN_MAX) {
      toast('고정은 최대 ' + PIN_MAX + '개까지 할 수 있어요 · 하나를 해제한 뒤 다시 고정해 주세요');
      return false;
    }
    a.push({ id: id, title: it.title || '신호', region: it.region || '', lat: it.lat, lon: it.lon, addedAt: Date.now() });
    pinsSave(a);
    rememberSig(it);
    toast('지도 상단에 고정했어요 · 최대 ' + PIN_MAX + '개');
    pinSyncUI();
    return true;
  }
  /* 고정한 신호의 지금 남은 초: 실시간(서울 보행·울산 차량) / 주민 실측 / 예시를 구분해 돌려준다 */
  function pinViewOf(pin, now) {
    var it = itemById[pin.id];
    var res = { stage: 'none', count: '—', src: 'none', srcLabel: '' };
    if (!it) return res;
    var stt = itemState(it);
    if (it.vehicleLive) {
      var lb = liveBoard(it, now), pkv = liveHighlight(it, now);
      res.count = lb.count;
      res.stage = !pkv ? 'none' : (pkv.state === 'go' ? 'green' : (pkv.state === 'clear' ? 'blink' : 'red'));
      res.src = stt === 'stale' ? 'stale' : 'live';
      res.srcLabel = stt === 'stale' ? '지연' : '실시간';
      return res;
    }
    if (it.pedLive) {
      if (stt === 'idle' && !it.live) { res.stage = 'none'; res.count = '—'; res.src = 'live'; res.srcLabel = '실시간'; return res; }
      var pkp = pedHighlight(it, now);
      res.count = (pkp && pkp.sec != null) ? String(pkp.sec) : '—';
      res.stage = !pkp ? 'none' : (pkp.state === 'go' ? 'green' : (pkp.state === 'clear' ? 'blink' : 'red'));
      res.src = stt === 'stale' ? 'stale' : 'live';
      res.srcLabel = stt === 'stale' ? '지연' : '실시간';
      return res;
    }
    if (!it.timer && !it.locked) {
      res.src = stt === 'measured' ? 'measured' : 'example';
      res.srcLabel = stt === 'measured' ? '실측' : '예시';
      return res;
    }
    var st = stateAt(getCfg(it), now);
    res.stage = st.stage;
    res.count = String(Math.ceil(st.remainMs / 1000));
    if (stt === 'measured') { res.src = 'measured'; res.srcLabel = '실측'; }
    else if (stt === 'demo') { res.src = 'demo'; res.srcLabel = '예시'; }
    else { res.src = 'example'; res.srcLabel = '예시'; }
    return res;
  }
  function pinFillChip(b, pin, now) {
    var v = pinViewOf(pin, now);
    if (b.getAttribute('data-stage') !== v.stage) b.setAttribute('data-stage', v.stage);
    if (b.getAttribute('data-src') !== v.src) b.setAttribute('data-src', v.src);
    var cnt = b.querySelector('.pc-cnt');
    if (cnt && cnt.textContent !== v.count) cnt.textContent = v.count;
    var src = b.querySelector('.pc-src');
    if (src && src.textContent !== v.srcLabel) src.textContent = v.srcLabel;
    var name = b.querySelector('.pc-name');
    if (name && pin.title && name.textContent !== pin.title) name.textContent = pin.title;
    var al = (pin.title || '신호') + ' · ' + (v.count === '—' ? '남은 시간 확인 중' : '남은 초 ' + v.count + '초') + (v.srcLabel ? ' · ' + v.srcLabel : '') + ' · 눌러서 상세 열기';
    if (b._al !== al) { b._al = al; b.setAttribute('aria-label', al); }
  }
  function pinFillRow(row, pin, now) {
    var v = pinViewOf(pin, now);
    if (row.getAttribute('data-stage') !== v.stage) row.setAttribute('data-stage', v.stage);
    if (row.getAttribute('data-src') !== v.src) row.setAttribute('data-src', v.src);
    var cnt = row.querySelector('.mp-cnt');
    if (cnt && cnt.textContent !== v.count) cnt.textContent = v.count;
    var src = row.querySelector('.mp-src');
    if (src && src.textContent !== v.srcLabel) src.textContent = v.srcLabel;
  }
  function pinBarEnsure(pins) {
    var bar = $('pinBar'); if (!bar) return;
    var sig = pins.map(function (p) { return p.id + '|' + (p.title || ''); }).join(',');
    if (bar._sig === sig) return;
    bar._sig = sig;
    clearNode(bar);
    pins.forEach(function (p) {
      var b = ce('button', 'pin-chip');
      b.type = 'button';
      b.setAttribute('data-pin', p.id);
      b.setAttribute('data-stage', 'none');
      var dot = ce('i', 'pc-dot'); dot.setAttribute('aria-hidden', 'true');
      b.appendChild(dot);
      b.appendChild(ce('span', 'pc-name', p.title || '신호'));
      var num = ce('span', 'pc-num');
      num.appendChild(ce('b', 'pc-cnt', '—'));
      num.appendChild(ce('small', '', '초'));
      b.appendChild(num);
      b.appendChild(ce('span', 'pc-src', ''));
      bar.appendChild(b);
      pinFillChip(b, p, Date.now());
    });
  }
  function pinTick(now) {
    var pins = pinsLoad();
    if (!pins.length) return;
    var byId = {};
    pins.forEach(function (p) { byId[p.id] = p; });
    var bar = $('pinBar');
    if (bar && !bar.hidden) {
      var chips = bar.children;
      for (var i = 0; i < chips.length; i++) {
        var p = byId[chips[i].getAttribute('data-pin')];
        if (p) pinFillChip(chips[i], p, now);
      }
    }
    if (sheetMode === 'my') {
      var list = $('myPinsList');
      if (list) {
        var rows = list.querySelectorAll('.mp-row[data-pin]');
        for (var k = 0; k < rows.length; k++) {
          var rp = byId[rows[k].getAttribute('data-pin')];
          if (rp) pinFillRow(rows[k], rp, now);
        }
      }
    }
  }
  function renderPinsCard() {
    var list = $('myPinsList'); if (!list) return;
    var pins = pinsLoad();
    clearNode(list);
    if (!pins.length) {
      list.appendChild(ce('div', 'mp-empty', '아직 고정한 신호가 없어요 · 신호 상세의 📌 고정을 누르면 여기에 모여요.'));
      return;
    }
    pins.forEach(function (p) {
      var row = ce('div', 'mp-row');
      row.setAttribute('data-pin', p.id);
      var main = ce('button', 'mp-main'); main.type = 'button'; main.setAttribute('data-openpin', p.id);
      var dot = ce('i', 'mp-dot'); dot.setAttribute('aria-hidden', 'true'); main.appendChild(dot);
      var tx = ce('span', 'mp-txt');
      tx.appendChild(ce('b', 'mp-title', p.title || '신호'));
      var r = REGION_BY_CODE[p.region];
      tx.appendChild(ce('span', 'mp-sub', r ? regionCleanLabel(r) : '지역 정보 없음'));
      main.appendChild(tx);
      var num = ce('span', 'mp-num'); num.appendChild(ce('b', 'mp-cnt', '—')); num.appendChild(ce('small', '', '초')); main.appendChild(num);
      main.appendChild(ce('span', 'mp-src', ''));
      row.appendChild(main);
      var x = ce('button', 'mp-x', '×'); x.type = 'button'; x.setAttribute('data-unpin', p.id);
      x.setAttribute('aria-label', (p.title || '신호') + ' 고정 해제');
      row.appendChild(x);
      list.appendChild(row);
      pinFillRow(row, p, Date.now());
    });
  }
  function pinEnsureItems() {
    var pins = pinsLoad(); if (!pins.length) return;
    pins.forEach(function (p) {
      if (p.region && REGION_BY_CODE[p.region] && !itemById[p.id]) {
        getShard(p.region).then(function () {
          var it = selectedId ? itemById[selectedId] : null;
          if (it) updatePinButton(it);
          pinTick(Date.now());
          if (sheetMode === 'my') renderPinsCard();
        }).catch(function () {});
      }
    });
  }
  function openPinnedSignal(pin) {
    if (!pin) return;
    var r = pin.region ? REGION_BY_CODE[pin.region] : null;
    if (!itemById[pin.id]) {
      if (!r) { toast('고정한 신호를 불러오지 못했어요'); return; }
      focusCode = pin.region;
      try {
        if (map && mapReady) { map.setLevel(levelForBBox(r)); map.setCenter(new kakao.maps.LatLng(r.center[0], r.center[1])); }
      } catch (e) {}
      scheduleViewport(80);
      getShard(pin.region).then(function () { scheduleViewport(60); }).catch(function () {});
      var tries = 0;
      (function waitPin() {
        if (itemById[pin.id]) { selectItem(pin.id, { pan: true }); return; }
        if (tries++ < 40) setTimeout(waitPin, 100);
        else toast('고정한 신호를 불러오지 못했어요');
      })();
      return;
    }
    try {
      if (r && map && mapReady) { map.setLevel(levelForBBox(r)); map.setCenter(new kakao.maps.LatLng(r.center[0], r.center[1])); }
    } catch (e) {}
    selectItem(pin.id, { pan: true });
  }
  function pinBindUI() {
    on($('pinBar'), 'click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.pin-chip[data-pin]') : null;
      if (!b) return;
      var id = b.getAttribute('data-pin'), pin = null;
      pinsLoad().forEach(function (p) { if (p.id === id) pin = p; });
      if (pin) openPinnedSignal(pin);
    });
    on($('myPinsList'), 'click', function (e) {
      var x = e.target && e.target.closest ? e.target.closest('[data-unpin]') : null;
      if (x) { unpinSignal(x.getAttribute('data-unpin')); return; }
      var m = e.target && e.target.closest ? e.target.closest('[data-openpin]') : null;
      if (!m) return;
      var id = m.getAttribute('data-openpin'), pin = null;
      pinsLoad().forEach(function (p) { if (p.id === id) pin = p; });
      if (pin) openPinnedSignal(pin);
    });
  }

  /* ─────────── 상세 시트 1탭 오류·변동 제보 프리필 (자동 제출 금지 — 사용자가 접수하기를 눌러야 보냄) ─────────── */
  function reportTemplate(kind, it, r) {
    var reg = r ? regionCleanLabel(r) : '';
    var tag = '[' + it.id + (reg ? ' · ' + reg : '') + '] ';
    if (kind === 'none') return tag + '이 자리에 보행신호(횡단보도)가 없어요. 실제: ';
    return tag + '실측 시간이 실제 신호와 달라요. 실제 초록/빨강: ';
  }
  function openReportPrefill(kind) {
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) { toast('먼저 신호를 선택해 주세요'); return false; }
    var type = kind === 'none' ? '신호 위치·누락' : '시간 오차';
    var r = REGION_BY_CODE[it.region] || null;
    var desc = reportTemplate(kind, it, r);
    if (desc.length > 110) desc = desc.slice(0, 108) + '… ';
    openAssist();
    openTicketForm(type, desc);
    var form = $('assistTicket');
    if (form && form.scrollIntoView) { try { form.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    toast(kind === 'none' ? '‘여기 신호 없음’ 문의를 채워 두었어요 · 확인 후 접수하기를 눌러 주세요' : '‘실측이랑 달라요’ 문의를 채워 두었어요 · 확인 후 접수하기를 눌러 주세요');
    return true;
  }

  /* ─────────── 부팅 ─────────── */
  function boot() {
    sheetEl = $('sheet');
    initLiveConfig();
    commCaptureInviteRef();
    loadLocalState();
    walkRecordVisit();
    gwInit();
    pinBindUI();
    bindUI();
    initSheetDrag();
    updateSearchClear();
    setActiveTab('map');
    setHomeSeg('nation');
    openHomeSheet('mid', true);
    updateAssistCtx();
    initCloud();
    updateAuthUI();
    setTimeout(updateTopVar, 80);
    setTimeout(updateTopVar, 500);
    // data.json = { index: <index.json>, shards: { 'eco-legacy.json': …, 'shards/11590.json': … } } 단일 번들
    // (cache: 'no-cache' → ETag 재검증만 하고 바뀌지 않았으면 304로 캐시 본문 재사용)
    fetch('data.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('data ' + r.status); return r.json(); })
      .then(function (bundle) {
        var idx = (bundle && bundle.index) || null;
        if (!idx || !idx.regions) throw new Error('bad data bundle');
        SHARDS = bundle.shards || {};
        INDEX = idx;
        REGIONS = idx.regions || [];
        REGION_BY_CODE = {};
        REGIONS.forEach(function (r) { REGION_BY_CODE[r.code] = r; });
        updateTopVar();
        buildSearchEntries();
        renderRegionChips();
        renderInfoPopover();
        updateNationPane();
        updateNearbyList();
        initMap();
        pinEnsureItems();
        pinTick(Date.now());
        if (sheetMode === 'my') renderPinsCard();
      })
      .catch(function () {
        showAppError('데이터를 불러오지 못했어요. 네트워크 연결을 확인한 뒤 다시 시도해 주세요.');
      });
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(function () { updateTopVar(); });
    }
    $('appErrorRetry').addEventListener('click', function () { location.reload(); });
    $('sheetGrip').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        applySheetSnap(sheetSnap === 'min' ? 'mid' : (sheetSnap === 'mid' ? 'full' : 'min'));
      }
    });
    guideBindUI();
    guideScheduleAuto();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* ═══════════════════════════════════════════════════════════════════
     내 길 · 그린 웨이브(Green Wave) — 보행자 길·최적 출발 시각·가는 길 안내
     · 저장한 집·길·걸음 속도는 이 기기(localStorage)에만 보관한다 (서버 전송 없음)
     · 신호 예측은 기존 신호 계산(stateAt·getCfg·itemState)을 그대로 쓴다
     ═══════════════════════════════════════════════════════════════════ */
  var GW_LS = {
    places: 'kr_gw_places', routes: 'kr_gw_routes', pace: 'kr_gw_pace', sound: 'kr_gw_sound', notify: 'kr_gw_notify',
    wxpace: 'kr_gw_wxpace', voice: 'kr_gw_voice', vib: 'kr_gw_vib', quick: 'kr_gw_quick', last: 'kr_gw_last'
  };
  var GW_PACES = [
    { v: 0.9, label: '느리게' },
    { v: 1.2, label: '보통' },
    { v: 1.5, label: '빠르게' }
  ];
  var GW_PRESETS = [
    { kind: 'home', icon: '🏠', label: '집' },
    { kind: 'school', icon: '🏫', label: '학교' },
    { kind: 'academy', icon: '📚', label: '학원' },
    { kind: 'station', icon: '🚉', label: '역' },
    { kind: 'custom', icon: '📍', label: '' }
  ];
  var GW_WALK = 1.25;       // 직선거리 → 실제 도보 거리 보정
  var GW_MAX_SUGGEST = 6;   // 길 주변 자동 추천 신호 상한
  var GW = {
    places: [], routes: [], pace: 1.2, sound: true, notify: false,
    wxpace: true, voice: true, vib: true, quickFold: false,
    view: 'list', selectedId: null, preview: null,
    draft: null, pick: null,
    countdown: null, nav: null, simPos: null,
    lastTick: 0, notifyHint: '', ready: false,
    weather: null, reports: null, lastRouteId: '',
    voiceLog: [], vibLog: [], aiCache: {},
    _wxBusy: false, _wxFailKey: '', _wxFailAt: 0, _wxLastKey: '', _quickAt: 0, _aiLastAt: 0, _voiceAt: 0
  };
  var gwArmed = { place: '', placeAt: 0, route: '', routeAt: 0 };
  var gwNotifyReqSeq = 0;

  function gwUid(prefix) { return prefix + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e5).toString(36); }
  function gwValidLL(p) { return !!(p && isNum(p.lat) && isNum(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180); }
  function gwIsIOS() { return /iP(hone|ad|od)/.test(String(navigator.userAgent || '')); }

  /* ─────────── 저장(localStorage 전용) ─────────── */
  function gwLoadStorage() {
    var pl = readJson(GW_LS.places, []); GW.places = [];
    if (Array.isArray(pl)) pl.forEach(function (p) {
      if (!p || !gwValidLL(p)) return;
      GW.places.push({ id: p.id || gwUid('p'), kind: p.kind || 'custom', label: String(p.label || '내 장소').slice(0, 16), lat: +p.lat, lon: +p.lon });
    });
    var rt = readJson(GW_LS.routes, []); GW.routes = [];
    if (Array.isArray(rt)) rt.forEach(function (r) {
      if (!r || !gwValidLL(r.origin) || !gwValidLL(r.dest)) return;
      var sigs = [];
      (Array.isArray(r.signals) ? r.signals : []).forEach(function (s) {
        if (s && s.id) sigs.push({ id: String(s.id), title: String(s.title || '횡단보도'), road: String(s.road || ''), lat: +s.lat, lon: +s.lon, region: String(s.region || '') });
      });
      var rec = {
        id: r.id || gwUid('r'), name: String(r.name || '내 길').slice(0, 30),
        origin: { label: String(r.origin.label || '출발'), lat: +r.origin.lat, lon: +r.origin.lon },
        dest: { label: String(r.dest.label || '도착'), lat: +r.dest.lat, lon: +r.dest.lon },
        signals: sigs, updatedAt: r.updatedAt || 0
      };
      var pth = gwReadPath(r.path);
      if (pth) {
        rec.path = pth;
        rec.road = (r.road && isNum(r.road.distM)) ? { src: 'osm-foot', distM: Math.round(+r.road.distM), durSec: Math.round(+r.road.durSec || 0), at: r.road.at || 0 } : { src: 'osm-foot', distM: 0, durSec: 0, at: 0 };
        var alts = gwReadAlts(r.alts);
        if (alts && alts.length > 1) { rec.alts = alts; rec.altIdx = Math.max(0, Math.min(alts.length - 1, Math.round(+r.altIdx || 0))); }
      }
      GW.routes.push(rec);
    });
    var pc = Number(readJson(GW_LS.pace, 1.2)); GW.pace = (pc >= 0.6 && pc <= 2.2) ? pc : 1.2;
    GW.sound = readJson(GW_LS.sound, true) !== false;
    GW.notify = readJson(GW_LS.notify, false) === true;
    GW.wxpace = readJson(GW_LS.wxpace, true) !== false;
    GW.voice = readJson(GW_LS.voice, true) !== false;
    GW.vib = readJson(GW_LS.vib, true) !== false;
    GW.quickFold = readJson(GW_LS.quick, false) === true;
    GW.lastRouteId = String(readJson(GW_LS.last, '') || '');
    GW.ready = true;
  }
  /* 저장 형태로 정리(내부 캐시 필드 제외) — 경로 좌표는 [lat,lon] 5자리 */
  function gwPackSig(s) { return { id: String(s.id), title: String(s.title || '횡단보도'), road: String(s.road || ''), lat: +s.lat, lon: +s.lon, region: String(s.region || '') }; }
  function gwSigCopy(s) { return { id: String(s.id), title: String(s.title || '횡단보도'), road: String(s.road || ''), lat: +s.lat, lon: +s.lon, region: String(s.region || '') }; }
  function gwPackPath(path) {
    if (!path || path.length < 2) return null;
    var out = [];
    for (var i = 0; i < path.length; i++) out.push([+(+path[i][0]).toFixed(5), +(+path[i][1]).toFixed(5)]);
    return out;
  }
  function gwReadPath(a) {
    if (!Array.isArray(a) || a.length < 2) return null;
    var out = [];
    for (var i = 0; i < a.length; i++) {
      var p = a[i];
      if (!Array.isArray(p) || p.length < 2 || !isFinite(+p[0]) || !isFinite(+p[1]) || Math.abs(+p[0]) > 90 || Math.abs(+p[1]) > 180) return null;
      out.push([+p[0], +p[1]]);
    }
    return out;
  }
  function gwReadAlts(a) {
    if (!Array.isArray(a) || a.length < 2) return null;
    var out = [];
    for (var i = 0; i < a.length && out.length < 4; i++) {
      var x = a[i]; if (!x) continue;
      var pth = gwReadPath(x.path); if (!pth) continue;
      var sigs = [];
      (Array.isArray(x.signals) ? x.signals : []).forEach(function (sg) { if (sg && sg.id && isNum(sg.lat) && isNum(sg.lon)) sigs.push(gwSigCopy(sg)); });
      out.push({ label: String(x.label || ('후보 ' + (i + 1))).slice(0, 30), distM: Math.round(+x.distM || 0), durSec: Math.round(+x.durSec || 0), path: pth, signals: sigs });
    }
    return out.length > 1 ? out : null;
  }
  function gwPackRoute(r) {
    var out = { id: r.id, name: r.name, origin: { label: r.origin.label, lat: r.origin.lat, lon: r.origin.lon }, dest: { label: r.dest.label, lat: r.dest.lat, lon: r.dest.lon }, signals: (r.signals || []).map(gwSigCopy), updatedAt: r.updatedAt || 0 };
    var pth = gwPackPath(r.path);
    if (pth) {
      out.path = pth;
      out.road = r.road ? { src: 'osm-foot', distM: Math.round(+r.road.distM || 0), durSec: Math.round(+r.road.durSec || 0), at: r.road.at || 0 } : null;
      if (r.alts && r.alts.length > 1) {
        out.alts = r.alts.map(function (a) { return { label: a.label || '', distM: Math.round(+a.distM || 0), durSec: Math.round(+a.durSec || 0), path: gwPackPath(a.path) || a.path, signals: (a.signals || []).map(gwSigCopy) }; });
        out.altIdx = Math.max(0, Math.round(+r.altIdx || 0));
      }
    }
    return out;
  }
  function gwSavePlaces() { writeJson(GW_LS.places, GW.places); }
  function gwSaveRoutes() { writeJson(GW_LS.routes, GW.routes.map(gwPackRoute)); }
  function gwSavePace() { writeJson(GW_LS.pace, GW.pace); }
  function gwSaveSound() { writeJson(GW_LS.sound, GW.sound); }
  function gwSaveNotify() { writeJson(GW_LS.notify, GW.notify); }
  function gwSavePref(k, v) { writeJson(GW_LS[k], v); }

  /* ─────────── 작은 도우미 ─────────── */
  function gwPaceLabel(v) { var p = GW_PACES[0]; GW_PACES.forEach(function (x) { if (Math.abs(x.v - v) < Math.abs(p.v - v)) p = x; }); return p; }
  function gwPlaceIcon(kind) { for (var i = 0; i < GW_PRESETS.length; i++) if (GW_PRESETS[i].kind === kind) return GW_PRESETS[i].icon; return '📍'; }
  function gwBtn(cls, text, fn, attrs) {
    var b = ce('button', cls, text); b.type = 'button';
    if (attrs) Object.keys(attrs).forEach(function (k) { b.setAttribute(k, attrs[k]); });
    if (fn) b.addEventListener('click', fn);
    return b;
  }
  function gwBadgeOfState(st) {
    if (st === 'live') return { cls: 'live', label: '실시간' };
    if (st === 'measured') return { cls: 'measured', label: '보정됨' };
    return { cls: 'example', label: '예시' };
  }
  function gwBadgeOf(it) { return gwBadgeOfState(it ? itemState(it) : 'example'); }
  function gwDurText(sec) {
    var s = Math.max(1, Math.round(sec));
    if (s < 60) return s + '초';
    var m = Math.floor(s / 60), r = s % 60;
    return m + '분' + (r ? ' ' + r + '초' : '');
  }
  function gwRouteKey(r) { return r && r.preview ? 'preview' : (r ? r.id : ''); }

  /* ─────────── 신호 해석 · 예측 (기존 stateAt·getCfg 그대로) ─────────── */
  function gwIsPedSignal(it) {
    if (!it || it.locked || it.osm) return false;
    if (it.type === 'cw') return it.layer === 'ped' && !!it.timer;
    if (it.type === 'sg') return !!it.timer;
    return false;
  }
  function gwFindItem(sig) { return sig ? (itemById[sig.id] || null) : null; }
  function gwEnsureSignals(sigs) {
    var codes = {};
    (sigs || []).forEach(function (s) { if (s && !itemById[s.id] && s.region && REGION_BY_CODE[s.region]) codes[s.region] = 1; });
    var list = Object.keys(codes);
    if (!list.length) return Promise.resolve();
    return Promise.all(list.map(function (c) { return getShard(c).catch(function () { return null; }); })).then(function () {});
  }
  function gwEvalSignal(it, atMs) {
    var cfg = getCfg(it);
    var st = stateAt(cfg, atMs);
    var rem = st.remainMs / 1000;
    if (st.phase === 'red') return { phase: 'red', stage: 'red', pass: false, remainSec: rem, waitSec: rem };
    if (st.stage === 'blink') return { phase: 'green', stage: 'blink', pass: false, remainSec: rem, waitSec: rem + cfg.red };
    if (rem >= 5) return { phase: 'green', stage: 'green', pass: true, remainSec: rem, waitSec: 0 };
    return { phase: 'green', stage: 'green', pass: false, remainSec: rem, waitSec: rem + cfg.red };
  }

  /* 길 위 신호별 도보 거리·도착 시간
     · 실제 도로 경로(route.path)가 있으면 경로를 따라 잰 거리(투영 40m 안), 없으면 직선거리 × 1.25
     · 걸음 속도는 날씨 자동 보정(gwEffPace)을 그대로 반영한다 */
  function gwTiming(route) {
    var o = route.origin, out = [], cum = 0;
    var pm = gwRoutePM(route);
    var pace = gwEffPace();
    var prev = { lat: o.lat, lon: o.lon };
    for (var i = 0; i < route.signals.length; i++) {
      var s = route.signals[i];
      var onPath = false;
      if (pm) {
        var pr = gwPathProject(route.path, pm.cum, s.lat, s.lon);
        if (pr.perp <= 40 && pr.d >= 0 && pr.d <= pm.total + 30) { cum = pr.d; onPath = true; }
      }
      if (!onPath) cum += haversine(prev.lat, prev.lon, s.lat, s.lon) * GW_WALK;
      if (i > 0 && cum < out[i - 1].distM) cum = out[i - 1].distM;
      out.push({ sig: s, it: gwFindItem(s), distM: cum, etaSec: cum / pace });
      prev = { lat: s.lat, lon: s.lon };
    }
    var totalM;
    if (pm) totalM = Math.max(pm.total, cum);
    else totalM = cum + haversine(prev.lat, prev.lon, route.dest.lat, route.dest.lon) * GW_WALK;
    var allResolved = out.every(function (x) { return !!x.it; });
    return { items: out, totalM: totalM, totalSec: totalM / pace, allResolved: allResolved, onRoad: !!pm };
  }
  function gwEvalDeparture(timing, nowMs, d) {
    var passed = 0, wait = 0, items = [];
    for (var i = 0; i < timing.items.length; i++) {
      var t = timing.items[i];
      if (!t.it) { items.push(null); continue; }
      var r = gwEvalSignal(t.it, nowMs + Math.round((d + t.etaSec) * 1000));
      if (r.pass) passed++;
      wait += r.waitSec;
      items.push(r);
    }
    return { d: d, passed: passed, waitSec: wait, items: items };
  }
  /* 출발 시각 d(초)를 0..maxCycle(≤180초) 1초 간격으로 모두 평가:
     ① 초록불에 ≥5초 남은 채 도착하는 신호 수 최대 ② 총 대기 최소 ③ 더 이른 출발 */
  function gwOptimize(timing, nowMs) {
    var n = timing.items.length;
    if (!n) return null;
    var maxCyc = 0;
    timing.items.forEach(function (t) { if (t.it) { var c = getCfg(t.it); maxCyc = Math.max(maxCyc, c.green + c.red); } });
    var maxD = Math.min(180, Math.max(30, maxCyc));
    var best = null, nowEv = null;
    for (var d = 0; d <= maxD; d++) {
      var ev = (d === 0) ? (nowEv = gwEvalDeparture(timing, nowMs, 0)) : gwEvalDeparture(timing, nowMs, d);
      if (!best || ev.passed > best.passed || (ev.passed === best.passed && ev.waitSec < best.waitSec - 0.5)) best = ev;
    }
    return { now: nowEv, best: best, maxD: maxD };
  }
  function gwRouteSummary(route, now) {
    var timing = gwTiming(route);
    var n = timing.items.length;
    if (!n) return { ready: true, text: '아직 신호가 없는 길이에요' };
    if (!timing.allResolved) return { ready: false, text: '신호 준비 중…' };
    var o = gwOptimize(timing, now);
    var b = o.best, wTxt = b.waitSec > 0.5 ? ' · 대기 ' + Math.round(b.waitSec) + '초' : ' · 대기 0초';
    if (b.d === 0) return { ready: true, text: '지금 출발하면 ' + n + '개 중 ' + b.passed + '개 통과' + (b.waitSec > 0.5 ? ' · 대기 ' + Math.round(b.waitSec) + '초' : ''), opt: o, timing: timing };
    return { ready: true, text: b.d + '초 뒤 출발하면 ' + n + '개 중 ' + b.passed + '개 초록불' + wTxt, opt: o, timing: timing };
  }

  /* 같은 교차로 부근(35m 안)에 횡단보도·신호등 지점이 겹치면 횡단보도(cw) 하나만 남긴다 */
  function gwDedupeCorridor(found) {
    found.sort(function (a, b) {
      if (Math.abs(a.along - b.along) > 8) return a.along - b.along;
      var ta = a.it.type === 'cw' ? 0 : 1, tb = b.it.type === 'cw' ? 0 : 1;
      return ta - tb || a.perp - b.perp;
    });
    var clusters = [];
    found.forEach(function (f) {
      var last = clusters[clusters.length - 1];
      if (last && f.along - last.maxAlong < 35) { last.items.push(f); if (f.along > last.maxAlong) last.maxAlong = f.along; }
      else clusters.push({ items: [f], maxAlong: f.along });
    });
    return clusters.map(function (c) {
      var cw = c.items.filter(function (x) { return x.it.type === 'cw'; });
      var pool = cw.length ? cw : c.items;
      pool.sort(function (a, b) { return a.perp - b.perp; });
      return pool[0];
    });
  }

  /* ─────────── 길 주변 보행신호 자동 찾기 ─────────── */
  function gwSegProject(o, d, lat, lon) {
    var lat0 = (o.lat + d.lat) / 2 * Math.PI / 180;
    var ax = o.lon * 111320 * Math.cos(lat0), ay = o.lat * 110540;
    var bx = d.lon * 111320 * Math.cos(lat0), by = d.lat * 110540;
    var vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
    if (L2 < 1) return null;
    var px = lon * 111320 * Math.cos(lat0), py = lat * 110540;
    var t = ((px - ax) * vx + (py - ay) * vy) / L2;
    var qx = ax + t * vx, qy = ay + t * vy;
    return { t: t, perp: Math.sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy)), along: Math.max(0, Math.min(1, t)) * Math.sqrt(L2) };
  }
  function gwCorridorSearch(o, d) {
    if (!INDEX || !gwValidLL(o) || !gwValidLL(d)) return Promise.resolve([]);
    var latMin = Math.min(o.lat, d.lat), latMax = Math.max(o.lat, d.lat), lonMin = Math.min(o.lon, d.lon), lonMax = Math.max(o.lon, d.lon);
    var padLat = 0.0007, padLon = 0.0009;
    var cands = REGIONS.filter(function (r) {
      var b = r.bbox; if (!b) return false;
      return !(b[2] < latMin - padLat || b[0] > latMax + padLat || b[3] < lonMin - padLon || b[1] > lonMax + padLon);
    });
    if (cands.length > 10) {
      cands.sort(function (a, b) {
        var pa = gwSegProject(o, d, a.center[0], a.center[1]), pb = gwSegProject(o, d, b.center[0], b.center[1]);
        return (pa ? pa.perp : 9e9) - (pb ? pb.perp : 9e9);
      });
      cands = cands.slice(0, 10);
    }
    if (!cands.length) return Promise.resolve([]);
    return Promise.all(cands.map(function (r) { return getShard(r.code).catch(function () { return null; }); })).then(function (shards) {
      var found = [];
      shards.forEach(function (sh) {
        if (!sh) return;
        sh.items.forEach(function (it) {
          if (!gwIsPedSignal(it)) return;
          var pr = gwSegProject(o, d, it.lat, it.lon);
          if (!pr || pr.t < -0.03 || pr.t > 1.03 || pr.perp > 55) return;
          found.push({ it: it, along: pr.along * GW_WALK, perp: pr.perp });
        });
      });
      var kept = gwDedupeCorridor(found).slice(0, GW_MAX_SUGGEST);
      return kept.map(function (f) {
        return { id: f.it.id, title: f.it.title || '횡단보도', road: f.it.road || '', lat: f.it.lat, lon: f.it.lon, region: f.it.region || '', alongM: Math.round(f.along), it: f.it };
      });
    });
  }

  /* ═══════════════════════════════════════════════════════════════════
     실제 보행 도로 길안내(OpenStreetMap FOSSGIS routed-foot) · 후보 비교
     · 날씨(Open-Meteo) 자동 걸음 속도 보정 · 1초 출발 카드 · 음성·진동 코칭
     · 모두 무료·키 없음. 실패하면 조용히 기존(직선 추정) 방식으로 폴백한다.
     ═══════════════════════════════════════════════════════════════════ */
  var GW_ROUTE_API = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
  var GW_ROUTE_TIMEOUT_MS = 5000;
  var GW_WX_API = 'https://api.open-meteo.com/v1/forecast';
  var GW_WX_TTL_MS = 10 * 60 * 1000;
  var GW_WX_SS = 'kr_gw_wx';
  var GW_MATCH_M = 30;          // 길 위 30m 안의 보행신호만 경로에 담는다
  var GW_PATH_TOL_M = 3;        // 경로 단순화 허용 오차(m)
  var GW_ALT_MAX = 3;
  var GW_AI_LS = 'kr_gw_ai';
  var GW_AI_DAILY_MAX = 20;
  var GW_AI_TIMEOUT_MS = 12000;
  var GW_AI_COOLDOWN_MS = 4000;
  var GW_VIB_PASS = [55];
  var GW_VIB_WAIT = [55, 90, 55];

  /* ─────────── 공통: 타임아웃 있는 JSON GET ─────────── */
  function gwFetchJson(url, timeoutMs) {
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = 0;
    if (ctrl) timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 5000);
    var opt = { method: 'GET', cache: 'no-store' };
    if (ctrl) opt.signal = ctrl.signal;
    return fetch(url, opt).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }, function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  /* ─────────── 경로 좌표 도우미 (경로 누적 거리·투영·단순화) ─────────── */
  function gwPathCum(path) {
    var cum = [0], total = 0;
    for (var i = 1; i < path.length; i++) {
      total += haversine(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]);
      cum.push(total);
    }
    return { cum: cum, total: total };
  }
  /* 점 → 경로(폴리라인) 최단 투영: 경로 시작부터의 거리 d(m), 경로까지 수직거리 perp(m) */
  function gwPathProject(path, cum, lat, lon) {
    var best = null;
    for (var i = 1; i < path.length; i++) {
      var a = path[i - 1], b = path[i];
      var lat0 = (a[0] + b[0]) / 2 * Math.PI / 180;
      var kx = 111320 * Math.cos(lat0), ky = 110540;
      var ax = a[1] * kx, ay = a[0] * ky, bx = b[1] * kx, by = b[0] * ky;
      var vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
      var px = lon * kx, py = lat * ky;
      var t = L2 > 0.0001 ? ((px - ax) * vx + (py - ay) * vy) / L2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      var qx = ax + t * vx, qy = ay + t * vy;
      var perp = Math.sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy));
      if (!best || perp < best.perp) best = { perp: perp, d: cum[i - 1] + t * Math.sqrt(L2) };
    }
    return best || { perp: 9e9, d: 0 };
  }
  /* Douglas–Peucker 단순화 — 좌표 수를 줄여 저장·통신을 가볍게(오차 ≤ 3m) */
  function gwSimplifyPath(pts, tolM) {
    if (!pts || pts.length <= 2) return pts ? pts.slice() : pts;
    var tol = tolM || GW_PATH_TOL_M, tol2 = tol * tol;
    var lat0 = pts[0][0] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110540;
    var keep = new Array(pts.length); keep[0] = true; keep[pts.length - 1] = true;
    var stack = [[0, pts.length - 1]];
    while (stack.length) {
      var seg = stack.pop(), s = seg[0], e = seg[1];
      if (e - s < 2) continue;
      var ax = pts[s][1] * kx, ay = pts[s][0] * ky, bx = pts[e][1] * kx, by = pts[e][0] * ky;
      var vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
      var maxD = -1, idx = -1;
      for (var i = s + 1; i < e; i++) {
        var px = pts[i][1] * kx, py = pts[i][0] * ky;
        var t = L2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / L2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        var dx = px - (ax + t * vx), dy = py - (ay + t * vy), d2 = dx * dx + dy * dy;
        if (d2 > maxD) { maxD = d2; idx = i; }
      }
      if (maxD > tol2 && idx > 0) { keep[idx] = true; stack.push([s, idx]); stack.push([idx, e]); }
    }
    var out = [];
    for (var j = 0; j < pts.length; j++) if (keep[j]) out.push(pts[j]);
    return out;
  }
  /* 경로의 누적 거리 캐시(경로 배열이 바뀌면 다시 계산) */
  function gwRoutePM(route) {
    if (!route || !route.path || route.path.length < 2) return null;
    if (route._pm && route._pmPath === route.path) return route._pm;
    var pm = gwPathCum(route.path);
    route._pm = pm; route._pmPath = route.path;
    return pm;
  }

  /* ─────────── OSM 보행 라우팅(routed-foot) — 실제 도로 GeoJSON 후보 ─────────── */
  function gwOsrmFoot(o, d) {
    if (!gwValidLL(o) || !gwValidLL(d)) return Promise.resolve({ ok: false, routes: [] });
    var url = GW_ROUTE_API + '/' + (+o.lon).toFixed(6) + ',' + (+o.lat).toFixed(6) + ';' + (+d.lon).toFixed(6) + ',' + (+d.lat).toFixed(6)
      + '?overview=full&geometries=geojson&alternatives=true&steps=false';
    return gwFetchJson(url, GW_ROUTE_TIMEOUT_MS).then(function (j) {
      if (!j || j.code !== 'Ok' || !j.routes || !j.routes.length) return { ok: false, routes: [], code: (j && j.code) || '' };
      var out = [];
      j.routes.slice(0, GW_ALT_MAX).forEach(function (rt) {
        var g = rt && rt.geometry && rt.geometry.coordinates;
        if (!g || g.length < 2) return;
        var pts = [];
        for (var i = 0; i < g.length; i++) {
          var la = +g[i][1], lo = +g[i][0];
          if (!isFinite(la) || !isFinite(lo)) continue;
          pts.push([+la.toFixed(5), +lo.toFixed(5)]);
        }
        if (pts.length < 2) return;
        out.push({ distM: Math.round(+rt.distance || 0), durSec: Math.round(+rt.duration || 0), path: gwSimplifyPath(pts, GW_PATH_TOL_M) });
      });
      return out.length ? { ok: true, routes: out } : { ok: false, routes: [] };
    }, function () { return { ok: false, routes: [] }; });
  }

  /* 경로(폴리라인) 위 30m 안의 보행신호 찾기 — 경로 순서대로, 같은 교차로는 횡단보도 하나로 합침 */
  function gwPathSignals(path) {
    if (!INDEX || !path || path.length < 2) return Promise.resolve([]);
    var latMin = 90, latMax = -90, lonMin = 180, lonMax = -180;
    for (var i = 0; i < path.length; i++) {
      if (path[i][0] < latMin) latMin = path[i][0]; if (path[i][0] > latMax) latMax = path[i][0];
      if (path[i][1] < lonMin) lonMin = path[i][1]; if (path[i][1] > lonMax) lonMax = path[i][1];
    }
    var padLat = 0.0007, padLon = 0.0009;
    var cands = REGIONS.filter(function (r) {
      var b = r.bbox; if (!b) return false;
      return !(b[2] < latMin - padLat || b[0] > latMax + padLat || b[3] < lonMin - padLon || b[1] > lonMax + padLon);
    });
    if (cands.length > 10) {
      var mid = path[Math.floor(path.length / 2)];
      cands.sort(function (a, b) { return haversine(mid[0], mid[1], a.center[0], a.center[1]) - haversine(mid[0], mid[1], b.center[0], b.center[1]); });
      cands = cands.slice(0, 10);
    }
    if (!cands.length) return Promise.resolve([]);
    var pm = gwPathCum(path);
    return Promise.all(cands.map(function (r) { return getShard(r.code).catch(function () { return null; }); })).then(function (shards) {
      var found = [];
      shards.forEach(function (sh) {
        if (!sh) return;
        sh.items.forEach(function (it) {
          if (!gwIsPedSignal(it)) return;
          var pr = gwPathProject(path, pm.cum, it.lat, it.lon);
          if (!pr || pr.perp > GW_MATCH_M) return;
          found.push({ it: it, along: pr.d, perp: pr.perp });
        });
      });
      var kept = gwDedupeCorridor(found).slice(0, 10);
      kept.sort(function (a, b) { return a.along - b.along; });
      return kept.map(function (f) {
        return { id: f.it.id, title: f.it.title || '횡단보도', road: f.it.road || '', lat: f.it.lat, lon: f.it.lon, region: f.it.region || '', alongM: Math.round(f.along) };
      });
    }, function () { return []; });
  }

  /* ─────────── 후보 비교(거리·신호 대기·도착 예상) ─────────── */
  function gwCandWaitText(o) {
    if (!o) return '';
    if (o.waitSec == null) return o.nSig ? '신호 계산 중…' : '보행신호 없음';
    if (o.bestD > 0) return o.bestD + '초 뒤 출발 ' + o.nSig + '곳 중 ' + o.passed + '곳 초록불 · 대기 약 ' + Math.round(o.waitSec) + '초';
    return '지금 출발 ' + o.nSig + '곳 중 ' + o.passed + '곳 통과 · ' + (o.waitSec > 0.5 ? '대기 약 ' + Math.round(o.waitSec) + '초' : '대기 0초');
  }
  function gwCandEval(origin, dest, path, sigs, now) {
    var r = { origin: origin, dest: dest, path: path, signals: sigs || [] };
    var timing = gwTiming(r);
    var n = timing.items.length;
    var opt = (timing.allResolved && n) ? gwOptimize(timing, now) : null;
    var o = {
      timing: timing, opt: opt, distM: Math.round(timing.totalM), walkSec: timing.totalSec, nSig: n,
      waitSec: opt ? opt.best.waitSec : null, bestD: opt ? opt.best.d : null,
      passed: opt ? opt.best.passed : null, nowPassed: opt ? opt.now.passed : null, nowWait: opt ? opt.now.waitSec : null
    };
    o.arriveSec = opt ? (opt.best.d + timing.totalSec + opt.best.waitSec) : timing.totalSec;
    o.waitTxt = gwCandWaitText(o);
    return o;
  }
  /* 후보 이름표: 최단 길 / 신호 대기 적은 길 / 가장 빠른 길 */
  function gwLabelCands(cands) {
    if (!cands || !cands.length) return;
    if (cands.length === 1) { cands[0].label = '추천 길'; return; }
    var iD = 0, iW = -1, iA = 0, wTie = false, aTie = false;
    for (var i = 1; i < cands.length; i++) {
      if (cands[i].distM < cands[iD].distM - 0.5) iD = i;
      if (cands[i].arriveSec < cands[iA].arriveSec - 0.5) { iA = i; aTie = false; }
      else if (Math.abs(cands[i].arriveSec - cands[iA].arriveSec) <= 0.5 && i !== iA) aTie = true;
    }
    for (var j = 0; j < cands.length; j++) {
      if (cands[j].waitSec == null) continue;
      if (iW < 0 || cands[j].waitSec < cands[iW].waitSec - 0.5) { iW = j; wTie = false; }
      else if (iW >= 0 && Math.abs(cands[j].waitSec - cands[iW].waitSec) <= 0.5 && j !== iW) wTie = true;
    }
    var any = false;
    cands.forEach(function (c, k) {
      var lb = [];
      if (k === iD) lb.push('최단 길');
      if (k === iW && !wTie) lb.push('신호 대기 적은 길');
      if (k === iA && !aTie) lb.push('가장 빠른 길');
      if (lb.length) any = true;
      c._lb = lb;
    });
    cands.forEach(function (c, k) {
      var fb = (!any && k === 0) ? '추천 길' : (c.nSig ? ('신호 ' + c.nSig + '곳 경유') : '보행신호 적은 길');
      var lb = c._lb.length ? c._lb : [fb];
      c.label = lb.join(' · ');
      delete c._lb;
    });
  }
  function gwBestCandIdx(cands) {
    if (!cands || !cands.length) return 0;
    var best = 0;
    for (var i = 1; i < cands.length; i++) {
      var a = cands[i], b = cands[best];
      var av = a.arriveSec, bv = b.arriveSec;
      if (av < bv - 0.5 || (Math.abs(av - bv) <= 0.5 && (a.nSig < b.nSig || (a.nSig === b.nSig && a.distM < b.distM)))) best = i;
    }
    return best;
  }
  function gwBuildCands(origin, dest, rts, now) {
    GW._candBuilds = (GW._candBuilds || 0) + 1;
    var cands = rts.map(function (rt) {
      var ev = gwCandEval(origin, dest, rt.path, rt.sigs || [], now);
      return { path: rt.path, durSec: rt.durSec || 0, sigs: rt.sigs || [], distM: ev.distM, walkSec: ev.walkSec, nSig: ev.nSig, waitSec: ev.waitSec, bestD: ev.bestD, passed: ev.passed, arriveSec: ev.arriveSec, waitTxt: ev.waitTxt, label: '' };
    });
    gwLabelCands(cands);
    cands.forEach(function (c) { c.waitTxt = gwCandWaitText(c); });
    return cands;
  }
  function gwAltCands(r) {
    var now = Date.now(), out = [];
    (r.alts || []).forEach(function (a, i) {
      var ev = gwCandEval(r.origin, r.dest, a.path, a.signals || [], now);
      out.push({ idx: i, label: a.label || ('후보 ' + (i + 1)), distM: ev.distM, walkSec: ev.walkSec, nSig: ev.nSig, waitSec: ev.waitSec, bestD: ev.bestD, passed: ev.passed, arriveSec: ev.arriveSec, waitTxt: ev.waitTxt });
    });
    return out;
  }

  /* ─────────── AI 길 추천(기존 Worker POST /api/ai/help 재사용 · 실패 시 규칙 폴백) ─────────── */
  function gwAiUsage() {
    var today = fmtDateYmd(new Date());
    var u = readJson(GW_AI_LS, null);
    if (!u || typeof u !== 'object' || u.d !== today || !(u.n >= 0)) u = { d: today, n: 0 };
    return { d: today, n: Math.floor(u.n) };
  }
  function gwAiBumpUsage() { var u = gwAiUsage(); u.n += 1; writeJson(GW_AI_LS, u); return u.n; }
  function gwAiKey(cands) {
    var wx = GW.weather;
    return cands.map(function (c) { return c.distM + ':' + c.nSig + ':' + (c.label || ''); }).join('|') + '#' + (wx && wx.ok ? wx.chip : '') + '#' + GW.pace.toFixed(1) + (GW.wxpace ? 'w' : '-');
  }
  function gwAiCleanReco(t) {
    var s = '';
    try { s = aiHelpClean(t); } catch (e) { s = String(t || ''); }
    s = s.replace(/실제\s*신호등을\s*반드시\s*눈으로\s*확인하세요\.?/g, '').replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim();
    if (s.length > 140) s = s.slice(0, 138).replace(/\s+\S*$/, '') + '…';
    return s;
  }
  function gwAiContext(cands, holder) {
    var wx = GW.weather;
    var lines = [];
    lines.push('초록불 지도 「내 길」 보행 경로 후보 비교입니다. 출발: ' + ((holder.origin && holder.origin.label) || '출발') + ' → 도착: ' + ((holder.dest && holder.dest.label) || '도착'));
    cands.forEach(function (c, i) {
      var no = '①②③'.charAt(i) || ((i + 1) + '.');
      var s = no + ' ' + c.label + ' · ' + fmtDist(Math.round(c.distM)) + ' · 도보 약 ' + Math.max(1, Math.round(c.walkSec / 60)) + '분 · 보행신호 ' + c.nSig + '곳';
      if (c.waitSec != null) s += ' · ' + (c.bestD > 0 ? ('지금에서 ' + c.bestD + '초 뒤 출발 시 ') : '지금 출발 시 ') + c.nSig + '곳 중 ' + c.passed + '곳 초록불 통과, 총 대기 ' + Math.round(c.waitSec) + '초';
      else s += ' · 보행신호 없음';
      lines.push(s);
    });
    lines.push('현재 날씨: ' + (wx && wx.ok ? (wx.label + ' ' + wx.tempTxt + (wx.tips && wx.tips.length ? ' (' + wx.tips.join('·') + ')' : '') + (wx.factor < 1 ? ' · 보행 속도 ' + wx.pct + '% 보정' : '')) : '확인 안 됨'));
    lines.push('위 수치만 사용해서 지금 출발하기에 어느 후보가 좋은지 1~2문장으로 추천하고 번호(①/②)로 지목하세요. 수치에 없는 사실은 쓰지 마세요. 안전 고지 문장은 붙이지 마세요.');
    return lines.join('\n').slice(0, 2000);
  }
  function gwAiFetchReco(msg, ctx, cb) {
    var done = false, timer = 0;
    function finish(r) { if (done) return; done = true; if (timer) { clearTimeout(timer); timer = 0; } cb(r); }
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    if (ctrl) timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, GW_AI_TIMEOUT_MS);
    var opt = { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: '' };
    try { opt.body = JSON.stringify({ message: String(msg).slice(0, 300), context: String(ctx).slice(0, 2000), history: [] }); }
    catch (e) { finish({ ok: false, code: 'ENCODE' }); return; }
    if (ctrl) opt.signal = ctrl.signal;
    try {
      fetch(LIVE.base + '/api/ai/help', opt).then(function (r) {
        return r.text().then(function (t) {
          var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
          if (r.ok && j && j.ok !== false && typeof j.answer === 'string' && j.answer.trim()) finish({ ok: true, answer: j.answer, model: j.model || '' });
          else finish({ ok: false, status: r.status, code: (j && j.error) || ('HTTP_' + r.status) });
        }, function () { finish({ ok: false, status: r.status, code: 'HTTP_' + r.status }); });
      }, function () { finish({ ok: false, code: 'NETWORK' }); });
    } catch (e) { finish({ ok: false, code: 'NETWORK' }); }
  }
  /* AI가 없거나 실패해도 자연스러운 1~2줄 규칙 추천 */
  function gwRuleReco(cands) {
    if (!cands || !cands.length) return '';
    var wxNote = (GW.weather && GW.weather.ok && GW.wxpace && GW.weather.factor < 1) ? (' ' + GW.weather.label + '이라 속도를 ' + GW.weather.pct + '% 줄여 계산했어요.') : '';
    if (cands.length === 1) {
      var c0 = cands[0];
      return '①번 ' + c0.label + ' · ' + fmtDist(Math.round(c0.distM)) + ', 보행신호 ' + c0.nSig + '곳' + (c0.waitSec != null ? ', 대기 약 ' + Math.round(c0.waitSec) + '초' : '') + '이에요.' + wxNote;
    }
    var best = 0;
    for (var i = 1; i < cands.length; i++) if (cands[i].arriveSec < cands[best].arriveSec) best = i;
    var b = cands[best];
    var alt = null, ai = -1;
    for (var j = 0; j < cands.length; j++) { if (j === best) continue; if (!alt || cands[j].arriveSec < alt.arriveSec) { alt = cands[j]; ai = j; } }
    var sign = '①②③'.charAt(best) || ((best + 1) + '.');
    var diffT = Math.max(1, Math.round(alt.arriveSec - b.arriveSec));
    var txt;
    if (b.waitSec != null && alt.waitSec != null && b.waitSec < alt.waitSec - 0.5) {
      var dDiff = Math.round(b.distM - alt.distM);
      var wDiff = Math.round(alt.waitSec - b.waitSec);
      txt = sign + '번 ' + b.label + '이 ';
      txt += dDiff > 0 ? (dDiff + 'm 더 길지만 ') : (dDiff < 0 ? (-dDiff) + 'm 더 짧고 ' : '거의 같은 거리인데 ');
      txt += '신호 대기 ' + wDiff + '초를 덜 기다려서 약 ' + diffT + '초 빨라요!';
    } else {
      var dd = Math.round(alt.distM - b.distM);
      txt = sign + '번 ' + b.label + '이 ' + (dd > 0 ? dd + 'm 더 짧고 ' : '') + '대기도 적어 약 ' + diffT + '초 빨라요!';
    }
    return txt + wxNote;
  }
  function gwPaintAiInto(box, holder) {
    if (!box || !holder) return;
    clearNode(box);
    var t = holder._ai || '';
    if (!t) { box.hidden = true; return; }
    box.hidden = false;
    box.className = 'gw-ai' + (holder._aiKind === 'ai' ? ' ai' : '');
    box.appendChild(ce('span', 'gwai-badge', holder._aiKind === 'ai' ? '✨ AI 추천' : '추천'));
    box.appendChild(ce('span', 'gwai-t', t));
    if (holder._aiBusy) box.appendChild(ce('span', 'gwai-wait', 'AI가 더 자세히 비교 중…'));
  }
  /* holder = 초안(d) 또는 저장된 길(r). holder._ai / _aiKind / _aiBusy 에 결과를 담는다 */
  function gwAiRequest(holder, cands, onChange) {
    if (!holder || !cands || !cands.length) return;
    var key = gwAiKey(cands);
    if (holder._aiKey === key && holder._ai) { if (onChange) onChange(); return; }
    holder._aiKey = key;
    var cached = GW.aiCache[key];
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
      holder._ai = cached.text; holder._aiKind = cached.kind; holder._aiBusy = false;
      if (onChange) onChange();
      return;
    }
    holder._ai = gwRuleReco(cands); holder._aiKind = 'rule'; holder._aiBusy = false;
    if (onChange) onChange();
    if (!LIVE.enabled) return;
    if (gwAiUsage().n >= GW_AI_DAILY_MAX) return;
    if (GW._aiLastAt && Date.now() - GW._aiLastAt < GW_AI_COOLDOWN_MS) return;
    GW._aiLastAt = Date.now();
    gwAiBumpUsage();
    holder._aiBusy = true;
    if (onChange) onChange();
    var ctx = gwAiContext(cands, holder);
    gwAiFetchReco('지금 출발하기에 어느 보행 경로가 좋을지 1~2문장으로 추천해 주세요. 주어진 수치만 쓰고 번호(①/②)로 지목하세요.', ctx, function (res) {
      holder._aiBusy = false;
      if (res && res.ok) {
        var txt = gwAiCleanReco(res.answer);
        if (txt) { holder._ai = txt; holder._aiKind = 'ai'; GW.aiCache[key] = { text: txt, kind: 'ai', at: Date.now() }; }
      }
      if (onChange) onChange();
    });
  }

  /* ─────────── 날씨(Open-Meteo · 무키) + 자동 걸음 속도 보정 ─────────── */
  var GW_WX_CODES = {
    0: ['맑음', '☀️'], 1: ['대체로 맑음', '🌤️'], 2: ['구름 조금', '⛅'], 3: ['흐림', '☁️'],
    45: ['안개', '🌫️'], 48: ['안개', '🌫️'], 51: ['이슬비', '🌦️'], 53: ['이슬비', '🌦️'], 55: ['이슬비', '🌦️'],
    56: ['어는 이슬비', '🌧️'], 57: ['어는 이슬비', '🌧️'], 61: ['비', '🌧️'], 63: ['비', '🌧️'], 65: ['강한 비', '🌧️'],
    66: ['어는 비', '🌧️'], 67: ['어는 비', '🌧️'], 71: ['눈', '🌨️'], 73: ['눈', '🌨️'], 75: ['많은 눈', '❄️'], 77: ['눈알갱이', '🌨️'],
    80: ['소나기', '🌦️'], 81: ['소나기', '🌦️'], 82: ['강한 소나기', '⛈️'], 85: ['소낙눈', '🌨️'], 86: ['많은 소낙눈', '❄️'],
    95: ['뇌우', '⛈️'], 96: ['우박 뇌우', '⛈️'], 99: ['우박 뇌우', '⛈️']
  };
  function gwWxAssess(c) {
    var code = Math.round(+c.weather_code || 0);
    var temp = +c.temperature_2m;
    if (!isFinite(temp)) return null;
    var windMs = isFinite(+c.wind_speed_10m) ? +c.wind_speed_10m : 0;
    var snowCm = +c.snowfall || 0;
    var rainMm = (+c.rain || 0) + (+c.showers || 0) + Math.max(0, +c.precipitation || 0);
    var info = GW_WX_CODES[code] || ['흐림', '☁️'];
    var snow = snowCm > 0 || (code >= 71 && code <= 77) || code === 85 || code === 86 || code === 56 || code === 57 || code === 66 || code === 67;
    var rain = !snow && (rainMm > 0 || (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95);
    var wind = windMs >= 8;
    var cold = temp <= -5, hot = temp >= 33;
    var factor = 1, tips = [];
    if (snow) { factor *= 0.85; tips.push('미끄럼 주의'); }
    else if (rain) { factor *= 0.90; tips.push('우산 챙겨요'); }
    if (wind) { factor *= 0.92; tips.push('강풍 주의'); }
    if (cold) { factor *= 0.93; tips.push('한파 주의'); }
    if (hot) { factor *= 0.93; tips.push('더위 주의'); }
    factor = Math.max(0.6, Math.round(factor * 100) / 100);
    var tempTxt = Math.round(temp) + '°C';
    var label = info[0], icon = info[1];
    var chipTxt = label + ' ' + tempTxt + (tips.length ? ' · ' + tips[0] : '');
    var chip = icon + ' ' + chipTxt;
    var tip = snow ? '바닥이 얼어 미끄러울 수 있어요 · 평소보다 천천히, 짧은 걸음으로'
      : rain ? '비에 젖은 바닥과 횡단보도 흰 줄이 미끄러워요 · 우산 쓰고 천천히'
        : wind ? '바람이 세요 · 모자·우산이 날릴 수 있어요'
          : cold ? '한파예요 · 귀와 손을 가리고 천천히 걸어요'
            : hot ? '더위예요 · 그늘에서 쉬어 가세요'
              : '걷기 좋은 날씨예요 · 횡단 전 신호를 꼭 눈으로 확인하세요';
    return {
      code: code, temp: Math.round(temp), windMs: Math.round(windMs * 10) / 10, snow: snow, rain: rain, wind: wind, cold: cold, hot: hot,
      label: label, icon: icon, tempTxt: tempTxt, chip: chip, chipIco: icon, chipTxt: chipTxt, tip: tip, tips: tips, factor: factor,
      pct: Math.round((1 - factor) * 100), severe: factor < 1
    };
  }
  function gwWeatherPoint() {
    if (lastPos && isNum(lastPos.lat) && isNum(lastPos.lon) && Date.now() - (lastPos.at || 0) < 10 * 60 * 1000) return { lat: lastPos.lat, lon: lastPos.lon };
    if (map && mapReady) { try { var c = map.getCenter(); return { lat: c.getLat(), lon: c.getLng() }; } catch (e) {} }
    if (lastPos) return { lat: lastPos.lat, lon: lastPos.lon };
    return null;
  }
  function gwWeatherEnsure(force) {
    if (GW._wxBusy) return;
    var pt = gwWeatherPoint(); if (!pt) return;
    var key = (Math.round(pt.lat * 50) / 50).toFixed(2) + ',' + (Math.round(pt.lon * 50) / 50).toFixed(2);
    var now = Date.now();
    if (!force && GW.weather && GW.weather.ok && GW.weather.key === key && now - GW.weather.at < GW_WX_TTL_MS) return;
    if (!force) {
      try {
        var sc = JSON.parse(sessionStorage.getItem(GW_WX_SS) || 'null');
        if (sc && sc.key === key && sc.at && now - sc.at < GW_WX_TTL_MS && sc.d) { gwSetWeather(key, sc.at, sc.d); return; }
      } catch (e) {}
      if (GW._wxFailKey === key && now - (GW._wxFailAt || 0) < 60000) return;
    }
    GW._wxBusy = true;
    var url = GW_WX_API + '?latitude=' + (+pt.lat).toFixed(3) + '&longitude=' + (+pt.lon).toFixed(3)
      + '&current=temperature_2m,precipitation,rain,showers,snowfall,weather_code,wind_speed_10m&wind_speed_unit=ms&timezone=Asia%2FSeoul';
    var forKey = key;
    gwFetchJson(url, 6000).then(function (j) {
      GW._wxBusy = false;
      var c = j && j.current;
      var data = c ? gwWxAssess(c) : null;
      if (!data) throw new Error('bad weather');
      try { sessionStorage.setItem(GW_WX_SS, JSON.stringify({ key: forKey, at: Date.now(), d: data })); } catch (e) {}
      gwSetWeather(forKey, Date.now(), data);
    }).catch(function () { GW._wxBusy = false; GW._wxFailKey = forKey; GW._wxFailAt = Date.now(); });
  }
  function gwSetWeather(key, at, data) {
    if (!data) return;
    var prevChip = GW.weather && GW.weather.ok ? GW.weather.chip : '';
    GW.weather = { ok: true, key: key, at: at || Date.now(), code: data.code, temp: data.temp, windMs: data.windMs, snow: data.snow, rain: data.rain, wind: data.wind, cold: data.cold, hot: data.hot, label: data.label, icon: data.icon, tempTxt: data.tempTxt, chip: data.chip, chipIco: data.chipIco || data.icon, chipTxt: data.chipTxt || data.chip, tip: data.tip, tips: data.tips || [], factor: data.factor, pct: data.pct, severe: data.severe };
    if (prevChip !== GW.weather.chip) gwOnWeatherChange();
    else gwPaintFieldBox();
  }
  function gwWxFactor() { if (!GW.wxpace) return 1; var w = GW.weather; return (w && w.ok && w.factor) ? w.factor : 1; }
  function gwEffPace() { return Math.max(0.4, GW.pace * gwWxFactor()); }
  function gwWxPaceText() {
    var base = gwPaceLabel(GW.pace).label + ' ' + GW.pace.toFixed(1);
    var w = GW.weather;
    if (!w || !w.ok) return '날씨를 불러오면 자동으로 보정해요';
    if (!w.severe) return (!GW.wxpace ? '날씨 자동 보정 꺼짐 · ' : (w.chip + ' · 보정 없음 · ')) + base + ' m/s';
    var eff = gwEffPace().toFixed(2);
    if (!GW.wxpace) { var would = Math.max(0.4, GW.pace * (w.factor || 1)).toFixed(2); return '날씨 보정 꺼짐 · ' + base + ' m/s (지금 날씨면 ' + would + ')'; }
    return base + ' → 날씨 보정 ' + eff + ' m/s (-' + w.pct + '%) · ' + w.label + ' ' + w.tempTxt;
  }
  function gwOnWeatherChange() {
    GW._brief = null;   // 날씨가 바뀌면 초록이 한 줄 브리핑을 바로 다시 계산한다
    if (sheetMode === 'trips') { if (GW.view === 'detail') gwUpdateDetailLive(Date.now(), true); else gwUpdateListSummaries(Date.now(), true); }
    var sub = $('gwWxPaceSub'); if (sub) { sub._t = gwWxPaceText(); sub.textContent = sub._t; }
    gwPaintFieldBox();
    gwQuickSync(true);
  }
  function gwToggleWxpace() {
    GW.wxpace = !GW.wxpace; gwSavePref('wxpace', GW.wxpace);
    var sw = $('gwWxPaceSwitch'); if (sw) { sw.classList.toggle('on', GW.wxpace); sw.setAttribute('aria-checked', GW.wxpace ? 'true' : 'false'); }
    var sub = $('gwWxPaceSub'); if (sub) { sub._t = gwWxPaceText(); sub.textContent = sub._t; }
    toast(GW.wxpace ? '날씨 자동 보정을 켰어요' : '날씨 자동 보정을 껐어요');
    if (sheetMode === 'trips' && GW.view === 'detail') gwUpdateDetailLive(Date.now(), true);
    else gwUpdateListSummaries(Date.now(), true);
    gwQuickSync(true);
  }

  /* ─────────── 현장 알림(최근 72시간 주민 제보 중 공사·결빙·고장 키워드) ─────────── */
  var GW_FIELD_KW = /(공사|보수|파손|고장|꺼짐|꺼져|점멸|깜빡|결빙|빙판|얼음|얼었|미끄럼|침수|물 ?고임|통제|차단|막혀|막힘|작동 ?안|불 ?안|제설|성에|신호등 ?없)/;
  function gwAgoTxt(at) {
    var d = Math.max(0, Date.now() - (at || 0));
    if (d < 60000) return '방금 전';
    if (d < 3600000) return Math.round(d / 60000) + '분 전';
    if (d < 86400000) return Math.round(d / 3600000) + '시간 전';
    return Math.round(d / 86400000) + '일 전';
  }
  function gwLoadFieldReports(r) {
    if (!r || !r.signals || !r.signals.length) { GW.reports = { key: gwRouteKey(r), items: [], state: 'none' }; gwPaintFieldBox(); return; }
    var key = gwRouteKey(r);
    var ids = r.signals.map(function (s) { return s.id; }).slice(0, 12);
    var since = Date.now() - 72 * 3600 * 1000;
    var items = [], seen = {};
    ids.forEach(function (id) {
      readComments(id).forEach(function (c) {
        if (!c || (c.at || 0) < since) return;
        if (c.moderation_status && c.moderation_status !== 'visible') return;
        var m = String(c.text || '').match(GW_FIELD_KW); if (!m) return;
        var k = (c.comment_id != null ? 'c' + c.comment_id : 'l' + id + (c.at || 0));
        if (seen[k]) return; seen[k] = 1;
        items.push({ cid: c.comment_id != null ? c.comment_id : ('l' + id + (c.at || 0)), sigId: id, nick: String(c.nick || '이웃').slice(0, 12), text: String(c.text || '').slice(0, 80), at: c.at || 0, kw: m[0], source: 'cache' });
      });
    });
    items.sort(function (a, b) { return b.at - a.at; });
    GW.reports = { key: key, items: items.slice(0, 2), state: 'local' };
    gwPaintFieldBox();
    if (!sb) return;
    try {
      Promise.resolve(sb.from('signal_comments').select('comment_id,signal_id,author_nick,body,created_at')
        .in('signal_id', ids).eq('moderation_status', 'visible')
        .gte('created_at', new Date(since).toISOString())
        .order('created_at', { ascending: false }).limit(40)).then(function (res) {
        if (!res || res.error || !Array.isArray(res.data)) return;
        var out = [], seen2 = {};
        res.data.forEach(function (row) {
          var body = String(row.body || '');
          var m = body.match(GW_FIELD_KW); if (!m) return;
          var at = Date.parse(row.created_at) || 0;
          if (at < since) return;
          var k = 'c' + row.comment_id; if (seen2[k]) return; seen2[k] = 1;
          out.push({ cid: row.comment_id, sigId: row.signal_id, nick: String(row.author_nick || '이웃').slice(0, 12), text: body.slice(0, 80), at: at, kw: m[0], source: 'cloud' });
        });
        /* 서버 결과 + 이 기기 캐시에만 있던 제보를 합친다(중복 제거) */
        var have = {}; out.forEach(function (x) { have[x.cid] = 1; });
        items.forEach(function (x) { if (!have[x.cid]) { out.push(x); have[x.cid] = 1; } });
        out.sort(function (a, b) { return b.at - a.at; });
        if (GW.reports && GW.reports.key === key) { GW.reports = { key: key, items: out.slice(0, 2), state: 'cloud' }; gwPaintFieldBox(); }
      }, function () {});
    } catch (e) {}
  }
  function gwPaintFieldBox() {
    var box = $('gwFieldBox'); if (!box) return;
    var r = gwActiveRoute(); if (!r) { box.hidden = true; return; }
    box.hidden = false; clearNode(box);
    var rep = (GW.reports && GW.reports.key === gwRouteKey(r)) ? GW.reports : null;
    if (rep && rep.items && rep.items.length) {
      rep.items.forEach(function (it) {
        var row = ce('div', 'gwf-rep');
        row.appendChild(ce('span', 'gwf-ico', '📣'));
        var tx = ce('span', 'gwf-tx');
        var sig = null; r.signals.forEach(function (s) { if (s.id === it.sigId) sig = s; });
        tx.appendChild(ce('b', '', (sig ? (sig.title || '횡단보도') : '주변') + ' · ' + it.kw));
        tx.appendChild(ce('span', '', '“' + it.text + '” · ' + it.nick + ' · ' + gwAgoTxt(it.at)));
        row.appendChild(tx); box.appendChild(row);
      });
    }
    var w = GW.weather;
    if (w && w.ok) {
      var tip = ce('div', 'gwf-tip' + (w.severe ? ' warn' : ''));
      tip.appendChild(ce('span', 'gwf-ico', w.icon));
      tip.appendChild(ce('span', 'gwf-tx', w.tip));
      box.appendChild(tip);
    } else {
      box.appendChild(ce('p', 'gwf-none', '날씨를 불러오면 주의 팁을 알려드려요.'));
    }
    if (!(rep && rep.items && rep.items.length)) box.appendChild(ce('p', 'gwf-none', '이 길 주변 최근 72시간 현장 제보(공사·결빙·고장 등)는 없어요 · 지어낸 사고 정보는 알려드리지 않아요.'));
  }

  /* ─────────── 음성·진동 코칭 ─────────── */
  function gwVoiceSupported() { return (typeof window !== 'undefined') && ('speechSynthesis' in window) && (typeof window.SpeechSynthesisUtterance === 'function'); }
  function gwVoicePick() {
    try {
      var vs = window.speechSynthesis.getVoices() || [];
      for (var i = 0; i < vs.length; i++) if (/^ko([-_]|$)/i.test(String(vs[i].lang || ''))) return vs[i];
    } catch (e) {}
    return null;
  }
  function gwVoiceSay(text, force) {
    if (!GW.voice || !text) return false;
    if (!gwVoiceSupported()) return false;
    try {
      if (!force && Date.now() - (GW._voiceAt || 0) < 800) return false;   // 겹침 방지(짧게)
      var u = new window.SpeechSynthesisUtterance(String(text));
      u.lang = 'ko-KR'; u.rate = 1.06; u.pitch = 1; u.volume = 1;
      var v = gwVoicePick(); if (v) { try { u.voice = v; } catch (e) {} }
      var ss = window.speechSynthesis;
      if (ss.speaking || ss.pending) { try { ss.cancel(); } catch (e) {} }
      ss.speak(u);
      GW._voiceAt = Date.now();
      GW.voiceLog.push({ text: String(text), at: Date.now() });
      if (GW.voiceLog.length > 30) GW.voiceLog.shift();
      return true;
    } catch (e) { return false; }
  }
  function gwVib(pattern) {
    if (!GW.vib) return false;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
    try {
      navigator.vibrate(pattern);
      GW.vibLog.push({ p: pattern.slice(), at: Date.now() });
      if (GW.vibLog.length > 30) GW.vibLog.shift();
      return true;
    } catch (e) { return false; }
  }
  function gwUpdateNavToggles() {
    var v = $('nhVoice'), b = $('nhVib');
    if (v) { v.classList.toggle('on', !!GW.voice); v.setAttribute('aria-pressed', GW.voice ? 'true' : 'false'); }
    if (b) { b.classList.toggle('on', !!GW.vib); b.setAttribute('aria-pressed', GW.vib ? 'true' : 'false'); }
  }
  function gwToggleVoice() {
    GW.voice = !GW.voice; gwSavePref('voice', GW.voice); gwUpdateNavToggles();
    toast(GW.voice ? (gwVoiceSupported() ? '음성 안내를 켰어요' : '이 브라우저는 음성 안내를 지원하지 않아요') : '음성 안내를 껐어요');
    if (GW.voice) gwVoiceSay('음성 안내를 켰어요', true);
  }
  function gwToggleVib() {
    GW.vib = !GW.vib; gwSavePref('vib', GW.vib); gwUpdateNavToggles();
    var sup = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
    toast(GW.vib ? (sup ? '진동 안내를 켰어요' : '이 기기는 진동을 지원하지 않아요') : '진동 안내를 껐어요');
    if (GW.vib) gwVib(GW_VIB_PASS);
  }

  /* ─────────── 1초 '지금 나가도 될까?' 출발 카드 · 지도 위 날씨 칩 ─────────── */
  function gwQuickRoute() {
    if (!GW.routes.length) return null;
    var r = null, id = GW.lastRouteId;
    if (id) GW.routes.forEach(function (x) { if (x.id === id) r = x; });
    return r || GW.routes[0];
  }
  function gwMarkLastRoute(id) { if (!id) return; if (GW.lastRouteId === id) return; GW.lastRouteId = id; gwSavePref('last', id); }
  function gwQuickCompute(now) {
    var r = gwQuickRoute(); if (!r) return null;
    var timing = gwTiming(r);
    if (!timing.allResolved) {
      if (!r._ensuring) { r._ensuring = true; (function (rr) { gwEnsureSignals(rr.signals).then(function () { rr._ensuring = false; }); })(r); }
      return { r: r, ready: false };
    }
    var n = timing.items.length;
    if (!n) return { r: r, ready: true, noSig: true };
    var opt = gwOptimize(timing, now || Date.now());
    return { r: r, ready: true, timing: timing, opt: opt };
  }
  function gwQuickParts(q) {
    if (!q) return { main: '', wx: '' };
    var nm = String(q.r.name || '내 길').replace(/\s+/g, ' ').slice(0, 12);
    var main;
    if (q.noSig) main = nm + ' · 보행신호 없음';
    else if (q.opt && q.opt.best.d > 0) main = nm + ' · ' + q.opt.best.d + '초 뒤 첫 초록불';
    else main = nm + ' · 지금 출발 첫 초록불';
    var w = GW.weather, wx = '';
    if (w && w.ok) wx = w.icon + ' ' + w.tempTxt + ((GW.wxpace && w.factor < 1) ? ' · 속도-' + w.pct + '%' : '');
    return { main: main, wx: wx };
  }
  /* ─────────── 지금 vs 최적 출발 1초 비교 카드 (Citymapper식) ───────────
     · 실제 그린 웨이브 계산(gwTiming → gwOptimize)만 사용 · 지어낸 숫자 0
     · 왼쪽: 지금 출발 → 예상 신호 대기 / 오른쪽: K초 뒤 출발(추천) → 예상 신호 대기 · 절약 -X초! */
  function gwWaitText(sec) {
    var s = Math.max(0, Math.round(sec || 0));
    if (s < 60) return s + '초';
    var m = Math.floor(s / 60), r = s % 60;
    return m + '분' + (r ? ' ' + r + '초' : '');
  }
  function gwCompareRoute() {
    var r = gwQuickRoute();
    if (r) return r;
    if (GW.preview && GW.preview.signals && GW.preview.signals.length) return GW.preview;
    return null;
  }
  function gwCompareState(q) {
    var r = gwCompareRoute();
    if (!r) return null;
    if (q && q.r === r && q.ready && q.noSig) return { r: r, ready: true, noSig: true };
    var timing, opt;
    if (q && q.r === r && q.ready && q.opt && q.timing) { timing = q.timing; opt = q.opt; }
    else {
      timing = gwTiming(r);
      if (!timing.items.length) return { r: r, ready: true, noSig: true };
      if (!timing.allResolved) return { r: r, ready: false };
      opt = gwOptimize(timing, Date.now());
      if (!opt) return { r: r, ready: false };
    }
    var n = timing.items.length, live = 0, measured = 0, example = 0;
    timing.items.forEach(function (t) {
      var b = gwBadgeOf(t.it);
      if (b.cls === 'live') live++; else if (b.cls === 'measured') measured++; else example++;
    });
    return {
      r: r, ready: true, n: n, timing: timing, opt: opt,
      nowWait: opt.now.waitSec, bestWait: opt.best.waitSec, bestD: opt.best.d,
      nowPassed: opt.now.passed, bestPassed: opt.best.passed,
      save: gwSavedWaitForRoute(r),   /* gwSavedWaitForRoute 와 같은 공식(지금 대기 − 최적 대기 · 0 이상)을 그대로 재사용 */
      live: live, measured: measured, example: example, at: Date.now()
    };
  }
  function gwComparePaint(q) {
    var card = $('gwCompare'); if (!card) return null;
    if (!sheetOpen || sheetMode !== 'home') return null;
    var st = gwCompareState(q);
    if (!st || st.noSig) { if (!card.hidden) card.hidden = true; return st; }
    if (card.hidden) card.hidden = false;
    var name = String(st.r.name || '내 길').replace(/\s+/g, ' ').slice(0, 18);
    setText($('gwCmpRoute'), name);
    var cellB = $('gwCmpBestCell'), subB = $('gwCmpBestSub');
    if (!st.ready) {
      setText($('gwCmpNowWait'), '…');
      setText($('gwCmpNowSub'), '신호 계산 중…');
      setText($('gwCmpBestLab'), '최적 출발');
      setText($('gwCmpBestWait'), '…');
      setText(subB, '');
      if (cellB) cellB.className = 'gwcmp-cell best';
      if (subB) subB.className = 'gwcmp-sub';
      setText($('gwCmpFoot'), '신호 정보를 불러오는 중이에요');
      card.setAttribute('aria-label', name + ' 지금 출발과 최적 출발 비교 · 신호 계산 중');
      return st;
    }
    var save = st.save || 0, bestFirst = st.bestD > 0;
    setText($('gwCmpNowWait'), gwWaitText(st.nowWait));
    setText($('gwCmpNowSub'), '예상 신호 대기 · ' + st.n + '곳 중 ' + st.nowPassed + '곳 통과');
    if (bestFirst) {
      setText($('gwCmpBestLab'), st.bestD + '초 뒤 출발 · 추천 ✨');
      setText($('gwCmpBestWait'), gwWaitText(st.bestWait));
      setText(subB, save > 0 ? ('절약 -' + save + '초!') : ('대기 ' + gwWaitText(st.bestWait)));
      if (cellB) cellB.className = 'gwcmp-cell best on' + (save > 0 ? '' : ' zero');
    } else {
      setText($('gwCmpBestLab'), '지금 출발이 최적 ✨');
      setText($('gwCmpBestWait'), gwWaitText(st.bestWait));
      setText(subB, '절약 0초 · ' + st.n + '곳 중 ' + st.bestPassed + '곳 통과');
      if (cellB) cellB.className = 'gwcmp-cell best on zero';
    }
    if (subB) subB.className = 'gwcmp-sub' + (bestFirst && save > 0 ? ' save' : '');
    var badges = [];
    if (st.live) badges.push('실시간 ' + st.live);
    if (st.measured) badges.push('보정됨 ' + st.measured);
    if (st.example) badges.push('예시 ' + st.example);
    setText($('gwCmpFoot'), '신호 ' + st.n + '곳 · ' + badges.join(' · ') + ' · 그린 웨이브 예상');
    GW._cmpPaint = { at: Date.now(), route: name, nowWait: Math.round(st.nowWait), bestWait: Math.round(st.bestWait), bestD: st.bestD, save: st.save || 0, n: st.n, nowPassed: st.nowPassed, bestPassed: st.bestPassed, live: st.live, measured: st.measured, example: st.example };
    card.setAttribute('aria-label', name + ' · 지금 출발 예상 대기 ' + gwWaitText(st.nowWait) + ', ' + (bestFirst ? st.bestD + '초 뒤 출발 추천, 예상 대기 ' + gwWaitText(st.bestWait) + (save > 0 ? ', ' + save + '초 절약' : '') : '지금 출발이 최적') + ' · 내 길 상세 열기');
    return st;
  }
  function gwCompareOpen() {
    var r = gwCompareRoute(); if (!r) return false;
    if (r.preview) { GW.view = 'detail'; GW.selectedId = null; gwOpenTripsSheet(); return true; }
    gwOpenTripsSheet();
    gwOpenRoute(r.id);
    return true;
  }
  function gwQuickSync(force) {
    var wrap = $('gwTop'); if (!wrap) return;
    var allowed = sheetOpen && sheetMode === 'home' && !GW.nav && !GW.pick && !assistOpen && sheetSnap !== 'full'
      && $('gwModal').hidden && $('loginModal').hidden && $('profileModal').hidden && $('noticeModal').hidden;
    var w = GW.weather;
    var pins = pinsList();
    var pinBar = $('pinBar');
    if (pinBar) {
      if (pins.length) pinBarEnsure(pins);
      pinBar.hidden = !(allowed && pins.length > 0);
    }
    var chip = $('gwWxChip');
    var wxOk = !!(w && w.ok);
    var chipOn = wxOk && allowed;
    if (chip) {
      if (wxOk) {
        var ct = w.chip;
        if (chip._t !== ct) {
          chip._t = ct;
          var ic = $('gwWxIco'), tx = $('gwWxTxt');
          if (ic) ic.textContent = w.chipIco || w.icon || '';
          if (tx) tx.textContent = w.chipTxt || ct;
          chip.setAttribute('aria-label', '현재 지역 날씨 · ' + (w.chipTxt || ct));
        }
        chip.hidden = !allowed;
        chip.classList.toggle('warn', !!w.severe);
      } else chip.hidden = true;
    }
    var q = gwQuickCompute();
    gwComparePaint(q);
    var card = $('gwQuickCard'), mini = $('gwQuickExpand');
    var hasQ = !!(q && (q.ready || q.r));
    if (card && mini) {
      var folded = !!GW.quickFold;
      card.hidden = !(allowed && hasQ && !folded);
      mini.hidden = !(allowed && hasQ && folded);
      if (q && q.ready) {
        var qp = gwQuickParts(q);
        var tnode = $('gwQuickTxt');
        if (tnode && tnode._t !== qp.main) { tnode._t = qp.main; tnode.textContent = qp.main; }
        var wnode = $('gwQuickWx');
        if (wnode) {
          wnode.hidden = !qp.wx;
          if (wnode._t !== qp.wx) { wnode._t = qp.wx; wnode.textContent = qp.wx; }
          wnode.classList.toggle('corr', !!(GW.weather && GW.weather.ok && GW.wxpace && GW.weather.factor < 1));
        }
        var mt = $('gwQuickMiniTxt');
        var mtxt = (q.noSig ? '출발 카드' : (q.opt && q.opt.best.d > 0 ? q.opt.best.d + '초 뒤 출발' : '지금 출발'));
        if (mt && mt._t !== mtxt) { mt._t = mtxt; mt.textContent = mtxt; }
      }
    }
    var show = allowed && (wxOk || hasQ || pins.length > 0);
    if (wrap.hidden !== !show) wrap.hidden = !show;
    document.body.classList.toggle('gw-top-on', show && allowed);
    document.body.classList.toggle('gw-qc-on', allowed && hasQ);
    document.body.classList.toggle('pins-on', allowed && pins.length > 0);
    /* 지도 위 겹침 방지: gwTop 실제 높이를 재서 왼쪽 HUD(top)·오른쪽 조작 버튼을 그 아래로 내린다 */
    var gh = (!wrap.hidden) ? Math.round(wrap.getBoundingClientRect().height) : 0;
    var ghs = gh + 'px';
    if (wrap._gh !== ghs) { wrap._gh = ghs; document.documentElement.style.setProperty('--gw-top-h', ghs); }
    var ctrls = $('mapCtrls');
    if (ctrls) {
      var curShift = parseFloat(document.documentElement.style.getPropertyValue('--ctrls-shift')) || 0;
      var needShift = 0;
      if (!wrap.hidden) {
        var wb = wrap.getBoundingClientRect().bottom;
        var ct = ctrls.getBoundingClientRect();
        var baseTop = ct.top - curShift, baseBottom = ct.bottom - curShift;
        if (ct.height > 0 && baseTop < wb + 8) {
          needShift = Math.ceil(wb + 8 - baseTop);
          var maxShift = 64;
          if (sheetEl && sheetOpen) maxShift = Math.max(0, Math.min(maxShift, Math.floor(sheetEl.getBoundingClientRect().top - 8 - baseBottom)));
          needShift = Math.min(needShift, maxShift);
        }
      }
      /* bottom 전환(.28s) 애니메이션 중에 측정하면 과보정되므로 0.35초 안에는 다시 계산하지 않는다 */
      if (Math.abs(curShift - needShift) > 0.5 && (Date.now() - (ctrls._shiftAt || 0) > 350)) {
        ctrls._shiftAt = Date.now();
        document.documentElement.style.setProperty('--ctrls-shift', needShift + 'px');
      }
    }
  }
  function gwQuickStart() {
    var q = gwQuickCompute();
    if (!q || !q.r) return;
    var r = q.r;
    gwEnsureSignals(r.signals).then(function () { gwStartGuidance(r, false); });
  }
  function gwQuickFoldToggle(fold) {
    GW.quickFold = !!fold; gwSavePref('quick', GW.quickFold);
    gwQuickSync(true);
  }

  /* ─────────── 후보 선택 · 저장된 길의 실제 도로 경로 보강 · 후보 전환 ─────────── */
  function gwApplyDraftPick(d, idx) {
    var c = d && d._routes && d._routes[idx]; if (!c) return false;
    d._pick = idx;
    d.signals = (c.sigs || []).map(gwSigCopy);
    d.path = c.path;
    d.road = { src: 'osm-foot', distM: c.distM, durSec: c.durSec || 0, at: Date.now() };
    d.alts = d._routes.map(function (x) { return { label: x.label || '', distM: x.distM, durSec: x.durSec || 0, path: x.path, signals: (x.sigs || []).map(gwSigCopy) }; });
    d.altIdx = idx;
    return true;
  }
  function gwAttachCands(d, rts, replace) {
    var now = Date.now();
    var cands = gwBuildCands(d.origin, d.dest, rts, now);
    d._routes = cands; d._routeState = 'ok'; d._sugging = false; d._fallback = false; d._cands = null;
    if (replace || !(d.signals && d.signals.length)) {
      gwApplyDraftPick(d, gwBestCandIdx(cands));
    } else {
      d._pick = -1;
      if (!d.alts || d.alts.length < 2) {
        d.alts = cands.map(function (x) { return { label: x.label || '', distM: x.distM, durSec: x.durSec || 0, path: x.path, signals: (x.sigs || []).map(gwSigCopy) }; });
        d.altIdx = gwBestCandIdx(cands);
      }
    }
    gwPaintBuilder();
    gwAiRequest(d, cands, function () { gwRefreshAiBox(d); });
  }
  function gwBuilderFallback(d, key, seq, replace) {
    d._routeState = 'fail'; d._routes = null; gwPaintBuilder();
    gwCorridorSearch(d.origin, d.dest).then(function (cands) {
      if (GW.draft !== d || d._sugKey !== key || d._sugSeq !== seq) return;
      d._sugging = false; d._routeState = 'fail'; d._routes = null; d._cands = cands; d._fallback = true; d._pick = -1;
      if (replace && !d.path) d.signals = cands.map(gwSigCopy);
      gwPaintBuilder();
    }, function () {
      if (GW.draft !== d || d._sugKey !== key || d._sugSeq !== seq) return;
      d._sugging = false; d._routeState = 'fail'; d._routes = null; gwPaintBuilder();
    });
  }
  /* 초안(d)의 후보 카드 영역 */
  function gwBuildDraftCands(d) {
    var sec = ce('div', 'gwb-sec gwb-route-sec');
    var head = ce('div', 'gwb-sec-head');
    head.appendChild(ce('b', '', '실제 보행 도로 경로'));
    var stTxt = d._routeState === 'ok' ? ('후보 ' + d._routes.length + '개') : (d._routeState === 'loading' ? '도로 찾는 중…' : '직선 추정');
    head.appendChild(ce('span', '', stTxt));
    sec.appendChild(head);
    if (d._routeState === 'loading' || (!d._routeState && d._sugging)) {
      sec.appendChild(ce('p', 'gw-card-empty', 'OpenStreetMap 보행 도로로 실제 걸을 수 있는 길을 찾고 있어요…'));
      return sec;
    }
    if (d._routeState === 'ok' && d._routes && d._routes.length) {
      var list = ce('div', 'gw-cands');
      d._routes.forEach(function (c, i) {
        var on = d._pick === i;
        var b = gwBtn('gw-cand' + (on ? ' on' : ''), '', function () {
          gwApplyDraftPick(d, i); gwPaintBuilder();
          gwAiRequest(d, d._routes, function () { gwRefreshAiBox(d); });
        }, { 'data-cand': String(i), 'aria-pressed': on ? 'true' : 'false' });
        var top = ce('div', 'gwc-top');
        top.appendChild(ce('b', 'gwc-no', '①②③'.charAt(i) || ((i + 1) + '.')));
        top.appendChild(ce('span', 'gwc-lab', c.label));
        if (on) top.appendChild(ce('span', 'gwc-pick', '선택됨'));
        b.appendChild(top);
        b.appendChild(ce('div', 'gwc-meta', fmtDist(c.distM) + ' · 약 ' + Math.max(1, Math.round(c.walkSec / 60)) + '분 · 신호 ' + c.nSig + '곳'));
        b.appendChild(ce('div', 'gwc-wait', c.waitTxt || ''));
        list.appendChild(b);
      });
      sec.appendChild(list);
      var ai = ce('div', 'gw-ai'); ai.id = 'gwCandAi'; sec.appendChild(ai);
      gwPaintAiInto(ai, d);
      sec.appendChild(ce('p', 'gw-form-note', 'OpenStreetMap 보행 도로 기준 · 길 위 30m 안의 보행신호만 담았어요'));
      return sec;
    }
    if (d._routeState === 'fail') {
      var fb = ce('div', 'gw-fb');
      fb.appendChild(ce('span', 'gw-fb-badge', '직선 추정(도로 연결 대기)'));
      fb.appendChild(ce('span', 'gw-fb-t', '도로 경로를 불러오지 못해 직선거리로 추정했어요 · 아래 ‘주변 신호 다시 찾기’로 다시 시도할 수 있어요'));
      sec.appendChild(fb);
    }
    return sec;
  }
  function gwRefreshAiBox(d) {
    if (!d || GW.draft !== d) return;
    var box = $('gwCandAi');
    if (box) gwPaintAiInto(box, d);
  }
  /* 후보 진로를 골랐을 때: 상세·지도·안내 모두 새 경로로 다시 그린다 */
  function gwPickAlt(r, idx) {
    if (!r || !r.alts || !r.alts[idx]) return;
    var a = r.alts[idx];
    r.path = gwReadPath(a.path) || r.path;
    r.signals = (a.signals || []).map(gwSigCopy);
    r.altIdx = idx;
    r.road = { src: 'osm-foot', distM: a.distM || 0, durSec: a.durSec || 0, at: Date.now() };
    r.updatedAt = Date.now();
    if (!r.preview) gwSaveRoutes();
    var navigating = !!(GW.nav && GW.nav.key === gwRouteKey(r));
    if (sheetMode === 'trips' && GW.view === 'detail') { gwRenderTrips(); gwUpdateDetailLive(Date.now(), true); gwFitRoute(r); }
    gwEnsureSignals(r.signals).then(function () { if (gwActiveRoute() === r) gwUpdateDetailLive(Date.now(), true); });
    gwLoadFieldReports(r);
    if (navigating) { gwStartGuidance(r, false); return; }
    toast('『' + (a.label || ('후보 ' + (idx + 1))) + '』 경로로 바꿨어요');
  }
  /* 저장된 길(또는 미리보기)에 실제 도로 경로가 없으면 받아서 보강한다 */
  function gwEnsureRoutePath(r) {
    if (!r || r._routing || (r.path && r.path.length >= 2) || r.roadFail) return;
    if (!gwValidLL(r.origin) || !gwValidLL(r.dest)) return;
    if (haversine(r.origin.lat, r.origin.lon, r.dest.lat, r.dest.lon) < 30) return;
    r._routing = true;
    gwOsrmFoot(r.origin, r.dest).then(function (res) {
      r._routing = false;
      if (!res.ok || !res.routes.length) {
        r.roadFail = true;
        if (gwActiveRoute() === r) gwUpdateDetailLive(Date.now(), true);
        return;
      }
      Promise.all(res.routes.map(function (rt) {
        return gwPathSignals(rt.path).then(function (sigs) { rt.sigs = sigs; return rt; }, function () { rt.sigs = []; return rt; });
      })).then(function (rts) {
        if (gwActiveRoute() !== r && !(GW.nav && GW.nav.route === r)) return;
        var cands = gwBuildCands(r.origin, r.dest, rts, Date.now());
        var best = gwBestCandIdx(cands);
        var keep = (r.alts && r.alts.length > 1) ? Math.max(0, Math.min(r.alts.length - 1, r.altIdx || 0)) : best;
        r.alts = cands.map(function (c) { return { label: c.label || '', distM: c.distM, durSec: c.durSec || 0, path: c.path, signals: (c.sigs || []).map(gwSigCopy) }; });
        r.altIdx = keep;
        r.path = cands[keep].path;
        r.road = { src: 'osm-foot', distM: cands[keep].distM, durSec: cands[keep].durSec || 0, at: Date.now() };
        if (cands[keep].sigs && cands[keep].sigs.length) r.signals = cands[keep].sigs.map(gwSigCopy);
        r.roadFail = false;
        if (!r.preview) { r.updatedAt = Date.now(); gwSaveRoutes(); } else { r.updatedAt = Date.now(); }
        gwEnsureSignals(r.signals).then(function () {
          if (gwActiveRoute() === r) { gwRenderTrips(); gwUpdateDetailLive(Date.now(), true); gwFitRoute(r); gwLoadFieldReports(r); }
          if (GW.nav && GW.nav.route === r) { try { gwDrawRoute(r); } catch (e) {} }
        });
        gwQuickSync(true);
      });
    }, function () { r._routing = false; r.roadFail = true; });
  }
  function gwBuildAltCard(r) {
    var cands = gwAltCands(r);
    var card = ce('section', 'gw-card gw-alt-card');
    var head = ce('div', 'gw-card-head');
    head.appendChild(ce('b', '', '길 후보'));
    head.appendChild(ce('span', 'gw-card-sub', '실제 보행 도로 기준 · 누르면 그 길로 바뀌어요'));
    card.appendChild(head);
    var list = ce('div', 'gw-alts');
    cands.forEach(function (c, i) {
      var on = (r.altIdx === i);
      var b = gwBtn('gw-alt-row' + (on ? ' on' : ''), '', function () { gwPickAlt(r, i); }, { 'data-alt': String(i), 'aria-pressed': on ? 'true' : 'false' });
      var top = ce('div', 'gwa-top');
      top.appendChild(ce('b', 'gwa-no', '①②③'.charAt(i) || ((i + 1) + '.')));
      top.appendChild(ce('span', 'gwa-lab', c.label));
      if (on) top.appendChild(ce('span', 'gwa-on', '지금 길'));
      b.appendChild(top);
      b.appendChild(ce('div', 'gwa-meta', fmtDist(c.distM) + ' · 약 ' + Math.max(1, Math.round(c.walkSec / 60)) + '분 · 신호 ' + c.nSig + '곳'));
      b.appendChild(ce('div', 'gwa-wait', c.waitTxt));
      list.appendChild(b);
    });
    card.appendChild(list);
    var ai = ce('div', 'gw-ai'); ai.id = 'gwAltAi'; card.appendChild(ai);
    gwPaintAiInto(ai, r);
    gwAiRequest(r, cands, function () {
      var box = $('gwAltAi');
      if (box && gwActiveRoute() === r) gwPaintAiInto(box, r);
    });
    return card;
  }
  function gwBuildFieldCard() {
    var card = ce('section', 'gw-card gw-field-card');
    var head = ce('div', 'gw-card-head');
    head.appendChild(ce('b', '', '보행 주의 · 현장 알림'));
    head.appendChild(ce('span', 'gw-card-sub', '실제 제보 · 최근 72시간'));
    card.appendChild(head);
    var box = ce('div', 'gwf'); box.id = 'gwFieldBox';
    card.appendChild(box);
    return card;
  }
  function gwRouteBadgeText(r) {
    if (!r) return '';
    if (r.path && r.path.length >= 2) return '🛣 실제 도로';
    if (r._routing) return '도로 찾는 중…';
    if (r.roadFail) return '도로 연결 실패 · 직선 추정';
    return '직선 추정(도로 연결 대기)';
  }
  function gwRouteLatLngs(route) {
    if (route.path && route.path.length >= 2) {
      var out = [];
      for (var i = 0; i < route.path.length; i++) out.push(new kakao.maps.LatLng(route.path[i][0], route.path[i][1]));
      return out;
    }
    var path = [new kakao.maps.LatLng(route.origin.lat, route.origin.lon)];
    route.signals.forEach(function (s) { path.push(new kakao.maps.LatLng(s.lat, s.lon)); });
    path.push(new kakao.maps.LatLng(route.dest.lat, route.dest.lon));
    return path;
  }

  /* ─────────── 내 길 탭 열기 · 렌더 ─────────── */
  function gwOpenTripsSheet() {
    if (!sheetEl) return;
    sheetOpen = true;
    sheetEl.classList.add('open');
    sheetEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    closeTransient('trips');
    setSheetMode('trips');
    applySheetSnap('full');
    setActiveTab('trips');
  }
  function gwOnTripsOpen() {
    gwRenderTrips();
    var tb = $('tripsBody'); if (tb) tb.scrollTop = 0;
  }
  function gwTripsBody() { return $('tripsBody'); }
  function gwActiveRoute() {
    if (GW.preview) return GW.preview;
    for (var i = 0; i < GW.routes.length; i++) if (GW.routes[i].id === GW.selectedId) return GW.routes[i];
    return null;
  }
  function gwEnsureTripsSheetFull() {
    if (sheetOpen && sheetMode === 'trips' && sheetSnap !== 'full' && !isDesktopPanel()) applySheetSnap('full');
  }
  function gwRenderTrips() {
    var body = gwTripsBody(); if (!body) return;
    clearNode(body);
    if (GW.view === 'detail' && gwActiveRoute()) gwBuildDetail(body);
    else { GW.view = 'list'; gwBuildList(body); }
    updateScrollFade();
  }
  /* ─────────── 초록이 한 줄 브리핑 (실제 로드된 날씨·신호 값만 사용 · 과장·환각 금지) ───────────
     · 날씨: GW.weather(Open-Meteo) 실제 값 · 신호: gwTiming/gwOptimize/getCfg(it).red 실제 값
     · 아무 값도 없으면 지어내지 않고 “불러오면 알려드릴게요” 라고 말한다. */
  var CHOROKI_ORD = ['첫', '두', '세', '네', '다섯', '여섯'];
  function chorokiBrief() {
    var w = GW.weather, wOk = !!(w && w.ok);
    var r = gwCompareRoute();
    var timing = null, opt = null, items = [], longest = null, live = 0, measured = 0, example = 0;
    if (r) {
      timing = gwTiming(r);
      items = timing.items;
      if (timing.allResolved && items.length) {
        opt = gwOptimize(timing, Date.now());
        items.forEach(function (t, i) {
          var b = gwBadgeOf(t.it);
          if (b.cls === 'live') live++; else if (b.cls === 'measured') measured++; else example++;
          if (!t.it) return;
          var red = Math.round(getCfg(t.it).red || 0);
          if (!longest || red > longest.red) longest = { red: red, idx: i, name: t.sig.title || t.it.title || '신호' };
        });
      }
    }
    var text = '', basis = [];
    var severe = wOk && !!w.severe;
    if (severe) {
      var pct = w.pct || 0;
      if (w.snow) text = '눈이 와요 · 길이 미끄러우니 평소보다 ' + pct + '% 천천히, 조금 일찍 나가요!';
      else if (w.rain) text = '비 오니 조금 서두르세요! 걸음이 ' + pct + '% 느려져요';
      else if (w.wind) text = '바람이 세요 · 조금 서두르세요! 걸음이 ' + pct + '% 느려져요';
      else if (w.cold) text = '한파예요 · 조금 서두르세요! 걸음이 ' + pct + '% 느려져요';
      else if (w.hot) text = '더위예요 · 그늘에서 쉬어 가며 걸어요';
      else text = w.chipTxt + ' · ' + w.tip;
      if (opt && opt.best.d > 0) text += ' · ' + opt.best.d + '초 뒤 출발하면 대기가 ' + gwWaitText(opt.best.waitSec) + '예요';
      basis.push(w.label + ' ' + w.tempTxt + (pct ? ' · 속도 -' + pct + '%' : ''));
    } else if (opt) {
      var n = items.length;
      var others = 0, oc = 0;
      items.forEach(function (t, i) { if (i !== longest.idx && t.it) { others += Math.round(getCfg(t.it).red || 0); oc++; } });
      var avgOthers = oc ? others / oc : 0;
      var ord = CHOROKI_ORD[longest.idx] || (longest.idx + 1 + '');
      if (longest.red >= 80 && (oc === 0 || longest.red >= avgOthers * 1.15)) {
        text = '오늘 ' + ord + ' 번째 신호가 좀 길어요! (빨강 ' + longest.red + '초)';
      } else if (opt.best.d > 0) {
        text = '지금 나가면 ' + gwWaitText(opt.now.waitSec) + ' 기다려요 · ' + opt.best.d + '초 뒤 출발하면 ' + gwWaitText(opt.best.waitSec) + '!';
      } else if (opt.best.passed === n) {
        text = '지금 출발하면 ' + n + '곳 모두 초록불이에요! 바로 나가요';
      } else {
        text = '지금 출발하면 ' + n + '곳 중 ' + opt.best.passed + '곳 초록불 · 대기 ' + gwWaitText(opt.best.waitSec);
      }
      if (wOk) basis.push(w.label + ' ' + w.tempTxt);
      var b2 = [];
      if (live) b2.push('실시간 ' + live);
      if (measured) b2.push('보정됨 ' + measured);
      if (example) b2.push('예시 ' + example);
      basis.push('신호 ' + n + '곳(' + b2.join(' · ') + ')');
    } else if (wOk) {
      text = w.icon + ' ' + w.chipTxt + ' · ' + w.tip;
      basis.push(w.label + ' ' + w.tempTxt + ' · ' + w.chipTxt);
    } else {
      text = '날씨와 내 길 신호를 불러오면 오늘 나가기 좋은 시각을 한 줄로 알려드릴게요';
    }
    return { text: text, basis: basis.length ? ('근거 · ' + basis.join(' · ')) : '근거 · 불러온 값 없음' };
  }
  function chorokiBriefCached(now) {
    var c = GW._brief;
    if (c && (now - c.at) < 800) return c;
    var b = chorokiBrief();
    GW._brief = { at: now, text: b.text, basis: b.basis };
    return GW._brief;
  }
  function gwBuildBriefCard() {
    var b = chorokiBrief();
    var card = ce('section', 'gw-card chkb'); card.id = 'chorokiBrief';
    var row = ce('div', 'chkb-row');
    var av = document.createElement('img'); av.className = 'choroki chkb-ava'; av.src = CHOROKI_AVA; av.alt = ''; av.setAttribute('aria-hidden', 'true');
    row.appendChild(av);
    var tx = ce('div', 'chkb-tx');
    tx.appendChild(ce('b', 'chkb-name', '초록이 한 줄 브리핑'));
    var p = ce('p', 'chkb-line', b.text); p.id = 'chorokiBriefTxt';
    tx.appendChild(p);
    row.appendChild(tx);
    card.appendChild(row);
    var bs = ce('span', 'chkb-basis', b.basis); bs.id = 'chorokiBriefBasis';
    card.appendChild(bs);
    return card;
  }
  function gwPaintBrief() {
    var el = $('chorokiBriefTxt'), hb = $('gwHeroBriefTxt');
    if (!el && !hb) return;
    var b = chorokiBriefCached(Date.now());
    if (el && el._t !== b.text) { el._t = b.text; el.textContent = b.text; }
    if (hb && hb._t !== b.text) { hb._t = b.text; hb.textContent = b.text; }
    var bs = $('chorokiBriefBasis');
    if (bs && bs._t !== b.basis) { bs._t = b.basis; bs.textContent = b.basis; }
  }
  function gwBuildWxRow() {
    var w = GW.weather;
    var row = ce('div', 'gw-wx-row' + (w && w.ok && w.severe ? ' warn' : ''));
    row.id = 'gwWxRow';
    if (w && w.ok) {
      row.appendChild(ce('span', 'gwwr-ico', w.icon));
      var tx = ce('span', 'gwwr-t');
      tx.appendChild(ce('b', '', w.chipTxt));
      tx.appendChild(ce('span', '', (GW.wxpace && w.factor < 1) ? ('걸음 속도 -' + w.pct + '% 자동 보정 · ' + w.tip) : w.tip));
      row.appendChild(tx);
    } else {
      row.appendChild(ce('span', 'gwwr-ico', '🌤️'));
      var tx2 = ce('span', 'gwwr-t');
      tx2.appendChild(ce('b', '', '현재 지역 날씨'));
      tx2.appendChild(ce('span', '', '날씨를 불러오면 걸음 속도를 자동으로 맞춰 드려요'));
      row.appendChild(tx2);
    }
    return row;
  }
  function gwBuildList(body) {
    if (!GW.places.length && !GW.routes.length) { body.appendChild(gwBuildEmpty()); return; }
    body.appendChild(gwBuildBriefCard());
    body.appendChild(gwBuildWxRow());
    body.appendChild(gwBuildSavedCard());
    body.appendChild(gwBuildPaceCard());
    body.appendChild(gwBuildPlacesCard());
    body.appendChild(gwBuildRoutesCard());
    body.appendChild(ce('p', 'gw-foot', '신호 예측은 공공데이터 주기·주민 실측·실시간 값을 바탕으로 한 예상이에요 · 실제 횡단 전 신호등을 꼭 눈으로 확인하세요. 도로 경로는 OpenStreetMap, 날씨는 Open-Meteo(둘 다 무료·회원가입 없음)에서 계산해요.'));
    gwUpdateListSummaries(Date.now(), true);
  }
  /* 내 길 리포트: 이번 주 초록불에서 아낀 시간 요약 + 공유 카드 만들기 */
  function gwBuildSavedCard() {
    var s = savedTimeSummary();
    var card = ce('section', 'gw-card gw-saved');
    card.id = 'gwSavedCard';
    var head = ce('div', 'gw-card-head');
    head.appendChild(ce('b', '', '⏱ 이번 주 아낀 시간'));
    head.appendChild(ce('span', 'gw-card-sub', '이 기기에만 저장'));
    card.appendChild(head);
    var big = ce('div', 'gws-main');
    big.appendChild(ce('span', 'gws-lab', '초록불에 딱 맞춰 건넌 시간'));
    big.appendChild(ce('b', 'gws-big', s.has ? savedFmt(s.weekSec) : '0초'));
    card.appendChild(big);
    if (s.has) {
      card.appendChild(ce('p', 'gws-sub', '오늘 ' + savedFmt(s.todaySec) + ' · 출발 안내 ' + fmtN(s.weekGuide) + '번 · 초록 통과 ' + fmtN(s.weekPass) + '회'));
      var row = ce('div', 'gws-acts');
      row.appendChild(gwBtn('gw-btn ghost', '🖼️ 한 장 카드 만들기', function () { openSavedCardModal(); }, { id: 'gwSavedCardBtn' }));
      card.appendChild(row);
    } else {
      card.appendChild(ce('p', 'gw-card-empty', '첫 길 안내 후 자동 계산돼요 · 그린 웨이브 출발 안내를 쓰거나 초록불에 통과하면 여기에 쌓여요.'));
    }
    return card;
  }
  function gwBuildEmpty() {
    var wrap = ce('div', 'gw-empty');
    var art = ce('div', 'gw-empty-art'); art.setAttribute('aria-hidden', 'true');
    art.innerHTML = '<svg viewBox="0 0 48 48" width="38" height="38" fill="none" stroke="#03C75A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="37" r="4.6"/><circle cx="36" cy="11" r="4.6"/><path d="M16.8 37h6.6a5.2 5.2 0 0 0 0-10.4h-2a5.2 5.2 0 0 1 0-10.4h10.6"/></svg>';
    wrap.appendChild(art);
    wrap.appendChild(ce('b', 'gw-empty-t', '초록불에 딱 맞춰 출발하세요'));
    wrap.appendChild(ce('p', 'gw-empty-d', '집·학교처럼 자주 가는 길을 저장하면, 신호 주기를 계산해 “지금 출발”과 “몇 초 뒤 출발” 중 초록불을 가장 많이 만나는 출발 시각을 알려드려요.'));
    var row = ce('div', 'gw-empty-btns');
    row.appendChild(gwBtn('gw-btn primary', '🏠 내 집 설정하기', function () { gwOpenPlaceEditor(null); }));
    row.appendChild(gwBtn('gw-btn ghost', '📍 내 주변으로 바로 테스트', gwDemoAroundCenter));
    wrap.appendChild(row);
    wrap.appendChild(ce('p', 'gw-empty-note', '🔒 저장한 집·길은 이 기기에만 보관돼요'));
    return wrap;
  }
  function gwBuildPaceCard() {
    var card = ce('section', 'gw-card gw-pace');
    var head = ce('div', 'gw-card-head');
    head.appendChild(ce('b', '', '내 걸음 속도'));
    head.appendChild(ce('span', 'gw-card-sub', '바꾸면 도착 시각·추천 출발이 바로 다시 계산돼요'));
    card.appendChild(head);
    var seg = ce('div', 'gw-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', '걸음 속도');
    GW_PACES.forEach(function (p) {
      var on = Math.abs(p.v - GW.pace) < 0.001;
      var b = gwBtn('gw-seg-btn' + (on ? ' on' : ''), '', function () { gwSetPace(p.v); }, { 'data-pace': String(p.v), 'aria-pressed': on ? 'true' : 'false' });
      b.appendChild(ce('b', '', p.label));
      b.appendChild(ce('small', '', p.v.toFixed(1) + ' m/s'));
      seg.appendChild(b);
    });
    card.appendChild(seg);
    card.appendChild(gwSwitchRow('gwWxPaceSwitch', GW.wxpace, '날씨 자동 보정', gwWxPaceText(), gwToggleWxpace, 'gwWxPaceSub'));
    return card;
  }
  function gwSetPace(v) {
    GW.pace = v; gwSavePace();
    var btns = document.querySelectorAll('.gw-seg-btn[data-pace]');
    for (var i = 0; i < btns.length; i++) {
      var on = Math.abs(Number(btns[i].getAttribute('data-pace')) - v) < 0.001;
      btns[i].classList.toggle('on', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var sub = $('gwWxPaceSub'); if (sub) { sub._t = gwWxPaceText(); sub.textContent = sub._t; }
    if (sheetMode === 'trips' && GW.view === 'detail') gwUpdateDetailLive(Date.now(), true);
    else gwUpdateListSummaries(Date.now(), true);
    gwQuickSync(true);
  }
  function gwBuildPlacesCard() {
    var card = ce('section', 'gw-card');
    var head = ce('div', 'gw-card-head');
    head.appendChild(ce('b', '', '자주 가는 곳'));
    head.appendChild(gwBtn('gw-mini-add', '＋ 추가', function () { gwOpenPlaceEditor(null); }, { id: 'gwAddPlaceBtn' }));
    card.appendChild(head);
    if (!GW.places.length) {
      card.appendChild(ce('p', 'gw-card-empty', '아직 저장한 곳이 없어요. 집·학교·학원을 추가해 두면 한 번에 길을 만들어 드려요.'));
      return card;
    }
    var list = ce('div', 'gw-places');
    GW.places.forEach(function (p) {
      var item = ce('div', 'gw-place'); item.setAttribute('data-place', p.id);
      var top = ce('div', 'gwp-top');
      top.appendChild(ce('span', 'gwp-ico', gwPlaceIcon(p.kind)));
      var nm = ce('div', 'gwp-name'); nm.appendChild(ce('b', '', p.label)); nm.appendChild(ce('small', '', p.lat.toFixed(4) + ', ' + p.lon.toFixed(4)));
      top.appendChild(nm);
      top.appendChild(gwBtn('gwp-ico-btn', '✎', function () { gwOpenPlaceEditor(p); }, { 'aria-label': p.label + ' 수정' }));
      top.appendChild(gwBtn('gwp-ico-btn danger', '🗑', function () { gwDeletePlace(p.id); }, { 'aria-label': p.label + ' 삭제' }));
      item.appendChild(top);
      var acts = ce('div', 'gwp-acts');
      acts.appendChild(gwBtn('gw-chip-btn', '여기서 출발', function () { gwStartFromPlace(p, 'origin'); }, { 'data-act': 'from-place' }));
      acts.appendChild(gwBtn('gw-chip-btn green', '여기로 가는 길', function () { gwStartFromPlace(p, 'dest'); }, { 'data-act': 'to-place' }));
      item.appendChild(acts);
      list.appendChild(item);
    });
    card.appendChild(list);
    card.appendChild(ce('p', 'gw-priv-note', '🔒 이 목록은 이 기기(브라우저)에만 저장돼요 · 길을 찾을 때만 출발·도착 좌표를 OpenStreetMap 보행 경로 서버로 보내요(저장 안 함)'));
    return card;
  }
  function gwBuildRoutesCard() {
    var card = ce('section', 'gw-card');
    var head = ce('div', 'gw-card-head');
    head.appendChild(ce('b', '', '내 길'));
    head.appendChild(gwBtn('gw-mini-add', '＋ 새 길', function () { gwOpenBuilder(null); }, { id: 'gwNewRouteBtn' }));
    card.appendChild(head);
    if (!GW.routes.length) {
      card.appendChild(ce('p', 'gw-card-empty', '아직 저장한 길이 없어요. ＋ 새 길을 눌러 출발지와 도착지를 골라 보세요.'));
      return card;
    }
    var list = ce('div', 'gw-routes');
    GW.routes.forEach(function (r) {
      var row = ce('div', 'gw-route'); row.setAttribute('data-route', r.id);
      var mainBtn = gwBtn('gwr-main', '', function () { gwOpenRoute(r.id); });
      var top = ce('div', 'gwr-top');
      top.appendChild(ce('b', 'gwr-name', r.name));
      top.appendChild(ce('span', 'gwr-count', '신호 ' + r.signals.length + '곳'));
      mainBtn.appendChild(top);
      var pathTxt = r.origin.label + ' → ' + r.dest.label;
      if (r.name !== pathTxt) mainBtn.appendChild(ce('span', 'gwr-path', pathTxt));
      var sum = ce('span', 'gwr-sum', ' '); sum.setAttribute('data-gw-sum', r.id); mainBtn.appendChild(sum);
      row.appendChild(mainBtn);
      row.appendChild(gwBtn('gwr-go', '▶', function () { gwOpenRoute(r.id); setTimeout(function () { gwStartGuidanceFromId(r.id); }, 40); }, { 'aria-label': r.name + ' 안내 시작' }));
      list.appendChild(row);
    });
    card.appendChild(list);
    return card;
  }
  function gwUpdateListSummaries(now) {
    gwPaintBrief();
    var els = document.querySelectorAll('[data-gw-sum]');
    if (!els.length) return;
    for (var i = 0; i < els.length; i++) {
      var id = els[i].getAttribute('data-gw-sum'), r = null;
      GW.routes.forEach(function (x) { if (x.id === id) r = x; });
      if (!r) continue;
      var sm = gwRouteSummary(r, now);
      setText(els[i], sm.text);
      if (!sm.ready && !r._ensuring) {
        r._ensuring = true;
        (function (rr) { gwEnsureSignals(rr.signals).then(function () { rr._ensuring = false; gwUpdateListSummaries(Date.now()); }); })(r);
      }
    }
  }

  /* ─────────── 자주 가는 곳 편집 · 길 만들기 ─────────── */
  function gwOpenModal(title) {
    var m = $('gwModal'); if (!m) return;
    closeTransient('gw');
    var t = $('gwmTitle'); if (t) t.textContent = title || '';
    m.hidden = false;
    var c = m.querySelector('.pm-card'); if (c) c.scrollTop = 0;
    syncModalClass();
  }
  function gwCloseModal() {
    var m = $('gwModal'); if (!m || m.hidden) return;
    m.hidden = true;
    syncModalClass();
  }
  function gwOpenPlaceEditor(place, keepDraft) {
    var st = keepDraft ? place : (place ? { id: place.id, kind: place.kind, label: place.label, lat: place.lat, lon: place.lon } : { id: null, kind: 'home', label: '', lat: null, lon: null });
    gwOpenModal(place && place.id ? '장소 수정' : '자주 가는 곳 추가');
    var body = $('gwModalBody'); clearNode(body);

    var seg = ce('div', 'gw-kinds');
    GW_PRESETS.forEach(function (pr) {
      var on = st.kind === pr.kind;
      var b = gwBtn('gw-kind' + (on ? ' on' : ''), pr.icon + ' ' + (pr.label || '직접'), function () {
        st.kind = pr.kind;
        var lab = $('gwpLabel');
        if (lab && pr.label && (!lab.value || GW_PRESETS.some(function (x) { return x.label === lab.value; }))) { lab.value = pr.label; st.label = pr.label; }
        var all = seg.querySelectorAll('.gw-kind');
        for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', all[i] === b);
      }, { 'data-kind': pr.kind });
      seg.appendChild(b);
    });
    body.appendChild(seg);

    var field = ce('label', 'gw-field'); field.appendChild(ce('span', '', '이름'));
    var inp = document.createElement('input'); inp.type = 'text'; inp.id = 'gwpLabel'; inp.maxLength = 16;
    var defLabel = st.label || ((GW_PRESETS.filter(function (x) { return x.kind === st.kind; })[0] || {}).label || '');
    inp.value = defLabel; inp.placeholder = '예: 집, 학교, 학원'; inp.autocomplete = 'off';
    inp.addEventListener('input', function () { st.label = inp.value; });
    field.appendChild(inp); body.appendChild(field);

    var coord = ce('div', 'gw-coord'); coord.id = 'gwpCoord';
    function paintCoord() {
      clearNode(coord);
      if (gwValidLL(st)) { coord.classList.add('set'); coord.appendChild(ce('b', '', '위치 설정됨')); coord.appendChild(ce('span', '', (+st.lat).toFixed(5) + ', ' + (+st.lon).toFixed(5))); }
      else { coord.classList.remove('set'); coord.appendChild(ce('b', '', '아직 위치가 없어요')); coord.appendChild(ce('span', '', '아래에서 위치를 정해 주세요')); }
    }
    paintCoord(); body.appendChild(coord);

    var acts = ce('div', 'gw-coord-acts');
    acts.appendChild(gwBtn('gw-btn soft', '📍 내 위치로', function () {
      var btn = this; btn.disabled = true;
      geoLocate(function (pos) { st.lat = +pos.lat.toFixed(6); st.lon = +pos.lon.toFixed(6); paintCoord(); btn.disabled = false; },
        function (err) { btn.disabled = false; toast(geoErrMessage(err || {})); });
    }, { id: 'gwpUseGeo' }));
    acts.appendChild(gwBtn('gw-btn soft', '🗺️ 지도에서 찍기', function () { gwBeginPick(st, 'place'); }, { id: 'gwpPickMap' }));
    acts.appendChild(gwBtn('gw-btn soft', '🚦 가까운 신호', function () { gwShowNearbySignalPicker(st, paintCoord); }, { id: 'gwpNearSig' }));
    body.appendChild(acts);

    var nearBox = ce('div', 'gw-near-pick'); nearBox.id = 'gwNearPick'; nearBox.hidden = true; body.appendChild(nearBox);
    var msg = ce('p', 'gw-form-msg'); msg.id = 'gwpMsg'; msg.setAttribute('role', 'alert'); msg.hidden = true; body.appendChild(msg);

    var save = gwBtn('gw-btn primary wide', st.id ? '저장' : '추가하기', function () {
      var label = (($('gwpLabel') && $('gwpLabel').value) || '').trim();
      if (!label) { msg.hidden = false; msg.textContent = '이름을 적어 주세요 (예: 집)'; if ($('gwpLabel')) $('gwpLabel').focus(); return; }
      if (!gwValidLL(st)) { msg.hidden = false; msg.textContent = '위치를 먼저 정해 주세요 · 내 위치 · 지도에서 찍기 · 가까운 신호 중 하나'; return; }
      msg.hidden = true;
      if (st.id) {
        GW.places.forEach(function (p) { if (p.id === st.id) { p.kind = st.kind; p.label = label.slice(0, 16); p.lat = +st.lat; p.lon = +st.lon; } });
      } else {
        GW.places.push({ id: gwUid('p'), kind: st.kind, label: label.slice(0, 16), lat: +st.lat, lon: +st.lon });
      }
      gwSavePlaces();
      gwCloseModal();
      toast(st.id ? '장소를 수정했어요' : '“' + label + '” 저장했어요 · 이 기기에만 보관돼요');
      if (sheetMode !== 'trips') gwOpenTripsSheet(); else { GW.view = 'list'; gwRenderTrips(); gwEnsureTripsSheetFull(); }
    }, { id: 'gwpSave' });
    body.appendChild(save);
    body.appendChild(ce('p', 'gw-form-note', '저장한 위치는 이 기기에만 보관되고 서버로 보내지 않아요.'));
  }
  function gwShowNearbySignalPicker(st, paintCoord) {
    var box = $('gwNearPick'); if (!box) return;
    box.hidden = false; clearNode(box);
    box.appendChild(ce('div', 'gnp-title', '가까운 보행신호 불러오는 중…'));
    var center = null;
    try { var c = map.getCenter(); center = { lat: c.getLat(), lon: c.getLng() }; } catch (e) {}
    if (!center && lastPos) center = { lat: lastPos.lat, lon: lastPos.lon };
    if (!center) { clearNode(box); box.appendChild(ce('div', 'gnp-title', '지도를 볼 수 있을 때 선택할 수 있어요')); return; }
    var reg = nearestRegionFor(center.lat, center.lon);
    if (!reg) return;
    getShard(reg.code).catch(function () { return null; }).then(function (sh) {
      clearNode(box);
      if (!sh) { box.appendChild(ce('div', 'gnp-title', '주변 신호를 불러오지 못했어요')); return; }
      var arr = sh.items.filter(gwIsPedSignal).filter(function (it) { return it.type === 'cw'; });
      if (!arr.length) arr = sh.items.filter(gwIsPedSignal);
      arr.sort(function (a, b) { return haversine(center.lat, center.lon, a.lat, a.lon) - haversine(center.lat, center.lon, b.lat, b.lon); });
      box.appendChild(ce('div', 'gnp-title', '지도 가운데에서 가까운 신호'));
      arr.slice(0, 6).forEach(function (it) {
        var b = gwBtn('gnp-item', '', function () {
          st.lat = +it.lat.toFixed(6); st.lon = +it.lon.toFixed(6);
          var lab = $('gwpLabel');
          if (lab && !(lab.value || '').trim()) { lab.value = it.title || '횡단보도'; st.label = lab.value; }
          paintCoord(); box.hidden = true;
        });
        b.appendChild(ce('b', '', it.title || '횡단보도'));
        b.appendChild(ce('span', '', fmtDist(haversine(center.lat, center.lon, it.lat, it.lon)) + ' · ' + gwBadgeOf(it).label));
        box.appendChild(b);
      });
    });
  }
  function gwDeletePlace(id) {
    var now = Date.now();
    if (gwArmed.place !== id || now - gwArmed.placeAt > 3000) { gwArmed.place = id; gwArmed.placeAt = now; toast('한 번 더 누르면 삭제돼요'); return; }
    gwArmed.place = '';
    GW.places = GW.places.filter(function (p) { return p.id !== id; });
    gwSavePlaces(); toast('장소를 삭제했어요'); gwRenderTrips();
  }
  function gwDeleteRoute(id) {
    var now = Date.now();
    if (gwArmed.route !== id || now - gwArmed.routeAt > 3000) { gwArmed.route = id; gwArmed.routeAt = now; toast('한 번 더 누르면 삭제돼요'); return; }
    gwArmed.route = '';
    GW.routes = GW.routes.filter(function (r) { return r.id !== id; });
    gwSaveRoutes();
    if (GW.selectedId === id) { GW.selectedId = null; GW.view = 'list'; }
    toast('길을 삭제했어요'); gwRenderTrips();
  }
  function gwStartFromPlace(p, dir) {
    var other = null;
    for (var i = 0; i < GW.places.length; i++) {
      var q = GW.places[i];
      if (q.id === p.id) continue;
      if (!other || q.kind === 'home') other = q;
    }
    var draft = { id: null, name: '', origin: null, dest: null, signals: [], nameTouched: false };
    var pt = { label: p.label, lat: p.lat, lon: p.lon };
    if (dir === 'origin') draft.origin = pt; else draft.dest = pt;
    if (other) {
      var ot = { label: other.label, lat: other.lat, lon: other.lon };
      if (dir === 'origin') draft.dest = ot; else draft.origin = ot;
    }
    gwOpenBuilder(draft);
  }
  function gwAutoName(d) { return (d.origin && d.dest) ? ((d.origin.label || '출발') + ' → ' + (d.dest.label || '도착')) : ''; }
  function gwOpenBuilder(arg, keepDraft) {
    var draft;
    if (arg && keepDraft) draft = arg;
    else if (arg && arg.id) draft = { id: arg.id, name: arg.name, origin: { label: arg.origin.label, lat: arg.origin.lat, lon: arg.origin.lon }, dest: { label: arg.dest.label, lat: arg.dest.lat, lon: arg.dest.lon }, signals: arg.signals.map(function (s) { return { id: s.id, title: s.title, road: s.road || '', lat: s.lat, lon: s.lon, region: s.region || '' }; }), nameTouched: true, path: arg.path || null, road: arg.road || null, alts: arg.alts || null, altIdx: arg.altIdx || 0 };
    else if (arg) draft = arg;
    else draft = { id: null, name: '', origin: null, dest: null, signals: [], nameTouched: false };
    GW.draft = draft;
    gwOpenModal(draft.id ? '길 편집' : '새 길 만들기');
    gwPaintBuilder();
    if (gwValidLL(draft.origin) && gwValidLL(draft.dest) && draft._sugKey !== gwDraftKey(draft)) gwBuilderSuggest(!draft.id);
  }
  function gwDraftKey(d) { return d.origin.lat.toFixed(5) + ',' + d.origin.lon.toFixed(5) + '>' + d.dest.lat.toFixed(5) + ',' + d.dest.lon.toFixed(5); }
  function gwOnDraftEndpointChanged() {
    var d = GW.draft; if (!d) return;
    if (!d.nameTouched) d.name = '';
    if (gwValidLL(d.origin) && gwValidLL(d.dest) && haversine(d.origin.lat, d.origin.lon, d.dest.lat, d.dest.lon) >= 30) {
      if (!d.id) d.signals = [];
      d.path = null; d.road = null; d.alts = null; d.altIdx = 0; d._routes = null; d._routeState = ''; d._pick = 0;
      d._ai = null; d._aiKey = ''; d._aiKind = ''; d._aiBusy = false;
      d._sugKey = '';
      gwBuilderSuggest(!d.id);
    } else {
      d._sugKey = ''; d._cands = null; d._sugging = false; d._routes = null; d._routeState = ''; d.path = null; d.road = null; d.alts = null;
      gwPaintBuilder();
    }
  }
  function gwBuilderSuggest(replace) {
    var d = GW.draft; if (!d || !gwValidLL(d.origin) || !gwValidLL(d.dest)) return;
    var key = gwDraftKey(d);
    if (d._sugKey === key && !replace) return;
    d._sugKey = key; d._cands = null; d._sugging = true; d._sigReady = false;
    d._routes = null; d._routeState = 'loading'; d._ai = null; d._aiKey = ''; d._aiKind = ''; d._aiBusy = false;
    var seq = (d._sugSeq = (d._sugSeq || 0) + 1);
    gwPaintBuilder();
    gwOsrmFoot(d.origin, d.dest).then(function (res) {
      if (GW.draft !== d || d._sugKey !== key || d._sugSeq !== seq) return;
      if (!res.ok || !res.routes.length) { gwBuilderFallback(d, key, seq, replace); return; }
      Promise.all(res.routes.map(function (rt) {
        return gwPathSignals(rt.path).then(function (sigs) { rt.sigs = sigs; return rt; }, function () { rt.sigs = []; return rt; });
      })).then(function (rts) {
        if (GW.draft !== d || d._sugKey !== key || d._sugSeq !== seq) return;
        gwAttachCands(d, rts, replace);
      }, function () {
        if (GW.draft === d && d._sugKey === key) gwBuilderFallback(d, key, seq, replace);
      });
    });
  }
  function gwDraftEdited(d) { if (!d) return; d._pick = -1; d.alts = null; d.altIdx = 0; }
  function gwDraftMove(i, dir) {
    var d = GW.draft; if (!d) return;
    var j = i + dir; if (j < 0 || j >= d.signals.length) return;
    var t = d.signals[i]; d.signals[i] = d.signals[j]; d.signals[j] = t;
    gwDraftEdited(d);
    gwPaintBuilder();
  }
  function gwBuilderEndpoint(key, lab) {
    var d = GW.draft;
    var grp = ce('div', 'gwb-group');
    grp.appendChild(ce('span', '', lab));
    var chips = ce('div', 'gwb-chips');
    var cur = d[key];
    GW.places.forEach(function (p) {
      var on = cur && Math.abs(cur.lat - p.lat) < 1e-6 && Math.abs(cur.lon - p.lon) < 1e-6;
      chips.appendChild(gwBtn('gwb-chip' + (on ? ' on' : ''), gwPlaceIcon(p.kind) + ' ' + p.label, function () {
        d[key] = { label: p.label, lat: p.lat, lon: p.lon };
        gwOnDraftEndpointChanged();
      }, { 'data-ep': key }));
    });
    chips.appendChild(gwBtn('gwb-chip', '📍 현재 위치', function () {
      var use = function (pos) { d[key] = { label: '현재 위치', lat: +pos.lat.toFixed(6), lon: +pos.lon.toFixed(6) }; gwOnDraftEndpointChanged(); };
      if (lastPos && Date.now() - (lastPos.at || 0) < 120000) { use(lastPos); return; }
      geoLocate(use, function (err) { toast(geoErrMessage(err || {})); });
    }, { 'data-ep': key }));
    chips.appendChild(gwBtn('gwb-chip', '🗺️ 지도에서 찍기', function () { gwBeginPick(d, key); }, { 'data-ep': key }));
    grp.appendChild(chips);
    if (cur && gwValidLL(cur)) grp.appendChild(ce('small', 'gwb-cur', '선택: ' + (cur.label || '') + ' (' + (+cur.lat).toFixed(4) + ', ' + (+cur.lon).toFixed(4) + ')'));
    return grp;
  }
  function gwPaintBuilder() {
    var d = GW.draft; if (!d) return;
    var body = $('gwModalBody'); if (!body) return;
    clearNode(body);

    var f = ce('label', 'gw-field'); f.appendChild(ce('span', '', '길 이름 (비워 두면 자동)'));
    var nameInp = document.createElement('input'); nameInp.type = 'text'; nameInp.id = 'gwbName'; nameInp.maxLength = 30; nameInp.autocomplete = 'off';
    nameInp.value = d.nameTouched ? (d.name || '') : gwAutoName(d);
    nameInp.placeholder = '예: 집 → 학교';
    nameInp.addEventListener('input', function () { d.name = nameInp.value; d.nameTouched = true; });
    f.appendChild(nameInp); body.appendChild(f);

    body.appendChild(gwBuilderEndpoint('origin', '출발'));
    body.appendChild(gwBuilderEndpoint('dest', '도착'));

    if (gwValidLL(d.origin) && gwValidLL(d.dest) && haversine(d.origin.lat, d.origin.lon, d.dest.lat, d.dest.lon) >= 30) {
      body.appendChild(gwBuildDraftCands(d));
    }

    var sec = ce('div', 'gwb-sec');
    var selHead = ce('div', 'gwb-sec-head');
    selHead.appendChild(ce('b', '', '이 길의 보행신호'));
    selHead.appendChild(ce('span', '', d.signals.length + '곳'));
    sec.appendChild(selHead);
    if (d.signals.length) {
      var dpath = (gwValidLL(d.origin) && gwValidLL(d.dest) && d.path) ? d.path : null;
      var dtm = gwTiming({ origin: gwValidLL(d.origin) ? d.origin : d.signals[0], dest: gwValidLL(d.dest) ? d.dest : d.signals[d.signals.length - 1], path: dpath, signals: d.signals });
      d.signals.forEach(function (s, i) {
        var cumM = dtm.items[i] ? dtm.items[i].distM : 0;
        var row = ce('div', 'gw-sig-row'); row.setAttribute('data-sig', s.id);
        var it = gwFindItem(s);
        var main = ce('div', 'gsr-main');
        main.appendChild(ce('b', '', (gwValidLL(d.origin) ? (i + 1) + '. ' : '') + (s.title || '횡단보도')));
        var subParts = [];
        subParts.push((dpath ? '길 위 ' : '도보 약 ') + fmtDist(Math.round(cumM)));
        subParts.push(it ? gwBadgeOf(it).label : '예시');
        if (s.road && s.road !== s.title) subParts.push(s.road);
        main.appendChild(ce('span', '', subParts.join(' · ')));
        row.appendChild(main);
        row.appendChild(gwBtn('gsr-btn', '↑', function () { gwDraftMove(i, -1); }, { 'aria-label': '위로' }));
        row.appendChild(gwBtn('gsr-btn', '↓', function () { gwDraftMove(i, 1); }, { 'aria-label': '아래로' }));
        row.appendChild(gwBtn('gsr-btn', '✕', function () { d.signals.splice(i, 1); gwDraftEdited(d); gwPaintBuilder(); }, { 'aria-label': '빼기' }));
        sec.appendChild(row);
      });
    } else if (!gwValidLL(d.origin) || !gwValidLL(d.dest)) {
      sec.appendChild(ce('p', 'gw-card-empty', '출발지와 도착지를 고르면 길 주변의 보행신호를 자동으로 찾아 드려요.'));
    } else if (d._sugging) {
      sec.appendChild(ce('p', 'gw-card-empty', '이 길 주변의 보행신호를 찾는 중…'));
    } else if (!(d._cands && d._cands.length)) {
      sec.appendChild(ce('p', 'gw-card-empty', '이 구간에서는 보행신호를 찾지 못했어요. 지도에서 신호를 열어 ‘내 길에 담기’로 추가할 수 있어요.'));
    }
    if (d._cands && d._cands.length) {
      var rest = d._cands.filter(function (c) { return !d.signals.some(function (s) { return s.id === c.id; }); });
      if (rest.length) {
        var addSec = ce('div', 'gwb-sec');
        var ah = ce('div', 'gwb-sec-head'); ah.appendChild(ce('b', '', '길 주변에서 찾은 신호')); ah.appendChild(ce('span', '', rest.length + '곳'));
        addSec.appendChild(ah);
        rest.forEach(function (c) {
          var row = ce('div', 'gw-sig-row');
          var it = gwFindItem(c) || c.it;
          var main = ce('div', 'gsr-main');
          main.appendChild(ce('b', '', c.title));
          main.appendChild(ce('span', '', fmtDist(Math.round(c.alongM)) + ' · ' + (it ? gwBadgeOf(it).label : '예시')));
          row.appendChild(main);
          row.appendChild(gwBtn('gsr-btn add', '＋', function () {
            d.signals.push({ id: c.id, title: c.title, road: c.road || '', lat: c.lat, lon: c.lon, region: c.region || '' });
            gwDraftEdited(d);
            gwPaintBuilder();
          }, { 'aria-label': c.title + ' 추가' }));
          addSec.appendChild(row);
        });
        sec.appendChild(addSec);
      }
    }
    if (gwValidLL(d.origin) && gwValidLL(d.dest) && !d._sugging) {
      sec.appendChild(gwBtn('gw-mini-add', '주변 신호 다시 찾기', function () { gwBuilderSuggest(true && !d.id); }));
    }
    body.appendChild(sec);

    var msg = ce('p', 'gw-form-msg'); msg.id = 'gwbMsg'; msg.setAttribute('role', 'alert'); msg.hidden = true; body.appendChild(msg);
    body.appendChild(gwBtn('gw-btn primary wide', d.id ? '수정 저장' : '이 길 저장', gwBuilderSave, { id: 'gwbSave' }));
    body.appendChild(ce('p', 'gw-form-note', '신호 순서는 도보 거리순으로 자동 정렬돼요 · ↑ ↓ 로 바꿀 수 있어요. 저장한 길은 이 기기에만 보관돼요.'));
  }
  function gwBuilderSave() {
    var d = GW.draft; if (!d) return;
    var msg = $('gwbMsg');
    function fail(t) { if (msg) { msg.hidden = false; msg.textContent = t; } return false; }
    if (!gwValidLL(d.origin)) { fail('출발지를 골라 주세요'); return; }
    if (!gwValidLL(d.dest)) { fail('도착지를 골라 주세요'); return; }
    if (haversine(d.origin.lat, d.origin.lon, d.dest.lat, d.dest.lon) < 30) { fail('출발지와 도착지가 너무 가까워요'); return; }
    var auto = gwAutoName(d);
    var name = (((d.nameTouched && d.name) ? d.name : auto) || '내 길').trim().slice(0, 30) || '내 길';
    var rec = {
      id: d.id || gwUid('r'), name: name,
      origin: { label: d.origin.label || '출발', lat: +d.origin.lat, lon: +d.origin.lon },
      dest: { label: d.dest.label || '도착', lat: +d.dest.lat, lon: +d.dest.lon },
      signals: d.signals.map(gwSigCopy),
      updatedAt: Date.now()
    };
    var pth = gwPackPath(d.path);
    if (pth) {
      rec.path = pth;
      rec.road = d.road ? { src: 'osm-foot', distM: Math.round(+d.road.distM || 0), durSec: Math.round(+d.road.durSec || 0), at: d.road.at || Date.now() } : { src: 'osm-foot', distM: 0, durSec: 0, at: Date.now() };
      if (d.alts && d.alts.length > 1) {
        rec.alts = d.alts.map(function (a) { return { label: a.label || '', distM: Math.round(+a.distM || 0), durSec: Math.round(+a.durSec || 0), path: a.path, signals: (a.signals || []).map(gwSigCopy) }; });
        rec.altIdx = Math.max(0, Math.round(+d.altIdx || 0));
      }
    }
    if (d.id) { GW.routes.forEach(function (r, i) { if (r.id === d.id) GW.routes[i] = rec; }); }
    else GW.routes.push(rec);
    gwSaveRoutes();
    gwMarkLastRoute(rec.id);
    gwCloseModal();
    toast(d.id ? '길을 수정했어요' : '“' + name + '” 저장했어요 · 이 기기에만 보관돼요');
    GW.preview = null; GW.selectedId = rec.id; GW.view = 'detail';
    if (sheetMode !== 'trips') gwOpenTripsSheet(); else { gwRenderTrips(); gwEnsureTripsSheetFull(); }
    gwEnsureSignals(rec.signals).then(function () { if (GW.selectedId === rec.id && GW.view === 'detail') { gwRenderTrips(); gwUpdateDetailLive(Date.now(), true); } });
    gwFitRoute(rec);
  }
  function gwOpenRoute(id) {
    var r = null; GW.routes.forEach(function (x) { if (x.id === id) r = x; });
    if (!r) return;
    GW.preview = null; GW.selectedId = id; GW.view = 'detail';
    gwMarkLastRoute(id);
    gwRenderTrips();
    gwEnsureTripsSheetFull();
    var tb = gwTripsBody(); if (tb) tb.scrollTop = 0;
    gwEnsureSignals(r.signals).then(function () {
      if (GW.view === 'detail' && GW.selectedId === id) { gwRenderTrips(); gwUpdateDetailLive(Date.now(), true); }
    });
    gwFitRoute(r);
  }
  function gwCloseDetail() { GW.preview = null; GW.view = 'list'; gwRenderTrips(); gwEnsureTripsSheetFull(); var tb = gwTripsBody(); if (tb) tb.scrollTop = 0; }
  function gwSavePreviewRoute() {
    var p = GW.preview; if (!p) return;
    var rec = { id: gwUid('r'), name: '내 주변 미리보기', origin: { label: p.origin.label, lat: p.origin.lat, lon: p.origin.lon }, dest: { label: p.dest.label, lat: p.dest.lat, lon: p.dest.lon }, signals: p.signals.slice(), updatedAt: Date.now() };
    if (p.path && p.path.length >= 2) {
      rec.path = gwPackPath(p.path);
      rec.road = p.road ? { src: 'osm-foot', distM: Math.round(+p.road.distM || 0), durSec: Math.round(+p.road.durSec || 0), at: p.road.at || Date.now() } : { src: 'osm-foot', distM: 0, durSec: 0, at: Date.now() };
      if (p.alts && p.alts.length > 1) { rec.alts = p.alts; rec.altIdx = Math.max(0, Math.round(+p.altIdx || 0)); }
    }
    GW.routes.push(rec); gwSaveRoutes(); GW.preview = null; GW.selectedId = rec.id; GW.view = 'detail'; gwMarkLastRoute(rec.id);
    toast('이 길을 내 길에 저장했어요 · 이 기기에만 보관돼요');
    gwRenderTrips(); gwEnsureTripsSheetFull(); gwUpdateDetailLive(Date.now(), true);
  }
  function gwOpenSignalFromRoute(sig) {
    gwEnsureSignals([sig]).then(function () {
      if (itemById[sig.id]) openSignalById(sig.id);
      else toast('신호 정보를 불러오지 못했어요');
    });
  }
  function gwOpenAddSignal() {
    var it = selectedId ? itemById[selectedId] : null;
    if (!it) return;
    var sig = { id: it.id, title: it.title || '횡단보도', road: it.road || '', lat: it.lat, lon: it.lon, region: it.region || '' };
    gwOpenModal('내 길에 담기');
    var body = $('gwModalBody'); clearNode(body);
    body.appendChild(ce('p', 'gwm-lead', '“' + (it.title || '이 신호') + '”을(를) 어느 길에 담을까요?'));
    if (GW.routes.length) {
      GW.routes.forEach(function (r) {
        var has = r.signals.some(function (s) { return s.id === sig.id; });
        var b = gwBtn('gw-route-pick', '', function () {
          if (has) { toast('이미 이 길에 담겨 있어요'); return; }
          r.signals.push(sig); r.updatedAt = Date.now(); gwSaveRoutes(); gwCloseModal();
          toast('“' + r.name + '”에 담았어요');
          if (sheetMode === 'trips' && GW.view === 'detail') { gwRenderTrips(); gwUpdateDetailLive(Date.now(), true); }
        }, { 'data-route-pick': r.id });
        b.appendChild(ce('b', '', r.name));
        b.appendChild(ce('span', '', r.signals.length + '곳' + (has ? ' · 이미 담김' : '')));
        body.appendChild(b);
      });
    } else {
      body.appendChild(ce('p', 'gw-card-empty', '아직 저장한 길이 없어요 · 새 길을 만들면서 이 신호를 담아 보세요.'));
    }
    body.appendChild(gwBtn('gw-btn primary wide', '＋ 이 신호로 새 길 만들기', function () {
      gwOpenBuilder({ id: null, name: '', origin: null, dest: null, signals: [sig], nameTouched: false });
    }, { id: 'gwNewFromSignal' }));
  }

  /* ─────────── 내 주변 미리보기 (저장하지 않는 데모) ─────────── */
  function gwDemoCorridorAround(first, all) {
    var mLat = 110540, mLon = 111320 * Math.cos(first.lat * Math.PI / 180);
    var best = null;
    for (var k = 0; k < 8; k++) {
      var a = k * Math.PI / 4, ux = Math.cos(a), uy = Math.sin(a);
      var S = { lat: first.lat - uy * 70 / mLat, lon: first.lon - ux * 70 / mLon };
      var D = { lat: first.lat + uy * 430 / mLat, lon: first.lon + ux * 430 / mLon };
      var found = [];
      for (var i = 0; i < all.length; i++) {
        var it = all[i];
        if (haversine(first.lat, first.lon, it.lat, it.lon) > 620) continue;
        var pr = gwSegProject(S, D, it.lat, it.lon);
        if (!pr || pr.t < -0.03 || pr.t > 1.03 || pr.perp > 50) continue;
        found.push({ it: it, along: pr.along * GW_WALK, perp: pr.perp });
      }
      if (found.length < 2) continue;
      var kept = gwDedupeCorridor(found).slice(0, 4);
      if (!kept.length) continue;
      if (haversine(first.lat, first.lon, kept[0].it.lat, kept[0].it.lon) > 95) continue;
      var perpSum = 0; kept.forEach(function (x) { perpSum += x.perp; });
      var score = kept.length * 100 - perpSum * 0.25;
      if (!best || score > best.score) best = { score: score, kept: kept, S: S, D: D };
    }
    return best;
  }
  function gwDemoAroundCenter() {
    var center = null;
    try { var c = map.getCenter(); center = { lat: c.getLat(), lon: c.getLng() }; } catch (e) {}
    if (!center) { toast('지도를 불러온 뒤 다시 눌러 주세요'); return; }
    var regs = REGIONS.filter(function (r) { return bboxContains(r, center.lat, center.lon); });
    if (!regs.length) { var nr = nearestRegionFor(center.lat, center.lon); if (nr) regs = [nr]; }
    if (!regs.length) { toast('지도를 도시 근처로 옮긴 뒤 다시 눌러 주세요'); return; }
    regs = regs.slice(0, 4);
    toast('주변 보행신호를 찾고 있어요…');
    Promise.all(regs.map(function (r) { return getShard(r.code).catch(function () { return null; }); })).then(function (shards) {
      var all = [];
      shards.forEach(function (sh) {
        if (!sh) return;
        sh.items.forEach(function (it) { if (gwIsPedSignal(it)) all.push(it); });
      });
      if (!all.length) { toast('주변에서 보행신호를 찾지 못했어요 · 지도를 도시 쪽으로 옮겨 보세요'); return; }
      var cw = all.filter(function (it) { return it.type === 'cw'; });
      var pool = cw.length >= 3 ? cw : all;
      pool.sort(function (a, b) { return haversine(center.lat, center.lon, a.lat, a.lon) - haversine(center.lat, center.lon, b.lat, b.lon); });
      var first = pool[0];
      var best = gwDemoCorridorAround(first, all);
      var chosen, origin, dest;
      if (best) {
        chosen = best.kept.map(function (f) { return { id: f.it.id, title: f.it.title || '횡단보도', road: f.it.road || '', lat: f.it.lat, lon: f.it.lon, region: f.it.region || '' }; });
        origin = { label: '지금 보는 주변', lat: best.S.lat, lon: best.S.lon };
        dest = { label: '미리보기 도착', lat: best.D.lat, lon: best.D.lon };
      } else {
        var near = pool.slice(0, 3);
        var mLat = 110540, mLon = 111320 * Math.cos(first.lat * Math.PI / 180);
        origin = { label: '지금 보는 주변', lat: first.lat - 70 / mLat, lon: first.lon };
        var last = near[near.length - 1];
        var farD = haversine(first.lat, first.lon, last.lat, last.lon) + 80;
        var dLat = last.lat - first.lat, dLon = last.lon - first.lon, dn = Math.sqrt(dLat * dLat + dLon * dLon);
        if (dn < 1e-7) { dLat = 1; dLon = 0; dn = 1; }
        dest = { label: '미리보기 도착', lat: first.lat + dLat / dn * farD / mLat, lon: first.lon + dLon / dn * farD / mLon };
        chosen = near.map(function (it) { return { id: it.id, title: it.title || '횡단보도', road: it.road || '', lat: it.lat, lon: it.lon, region: it.region || '' }; });
      }
      var route = { id: 'preview', preview: true, name: '내 주변 미리보기', origin: origin, dest: dest, signals: chosen };
      GW.preview = route; GW.selectedId = null; GW.view = 'detail';
      gwRenderTrips();
      gwEnsureTripsSheetFull();
      var tb = gwTripsBody(); if (tb) tb.scrollTop = 0;
      gwEnsureSignals(route.signals).then(function () { gwUpdateDetailLive(Date.now(), true); });
      gwFitRoute(route);
      gwEnsureRoutePath(route);
    });
  }

  /* ─────────── 길 상세(히어로·타임라인) ─────────── */
  function gwBuildDetail(body) {
    var r = gwActiveRoute(); if (!r) { GW.view = 'list'; gwBuildList(body); return; }
    var nav = ce('div', 'gw-dnav');
    nav.appendChild(gwBtn('gw-back', '‹ 내 길', gwCloseDetail, { 'aria-label': '내 길 목록으로', id: 'gwBackBtn' }));
    var dPath = r.origin.label + ' → ' + r.dest.label;
    var nm = ce('div', 'gw-dnav-name'); nm.appendChild(ce('b', '', r.name)); nm.appendChild(ce('span', '', r.name === dPath ? ('보행신호 ' + r.signals.length + '곳 기준') : dPath));
    nav.appendChild(nm);
    if (r.preview) nav.appendChild(ce('span', 'gw-badge preview', '미리보기'));
    else {
      nav.appendChild(gwBtn('gw-icon-btn', '✎', function () { gwOpenBuilder(r); }, { 'aria-label': '길 편집', id: 'gwEditRouteBtn' }));
      nav.appendChild(gwBtn('gw-icon-btn danger', '🗑', function () { gwDeleteRoute(r.id); }, { 'aria-label': '길 삭제', id: 'gwDeleteRouteBtn' }));
    }
    body.appendChild(nav);

    var hero = ce('section', 'gw-hero'); hero.id = 'gwHero';
    var top = ce('div', 'gwh-top');
    top.appendChild(ce('span', 'gwh-kicker', '그린 웨이브 · 최적 출발'));
    var hp = ce('span', 'gwh-pace'); hp.id = 'gwHeroPace'; top.appendChild(hp);
    hero.appendChild(top);
    var roadRow = ce('div', 'gwh-roadrow');
    var roadB = ce('span', 'gwh-road' + (r.path && r.path.length >= 2 ? ' ok' : ''));
    roadB.id = 'gwRoadBadge';
    roadB.textContent = gwRouteBadgeText(r);
    roadRow.appendChild(roadB);
    hero.appendChild(roadRow);
    var rec = ce('div', 'gwh-rec'); rec.id = 'gwHeroRec';
    var recA = ce('span', 'gwh-rec-a'); recA.id = 'gwRecA'; rec.appendChild(recA);
    var recB = ce('b', 'gwh-rec-b'); recB.id = 'gwRecB'; rec.appendChild(recB);
    var recSub = ce('span', 'gwh-rec-sub'); recSub.id = 'gwRecSub'; rec.appendChild(recSub);
    hero.appendChild(rec);
    var nowL = ce('div', 'gwh-now'); nowL.id = 'gwHeroNow'; hero.appendChild(nowL);
    var cta = ce('button', 'gw-start-btn'); cta.type = 'button'; cta.id = 'gwStartBtn';
    cta.innerHTML = '<svg class="gw-ring" id="gwRing" viewBox="0 0 36 36" aria-hidden="true"><circle class="gw-ring-bg" cx="18" cy="18" r="15"/><circle class="gw-ring-fg" id="gwRingFg" cx="18" cy="18" r="15"/></svg><span class="gw-start-ico" id="gwStartIco" aria-hidden="true">▶</span><span class="gw-start-lab" id="gwStartLab">지금 출발 안내 시작</span>';
    cta.addEventListener('click', gwOnStartBtn);
    hero.appendChild(cta);
    hero.appendChild(gwBtn('gw-start-now', '지금 바로 출발하기 →', function () { var rr = gwActiveRoute(); if (rr) gwStartGuidance(rr, false); }, { id: 'gwStartNow' }));
    var meta = ce('div', 'gwh-meta'); meta.id = 'gwHeroMeta'; hero.appendChild(meta);
    var notes = ce('div', 'gwh-notes'); notes.id = 'gwHeroNotes'; hero.appendChild(notes);
    /* 초록이 한 줄 브리핑 (실제 날씨·신호 값 기준) */
    var brfB = chorokiBrief();
    var brf = ce('div', 'gwh-brief'); brf.id = 'gwHeroBrief';
    var bav = document.createElement('img'); bav.className = 'choroki gwh-brief-ava'; bav.src = CHOROKI_AVA; bav.alt = ''; bav.setAttribute('aria-hidden', 'true');
    brf.appendChild(bav);
    var btx = ce('span', 'gwh-brief-t', brfB.text); btx.id = 'gwHeroBriefTxt'; btx._t = brfB.text;
    brf.appendChild(btx);
    hero.appendChild(brf);
    body.appendChild(hero);

    var altCard = (r.alts && r.alts.length > 1) ? gwBuildAltCard(r) : null;
    if (altCard) body.appendChild(altCard);

    body.appendChild(gwBuildPaceCard());
    body.appendChild(gwBuildAlertCard());
    body.appendChild(gwBuildBurstCard());
    body.appendChild(gwBuildFieldCard());

    var tlCard = ce('section', 'gw-card gw-tl-card');
    var tlHead = ce('div', 'gw-card-head');
    tlHead.appendChild(ce('b', '', '도착 예상 타임라인'));
    tlHead.appendChild(ce('span', 'gw-card-sub', '지금 출발 기준 · 실시간 재계산'));
    tlCard.appendChild(tlHead);
    var tl = ce('ol', 'gw-tl'); tl.id = 'gwTl';
    var timing = gwTiming(r);
    timing.items.forEach(function (t, i) {
      var li = ce('li', 'gw-tl-item'); li.setAttribute('data-tl-idx', String(i)); li.setAttribute('data-sig', t.sig.id);
      li.appendChild(ce('span', 'gw-tl-dot'));
      var cardB = gwBtn('gw-tl-main', '', function () { gwOpenSignalFromRoute(t.sig); }, { 'aria-label': (t.sig.title || '횡단보도') + ' 지도에서 보기' });
      var ttop = ce('div', 'gwtl-top');
      ttop.appendChild(ce('b', 'gwtl-name', t.sig.title || '횡단보도'));
      var it = t.it || gwFindItem(t.sig);
      var bd = gwBadgeOf(it);
      ttop.appendChild(ce('span', 'gw-badge ' + bd.cls, bd.label));
      cardB.appendChild(ttop);
      var l2 = ce('div', 'gwtl-meta'); l2.appendChild(ce('span', 'gwtl-dist', '')); cardB.appendChild(l2);
      cardB.appendChild(ce('div', 'gwtl-status', ''));
      li.appendChild(cardB);
      tl.appendChild(li);
    });
    tlCard.appendChild(tl);
    var tlNote = (r.path && r.path.length >= 2)
      ? '신호를 누르면 지도에서 자세히 볼 수 있어요 · 실제 보행 도로(OpenStreetMap)를 따라 잰 거리이고, 길 위 30m 안의 보행신호만 담았어요.'
      : '신호를 누르면 지도에서 자세히 볼 수 있어요 · 도보 거리는 직선거리에 1.25배를 곱한 예상치예요.';
    tlCard.appendChild(ce('p', 'gw-tl-note', tlNote));
    body.appendChild(tlCard);

    if (r.preview) {
      var saveRow = ce('div', 'gw-preview-save');
      saveRow.appendChild(gwBtn('gw-btn primary wide', '이 길 저장하기', gwSavePreviewRoute, { id: 'gwSavePreviewBtn' }));
      body.appendChild(saveRow);
    }
    body.appendChild(ce('p', 'gw-foot', '예측은 공공데이터 주기·주민 실측·실시간 값을 바탕으로 한 예상이에요 · 실제 횡단 전 신호등을 꼭 눈으로 확인하세요. 도로 경로·날씨는 OpenStreetMap·Open-Meteo(무료)에서 계산해요.'));
    gwUpdateAlertUI();
    gwUpdateDetailLive(Date.now(), true);
    gwPaintFieldBox();
    gwWeatherEnsure();
    gwEnsureRoutePath(r);
    gwLoadFieldReports(r);
    if (r.alts && r.alts.length > 1) {
      var ac = gwAltCands(r);
      gwAiRequest(r, ac, function () {
        var box = $('gwAltAi');
        if (box && gwActiveRoute() === r) gwPaintAiInto(box, r);
      });
    }
  }
  /* ─────────── Waze식 길 위 1탭 돌발 제보 (신호 고장 · 공사 중 · 빙판·미끄럼) ───────────
     · DB 변경 0: 기존 support_tickets 폼(오류·수정 문의)을 프리필 상태로 열기만 한다(자동 제출 0).
     · ticket_type 은 기존 check 제약의 5종 중 가장 가까운 값만 사용한다(새 유형을 만들지 않는다).
     · 비로그인 → 기존 로그인 모달 게이트(requireLoginForEdit) · 전화·이메일·링크 차단은 moderateText 그대로. */
  var BURST_REPORTS = {
    fail: { key: 'fail', label: '신호 고장', ico: '🚨', type: '시간 오차', prefix: '[돌발: 신호 고장] ', hint: '예: 횡단보도 신호등이 아예 켜지지 않아요' },
    work: { key: 'work', label: '공사 중', ico: '🚧', type: '신호 위치·누락', prefix: '[돌발: 공사 중] ', hint: '예: 공사로 횡단보도가 임시로 막혀 있어요' },
    ice: { key: 'ice', label: '빙판·미끄럼', ico: '❄️', type: '기능 건의', prefix: '[돌발: 빙판·미끄럼] ', hint: '예: 횡단보도에 얼음이 얼어 미끄러워요' }
  };
  function gwBurstRow(cls) {
    var row = ce('div', cls || 'gw-burst-row');
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', '돌발 제보 1탭');
    ['fail', 'work', 'ice'].forEach(function (k) {
      var b = BURST_REPORTS[k];
      var btn = ce('button', 'gw-burst-btn', b.ico + ' ' + b.label);
      btn.type = 'button'; btn.setAttribute('data-burst', k);
      btn.setAttribute('aria-label', '돌발 제보 · ' + b.label + ' 문의 양식 열기');
      row.appendChild(btn);
    });
    return row;
  }
  function gwBuildBurstCard() {
    var card = ce('section', 'gw-card gw-burst-card'); card.id = 'gwBurstCard';
    var head = ce('div', 'gw-card-head');
    head.appendChild(ce('b', '', '🚨 길 위 돌발 제보'));
    head.appendChild(ce('span', 'gw-card-sub', '1탭으로 문의 양식 열기 · 자동 접수 안 돼요'));
    card.appendChild(head);
    card.appendChild(gwBurstRow('gw-burst-row'));
    card.appendChild(ce('p', 'gw-card-empty', '로그인 후 접수 · 신호 고장·공사·빙판을 고르면 문의 양식에 내용이 미리 채워져요. 확인 후 「접수하기」를 눌러야 전송돼요.'));
    return card;
  }
  function burstReport(kind) {
    var b = BURST_REPORTS[kind]; if (!b) return false;
    if (!isLoggedIn()) { requireLoginForEdit('돌발 제보는 로그인 후 접수할 수 있어요 · 자동으로 보내지 않아요'); return false; }
    openAssist();
    openTicketForm(b.type, b.prefix);
    setText($('asTicketTitle'), '돌발 제보 · ' + b.label);
    var desc = $('asTicketDesc');
    if (desc) {
      desc.placeholder = b.hint;
      desc.setAttribute('data-burst', kind);
      desc.setAttribute('data-burst-base', b.prefix);
    }
    var form = $('assistTicket');
    if (form && form.scrollIntoView) { try { form.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    toast('‘' + b.label + '’ 돌발 제보를 채워 두었어요 · 확인 후 접수하기를 눌러 주세요');
    return true;
  }
  function gwBuildAlertCard() {
    var card = ce('section', 'gw-card gw-alert-card');
    var head = ce('div', 'gw-card-head');
    head.appendChild(ce('b', '', '알림'));
    head.appendChild(ce('span', 'gw-card-sub', '화면을 켜 둔 동안'));
    card.appendChild(head);
    card.appendChild(gwSwitchRow('gwSoundSwitch', GW.sound, '소리·진동 알림', '출발 5초 전·출발 시각·길 안내 순간에 가볍게 울려요', function () {
      GW.sound = !GW.sound; gwSaveSound(); gwUpdateAlertUI();
      if (GW.sound) gwAlertCue('tick');
      toast(GW.sound ? '소리·진동 알림을 켰어요' : '소리·진동 알림을 껐어요');
    }));
    card.appendChild(gwSwitchRow('gwNotifySwitch', GW.notify && gwNotifyPerm() === 'granted', '휴대폰 알림', '', gwToggleNotify, 'gwNotifySub'));
    var hint = ce('p', 'gw-notify-hint'); hint.id = 'gwNotifyHint'; hint.hidden = true; hint.setAttribute('role', 'status'); card.appendChild(hint);
    return card;
  }
  function gwSwitchRow(id, on, title, sub, onTap, subId) {
    var row = ce('div', 'gw-sw-row');
    var txt = ce('div', 'gw-sw-txt'); txt.appendChild(ce('b', '', title));
    var sp = ce('span', '', sub || ''); if (subId) sp.id = subId; txt.appendChild(sp);
    row.appendChild(txt);
    var sw = ce('button', 'gw-switch' + (on ? ' on' : '')); sw.type = 'button'; sw.id = id;
    sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', on ? 'true' : 'false'); sw.setAttribute('aria-label', title);
    sw.appendChild(ce('i', ''));
    sw.addEventListener('click', onTap);
    row.appendChild(sw);
    return row;
  }

  /* ─────────── 알림(소리·진동 + 휴대폰 알림) ─────────── */
  function gwAlertCue(kind) {
    if (!GW.sound) return;
    try { if (navigator.vibrate) navigator.vibrate(kind === 'count5' ? [70, 50, 70] : [90, 40, 90]); } catch (e) {}
    var ac = ensureAlertAudio(); if (!ac) return;
    try {
      var seq = kind === 'go' ? [[880, 0], [1320, 0.12]] : (kind === 'count5' ? [[740, 0], [740, 0.14]] : [[660, 0], [880, 0.1]]);
      seq.forEach(function (f) {
        var o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.value = f[0];
        var t0 = ac.currentTime + f[1];
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.08, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
        o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + 0.22);
      });
    } catch (e) {}
  }
  function gwNotifySupported() { return typeof window.Notification !== 'undefined' && typeof window.Notification === 'function'; }
  function gwNotifyPerm() { try { return gwNotifySupported() ? Notification.permission : 'unsupported'; } catch (e) { return 'unsupported'; } }
  function gwNotifySubText() {
    var p = gwNotifyPerm();
    if (p === 'granted' && GW.notify) return '켜짐 · 5초 전·출발 시각·길 안내 순간에 휴대폰으로도 알려드려요';
    if (p === 'unsupported') return gwIsIOS() ? '아이폰은 「홈 화면에 추가」 후 열어야 상단 알림이 떠요' : '이 브라우저는 알림을 지원하지 않아요';
    if (p === 'denied') return '브라우저 설정에서 알림이 꺼져 있어요';
    return '켜면 화면 위 알림 배너로도 알려드려요 (앱이 열려 있을 때)';
  }
  function gwUpdateAlertUI() {
    var s1 = $('gwSoundSwitch');
    if (s1) { s1.classList.toggle('on', GW.sound); s1.setAttribute('aria-checked', GW.sound ? 'true' : 'false'); }
    var granted = GW.notify && gwNotifyPerm() === 'granted';
    var s2 = $('gwNotifySwitch');
    if (s2) { s2.classList.toggle('on', granted); s2.setAttribute('aria-checked', granted ? 'true' : 'false'); }
    var sub = $('gwNotifySub'); if (sub) setText(sub, gwNotifySubText());
    var hint = $('gwNotifyHint');
    if (hint) {
      var h = GW.notifyHint || '';
      var p = gwNotifyPerm();
      if (!h && p === 'denied') h = '브라우저 설정에서 알림이 꺼져 있어요 · 앱 안 소리·진동으로 알려 드려요';
      if (!h && p === 'unsupported' && gwIsIOS()) h = '아이폰은 「홈 화면에 추가」 후 열어야 상단 알림이 떠요. 지금은 앱 안 소리·진동으로 알려 드려요.';
      hint.hidden = !h; if (h) hint.textContent = h;
    }
  }
  function gwOnNotifyPerm(res) {
    if (res === 'granted') { GW.notify = true; GW.notifyHint = ''; gwSaveNotify(); toast('휴대폰 알림을 켰어요'); }
    else if (res === 'denied') { GW.notify = false; GW.notifyHint = '브라우저 설정에서 알림이 꺼져 있어요 · 앱 안 소리·진동으로 알려 드려요'; gwSaveNotify(); }
    else { GW.notify = false; GW.notifyHint = '알림 권한이 허용되지 않았어요 · 앱 안 소리·진동으로 알려 드려요'; gwSaveNotify(); }
    gwUpdateAlertUI();
    gwUpdateDetailLive(Date.now(), true);
  }
  function gwToggleNotify() {
    if (GW.notify && gwNotifyPerm() === 'granted') {
      GW.notify = false; GW.notifyHint = ''; gwSaveNotify(); gwUpdateAlertUI(); toast('휴대폰 알림을 껐어요');
      gwUpdateDetailLive(Date.now(), true);
      return;
    }
    if (!gwNotifySupported()) {
      GW.notify = false;
      GW.notifyHint = gwIsIOS() ? '아이폰은 「홈 화면에 추가」 후 열어야 상단 알림이 떠요. 지금은 앱 안 소리·진동으로 알려 드려요.' : '이 브라우저에서는 휴대폰 알림을 지원하지 않아요 · 앱 안 소리·진동으로 알려 드려요.';
      gwUpdateAlertUI(); return;
    }
    var p = gwNotifyPerm();
    if (p === 'denied') { GW.notify = false; GW.notifyHint = '브라우저 설정에서 알림이 꺼져 있어요 · 앱 안 소리·진동으로 알려 드려요'; gwUpdateAlertUI(); return; }
    if (p === 'granted') { GW.notify = true; GW.notifyHint = ''; gwSaveNotify(); gwUpdateAlertUI(); toast('휴대폰 알림을 켰어요'); gwUpdateDetailLive(Date.now(), true); return; }
    var seq = ++gwNotifyReqSeq;
    function done(res) { if (seq !== gwNotifyReqSeq) return; gwNotifyReqSeq++; gwOnNotifyPerm(res); }
    try {
      var ret = Notification.requestPermission(done);
      if (ret && typeof ret.then === 'function') ret.then(done, function () { done('denied'); });
    } catch (e) { done('denied'); }
  }
  function gwNotify(tag, title, body) {
    if (!GW.notify) return false;
    if (!gwNotifySupported() || gwNotifyPerm() !== 'granted') return false;
    try { new Notification(title || '초록불 지도', { body: body || '', tag: tag }); return true; } catch (e) { return false; }
  }

  /* ─────────── 상세 화면 실시간 갱신 ─────────── */
  function gwUpdateDetailLive(now, force) {
    var r = gwActiveRoute(); if (!r) return;
    if (!$('gwHero')) return;
    var timing = gwTiming(r);
    if (!timing.allResolved && !r._ensuring) {
      r._ensuring = true;
      (function (rr) { gwEnsureSignals(rr.signals).then(function () { rr._ensuring = false; gwUpdateDetailLive(Date.now(), true); }); })(r);
    }
    var n = timing.items.length;
    var wv = GW.weather;
    var paceTxt = gwPaceLabel(GW.pace).label + ' ' + GW.pace.toFixed(1) + ' m/s';
    if (wv && wv.ok && wv.factor < 1) {
      if (GW.wxpace) paceTxt = gwPaceLabel(GW.pace).label + ' ' + GW.pace.toFixed(1) + '→' + gwEffPace().toFixed(2) + ' m/s · 날씨 -' + wv.pct + '%';
      else paceTxt += ' · 날씨 보정 꺼짐';
    }
    setText($('gwHeroPace'), paceTxt);
    gwPaintBrief();
    var rb = $('gwRoadBadge');
    if (rb) {
      var rbt = gwRouteBadgeText(r);
      if (rb._t !== rbt) { rb._t = rbt; rb.textContent = rbt; }
      var rbCls = 'gwh-road' + (r.path && r.path.length >= 2 ? ' ok' : '');
      if (rb.className !== rbCls) rb.className = rbCls;
    }
    var opt = (timing.allResolved && n) ? gwOptimize(timing, now) : null;
    var cd = (GW.countdown && GW.countdown.routeId === gwRouteKey(r)) ? GW.countdown : null;
    var navHere = !!(GW.nav && GW.nav.key === gwRouteKey(r));

    var recA = $('gwRecA'), recB = $('gwRecB'), recSub = $('gwRecSub');
    if (recA && recB && recSub) {
      if (opt) {
        var b = opt.best;
        setText(recA, b.d === 0 ? '지금 출발하면' : b.d + '초 뒤 출발하면');
        setText(recB, n + '개 중 ' + b.passed + '개 초록불!');
        setText(recSub, b.waitSec > 0.5 ? '대기 약 ' + Math.round(b.waitSec) + '초' : '대기 0초');
        var heroEl = $('gwHero'); if (heroEl) heroEl.classList.toggle('perfect', b.passed === n);
        setText($('gwHeroNow'), '지금 출발하면 ' + n + '개 중 ' + opt.now.passed + '개 통과' + (opt.now.waitSec > 0.5 ? ' · 대기 약 ' + Math.round(opt.now.waitSec) + '초' : ' · 대기 0초'));
      } else if (!n) {
        setText(recA, '이 길엔 아직 신호가 없어요'); setText(recB, ''); setText(recSub, '');
        setText($('gwHeroNow'), '편집에서 길 주변 신호를 추가하면 초록불 출발 시각을 계산해 드려요');
      } else {
        setText(recA, '신호 시간을 계산하고 있어요…'); setText(recB, ''); setText(recSub, '');
        setText($('gwHeroNow'), '');
      }
      var arrTxt = '';
      if (opt) {
        var arr = new Date(now + Math.round((opt.best.d + timing.totalSec + opt.best.waitSec) * 1000));
        arrTxt = ' · 도착 예상 ' + pad2(arr.getHours()) + ':' + pad2(arr.getMinutes());
      }
      setText($('gwHeroMeta'), '총 ' + fmtDist(Math.round(timing.totalM)) + ' · 약 ' + Math.max(1, Math.round(timing.totalSec / 60)) + '분 · 신호 ' + n + '곳' + arrTxt);
    }

    var noteW = $('gwHeroNotes');
    if (noteW) {
      var anyExample = timing.items.some(function (t) { return !t.it || gwBadgeOf(t.it).cls === 'example'; });
      var notePlain = (GW.notify && gwNotifyPerm() === 'granted') ? '화면을 켜 둔 동안 소리·진동과 휴대폰 알림으로 알려 드려요' : '화면을 켜 둔 동안 소리·진동, 음성 코칭으로 알려 드려요';
      var wxNote = '';
      if (wv && wv.ok) {
        if (GW.wxpace && wv.factor < 1) wxNote = wv.icon + ' ' + wv.label + ' ' + wv.tempTxt + ' · ' + wv.reason + ' 걸음 속도 -' + wv.pct + '% 보정 (' + GW.pace.toFixed(1) + '→' + gwEffPace().toFixed(2) + ' m/s)';
        else wxNote = wv.icon + ' ' + wv.label + ' ' + wv.tempTxt + ' · 걸음 속도 보정 없음';
      }
      var nhKey = (anyExample ? '1' : '0') + notePlain + '|' + wxNote;
      if (noteW._k !== nhKey) {
        noteW._k = nhKey; clearNode(noteW);
        if (anyExample) noteW.appendChild(ce('span', 'gwh-note ex', '예시 주기가 포함된 길이에요. 실측·보정하면 더 정확해져요.'));
        if (wxNote) noteW.appendChild(ce('span', 'gwh-note wx', wxNote));
        noteW.appendChild(ce('span', 'gwh-note', notePlain));
      }
    }

    var btn = $('gwStartBtn'), lab = $('gwStartLab'), ico = $('gwStartIco'), ring = $('gwRingFg'), startNow = $('gwStartNow');
    if (btn) {
      var label, ic = '▶', ringShow = false;
      if (cd) { label = Math.max(0, Math.ceil((cd.endAt - now) / 1000)) + '초 뒤 출발'; ic = '⏱'; ringShow = true; }
      else if (navHere) { label = '안내 중 · 지도에서 보기'; ic = '🧭'; }
      else if (opt && opt.best.d > 0) { label = opt.best.d + '초 카운트다운 후 출발'; ic = '⏱'; }
      else if (!n) { label = '신호를 추가해 주세요'; }
      else { label = '지금 출발 안내 시작'; }
      if (btn._lab !== label) { btn._lab = label; setText(lab, label); if (lab) lab.textContent = label; }
      if (ico && ico._ic !== ic) { ico._ic = ic; ico.textContent = ic; }
      btn.classList.toggle('counting', !!cd);
      btn.classList.toggle('navigating', !!navHere);
      if (ring) {
        if (ringShow && cd) {
          var C = 2 * Math.PI * 15;
          var frac = Math.max(0, Math.min(1, (cd.endAt - now) / (cd.total * 1000)));
          ring.style.strokeDasharray = C.toFixed(2);
          ring.style.strokeDashoffset = (C * (1 - frac)).toFixed(2);
        }
        var ringSvg = $('gwRing');
        if (ringSvg) ringSvg.style.opacity = (ringShow && cd) ? '1' : '0';
      }
      if (startNow) startNow.hidden = !(opt && opt.best.d > 0 && !cd && !navHere && n);
    }

    var tl = $('gwTl'); if (!tl) return;
    var rows = tl.querySelectorAll('.gw-tl-item');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], t = timing.items[i];
      if (!t) continue;
      var it = t.it || gwFindItem(t.sig);
      var ev = opt ? opt.now.items[i] : (it ? gwEvalSignal(it, now + t.etaSec * 1000) : null);
      var dot = row.querySelector('.gw-tl-dot');
      var stEl = row.querySelector('.gwtl-status');
      var distEl = row.querySelector('.gwtl-dist');
      var badge = row.querySelector('.gw-badge');
      var stage = !ev ? 'none' : (ev.pass ? 'green' : (ev.stage === 'blink' ? 'blink' : 'red'));
      if (dot && dot._s !== stage) { dot._s = stage; dot.setAttribute('data-stage', stage); }
      if (distEl) { var dt = fmtDist(Math.round(t.distM)) + ' · 약 ' + gwDurText(t.etaSec); if (distEl._t !== dt) { distEl._t = dt; distEl.textContent = dt; } }
      if (badge && it) {
        var bd = gwBadgeOf(it), bk = bd.cls + '|' + bd.label;
        if (badge._k !== bk) { badge._k = bk; badge.className = 'gw-badge ' + bd.cls; badge.textContent = bd.label; }
      }
      if (stEl) {
        var stTxt = '', stCls = '';
        if (ev) {
          if (ev.pass) { stTxt = '초록불 ' + Math.ceil(ev.remainSec) + '초 남음 · 통과'; stCls = 'go'; }
          else if (ev.stage === 'blink') { stTxt = '점멸 ' + Math.ceil(ev.remainSec) + '초 · 곧 빨강'; stCls = 'warn'; }
          else if (ev.phase === 'red') { stTxt = '빨강 · ' + Math.ceil(ev.remainSec) + '초 대기'; stCls = 'wait'; }
          else { stTxt = '초록 ' + Math.ceil(ev.remainSec) + '초 · 곧 빨강(대기 예상)'; stCls = 'warn'; }
        } else stTxt = '신호 정보를 불러오는 중…';
        if (stEl._t !== stTxt) { stEl._t = stTxt; stEl.textContent = stTxt; }
        var sk = 'gwtl-status ' + stCls; if (stEl.className !== sk) stEl.className = sk;
      }
    }
  }

  /* ─────────── 출발 버튼 · 카운트다운 ─────────── */
  function gwOnStartBtn() {
    var r = gwActiveRoute(); if (!r) return;
    var key = gwRouteKey(r);
    if (GW.countdown && GW.countdown.routeId === key) { gwCancelCountdown(); return; }
    if (GW.nav && GW.nav.key === key) { gwOpenNavMap(); return; }
    var timing = gwTiming(r);
    if (!timing.items.length) { toast('이 길에는 신호가 없어요 · 편집에서 신호를 추가해 보세요'); return; }
    if (!timing.allResolved) {
      gwEnsureSignals(r.signals).then(function () {
        if (!gwTiming(r).allResolved) { toast('신호 정보를 불러오지 못했어요 · 잠시 뒤 다시 시도해 주세요'); return; }
        gwOnStartBtn();
      });
      return;
    }
    var opt = gwOptimize(timing, Date.now());
    if (opt.best.d === 0) { gwStartGuidance(r, false); return; }
    gwStartCountdown(r, opt.best.d);
  }
  function gwStartCountdown(r, sec) {
    GW.countdown = { routeId: gwRouteKey(r), route: r, endAt: Date.now() + sec * 1000, total: sec, beeped5: false };
    /* 출발 카운트다운을 거쳐 출발할 때의 ‘아낀 시간’은 카운트다운을 누른 순간(바로 나갔을 때)을 기준으로 계산해 둔다 */
    GW._pendingSaved = { key: gwRouteKey(r), sec: gwSavedWaitForRoute(r), at: Date.now() };
    gwAlertCue('tick');
    gwNotify('gw-cd-start', '출발 카운트다운', sec + '초 뒤에 출발하면 초록불을 가장 많이 만나요');
    gwUpdateDetailLive(Date.now(), true);
  }
  function gwCancelCountdown(silent) {
    if (!GW.countdown) return;
    GW.countdown = null;
    if (!silent) { toast('카운트다운을 취소했어요'); gwUpdateDetailLive(Date.now(), true); }
  }
  function gwCountdownTick(now) {
    var cd = GW.countdown; if (!cd) return;
    var rem = cd.endAt - now;
    if (rem <= 0) {
      var r = cd.route; GW.countdown = null;
      gwAlertCue('go');
      gwNotify('gw-depart-now', '지금 출발!', (r.name || '내 길') + ' · 초록불에 맞춰 출발하세요');
      toast('지금 출발! · 안내를 시작할게요');
      gwStartGuidance(r, true);
      return;
    }
    if (!cd.beeped5 && rem <= 5000) {
      cd.beeped5 = true;
      gwAlertCue('count5');
      gwNotify('gw-depart-5', '5초 뒤 출발!', (cd.route.name || '내 길') + ' · 출발 준비하세요');
      toast('5초 뒤에 출발해요 · 준비하세요');
    }
    if (sheetOpen && sheetMode === 'trips' && GW.view === 'detail') gwUpdateDetailLive(now, true);
  }

  /* ─────────── 가는 길 안내(HUD·지도 선·자동 진행) ─────────── */
  function gwOpenNavMap() {
    if (!GW.nav) return;
    if (sheetMode !== 'home') { setSheetMode('home'); }
    applySheetSnap('min');
    setActiveTab('map');
  }
  function gwStartGuidanceFromId(id) {
    var r = null; GW.routes.forEach(function (x) { if (x.id === id) r = x; });
    if (r) gwStartGuidance(r, false);
  }
  function gwPinOverlay(lat, lon, text, cls) {
    var el = ce('div', 'gw-pin ' + cls, text);
    var ov = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(lat, lon), content: el, xAnchor: 0.5, yAnchor: 1.2, zIndex: 40, clickable: false });
    ov.setMap(map);
    return ov;
  }
  function gwClearRouteDraw() {
    var n = GW.nav; if (!n) return;
    try { if (n.poly) n.poly.setMap(null); } catch (e) {}
    try { if (n.polyBg) n.polyBg.setMap(null); } catch (e) {}
    (n.pins || []).forEach(function (o) { try { o.setMap(null); } catch (e) {} });
    if (n.nextOverlay) { try { n.nextOverlay.setMap(null); } catch (e) {} }
    n.poly = n.polyBg = n.nextOverlay = null; n.pins = [];
  }
  function gwDrawRoute(route) {
    if (!map || !mapReady || !window.kakao) return;
    var n = GW.nav; if (!n) return;
    gwClearRouteDraw();
    var path = gwRouteLatLngs(route);
    if (kakao.maps.Polyline) {
      n.polyBg = new kakao.maps.Polyline({ map: map, path: path, strokeWeight: 9, strokeColor: '#FFFFFF', strokeOpacity: 0.92, strokeStyle: 'solid' });
      n.poly = new kakao.maps.Polyline({ map: map, path: path, strokeWeight: 5, strokeColor: '#03C75A', strokeOpacity: 0.9, strokeStyle: 'solid' });
    }
    if (kakao.maps.CustomOverlay) {
      n.pins.push(gwPinOverlay(route.origin.lat, route.origin.lon, '출발', 'origin'));
      n.pins.push(gwPinOverlay(route.dest.lat, route.dest.lon, '도착', 'dest'));
    }
  }
  function gwFitRoute(route) {
    if (!map || !mapReady || !window.kakao || !route) return;
    try {
      var b = new kakao.maps.LatLngBounds();
      b.extend(new kakao.maps.LatLng(route.origin.lat, route.origin.lon));
      route.signals.forEach(function (s) { b.extend(new kakao.maps.LatLng(s.lat, s.lon)); });
      b.extend(new kakao.maps.LatLng(route.dest.lat, route.dest.lon));
      if (route.path && route.path.length >= 2) {
        for (var bi = 0; bi < route.path.length; bi += 2) b.extend(new kakao.maps.LatLng(route.path[bi][0], route.path[bi][1]));
        b.extend(new kakao.maps.LatLng(route.path[route.path.length - 1][0], route.path[route.path.length - 1][1]));
      }
      map.setBounds(b);
      if (GW.nav) { try { map.setLevel(Math.min(12, map.getLevel() + 1)); } catch (e) {} }
      try {
        var H = window.innerHeight || 844;
        var topInset = 0;
        if (GW.nav && $('navHud') && !$('navHud').hidden) topInset = Math.round($('navHud').getBoundingClientRect().bottom) + 4;
        else { var tb = $('topbar'); if (tb) topInset = Math.round(tb.getBoundingClientRect().bottom); }
        var sh = (!isDesktopPanel() && sheetOpen) ? sheetHeightFor(sheetSnap) : 0;
        if (H - sh - topInset > 150) {
          var visCenterY = (topInset + (H - sh)) / 2;
          var nb = map.getBounds();
          var span = nb.getNorthEast().getLat() - nb.getSouthWest().getLat();
          var ct = map.getCenter();
          var deltaLat = span * ((H / 2) - visCenterY) / H;
          if (Math.abs(deltaLat) > 1e-7) map.setCenter(new kakao.maps.LatLng(ct.getLat() - deltaLat, ct.getLng()));
        }
      } catch (e) {}
      scheduleViewport(140);
    } catch (e) {}
  }
  /* 이 안내로 아낀 대기(추정): 지금 출발 시 총 대기 − 그린 웨이브 최적 출발 시 총 대기 (실제 신호 예측값으로만 계산) */
  function gwSavedWaitForRoute(route) {
    try {
      var t = gwTiming(route);
      if (!t || !t.allResolved || !t.items.length) return 0;
      var o = gwOptimize(t, Date.now());
      if (!o || !o.now || !o.best) return 0;
      return Math.max(0, Math.round(o.now.waitSec - o.best.waitSec));
    } catch (e) { return 0; }
  }
  /* 초록불 통과 1회 기록(같은 신호는 한 번만) → 초록불에 통과했으면 아낀 시간(빨강 길이의 절반 추정)도 누적 */
  function gwCountPass(n, idx) {
    if (!n || !n.route || !n.route.signals) return;
    var sig = n.route.signals[idx]; if (!sig) return;
    if (!n.passChecked) n.passChecked = {};
    if (n.passChecked[idx]) return;
    n.passChecked[idx] = 1;
    var it = gwFindItem(sig); if (!it) return;
    var ev = gwEvalSignal(it, Date.now());
    if (ev && ev.pass) {
      walkAddPassed();
      var est = savedPassEstimate(it);
      if (est > 0) savedTimeAdd(est, 'pass');
      greenComboCount(ev.remainSec);   // 초록불(≥5초) 대기 없이 통과 → 연속 +1 (5초 미만이면 끊김)
    } else {
      greenComboBreak();               // 빨강·점멸에서 기다렸다 → 연속 초록불 끊김
    }
  }
  /* 출발 카운트다운을 거쳐 출발했으면 그 때 계산한 절약 대기를 이어받고, 바로 출발했으면 지금 기준으로 계산한다 */
  function gwTakePendingSaved(route) {
    var p = GW._pendingSaved;
    GW._pendingSaved = null;
    if (p && p.key === gwRouteKey(route) && (Date.now() - p.at) < 90 * 1000) return Math.max(0, Math.round(p.sec || 0));
    return gwSavedWaitForRoute(route);
  }
  function gwStartGuidance(route, fromCountdown) {
    if (!route) return;
    if (!map || !mapReady) { toast('지도를 불러온 뒤 다시 시도해 주세요'); return; }
    gwClosePick(true); gwCloseModal(); gwCancelCountdown(true);
    if (route.id && !route.preview) gwMarkLastRoute(route.id);
    GW.nav = { key: gwRouteKey(route), route: route, idx: 0, prevDist: null, baseDist: null, reached: {}, alerted: {}, simPos: null, poly: null, polyBg: null, pins: [], nextOverlay: null, startedAt: Date.now(), startedTracking: false, arrivedAnnounced: false };
    greenComboReset();   // 새 안내를 시작하면 현재 연속 초록불은 0부터 (최고 기록은 유지)
    var hud = $('navHud');
    if (hud) { hud.hidden = false; hud.removeAttribute('data-stage'); }
    gwComboPaintHud();
    document.body.classList.add('gw-nav-on');
    gwUpdateNavToggles();
    gwVoiceSay('보행자 신호 안내를 시작할게요', true);
    if (!route.path) gwEnsureRoutePath(route);
    gwDrawRoute(route);
    gwFitRoute(route);
    if (sheetMode !== 'home') setSheetMode('home');
    applySheetSnap('min');
    setActiveTab('map');
    if (!(tracking && watchId != null)) {
      startTracking('follow');
      GW.nav.startedTracking = true;
    }
    walkAddStart(0);
    gwEnsureSignals(route.signals).then(function () {
      var saved = gwTakePendingSaved(route);
      if (saved > 0) { walkAddSaved(saved); savedTimeAdd(saved, 'guide'); }
      gwNavRefresh(Date.now(), true);
    });
    gwNavRefresh(Date.now(), true);
    var key = GW.nav.key;
    setTimeout(function () { if (GW.nav && GW.nav.key === key) gwFitRoute(route); }, 900);
    if (!(GW._ptsToastAt && (Date.now() - GW._ptsToastAt) < 2500)) toast('안내를 시작할게요 · 곧 나올 보행자 신호를 알려드려요');
  }
  function gwEndGuidance(silent) {
    try { if (gwVoiceSupported()) window.speechSynthesis.cancel(); } catch (e) {}
    if (BIG.open && BIG.source === 'nav') bigClockClose(true);   // 길 안내가 끝나면 왕큰 시계도 닫는다
    if (!GW.nav) { var h0 = $('navHud'); if (h0) h0.hidden = true; document.body.classList.remove('gw-nav-on'); return; }
    var wasTracking = GW.nav.startedTracking;
    gwClearRouteDraw();
    GW.nav = null;
    var hud = $('navHud'); if (hud) hud.hidden = true;
    gwComboPaintHud();
    document.body.classList.remove('gw-nav-on');
    if (wasTracking && tracking) stopTracking(false);
    if (!silent) toast('안내를 종료했어요');
  }
  function gwNavPos() {
    if (GW.nav && GW.nav.simPos) return GW.nav.simPos;
    if (lastPos) return { lat: lastPos.lat, lon: lastPos.lon };
    return null;
  }
  function gwNavStep(delta, auto) {
    var n = GW.nav; if (!n) return;
    var sigs = n.route.signals;
    var ni = Math.max(0, Math.min(sigs.length - 1, n.idx + delta));
    if (ni === n.idx) { toast(delta > 0 ? '마지막 신호예요' : '첫 신호예요'); return; }
    if (ni > n.idx) gwCountPass(n, n.idx);
    n.idx = ni; n.prevDist = null; n.baseDist = null;
    if (!auto) n.reached[ni] = null;
    var hud = $('navHud');
    if (hud) { hud.classList.remove('nh-anim'); void hud.offsetWidth; hud.classList.add('nh-anim'); }
    gwNavRefresh(Date.now(), true);
  }
  function gwNavRefresh(now, force) {
    var n = GW.nav; if (!n) return;
    var r = n.route, sigs = r.signals;
    var hud = $('navHud'); if (!hud) return;
    if (!sigs.length) return;
    if (n.idx >= sigs.length) n.idx = sigs.length - 1;
    var sig = sigs[n.idx];
    var it = gwFindItem(sig);
    if (!it && sig.region && !n._ensuring) {
      n._ensuring = true;
      gwEnsureSignals(sigs).then(function () { if (GW.nav === n) { n._ensuring = false; gwNavRefresh(Date.now(), true); } });
    }
    var pos = gwNavPos();
    var cur = pos || { lat: r.origin.lat, lon: r.origin.lon };
    var rawDist = haversine(cur.lat, cur.lon, sig.lat, sig.lon);
    var wasPrev = n.prevDist;
    var navPace = gwEffPace();
    var etaSec = rawDist / navPace;
    var ev = it ? gwEvalSignal(it, now + etaSec * 1000) : null;

    /* 자동 진행: 25m 안까지 갔다가 다시 멀어지거나, 다음 신호가 더 가까워지면 다음으로 */
    if (rawDist <= 25) {
      if (!n.reached[n.idx]) n.reached[n.idx] = { min: rawDist };
      else if (rawDist < n.reached[n.idx].min) n.reached[n.idx].min = rawDist;
    }
    if (n.reached[n.idx] && n.reached[n.idx].near === undefined) n.reached[n.idx].near = true;
    if (n.idx < sigs.length - 1) {
      var dNext = haversine(cur.lat, cur.lon, sigs[n.idx + 1].lat, sigs[n.idx + 1].lon);
      var leftIt = !!(n.reached[n.idx] && rawDist > 35 && rawDist > n.reached[n.idx].min + 12);
      if (leftIt || (dNext <= 25 && dNext < rawDist)) { gwNavStep(1, true); return; }
    }
    if (!n.baseDist || force && n._baseIdx !== n.idx) { n._baseIdx = n.idx; n.baseDist = Math.max(rawDist, 80); }
    n.prevDist = rawDist;

    var badge = it ? gwBadgeOf(it) : { cls: 'example', label: '예시' };
    setText($('nhDist'), fmtDist(Math.round(rawDist)) + ' 앞');
    setText($('nhName'), sig.title || '횡단보도');
    var bd = $('nhBadge');
    if (bd) { var bcls = 'gw-badge ' + badge.cls; if (bd.className !== bcls) bd.className = bcls; setText(bd, badge.label); }
    var stateTxt = '곧 나올 보행자 신호를 확인하는 중…', cueTxt = '', stage = 'green';
    if (ev) {
      if (ev.pass) {
        stage = 'green';
        stateTxt = '도착 시 초록 ' + Math.ceil(ev.remainSec) + '초';
        cueTxt = ev.remainSec >= 8 ? '천천히 가도 돼요' : '지금 걸으면 통과';
      } else if (ev.stage === 'blink') {
        stage = 'blink';
        stateTxt = '도착 시 점멸 ' + Math.ceil(ev.remainSec) + '초';
        cueTxt = '점멸 주의 · 서두르지 마세요';
      } else if (ev.phase === 'red') {
        stage = 'red';
        stateTxt = '도착 시 빨강 · 약 ' + Math.ceil(ev.remainSec) + '초 대기';
        cueTxt = '잠깐 대기 예상';
      } else {
        stage = 'blink';
        stateTxt = '도착 시 초록 ' + Math.ceil(ev.remainSec) + '초';
        cueTxt = '곧 빨강 · 잠깐 대기 예상';
      }
    }
    if (hud.getAttribute('data-stage') !== stage) hud.setAttribute('data-stage', stage);
    setText($('nhState'), stateTxt);
    var cue = $('nhCue'); if (cue) { setText(cue, cueTxt); cue.hidden = !cueTxt; }
    gwComboPaintHud();   // 2연속 이상이면 콤보 배지 표시(그 때 큐 문구는 숨김)
    var nx = $('nhNext');
    if (nx) {
      if (n.idx < sigs.length - 1) {
        var ns = sigs[n.idx + 1], nit = gwFindItem(ns);
        var nd = haversine(cur.lat, cur.lon, ns.lat, ns.lon);
        var nev = nit ? gwEvalSignal(nit, now + (nd / navPace) * 1000) : null;
        var nTxt = nev ? (nev.pass ? '초록 예상' : (nev.phase === 'red' ? '빨강 예상' : '점멸 예상')) : '';
        setText(nx, '다음 → ' + (ns.title || '횡단보도') + ' · ' + fmtDist(Math.round(nd)) + (nTxt ? ' · ' + nTxt : ''));
      } else setText(nx, '마지막 신호예요');
    }
    setText($('nhIdx'), (n.idx + 1) + '/' + sigs.length);
    var prog = $('nhProg');
    if (prog) {
      var frac = Math.max(0.05, Math.min(1, rawDist / Math.max(60, n.baseDist || 100)));
      prog.style.transform = 'scaleX(' + frac.toFixed(3) + ')';
    }
    /* 다음 신호 마커 강조 */
    if (kakao && kakao.maps && kakao.maps.CustomOverlay && map) {
      try {
        if (!n.nextOverlay) {
          var mk = ce('div', 'gw-nxt-mark'); mk.innerHTML = '<i></i>';
          n.nextOverlay = new kakao.maps.CustomOverlay({ position: new kakao.maps.LatLng(sig.lat, sig.lon), content: mk, xAnchor: 0.5, yAnchor: 0.5, zIndex: 45, clickable: false });
          n.nextOverlay.setMap(map);
        } else n.nextOverlay.setPosition(new kakao.maps.LatLng(sig.lat, sig.lon));
      } catch (e) {}
    }

    /* 앱 안 알림: 60m 앞 도착 예측 · 신호 전환 5초 전(120m 이내일 때) */
    var k60 = '60-' + n.idx;
    if (rawDist > 60) n.alerted[k60] = false;
    else if (ev && !n.alerted[k60]) {
      n.alerted[k60] = true;
      if (wasPrev != null && wasPrev > 60) {
        var msg60 = ev.pass
          ? '60m 앞 ' + (sig.title || '횡단보도') + ' · 도착 시 초록 ' + Math.ceil(ev.remainSec) + '초'
          : '60m 앞 ' + (sig.title || '횡단보도') + ' · ' + (ev.phase === 'red' ? '빨강 · 약 ' + Math.ceil(ev.remainSec) + '초 대기' : '점멸 주의');
        gwAlertCue('nav60');
        toast(msg60);
        gwNotify('gw-nav-60-' + sig.id, '곧 나올 보행자 신호', msg60);
        /* 폰 안 보고 걷는 코칭: 60m 앞 음성 + 통과(1번)/대기(2번) 진동 */
        gwVoiceSay(ev.pass ? '앞 신호 60미터, 지금 속도로 통과 예상이에요'
          : (ev.phase === 'red' ? '앞 신호 60미터, 도착하면 빨강이라 잠깐 기다려야 해요' : '앞 신호 60미터, 점멸이에요. 서두르지 마세요'));
        gwVib(ev.pass ? GW_VIB_PASS : GW_VIB_WAIT);
      }
    }
    if (rawDist <= 120 && it) {
      var stNow = stateAt(getCfg(it), now);
      var toChg = stNow.phase === 'green' ? stNow.toRedMs : stNow.toGreenMs;
      if (toChg != null && toChg <= 5000 && toChg > 0) {
        var akey = '5-' + n.idx + '-' + stNow.phase;
        if (!n.alerted[akey]) {
          n.alerted[akey] = true;
          var m5 = stNow.phase === 'green' ? '5초 뒤 빨강으로 바뀌어요' : '5초 뒤 초록불로 바뀌어요';
          gwAlertCue('nav5');
          toast((sig.title || '횡단보도') + ' · ' + m5);
          gwNotify('gw-nav-5-' + sig.id + '-' + stNow.phase, '보행자 신호 5초 전', (sig.title || '횡단보도') + ' · ' + m5);
          gwVoiceSay(stNow.phase === 'green' ? '5초 뒤 빨강으로 바뀌어요. 멈춰 주세요' : '5초 뒤 초록불이에요');
          gwVib(stNow.phase === 'green' ? GW_VIB_WAIT : GW_VIB_PASS);
        }
      }
    }
    /* 도착 임박 음성 안내(한 번) */
    if (!n.arrivedAnnounced) {
      var toDest = haversine(cur.lat, cur.lon, r.dest.lat, r.dest.lon);
      if (toDest <= 45) {
        n.arrivedAnnounced = true;
        if (n.idx === sigs.length - 1) gwCountPass(n, n.idx);
        gwVoiceSay('도착지가 45미터 앞이에요. 곧 도착해요');
        gwVib(GW_VIB_PASS);
        toast('도착지가 ' + fmtDist(Math.round(toDest)) + ' 앞이에요');
      }
    }
    var nrd = $('nhRoad');
    if (nrd) {
      var nrt = (r.path && r.path.length >= 2) ? '🛣 실제 도로' : '직선 추정';
      if (nrd._t !== nrt) { nrd._t = nrt; nrd.textContent = nrt; }
      var nrc = 'nh-road' + (r.path && r.path.length >= 2 ? ' ok' : '');
      if (nrd.className !== nrc) nrd.className = nrc;
    }
  }

  /* ─────────── 지도에서 위치 찍기 ─────────── */
  function gwBeginPick(state, target) {
    GW.pick = { state: state, target: target };
    gwCloseModal();
    if (sheetOpen) applySheetSnap('min');
    var bar = $('gwPickBar'); if (bar) bar.hidden = false;
    toast('지도를 눌러 위치를 찍어 주세요');
  }
  function gwClosePick(silent) {
    if (!GW.pick) return;
    GW.pick = null;
    var bar = $('gwPickBar'); if (bar) bar.hidden = true;
  }
  function gwHandleMapClick(lat, lng) {
    if (!GW.pick) return false;
    var pk = GW.pick; GW.pick = null;
    var bar = $('gwPickBar'); if (bar) bar.hidden = true;
    var ll = { lat: +(+lat).toFixed(6), lon: +(+lng).toFixed(6) };
    if (pk.target === 'place') {
      pk.state.lat = ll.lat; pk.state.lon = ll.lon;
      gwOpenPlaceEditor(pk.state, true);
    } else {
      var d = pk.state;
      if (!d.nameTouched) d.name = '';
      if (pk.target === 'origin') d.origin = { label: '지도에서 찍은 곳', lat: ll.lat, lon: ll.lon };
      else d.dest = { label: '지도에서 찍은 곳', lat: ll.lat, lon: ll.lon };
      GW.draft = d;
      gwOpenBuilder(d, true);
      if (gwValidLL(d.origin) && gwValidLL(d.dest)) { d._sugKey = ''; if (!d.id) d.signals = []; gwBuilderSuggest(!d.id); }
    }
    return true;
  }

  /* ─────────── 라이브 틱 ─────────── */
  function gwTick(now) {
    if (!GW.ready) return;
    if (now - GW.lastTick < 400) return;
    GW.lastTick = now;
    if (GW.countdown) gwCountdownTick(now);
    if (sheetOpen && sheetMode === 'trips') {
      if (GW.view === 'detail') { if (!GW.countdown) gwUpdateDetailLive(now, false); }
      else gwUpdateListSummaries(now);
    }
    if (GW.nav) gwNavRefresh(now, false);
    /* 날씨·1초 출발 카드: 약 0.9초마다 (지도 중심이 잠시 멈췄을 때만 날씨 요청) */
    if (!GW._quickAt || now - GW._quickAt >= 600) {
      GW._quickAt = now;
      if (!GW.weather || !GW.weather.ok || now - (GW.weather.at || 0) > GW_WX_TTL_MS) {
        var pt = gwWeatherPoint();
        var k = pt ? ((Math.round(pt.lat * 50) / 50).toFixed(2) + ',' + (Math.round(pt.lon * 50) / 50).toFixed(2)) : '';
        if (k && k !== GW._wxLastKey) GW._wxLastKey = k;   /* 지도가 움직이는 중엔 기다렸다가 */
        else if (k) gwWeatherEnsure();
      }
      gwQuickSync();
    }
  }

  /* ─────────── 초기화 ─────────── */
  function gwInit() {
    gwLoadStorage();
    on($('tripsNew'), 'click', function () { gwOpenBuilder(null); });
    on($('nhClose'), 'click', function () { gwEndGuidance(); });
    on($('nhPrev'), 'click', function () { gwNavStep(-1, false); });
    on($('nhNextBtn'), 'click', function () { gwNavStep(1, false); });
    on($('gwPickCancel'), 'click', function () { gwClosePick(true); toast('위치 찍기를 취소했어요'); });
    on($('gwPickCenter'), 'click', function () {
      if (!GW.pick || !map) return;
      try { var c = map.getCenter(); gwHandleMapClick(c.getLat(), c.getLng()); } catch (e) {}
    });
    on($('gwModalClose'), 'click', function () { gwCloseModal(); });
    on($('gwModalBackdrop'), 'click', function () { gwCloseModal(); });
    on($('shAddRoute'), 'click', gwOpenAddSignal);
    on($('nhVoice'), 'click', gwToggleVoice);
    on($('nhVib'), 'click', gwToggleVib);
    on($('gwQuickGo'), 'click', gwQuickStart);
    on($('gwCompare'), 'click', gwCompareOpen);
    ['worstNation', 'worstNear'].forEach(function (id) { on($(id), 'click', onWorstBoardClick); });
    on($('navHud'), 'click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-burst]') : null;
      if (b) burstReport(b.getAttribute('data-burst'));
    });
    on($('tripsBody'), 'click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-burst]') : null;
      if (b) burstReport(b.getAttribute('data-burst'));
    });
    on($('gwQuickFold'), 'click', function () { gwQuickFoldToggle(true); });
    on($('gwQuickExpand'), 'click', function () { gwQuickFoldToggle(false); });
    on($('gwWxChip'), 'click', function () {
      var w = GW.weather;
      if (w && w.ok) toast(w.chip + ' · ' + w.tip);
      else gwWeatherEnsure(true);
    });
    gwUpdateNavToggles();
    var tb = $('tripsBody'); if (tb) tb.addEventListener('scroll', updateScrollFade, { passive: true });
  }

  /* ─────────── 왕큰 신호등 시계 (화면 전체 · 고대비 다크 · 초대형 남은 초 · Wake Lock) ───────────
     · 신호 상세의 「⏱ 크게 보기」 또는 길 안내 HUD 의 「⏱ 크게 보기」로 연다(밤·눈·비·장갑 착용 시 한눈에).
     · 실시간 / 보정됨 / 예시 배지를 반드시 함께 크게 표시하고, 예시·연동 지연 값은 숫자를 회색으로 낮춘다.
     · navigator.wakeLock.request('screen') 은 지원 기기에서만 조용히 시도한다(실패·미지원은 무시).
     · 화면 탭 또는 × 로 즉시 닫고 Wake Lock 을 해제한다. */
  var BIG = { open: false, source: 'detail', itemId: null, wake: null, wakeState: 'idle' };
  function bigClockResolveItem() {
    if (BIG.source === 'nav') {
      var n = GW.nav;
      if (n && n.route && n.route.signals && n.route.signals[n.idx]) return itemById[n.route.signals[n.idx].id] || null;
      return null;
    }
    return BIG.itemId ? (itemById[BIG.itemId] || null) : null;
  }
  function bigClockView(it, now) {
    var res = { num: '—', stage: 'none', src: 'example', badge: '예시', phase: '', sub: '', title: (it && it.title) || '보행신호' };
    if (!it) return res;
    var stt = itemState(it);
    if (it.vehicleLive) {
      var lb = liveBoard(it, now), pkv = liveHighlight(it, now);
      res.num = lb.count;
      res.stage = !pkv ? 'none' : (pkv.state === 'go' ? 'green' : (pkv.state === 'clear' ? 'blink' : 'red'));
      if (stt === 'stale') { res.src = 'stale'; res.badge = '연동 지연'; res.phase = '연동 지연 · 마지막 값'; }
      else { res.src = 'live'; res.badge = '실시간'; res.phase = res.stage === 'green' ? '차량신호 진행' : (res.stage === 'blink' ? '차량신호 전환 중' : '차량신호 정지'); }
      res.sub = '실시간 차량신호 · 직진·좌회전 기준(보행신호 아님)';
      return res;
    }
    if (it.pedLive) {
      var pkp = pedHighlight(it, now);
      if (stt === 'idle' || !pkp) {
        res.src = stt === 'stale' ? 'stale' : 'example';
        res.badge = stt === 'idle' ? '조회 전' : (stt === 'stale' ? '연동 지연' : '실시간');
        res.stage = 'none'; res.num = '—';
        res.phase = stt === 'idle' ? '실시간 조회 전' : '값 없음';
        res.sub = '서울 T-Data 실시간 보행신호 · 교차로를 열면 조회해요';
        return res;
      }
      res.num = pkp.sec != null ? String(pkp.sec) : '—';
      res.stage = pkp.state === 'go' ? 'green' : (pkp.state === 'clear' ? 'blink' : 'red');
      if (stt === 'stale') { res.src = 'stale'; res.badge = '연동 지연'; res.phase = '연동 지연 · 마지막 값'; }
      else { res.src = 'live'; res.badge = '실시간'; res.phase = res.stage === 'green' ? '지금 초록' : (res.stage === 'blink' ? '지금 점멸' : '지금 빨강'); }
      res.sub = '실시간 보행신호' + (pkp.dirLabel ? ' · ' + pkp.dirLabel + '쪽' : '') + ' · 참고용';
      return res;
    }
    if (!it.timer && !it.locked) {
      res.src = 'example'; res.badge = '확인 전'; res.stage = 'none'; res.num = '—';
      res.phase = '확인 전'; res.sub = '신호 정보 없음 · 공공데이터에 보행신호 정보가 없어요';
      return res;
    }
    var cfg = getCfg(it);
    var st = stateAt(cfg, now);
    var b = boardStage(it, st, now);
    res.num = b.count;
    res.stage = st.stage;
    var phTxt = st.stage === 'red' ? '지금 빨강' : (st.stage === 'blink' ? '지금 점멸' : '지금 초록');
    if (it.locked) {
      if (it.demo) { res.src = 'demo'; res.badge = '연동 예시'; res.phase = '연동 예시 · ' + phTxt; }
      else if (stt === 'stale') { res.src = 'stale'; res.badge = '연동 지연'; res.phase = '연동 지연 · 마지막 값'; }
      else { res.src = 'live'; res.badge = '실시간'; res.phase = phTxt; }
      res.sub = '연동 신호 · ' + (b.sub || '');
      return res;
    }
    if (stt === 'measured') { res.src = 'measured'; res.badge = '보정됨'; res.phase = phTxt; res.sub = '주민 실측 · ' + (b.sub || ''); return res; }
    res.src = 'example'; res.badge = '예시'; res.phase = phTxt + ' · 예시값';
    res.sub = '아직 실측 전 예시값이에요 · ' + (b.sub || '');
    return res;
  }
  function bigClockTick(now) {
    if (!BIG.open) return;
    var el = $('bigClock'); if (!el) return;
    var it = bigClockResolveItem();
    if (!it) { bigClockClose(true); return; }
    var v = bigClockView(it, now || Date.now());
    setData(el, 'stage', v.stage);
    setData(el, 'src', v.src);
    setText($('bcTitle'), v.title);
    var badge = $('bcBadge');
    if (badge) { setData(badge, 'kind', v.src); setText(badge, v.badge); }
    setText($('bcPhase'), v.phase);
    setText($('bcNum'), v.num);
    setText($('bcSub'), v.sub);
  }
  function bigClockWakeStatus(txt) { var el = $('bcWake'); if (el) { el.textContent = txt || ''; el.hidden = !txt; } }
  function bigClockWakeRelease() {
    if (BIG.wake) { try { BIG.wake.release(); } catch (e) {} }
    BIG.wake = null; BIG.wakeState = 'idle';
  }
  /* 화면 꺼짐 방지: 지원 기기에서만 조용히 요청한다(미지원·실패는 아무 일도 없음) */
  function bigClockWakeAcquire() {
    BIG.wake = null;
    try {
      if (!navigator || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') { BIG.wakeState = 'unsupported'; bigClockWakeStatus(''); return; }
      if (document.visibilityState && document.visibilityState !== 'visible') { BIG.wakeState = 'hidden'; return; }
      var p = navigator.wakeLock.request('screen');
      if (!p || typeof p.then !== 'function') { BIG.wakeState = 'failed'; bigClockWakeStatus(''); return; }
      p.then(function (sentinel) {
        if (!BIG.open) { try { sentinel.release(); } catch (e) {} return; }
        BIG.wake = sentinel; BIG.wakeState = 'held';
        bigClockWakeStatus('🔆 화면 꺼짐 방지 켜짐');
        try {
          sentinel.addEventListener('release', function () {
            if (BIG.wake === sentinel) {
              BIG.wake = null; BIG.wakeState = 'released';
              if (BIG.open) bigClockWakeStatus('화면 꺼짐 방지가 풀렸어요 · 화면을 다시 열면 다시 켜져요');
            }
          });
        } catch (e) {}
      }).catch(function () { BIG.wakeState = 'failed'; bigClockWakeStatus(''); });
    } catch (e) { BIG.wakeState = 'failed'; bigClockWakeStatus(''); }
  }
  function bigClockOpen(source) {
    source = source === 'nav' ? 'nav' : 'detail';
    var it = null;
    if (source === 'nav') {
      var n = GW.nav;
      if (n && n.route && n.route.signals && n.route.signals[n.idx]) it = itemById[n.route.signals[n.idx].id] || null;
    } else it = selectedId ? (itemById[selectedId] || null) : null;
    if (!it) { toast(source === 'nav' ? '안내 중인 신호가 없어요' : '먼저 신호를 선택해 주세요'); return false; }
    var el = $('bigClock'); if (!el) return false;
    BIG.open = true; BIG.source = source; BIG.itemId = it.id; BIG.wakeState = 'idle';
    el.hidden = false;
    document.body.classList.add('bigclock-on');
    bigClockWakeStatus('');
    bigClockTick(Date.now());
    bigClockWakeAcquire();
    return true;
  }
  function bigClockClose(silent) {
    if (!BIG.open) return false;
    BIG.open = false;
    var el = $('bigClock'); if (el) el.hidden = true;
    document.body.classList.remove('bigclock-on');
    bigClockWakeRelease();
    bigClockWakeStatus('');
    if (!silent) toast('왕큰 시계를 닫았어요');
    return true;
  }
  function bigClockState() {
    var el = $('bigClock');
    return {
      open: !!BIG.open, source: BIG.source, itemId: BIG.itemId, hidden: el ? !!el.hidden : null,
      stage: el ? (el.dataset.stage || '') : '', src: el ? (el.dataset.src || '') : '',
      title: $('bcTitle') ? $('bcTitle').textContent : '', badge: $('bcBadge') ? $('bcBadge').textContent : '',
      badgeKind: $('bcBadge') ? ($('bcBadge').dataset.kind || '') : '',
      phase: $('bcPhase') ? $('bcPhase').textContent : '', num: $('bcNum') ? $('bcNum').textContent : '', sub: $('bcSub') ? $('bcSub').textContent : '',
      wakeState: BIG.wakeState, wakeHeld: !!BIG.wake, wakeTxt: $('bcWake') ? $('bcWake').textContent : '',
      numFont: $('bcNum') ? getComputedStyle($('bcNum')).fontSize : '', numColor: $('bcNum') ? getComputedStyle($('bcNum')).color : '',
      numVariant: $('bcNum') ? getComputedStyle($('bcNum')).fontVariantNumeric : '',
      rect: el ? (function () { var b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })() : null,
      btnDetail: $('shBigClock') ? $('shBigClock').textContent.trim() : '', btnHud: $('nhBig') ? $('nhBig').textContent.trim() : ''
    };
  }

  /* ─────────── 검증용 훅 ─────────── */
  var gwDebugApi = {
    state: function () {
      var now = Date.now();
      var r = gwActiveRoute(), timing = r ? gwTiming(r) : null;
      var opt = (timing && timing.allResolved && timing.items.length) ? gwOptimize(timing, now) : null;
      var nav = GW.nav;
      return {
        places: GW.places.map(function (p) { return { id: p.id, label: p.label, kind: p.kind, lat: p.lat, lon: p.lon }; }),
        routes: GW.routes.map(function (x) { return { id: x.id, name: x.name, origin: x.origin, dest: x.dest, signals: x.signals.map(function (s) { return s.id; }) }; }),
        pace: GW.pace, sound: GW.sound, notify: GW.notify, notifyPerm: gwNotifyPerm(), notifySupported: gwNotifySupported(),
        notifyHint: GW.notifyHint,
        view: GW.view, selectedId: GW.selectedId,
        preview: GW.preview ? { name: GW.preview.name, signals: GW.preview.signals.map(function (s) { return s.id; }) } : null,
        route: r ? { id: gwRouteKey(r), name: r.name } : null,
        timing: timing ? { n: timing.items.length, totalM: Math.round(timing.totalM), totalSec: Math.round(timing.totalSec), allResolved: timing.allResolved, items: timing.items.map(function (t) { return { id: t.sig.id, title: t.sig.title, lat: t.sig.lat, lon: t.sig.lon, distM: Math.round(t.distM), etaSec: +t.etaSec.toFixed(2), resolved: !!t.it }; }) } : null,
        opt: opt ? { atMs: now, maxD: opt.maxD, bestD: opt.best.d, bestPassed: opt.best.passed, bestWait: +opt.best.waitSec.toFixed(2), nowPassed: opt.now.passed, nowWait: +opt.now.waitSec.toFixed(2), nowItems: opt.now.items.map(function (x) { return x ? { phase: x.phase, stage: x.stage, pass: x.pass, remainSec: +x.remainSec.toFixed(2), waitSec: +x.waitSec.toFixed(2) } : null; }) } : null,
        countdown: GW.countdown ? { routeId: GW.countdown.routeId, remainMs: Math.max(0, GW.countdown.endAt - Date.now()) } : null,
        nav: nav ? { key: nav.key, idx: nav.idx, n: nav.route.signals.length, hasPoly: !!nav.poly, simPos: nav.simPos, pos: gwNavPos(), polyPts: nav.poly && nav.poly.getPath ? (function () { try { return nav.poly.getPath().length; } catch (e) { return null; } })() : null, onRoad: !!(nav.route.path && nav.route.path.length >= 2) } : null,
        hud: { hidden: $('navHud').hidden, stage: $('navHud').getAttribute('data-stage'), dist: $('nhDist').textContent, name: $('nhName').textContent, badge: $('nhBadge').textContent, state: $('nhState').textContent, cue: $('nhCue').textContent, next: $('nhNext').textContent, idx: $('nhIdx').textContent },
        modal: { hidden: $('gwModal').hidden, title: $('gwmTitle') ? $('gwmTitle').textContent : '' },
        pick: GW.pick ? { target: GW.pick.target } : null,
        effPace: +gwEffPace().toFixed(3), wxpace: !!GW.wxpace, voice: !!GW.voice, vib: !!GW.vib, candBuilds: GW._candBuilds || 0,
        voiceLog: GW.voiceLog.map(function (x) { return x.text; }), vibLog: GW.vibLog.map(function (x) { return x.p; }),
        weather: GW.weather ? { ok: !!GW.weather.ok, key: GW.weather.key, temp: GW.weather.temp, label: GW.weather.label, icon: GW.weather.icon, chip: GW.weather.chip, chipTxt: GW.weather.chipTxt, tempTxt: GW.weather.tempTxt, factor: GW.weather.factor, pct: GW.weather.pct, snow: !!GW.weather.snow, rain: !!GW.weather.rain, wind: !!GW.weather.wind, cold: !!GW.weather.cold, tip: GW.weather.tip, at: GW.weather.at } : null,
        routePath: r ? { has: !!(r.path && r.path.length >= 2), n: (r.path && r.path.length) || 0, routing: !!r._routing, roadFail: !!r.roadFail, distM: r.road ? r.road.distM : null, alts: (r.alts && r.alts.length) || 0, altIdx: r.altIdx == null ? 0 : r.altIdx, onRoad: !!timing.onRoad } : null,
        draft: GW.draft ? { state: GW.draft._routeState || '', pick: GW.draft._pick, nSig: (GW.draft.signals || []).length, hasPath: !!(GW.draft.path && GW.draft.path.length >= 2), pathN: (GW.draft.path && GW.draft.path.length) || 0, alts: (GW.draft.alts && GW.draft.alts.length) || 0, ai: GW.draft._ai || '', aiKind: GW.draft._aiKind || '', aiBusy: !!GW.draft._aiBusy,
          cands: (GW.draft._routes || []).map(function (c) { return { label: c.label, distM: c.distM, walkSec: Math.round(c.walkSec), nSig: c.nSig, waitSec: c.waitSec == null ? null : +c.waitSec.toFixed(1), bestD: c.bestD, passed: c.passed, arriveSec: +c.arriveSec.toFixed(1), sigs: (c.sigs || []).map(function (x) { return x.id; }), pathN: c.path.length, waitTxt: c.waitTxt }; }) } : null,
        altCands: (r && r.alts && r.alts.length > 1) ? gwAltCands(r).map(function (c) { return { label: c.label, distM: c.distM, nSig: c.nSig, waitSec: c.waitSec == null ? null : +c.waitSec.toFixed(1), bestD: c.bestD, sigs: (r.alts[c.idx].signals || []).map(function (x) { return x.id; }) }; }) : null,
        ai: (r && r._ai) ? { text: r._ai, kind: r._aiKind || '', busy: !!r._aiBusy } : null,
        quick: { wrapHidden: $('gwTop') ? $('gwTop').hidden : null, cardHidden: $('gwQuickCard') ? $('gwQuickCard').hidden : null, miniHidden: $('gwQuickExpand') ? $('gwQuickExpand').hidden : null, text: $('gwQuickTxt') ? $('gwQuickTxt').textContent : '', miniTxt: $('gwQuickMiniTxt') ? $('gwQuickMiniTxt').textContent : '', chipHidden: $('gwWxChip') ? $('gwWxChip').hidden : null, chip: $('gwWxChip') ? $('gwWxChip').textContent : '', fold: !!GW.quickFold },
        reports: GW.reports ? { key: GW.reports.key, state: GW.reports.state, items: GW.reports.items.map(function (x) { return { sigId: x.sigId, kw: x.kw, text: x.text }; }) } : null,
        fieldBox: $('gwFieldBox') ? $('gwFieldBox').textContent : '',
        lsKeys: (function () { var a = []; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf('kr_gw') === 0) a.push(k); } } catch (e) {} return a.sort(); })()
      };
    },
    reset: function () {
      try { Object.keys(GW_LS).forEach(function (k) { localStorage.removeItem(GW_LS[k]); }); } catch (e) {}
      gwEndGuidance(true); GW.countdown = null; GW.preview = null; GW.selectedId = null; GW.view = 'list'; GW.notifyHint = '';
      gwLoadStorage();
      if (sheetMode === 'trips') gwRenderTrips();
      return true;
    },
    simulateGps: function (lat, lon) {
      if (!GW.nav) return false;
      GW.nav.simPos = { lat: +lat, lon: +lon };
      GW.nav.reached = GW.nav.reached || {};
      gwNavRefresh(Date.now(), true);
      return true;
    },
    clearSim: function () { if (GW.nav) { GW.nav.simPos = null; gwNavRefresh(Date.now(), true); } return true; },
    step: function (d) { gwNavStep(d || 1, false); return GW.nav ? GW.nav.idx : null; },
    startGuidance: function (id) { var r = null; GW.routes.forEach(function (x) { if (x.id === (id || GW.selectedId)) r = x; }); if (!r && GW.preview) r = GW.preview; if (r) gwStartGuidance(r, false); return !!r; },
    endGuidance: function () { gwEndGuidance(); },
    openTrips: gwOpenTripsSheet,
    openRoute: gwOpenRoute,
    demo: gwDemoAroundCenter,
    evalSignal: function (id, atMs) { var it = itemById[id]; if (!it) return null; var r = gwEvalSignal(it, atMs || Date.now()); return { phase: r.phase, stage: r.stage, pass: r.pass, remainSec: +r.remainSec.toFixed(2), waitSec: +r.waitSec.toFixed(2) }; },
    stateAt: function (id, atMs) { var it = itemById[id]; if (!it) return null; var st = stateAt(getCfg(it), atMs || Date.now()); return { phase: st.phase, stage: st.stage, remainMs: Math.round(st.remainMs) }; },
    signalInfo: function (id) { var it = itemById[id]; if (!it) return null; return { id: it.id, type: it.type, layer: it.layer, timer: !!it.timer, osm: !!it.osm, locked: !!it.locked, title: it.title, region: it.region, badge: gwBadgeOf(it).label }; },
    badgeOf: function (id) { var it = itemById[id]; return it ? gwBadgeOf(it) : null; },
    badgeOfState: function (st) { return gwBadgeOfState(st); },
    mapCenter: function (lat, lng, level) { try { map.setLevel(level || 4); map.setCenter(new kakao.maps.LatLng(lat, lng)); scheduleViewport(80); return true; } catch (e) { return false; } },
    countdownJump: function (ms) { if (!GW.countdown) return false; GW.countdown.endAt = Date.now() + Math.max(0, Number(ms) || 0); return true; },
    /* 검증용: 날씨 응답(current)을 그대로 넣어 본다 · null 이면 비움 */
    mockWeather: function (cur) {
      if (!cur) { GW.weather = null; gwOnWeatherChange(); return null; }
      var a = gwWxAssess(cur);
      if (!a) return null;
      gwSetWeather('mock', Date.now(), a); gwOnWeatherChange();
      return gwDebugApi.state().weather;
    },
    refreshWeather: function () { GW._wxFailAt = 0; GW._wxFailKey = ''; gwWeatherEnsure(true); return true; },
    quickSync: function () { gwQuickSync(true); return gwDebugApi.state().quick; },
    mockReports: function (items) { var rr = gwActiveRoute(); GW.reports = { key: rr ? gwRouteKey(rr) : '', items: items || [], state: 'mock' }; gwPaintFieldBox(); return true; },
    forgetAi: function () { GW.aiCache = {}; GW._aiLastAt = 0; try { localStorage.removeItem(GW_AI_LS); } catch (e) {} return true; },
    routeLatLngCount: function () { var r = gwActiveRoute(); if (!r) return 0; try { return gwRouteLatLngs(r).length; } catch (e) { return -1; } },
    draftPath: function () { return (GW.draft && GW.draft.path) ? GW.draft.path : null; },
    draftSignals: function () { return (GW.draft && GW.draft.signals) ? GW.draft.signals : null; },
    routePathCoords: function () { var r = gwActiveRoute(); return (r && r.path) ? r.path : null; },
    altPathCoords: function (i) { var r = gwActiveRoute(); return (r && r.alts && r.alts[i]) ? r.alts[i].path : null; },
    fieldTipText: function () { return $('gwFieldBox') ? $('gwFieldBox').textContent : ''; },
    regenRoutePath: function (id) { var r = null; GW.routes.forEach(function (x) { if (x.id === id) r = x; }); if (!r) return false; delete r.path; delete r.road; delete r.alts; r.roadFail = false; r._routing = false; gwEnsureRoutePath(r); return true; },
    countdownState: function () { return GW.countdown ? { routeId: GW.countdown.routeId, total: GW.countdown.total, remainMs: Math.max(0, GW.countdown.endAt - Date.now()), beeped5: !!GW.countdown.beeped5 } : null; }
  };

  /* ─────────── 검증·디버그 훅 ─────────── */
  window.__krApp = {
    state: function () {
      var it = selectedId ? itemById[selectedId] : null;
      return {
        mapReady: mapReady, indexLoaded: !!INDEX, viewMode: viewMode, level: map && map.getLevel ? map.getLevel() : null,
        centerLat: (map && map.getCenter) ? (function () { try { return +map.getCenter().getLat().toFixed(7); } catch (e) { return null; } })() : null,
        centerLng: (map && map.getCenter) ? (function () { try { return +map.getCenter().getLng().toFixed(7); } catch (e) { return null; } })() : null,
        markerLayerScoped: !!markerLayer,
        activeCount: activeItems.length, bubbleCount: bubbles.length,
        loadedCodes: desiredCodes.filter(function (c) { return !!markersByCode[c]; }), shardCache: shardCache.size,
        selectedId: selectedId, sheetOpen: sheetOpen, tab: sheetTab, sheetSnap: sheetSnap, sheetMode: sheetMode,
        selLat: it ? it.lat : null, selLon: it ? it.lon : null, selLayer: it ? it.layer : null,
        selKind: $('shKind') ? $('shKind').textContent : '',
        deepLink: { status: deepLinkState.status, id: deepLinkState.id, region: deepLinkState.region },
        homeSeg: homeSeg, nearFilter: nearFilter, focusCode: focusCode,
        rotDeg: rotDeg, searchOpen: searchOpen, assistOpen: assistOpen,
        aiEnabled: LIVE.enabled, aiUsage: aiHelpUsage().n, aiDailyMax: AI_HELP_DAILY_MAX, aiLastKind: aiHelp.lastKind, aiInflight: aiHelp.inflight,
        infoOpen: !$('infoPop').hidden, profileOpen: !$('profileModal').hidden, loginOpen: !$('loginModal').hidden,
        toast: $('toast').textContent, offline: !$('offlineBar').hidden,
        cloudRows: Object.keys(cloudRows).length, cloudLive: !!CFG.live,
        authed: isLoggedIn(), loginMsg: $('lmMsg') ? $('lmMsg').textContent : '',
        selectedState: it ? itemState(it) : null,
        cfg: it && !it.locked ? getCfg(it) : null,
        wizard: { step: wz.step, skipped: wz.skipped, done: wz.done },
        tracking: tracking, followMode: followMode, watchActive: watchId != null, geoBusy: geoBusy,
        locMode: locMode, locBtnMode: $('locBtn') ? $('locBtn').getAttribute('data-loc-mode') : null,
        heading: { deg: headingDeg, target: headingTarget, raw: headingRaw, source: headingSource, compass: compassState, listening: compassEventsOn, active: headingIsActive(), raf: !!headingRaf },
        lastPos: lastPos, meMarker: !!meOverlay, meCircle: !!meCircle,
        hudVisible: !$('signalHud').hidden, hudItemId: hudItemId,
        liveBanner: !$('liveBanner').hidden, demoStale: !!(it && it.demo && it.apiStale),
        activeBottomTab: activeBottomTab,
        myFixN: $('myFixN') ? $('myFixN').textContent : '',
        myCmtN: $('myCmtN') ? $('myCmtN').textContent : '',
        myTkCount: myTickets.length, myTkUnread: unreadTicketCount(), myTkLoaded: myTicketsLoaded, myTkNeedSql: myTicketsNeedSql, myTkEdit: tkEdit, myTkDel: tkDel,
        savedOrigin: savedOrigin,
        subTitle: $('subTitle') ? $('subTitle').textContent : '',
        noticeOpen: $('noticeModal') ? !$('noticeModal').hidden : false,
        guide: guideState(),
        cmtEditing: cmtEdit ? cmtEdit.id : null,
        cmtDeleting: cmtDel ? cmtDel.id : null,
        commentNotice: commentNotice || '',
        activeScroll: (function () { var el = activeScrollEl(); return el ? (el.id || '') : ''; })(),
        filt: { ped: !!filt.ped, sig: !!filt.sig, live: !!filt.live, pedlive: !!filt.pedlive, nosig: !!filt.nosig },
        filterKey: filterKey, filterLabel: FILTER_LABELS[filterKey] || '',
        chipLabels: (function () { var a = [], cs = document.querySelectorAll('#chips .chip[data-f]'); for (var ci = 0; ci < cs.length; ci++) a.push(cs[ci].textContent.trim()); return a; })(),
        locBox: (function () { var b = $('shLocBox'); if (!b) return null; return { hidden: !!b.hidden, badge: $('shLocBadge') ? $('shLocBadge').textContent : '', help: $('shLocHelp') ? $('shLocHelp').textContent : '', prevHidden: $('shLocPrev') ? !!$('shLocPrev').hidden : null, prevText: $('shLocPrev') ? $('shLocPrev').textContent : '', btnText: $('shPosBtnTxt') ? $('shPosBtnTxt').textContent : '' }; })(),
        posMode: posMode ? { id: posMode.id, origLat: posMode.origLat, origLon: posMode.origLon, lat: posMode.lat, lon: posMode.lon, distM: Math.round(posMoveDist()), barHidden: $('posBar') ? !!$('posBar').hidden : null, barDist: $('posBar') ? $('posBar').getAttribute('data-dist') : null } : null,
        posPreview: !!posPrevOv, posPropCount: Object.keys(getPosProposals()).length,
        liveStarted: !!LIVE.started, liveItems: LIVE.items.length, pedItems: PED.items.length,
        favOnly: !!favOnly, desktopPanel: isDesktopPanel(),
        myTabLabel: $('myTabLab') ? $('myTabLab').textContent : '',
        markerRel: mapReady ? 'ok' : 'pending'
      };
    },
    openLiveDemo: function () { openLiveDemo(); },
    aiState: function () {
      return {
        enabled: LIVE.enabled, base: LIVE.base, usage: aiHelpUsage().n, dailyMax: AI_HELP_DAILY_MAX,
        cooldownMs: AI_HELP_COOLDOWN_MS, inflight: aiHelp.inflight, lastKind: aiHelp.lastKind,
        historyTurns: aiHelp.history.length, lastAskAt: aiHelp.lastAskAt
      };
    },
    aiContextPreview: function () { return aiHelpContext(); },
    setHomeSeg: function (s) { setHomeSeg(s); },
    stopTracking: function () { stopTracking(true); },
    select: function (id) { return selectItem(id, { pan: false }); },
    setFilter: function (key) { selectFilterChip(key); return filterKey; },
    posSetPoint: function (lat, lon) { return posSetPoint(lat, lon); },
    flyTo: function (code) { flyToRegion(code); },
    korea: function () { flyToKorea(); },
    setDemoApiStale: function (v) {
      var found = false;
      Object.keys(itemById).forEach(function (id) {
        var it = itemById[id];
        if (it.locked && it.demo) { it.apiStale = !!v; found = true; refreshMarkerVisual(id); }
      });
      if (sheetOpen) { updateSheetLive(Date.now()); updateSourceLine(selectedId ? itemById[selectedId] : null); }
      updateAssistCtx();
      return found;
    },
    /* 실시간 차량신호(Worker) 검증용 훅 */
    liveState: function () {
      var it = selectedId ? itemById[selectedId] : null;
      var liveSel = null;
      if (it && (it.vehicleLive || it.pedLive)) {
        var dirs = [];
        var box = $('shLiveDirs');
        if (box && !box.hidden) {
          var rows = box.querySelectorAll('.ld-row');
          for (var i = 0; i < rows.length; i++) {
            var chips = rows[i].querySelectorAll('.ld-chip');
            for (var j = 0; j < chips.length; j++) {
              dirs.push({
                dir: chips[j].getAttribute('data-dir') || rows[i].getAttribute('data-dir'),
                move: chips[j].getAttribute('data-move'), state: chips[j].getAttribute('data-state'), text: chips[j].textContent,
                kind: String(chips[j].className).indexOf('ped') >= 0 ? 'ped' : 'veh'
              });
            }
          }
        }
        liveSel = {
          id: it.id, itstId: it.itstId || null, pedLive: !!it.pedLive, title: it.title, state: itemState(it), badge: $('shBadge') ? $('shBadge').textContent : '',
          meta: $('shMeta') ? $('shMeta').textContent : '', kind: $('shKind') ? $('shKind').textContent : '',
          stage: $('board').dataset.stage, phase: $('board').dataset.phase,
          stageTxt: $('shStage').textContent, count: $('shCount').textContent, next: $('shNext').textContent, sub: $('shSub').textContent,
          dirs: dirs, dirsHidden: $('shLiveDirs') ? $('shLiveDirs').hidden : null,
          dirsHead: box && box.querySelector('.live-dirs-head') ? box.querySelector('.live-dirs-head').textContent : '',
          regDt: (it.live && it.live.regDt) || '', trsmUtcTime: (it.live && isNum(it.live.regAtMs)) ? it.live.regAtMs : null,
          apiFetching: !!it.apiFetching, apiErr: it.apiErr || ''
        };
      }
      var hudEl = $('signalHud');
      var hudInfo = null;
      if (hudEl) {
        var pedIco = hudEl.querySelector('.hud-ico-ped'), vehIco = hudEl.querySelector('.hud-ico-veh');
        hudInfo = {
          hidden: hudEl.hidden, kind: hudEl.dataset.kind || '', state: $('hudState') ? $('hudState').textContent : '',
          count: $('hudCount') ? $('hudCount').textContent : '', itemId: hudItemId, label: hudEl.getAttribute('aria-label') || '',
          pedIconVisible: pedIco ? getComputedStyle(pedIco).display !== 'none' : null,
          vehIconVisible: vehIco ? getComputedStyle(vehIco).display !== 'none' : null
        };
      }
      return {
        enabled: LIVE.enabled, base: LIVE.base, started: LIVE.started, loaded: LIVE.loaded,
        totalCount: LIVE.totalCount, activeCount: LIVE.activeCount, items: LIVE.items.length,
        activeOnMap: activeItems.filter(function (x) { return x.vehicleLive; }).length,
        clusterMarkers: (function () { try { return clusterer ? clusterer.getMarkers().length : 0; } catch (e) { return null; } })(),
        markers: Object.keys(LIVE.markers).length,
        lastFetchAt: LIVE.lastFetchAt, lastError: LIVE.lastError, failCount: LIVE.failCount,
        filtLive: !!filt.live, staleCount: LIVE.items.filter(function (x) { return itemState(x) === 'stale'; }).length,
        liveCount: LIVE.items.filter(function (x) { return itemState(x) === 'live'; }).length,
        demoItems: Object.keys(itemById).filter(function (id) { return itemById[id].demo; }).length,
        selected: liveSel,
        ped: {
          seeds: SEOUL_PED_SEEDS.length, items: PED.items.length, markers: Object.keys(PED.markers).length,
          activeOnMap: activeItems.filter(function (x) { return x.pedLive; }).length,
          pollTimer: !!PED.pollTimer, pollInFlight: !!PED.pollInFlight, requestsToday: pedCallsToday(), dailyMax: SEOUL_PED_DAILY_MAX,
          budgetLeft: pedBudgetLeft(), limitReached: !!PED.limitReached, loaded: PED.loaded,
          lastFetchAt: PED.lastFetchAt, lastError: PED.lastError, failCount: PED.failCount
        },
        filtPedLive: !!filt.pedlive,
        nationPedCard: $('nationPedCard') ? $('nationPedCard').textContent : '',
        chipPedLive: document.querySelector('#chips .chip[data-f="pedlive"]') ? document.querySelector('#chips .chip[data-f="pedlive"]').textContent.trim() : '',
        hud: hudInfo,
        wizardHidden: $('wizardPane') ? $('wizardPane').hidden : null,
        wzLockHidden: $('wzLock') ? $('wzLock').hidden : null,
        wzLockText: $('wzLock') ? $('wzLock').textContent : '',
        lockNote: $('shLockNote') ? $('shLockNote').textContent : '',
        official: $('shOfficial') ? $('shOfficial').textContent : '',
        sourceLine: $('shSourceLine') ? $('shSourceLine').textContent : '',
        banner: { hidden: $('liveBanner').hidden, title: $('liveBannerTitle') ? $('liveBannerTitle').textContent : '', text: $('liveBannerText') ? $('liveBannerText').textContent : '' },
        nationLiveCard: $('nationLiveCard') ? $('nationLiveCard').textContent : '',
        chipLive: document.querySelector('#chips .chip[data-f="live"]') ? document.querySelector('#chips .chip[data-f="live"]').textContent.trim() : '',
        modalButtons: document.querySelectorAll('#paneMeasure button:not([hidden])').length
      };
    },
    refreshLive: function () { return livePollTick(true); },
    setLiveDelay: function (ms) {
      var now = Date.now(), n = 0, d = Math.max(0, Number(ms) || 0);
      LIVE.items.concat(PED.items).forEach(function (it) {
        it.apiStale = false;
        it.apiLastAt = now - d;
        it._staleShown = undefined;
        it._liveDirSig = '';
        n++;
      });
      LIVE.lastSweepAt = 0;
      liveStaleSweep(now, true);
      var sel = selectedId ? (LIVE.byId[selectedId] || PED.byId[selectedId]) : null;
      if (sel) { updateSheetLive(now); updateSourceLine(sel); updateSignalHud(); }
      return n;
    },
    selectLiveFirst: function () { var l = LIVE.items[0]; return l ? selectItem(l.id, { pan: false }) : false; },
    liveIds: function () { return LIVE.items.map(function (x) { return x.id; }); },
    /* 서울 T-Data 실시간 보행신호(온디맨드) 검증용 훅 */
    openSeoulPed: function (itstId) { return openSeoulPed(itstId); },
    selectSeoulPed: function (itstId) { var it = PED.byId['api-seoul-' + itstId]; return it ? selectItem(it.id, { pan: false }) : false; },
    refreshSeoulPed: function () { return pedPollTick(true); },
    tickSeoulPed: function () { return pedPollTick(false); },
    ageSeoulPed: function (ms) { PED.lastFetchAt = Date.now() - Math.max(0, Number(ms) || 0); return PED.lastFetchAt; },
    setSheetSnap: function (snap) { applySheetSnap(snap); return sheetSnap; },
    seoulPedSeeds: function () { return PED.items.map(function (x) { return { id: x.id, itstId: x.itstId, name: x.road, lat: x.lat, lon: x.lon }; }); },
    seoulPedCalls: function () { return { today: pedCallsToday(), max: SEOUL_PED_DAILY_MAX, byDay: pedDayKey() }; },
    resetSeoulPedCalls: function () { try { localStorage.removeItem(SEOUL_PED_LS); } catch (e) {} return pedCallsToday(); },
    regionCodes: function () { return REGIONS.map(function (r) { return r.code; }); },
    featuredCodes: function () { return visibleFeaturedCodes(); },
    remoteSetting: function (row) { onRemoteSetting({ new: row }); },
    // 검증용: 실시간 signal_states 변경 페이로드를 그대로 흘려 넣어 본다(원격 행 형태).
    remoteState: function (row) { onRemoteState({ new: row }); },
    /* 검증용: signal_comments 실시간 이벤트 페이로드를 그대로 흘려 넣어 본다 · 로컬 댓글 캐시 읽기 */
    remoteComment: function (payload) { applyRemoteComment(payload); },
    /* 검증용: support_tickets 실시간 이벤트 페이로드를 그대로 흘려 넣어 본다 · 내 문의 상태 읽기 */
    remoteTicket: function (payload) { applyRemoteTicket(payload); },
    myTickets: function () {
      return myTickets.map(function (t) {
        return { ticket_no: t.ticket_no, ticket_type: t.ticket_type, description: t.description, status: t.status, signal_id: t.signal_id, region: t.region, created_at: t.created_at, updated_at: t.updated_at, admin_reply: t.admin_reply, admin_replied_at: t.admin_replied_at, user_reply_read_at: t.user_reply_read_at, unread: ticketUnread(t) };
      });
    },
    ticketsState: function () {
      function b(id) { var el = $(id); return el && !el.hidden ? (el.textContent || '') : ''; }
      return {
        count: myTickets.length, unread: unreadTicketCount(), loaded: myTicketsLoaded, loading: myTicketsLoading, err: myTicketsErr, needSql: myTicketsNeedSql,
        notice: tkNotice || (myTicketsNeedSql ? TICKETS_SQL_NOTICE : ''), edit: tkEdit, del: tkDel, editErr: tkEditErr, busy: tkBusy,
        badges: { tab: b('btabMyBadge'), my: b('myTkBadge'), assist: b('assistBtnBadge'), quick: b('assistMyTkBadge') },
        listText: $('myTicketsList') ? $('myTicketsList').textContent : ''
      };
    },
    openMyTickets: function () { openMyTickets(); return true; },
    loadMyTickets: function (force) { return loadMyTickets(force !== false); },
    markTicketRead: function (no) { markTicketRead(no); return true; },
    cloudComments: function (id) { return readComments(id || selectedId); },
    /* 검증용: 커뮤니티 Phase 2 상태 · 강제 새로고침 */
    community: function () {
      var notice = $('myCommNotice');
      return {
        sqlMissing: comm.sqlMissing, noticeText: COMMUNITY_SQL_NOTICE,
        noticeShown: !!(notice && !notice.hidden), noticeDom: notice ? notice.textContent : '',
        summary: comm.summary, friends: comm.friends, shared: comm.shared, pings: comm.pings,
        endorsed: Object.keys(comm.endorsed), likes: comm.likes,
        lookup: { code: comm.lookup.code, state: comm.lookup.state, user: comm.lookup.user, msg: comm.lookup.msg },
        inviteRef: comm.inviteRef, frTarget: comm.frTarget, frView: comm.frView, routePick: comm.routePick, busy: comm.busy,
        lastPingViewed: comm.lastPingViewed
      };
    },
    communityReload: function () { return loadCommunity(true); },
    /* 검증용: 지도 위 친구 위치 핀·배너 상태 */
    friendPin: function () {
      var b = $('friendPingBanner');
      return {
        active: !!friendPin.overlay, pingId: friendPin.pingId, lat: friendPin.lat, lon: friendPin.lon, nick: friendPin.nick,
        expiresAt: friendPin.expiresAt, banner: !!(b && !b.hidden), title: $('fpbTitle') ? $('fpbTitle').textContent : '',
        sub: ($('fpbSub') && !$('fpbSub').hidden) ? $('fpbSub').textContent : '', timer: !!friendPin.timer,
        pinLabel: friendPin.el ? friendPin.el.textContent : '', viewed: comm.lastPingViewed
      };
    },
    openMy: function () { handleBottomTab('my'); return true; },
    walk: function () { return walkSummary(); },
    walkRaw: function () { return walkLoad(); },
    /* 초록 P · 꾸미기 상점 · 우리 동네 정복률 검증용 훅 */
    points: function () {
      var p = ptsLoad();
      return { balance: p.balance, earned: p.earned, day: p.day, dayEarn: p.dayEarn, ledger: p.ledger.slice(0, 30), cooldown: p.cooldown, owned: Object.keys(p.owned), equipped: p.equipped, milestones: p.milestones, tripDay: p.tripDay, missionDay: p.missionDay || '', missionCd: p.missionCd };
    },
    shopItems: function () { return PTS_SHOP.map(function (x) { return { id: x.id, cat: x.cat, name: x.name, price: x.price, ico: x.ico }; }); },
    buyItem: function (id) { return ptsBuyItem(id); },
    equipItem: function (id) { return ptsEquipItem(id); },
    unequipCat: function (cat) { return ptsUnequipCat(cat); },
    openShop: function (tab) { openShopModal(tab); return true; },
    closeShop: function () { closeShopModal(); return true; },
    shopState: function () {
      var m = $('shopModal');
      return { open: !!(m && !m.hidden), tab: shopUi.tab, title: $('shopTitle') ? $('shopTitle').textContent : '', balance: $('shopBal') ? $('shopBal').textContent : '', bodyText: $('shopBody') ? $('shopBody').textContent : '' };
    },
    conquest: function () { return conquestStats(); },
    conquestUi: function () {
      return {
        region: $('conquestRegion') ? $('conquestRegion').textContent : '', pct: $('conquestPct') ? $('conquestPct').textContent : '',
        sub: $('conquestSub') ? $('conquestSub').textContent : '', barW: $('conquestBar') ? $('conquestBar').style.width : '',
        code: $('conquestCard') ? $('conquestCard').getAttribute('data-code') : ''
      };
    },
    refreshConquest: function () { updateConquestGauge(); return conquestStats(); },
    pins: function () { return pinsLoad(); },
    pinState: function () {
      var now = Date.now();
      return pinsLoad().map(function (p) { var v = pinViewOf(p, now); return { id: p.id, title: p.title, region: p.region, stage: v.stage, count: v.count, src: v.src, srcLabel: v.srcLabel }; });
    },
    pinToggle: function (id) { return togglePin(id || selectedId); },
    openPin: function (id) { var pin = null; pinsLoad().forEach(function (p) { if (p.id === id) pin = p; }); if (pin) openPinnedSignal(pin); return !!pin; },
    reportPrefill: function (kind) { return openReportPrefill(kind === 'none' ? 'none' : 'time'); },
    /* 신호등에서 아낀 시간 · 왕큰 시계 · 확인 전 신호 미션 검증용 훅 */
    saved: function () { return savedTimeSummary(); },
    savedRaw: function () { return savedTimeLoad(); },
    savedAdd: function (sec, kind) { return savedTimeAdd(sec, kind); },
    openSavedCard: function () { return openSavedCardModal(); },
    closeSavedCard: function () { closeSavedCardModal(); return true; },
    savedCardInfo: function () {
      var cv = savedCardState.canvas, s = savedTimeSummary();
      return {
        w: cv ? cv.width : 0, h: cv ? cv.height : 0, name: savedCardFileName(), has: s.has, weekSec: s.weekSec,
        open: $('savedCardModal') ? !$('savedCardModal').hidden : false,
        imgLen: $('scmImg') ? String($('scmImg').src || '').length : 0,
        imgOk: $('scmImg') ? !!($('scmImg').complete && $('scmImg').naturalWidth > 0) : false,
        note: $('scmNote') ? $('scmNote').textContent : '', sub: $('scmSub') ? $('scmSub').textContent : '',
        myWeek: $('mySavedWeek') ? $('mySavedWeek').textContent : '', mySub: $('mySavedSub') ? $('mySavedSub').textContent : '',
        myActsHidden: $('mySavedActs') ? $('mySavedActs').hidden : null, myEmptyHidden: $('mySavedEmpty') ? $('mySavedEmpty').hidden : null,
        comboSavedLine: $('mySavedCombo') ? $('mySavedCombo').textContent : '',
        tripsCard: $('gwSavedCard') ? $('gwSavedCard').textContent : ''
      };
    },
    /* 7일 출석 도장판 · 주간 3칸 미션 · 연속 초록불 콤보 검증용 훅 */
    attend: function () { return ptsAttend(); },
    attendState: function () {
      var p = ptsLoad(), st = ptsAttState(p);
      var slots = (function () {
        var out = [], els = document.querySelectorAll('#myAttBoard .att-slot');
        for (var i = 0; i < els.length; i++) out.push({ d: els[i].getAttribute('data-day'), s: els[i].getAttribute('data-state'), t: els[i].textContent });
        return out;
      })();
      var ss = (function () {
        var out = [], els = document.querySelectorAll('#shopAttBoard .att-slot');
        for (var i = 0; i < els.length; i++) out.push({ d: els[i].getAttribute('data-day'), s: els[i].getAttribute('data-state'), t: els[i].textContent });
        return out;
      })();
      return {
        attendedToday: st.attendedToday, run: st.run, filled: st.filled, slotToday: st.slotToday, cycleStart: st.cycleStart,
        days: p.att.days.slice(), balance: p.balance,
        slots: slots, shopSlots: ss,
        streakTxt: $('myAttStreak') ? $('myAttStreak').textContent : '', sub: $('myAttSub') ? $('myAttSub').textContent : '',
        btnDisabled: $('myAttBtn') ? $('myAttBtn').disabled : null, btnTxt: $('myAttBtn') ? $('myAttBtn').textContent : '',
        shopBtnDisabled: $('shopAttBtn') ? $('shopAttBtn').disabled : null, shopBtnTxt: $('shopAttBtn') ? $('shopAttBtn').textContent : '',
        shopOpen: !!(shopUi.open && $('shopModal') && !$('shopModal').hidden)
      };
    },
    weekly: function () {
      var p = ptsLoad(), w = ptsWeeklyCompute(p);
      var rows = [];
      var els = document.querySelectorAll('#myWeeklyList .wk-row');
      for (var i = 0; i < els.length; i++) rows.push({ k: els[i].getAttribute('data-k'), done: els[i].getAttribute('data-done') === '1', txt: els[i].textContent });
      return {
        week: w.week, attend: w.attend, guide: w.guide, measure: w.measure, claimed: w.claimed, allDone: w.allDone,
        range: $('myWeekRange') ? $('myWeekRange').textContent : '', rows: rows,
        claimDisabled: $('myWeeklyClaim') ? $('myWeeklyClaim').disabled : null, claimTxt: $('myWeeklyClaim') ? $('myWeeklyClaim').textContent : '',
        hint: $('myWeekHint') ? $('myWeekHint').textContent : '',
        raw: p.weekly
      };
    },
    claimWeekly: function () { return ptsClaimWeekly(); },
    combo: function () {
      var c = greenComboLoad();
      return {
        cur: c.cur, best: c.best, at: c.at,
        hudHidden: $('nhCombo') ? $('nhCombo').hidden : null, hudText: $('nhCombo') ? $('nhCombo').textContent : '',
        cueHidden: $('nhCue') ? $('nhCue').hidden : null,
        savedLine: $('mySavedCombo') ? $('mySavedCombo').textContent : ''
      };
    },
    bigClockState: function () { return bigClockState(); },
    openBigClock: function (src) { return bigClockOpen(src || 'detail'); },
    closeBigClock: function () { return bigClockClose(); },
    mission: function () {
      var r = missionPick();
      return {
        state: r.state, id: r.it ? r.it.id : '', title: r.it ? r.it.title : '', region: r.it ? r.it.region : '',
        hidden: $('missionCard') ? $('missionCard').hidden : null,
        cardState: $('missionCard') ? ($('missionCard').getAttribute('data-state') || '') : '',
        cardId: $('missionCard') ? ($('missionCard').getAttribute('data-id') || '') : '',
        titleTxt: $('missionTitle') ? $('missionTitle').textContent : '',
        target: $('missionTarget') ? $('missionTarget').textContent : '',
        reward: $('missionReward') ? $('missionReward').textContent : '',
        sub: $('missionSub') ? $('missionSub').textContent : '',
        goHidden: $('missionGo') ? $('missionGo').hidden : null,
        goTxt: $('missionGo') ? $('missionGo').textContent : ''
      };
    },
    openMission: function () { return openMissionTarget(); },
    ticketForm: function () {
      var d = $('asTicketDesc');
      return { open: !$('assistTicket').hidden, type: $('asTicketType').value, desc: d.value, ctx: $('asTicketCtx').textContent, title: $('asTicketTitle') ? $('asTicketTitle').textContent : '', placeholder: d ? d.placeholder : '', burst: d ? (d.getAttribute('data-burst') || '') : '' };
    },
    guide: function () { return guideState(); },
    openWhatsNew: function () { openWhatsNew(); return true; },
    closeWhatsNew: function (opts) { closeWhatsNew(opts || {}); return true; },
    openOnboarding: function (opts) { openOnboarding(opts || {}); return true; },
    closeOnboarding: function (opts) { closeOnboarding(opts || {}); return true; },
    obGo: function (i) { obGo(i); return GUIDE.obIndex; },
    toggleLike: function (cid) { toggleCommentLike(cid); return true; },
    endorse: function (uid) { endorseAuthor(uid); return true; },
    search: function (q) { $('searchInput').value = q; updateSearchClear(); renderSearchDrop(q); return searchResults.map(function (e) { return e.label; }); },
    signalCode: function (raw) { return extractSignalCode(raw); },
    jumpSignalCode: function (id) { return jumpToSignalCode(id); },
    /* 초록이 마스코트 · 1초 비교 카드 · 극악 신호등 성적표 · 1탭 돌발 제보 검증용 훅 */
    choroki: function () {
      var b = chorokiBrief();
      var imgs = document.querySelectorAll('img.choroki'), list = [];
      for (var i = 0; i < imgs.length; i++) {
        var im = imgs[i];
        list.push({ cls: String(im.className), ok: !!(im.complete && im.naturalWidth > 0), w: im.naturalWidth, h: im.naturalHeight, srcLen: String(im.src || '').length, shown: !!(im.offsetParent !== null) });
      }
      var load = document.querySelector('#assistMsgs .msg.loading.has-ava');
      return {
        brief: b,
        listBrief: $('chorokiBriefTxt') ? $('chorokiBriefTxt').textContent : '',
        basis: $('chorokiBriefBasis') ? $('chorokiBriefBasis').textContent : '',
        heroBrief: $('gwHeroBriefTxt') ? $('gwHeroBriefTxt').textContent : '',
        greeting: $('assistMsgs') && $('assistMsgs').firstChild ? $('assistMsgs').firstChild.textContent.slice(0, 120) : '',
        loading: load ? load.textContent : '',
        hasBtnAva: !!document.querySelector('#assistBtn img.choroki'),
        hasHeadAva: !!document.querySelector('#assistPanel .as-head img.choroki'),
        hasQuickAva: !!document.querySelector('#gwQuickGo img.choroki'),
        imgs: list
      };
    },
    compare: function () {
      var st = gwCompareState(); if (!st) return null;
      return { ready: !!st.ready, noSig: !!st.noSig, route: st.r ? st.r.name : '', n: st.n || 0, nowWait: st.nowWait == null ? null : Math.round(st.nowWait), bestWait: st.bestWait == null ? null : Math.round(st.bestWait), bestD: st.bestD == null ? null : st.bestD, optBestD: st.opt ? st.opt.best.d : null, save: st.save == null ? null : st.save, nowPassed: st.nowPassed, bestPassed: st.bestPassed, live: st.live || 0, measured: st.measured || 0, example: st.example || 0 };
    },
    compareUi: function () {
      var c = $('gwCompare');
      return { hidden: c ? !!c.hidden : null, route: $('gwCmpRoute') ? $('gwCmpRoute').textContent : '', nowWait: $('gwCmpNowWait') ? $('gwCmpNowWait').textContent : '', nowSub: $('gwCmpNowSub') ? $('gwCmpNowSub').textContent : '', bestLab: $('gwCmpBestLab') ? $('gwCmpBestLab').textContent : '', bestWait: $('gwCmpBestWait') ? $('gwCmpBestWait').textContent : '', bestSub: $('gwCmpBestSub') ? $('gwCmpBestSub').textContent : '', bestCls: $('gwCmpBestCell') ? $('gwCmpBestCell').className : '', bestSubCls: $('gwCmpBestSub') ? $('gwCmpBestSub').className : '', foot: $('gwCmpFoot') ? $('gwCmpFoot').textContent : '', aria: c ? (c.getAttribute('aria-label') || '') : '', rect: c ? (function () { var b = c.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom) }; })() : null };
    },
    openCompare: function () { return gwCompareOpen(); },
    comparePainted: function () { return GW._cmpPaint || null; },
    worst: function () { return worstBoardStats(); },
    worstUi: function (which) {
      var host = $(which === 'near' ? 'worstNear' : 'worstNation');
      if (!host) return null;
      var rows = [], els = host.querySelectorAll('.wr-row');
      for (var i = 0; i < els.length; i++) {
        var m = els[i].querySelector('.wr-main'), sh = els[i].querySelector('.wr-share');
        rows.push({ rank: els[i].getAttribute('data-rank'), id: els[i].getAttribute('data-id'), red: els[i].getAttribute('data-red'), text: m ? m.textContent : '', share: sh ? sh.textContent : '', shareLabel: sh ? sh.getAttribute('aria-label') : '' });
      }
      return { total: host.getAttribute('data-total'), region: host.querySelector('.wr-region') ? host.querySelector('.wr-region').textContent : '', title: host.querySelector('.wr-title') ? host.querySelector('.wr-title').textContent : '', rows: rows, empty: host.querySelector('.wr-empty') ? host.querySelector('.wr-empty').textContent : '', note: host.querySelector('.wr-note') ? host.querySelector('.wr-note').textContent : '', shown: !!(host.offsetParent !== null) };
    },
    worstShareText: function (id) { var w = null; worstBoardStats().top.forEach(function (x) { if (x.id === id) w = x; }); return worstShareText(w); },
    burst: function (kind) { return burstReport(kind); },
    burstTypes: function () { var out = []; Object.keys(BURST_REPORTS).forEach(function (k) { var b = BURST_REPORTS[k]; out.push({ key: k, label: b.label, type: b.type, prefix: b.prefix }); }); return out; },
    gw: gwDebugApi
  };
})();
