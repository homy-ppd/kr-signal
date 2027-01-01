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
  /* 신호 수정·제보 같은 쓰기 작업은 로그인한 사람만 — 비로그인 저장을 막고 안내하는 문구 */
  var LOGIN_REQUIRED_MSG = '로그인해야 신호를 수정하고 모두에게 공유할 수 있어요';
  var LOCK_DEMO_FRESH_MS = 9000;  // 데모 신호의 마지막 수신 시각(로드 시점 기준)
  var LS = {
    profile: 'kr_profile', favs: 'kr_favs', cfg: 'kr_cfg_', cmt: 'kr_cmt_',
    act: 'kr_act', tickets: 'kr_tickets', reports: 'kr_crep_', meta: 'kr_sigmeta'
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
  var deepLinkStartedAt = 0;
  /* 공유 링크로 열 때 확대 레벨. 클러스터러 minLevel=4 라서 L3 이면 클러스터에 묶이지 않고
     선택한 마커가 파란 테두리로 바로 보인다. (L3 ≈ 500m 뷰 · 시트 위 가시 영역에 마커가 온다) */
  var DEEP_LINK_LEVEL = 3;
  var geoFailCount = 0;
  var focusCode = null;             // 검색·칩으로 고른 지역(드래그 전까지 그 지역만)
  var markers = {};                 // active id -> marker (호환용)
  var imgCache = {};
  var filt = { ped: true, sig: true, live: false, pedlive: false, nosig: false };   // 실시간 연동은 기본 미선택(실제 연동 전이므로)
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
      var on = !!filt[f];
      chips[i].classList.toggle('on', on);
      chips[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var n = Object.keys(favs).length;
    var savedN = $('btabSavedN');
    if (savedN) { savedN.hidden = !n; setText(savedN, n > 99 ? '99+' : String(n)); }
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
    var q = String(query || '').toLowerCase().replace(/\s+/g, '');
    var list;
    if (!q) {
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
      var empty = ce('div', 'sdi-empty');
      empty.appendChild(ce('b', '', '검색 결과가 없어요.'));
      empty.appendChild(document.createTextNode(' 시·군·구 이름(예: 유성구, 동작구, 수원시)으로 찾아보세요.'));
      drop.appendChild(empty);
    } else {
      list.forEach(function (e, i) {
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
        var cnt = ce('span', 'sdi-cnt', e.type === 'all' ? fmtN(e.cnt) + '곳' : fmtN(e.cnt) + '곳');
        btn.appendChild(ico); btn.appendChild(main); btn.appendChild(cnt);
        btn.addEventListener('click', function () { chooseSearchEntry(e); });
        drop.appendChild(btn);
      });
    }
    drop.hidden = false;
    searchOpen = true;
    $('searchInput').setAttribute('aria-expanded', 'true');
  }
  function openSearch() { if (searchOpen) return; closeTransient('search'); renderSearchDrop($('searchInput').value); }
  function closeSearch() {
    if (!searchOpen) return;
    searchOpen = false; searchIdx = -1;
    $('searchDrop').hidden = true;
    $('searchInput').setAttribute('aria-expanded', 'false');
  }
  function chooseSearchEntry(e) {
    closeSearch();
    if ($('searchInput')) { $('searchInput').value = e.label; $('searchInput').blur(); }
    updateSearchClear();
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
    focusCode = code;
    // 실시간 연동 칩은 실제 표시 상태와 항상 일치시킨다: 예시 지역에서는 켜짐, 다른 지역에서는 꺼짐
    var wantLive = !!r.lockedDemo;
    if (filt.live !== wantLive) { filt.live = wantLive; syncChipUI(); }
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
    focusCode = null;
    if (filt.live) { filt.live = false; syncChipUI(); }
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
        kakao.maps.event.addListener(map, 'click', function () {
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
  function sheetHeightFor(snap) {
    var H = window.innerHeight || 844;
    var minH = 206;
    var midH = Math.max(330, Math.min(Math.round(H * 0.5), 460));
    var fullH = Math.round(H * 0.86);
    if (snap === 'full') return fullH;
    if (snap === 'mid') return midH;
    return minH;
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
    else if (sheetMode === 'saved') t = (savedOrigin === 'my') ? 'my' : 'saved';
    else if (sheetMode === 'detail') {
      if (sheetTab === 'measure') t = 'measure';
      else if (sheetTab === 'comments') t = 'report';
    }
    setActiveTab(t);
  }
  /* 시트 모드가 바뀔 때 이전 화면의 모달·도우미·티켓이 다음 화면을 덮지 않도록 정리 */
  function hideTransientForSheetSwitch() {
    var pm = $('profileModal'), lm = $('loginModal'), nm = $('noticeModal');
    if (pm && !pm.hidden) pm.hidden = true;
    if (lm && !lm.hidden) lm.hidden = true;
    if (nm && !nm.hidden) nm.hidden = true;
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
    sheetMode = mode;
    if (prev !== mode) { cmtEdit = null; cmtEditErr = ''; cmtDel = null; commentNotice = ''; }
    var home = $('sheetHome'), saved = $('sheetSaved'), detail = $('sheetDetail'), mine = $('sheetMy'), sub = $('sheetSub');
    if (home) home.hidden = mode !== 'home';
    if (saved) saved.hidden = mode !== 'saved';
    if (detail) detail.hidden = mode !== 'detail';
    if (mine) mine.hidden = mode !== 'my';
    if (sub) sub.hidden = !(mode === 'myfix' || mode === 'mycmt');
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
    if (tab === 'comments') { renderComments(); setActiveTab('report'); loadCloudComments(selectedId); }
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
    if (selectedId && selectedId !== id) { refreshMarkerVisual(selectedId); resetAlert(); }
    selectedId = id;
    wzTab = 'tap';
    resetWizard(false);
    renderSheetStatic(it);
    setSheetMode('detail');
    setTab('info');
    openSheet(opts.snap || 'mid');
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
      if (isGapOsm) return it.layer === 'ped' ? 'OSM 보강 · 보행신호 횡단보도' : 'OSM 보강 · 횡단보도(신호 표기 없음)';
      if (it.osm) return 'OSM 신설 보완 · 횡단보도';
      return it.layer === 'ped' ? '보행신호 횡단보도' : '무신호 횡단보도';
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
    // 탭 가능 여부 (무신호 횡단은 보정 대상 아님)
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
        grid.appendChild(offCell('보행신호등', yn(it.flags, 1) + (it.flags & 1 ? ' · OSM 신호 태그 있음' : ' · OSM 태그에 신호 표기 없음')));
        grid.appendChild(offCell('길 이름', it.road || '-', true));
        grid.appendChild(offCell('안내', 'OSM 기여자 태그 기준이라 실제 신호 운영·시설과 다를 수 있어요(현장 확인 필요).', true));
        box.appendChild(grid);
        return;
      }
      grid.appendChild(offCell('위치', it.jibun || it.title || '-', true));
      grid.appendChild(offCell('관리기관', REGION_BY_CODE[it.region] ? (REGION_BY_CODE[it.region].sido + ' ' + REGION_BY_CODE[it.region].sigungu) : '-'));
      grid.appendChild(offCell('보행신호등', yn(it.flags, 1)));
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
    if (!it.timer) return { stage: 'none', phase: 'none', count: '—', next: '보행신호 없음', sub: '공공데이터 기준 · 타이머 대상 아님', soon: false };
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
      stageTxt = it.timer ? (b.stage === 'green' ? '지금 초록' : b.stage === 'blink' ? '지금 점멸' : '지금 빨강') : '보행신호 없음';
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
      persistCfg(it, cfg);
      wz.done = { green: g, warn: w, red: r, total: total, greenMs: greenMs, redMs: redMs, totalMs: totalMs };
      wz.step = 4; wz.msg = ''; wz.msgKind = '';
      onCfgSaved(it, cfg, '원탭 풀 사이클 측정' + (wz.tBlink ? '' : ' (점멸 건너뜀)'));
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
    persistCfg(it, cfg);
    msg.hidden = false; msg.className = 'wz-msg ok';
    msg.textContent = '저장했어요 · 주민 실측 (시작점만 맞춤 · 오차 있음) · 초록 ' + green + '초 · 빨강 ' + red + '초';
    onCfgSaved(it, cfg, '숫자 입력 보정');
  }
  function onCfgSaved(it, cfg, note) {
    if (!isLoggedIn()) { requireLoginForEdit(); return; }   // 안전망: 비로그인 저장은 반영하지 않는다
    refreshMarkerVisual(it.id);
    updateSheetLive(Date.now());
    updateSourceLine(it);
    addActivity((it.title || '신호') + ' · ' + note + ' (초록 ' + cfg.green + '초 · 빨강 ' + cfg.red + '초)');
    updateAssistCtx();
    updateNearbyList(); updateNationPane(); updateSignalHud();
    var msg = note === '숫자 입력 보정' ? '저장했어요 · 시작점만 맞춤(오차 있음)' : '풀 사이클 저장 완료 · 초록 ' + cfg.green + '초 · 점멸 ' + cfg.warnSec + '초 · 빨강 ' + cfg.red + '초';
    toast(msg);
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
    if (!arr.length) {
      list.appendChild(ce('div', 'cmt-empty', '아직 제보가 없어요. 이 교차로의 첫 현장 제보를 남겨 보세요.'));
      return;
    }
    arr.slice().reverse().forEach(function (c) {
      if (!visibleComment(c)) return;
      var mine = isOwnComment(c);
      var editing = !!(cmtEdit && cmtEdit.sig === it.id && cmtEdit.id === c.id);
      var deleting = !!(cmtDel && cmtDel.sig === it.id && cmtDel.id === c.id);
      var item = ce('div', 'cmt-item');
      item.setAttribute('data-cid', c.id);
      var nick = String(c.nick || '이웃').slice(0, 12);
      var av = ce('span', 'cmt-av', nick.slice(0, 1));
      var main = ce('div', 'cmt-main');
      var top = ce('div', 'cmt-top');
      top.appendChild(ce('span', 'cmt-nick', nick));
      top.appendChild(ce('span', 'cmt-when', fmtWhen(c.at || Date.now()) + (c.editedAt ? ' · 수정됨' : '')));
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
          main.appendChild(acts);
        }
      } else if (!editing && !deleting) {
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
      if ($('sheetMy')) renderMyPane();
      addActivity((it.title || '교차로') + '에 현장 제보: ' + text.slice(0, 28));
    }, function () {
      cmtBusy = false; if (btn) btn.disabled = false;
      msg.hidden = false; msg.className = 'cmt-msg err'; msg.textContent = '네트워크 문제로 제보를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
      toast('제보를 저장하지 못했어요');
    });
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
    syncChipUI();
  }
  function syncModalClass() {
    var nm = $('noticeModal');
    var any = !$('loginModal').hidden || !$('profileModal').hidden || !!(nm && !nm.hidden);
    document.body.classList.toggle('modal-open', any);
  }
  function openProfile() {
    closeTransient('profile');
    renderProfile();
    $('profileModal').hidden = false;
    syncModalClass();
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
    if (!it.timer && !it.locked) return '보행신호 없음';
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
    var inPed = LIVE.enabled && ((!!(it && it.pedLive)) || (!!filt.pedlive && !(it && it.vehicleLive)));
    var inLive = LIVE.enabled && !inPed && ((!!(it && it.vehicleLive)) || (!!filt.live && viewMode === 'shards' && (desiredCodes.indexOf('31140') >= 0 || focusCode === '31140')));
    var inDemo = !LIVE.enabled && ((!!(it && it.demo)) || (!!filt.live && focusCode === '31140'));
    var show = (inPed || inLive || inDemo) && !liveBannerHidden && !(isMySheetMode(sheetMode) && !isDesktopPanel());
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
    if (LIVE.enabled) {
      if (filt.pedlive) { filt.pedlive = false; syncChipUI(); }
      filt.live = true;
      syncChipUI();
      flyToRegion('31140', { silent: true, keepSeg: true });
      rebuildActiveMarkers();
      updateLiveBanner();
      toast('울산 실시간 차량신호 · 참고용 ' + fmtN(LIVE.activeCount || LIVE.items.length) + '곳');
      getShard('31140').then(function () { scheduleViewport(80); }).catch(function () {});
      if (LIVE.enabled && !LIVE.started) startLiveLayer();
      return;
    }
    filt.live = true;
    syncChipUI();
    flyToRegion('31140', { silent: true, keepSeg: true });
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
    filt.pedlive = true;
    syncChipUI();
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
    if (it.layer && Object.prototype.hasOwnProperty.call(filt, it.layer) && !filt[it.layer]) {
      filt[it.layer] = true;     // 무신호 횡단보도 · 서울 보행신호 · 울산 차량신호는 기본 OFF → 공유 링크로 들어오면 자동 ON
      syncChipUI();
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
  function handleDeepLink() {
    if (deepLinkHandled) return; deepLinkHandled = true;
    var d = parseDeepLink();
    if (!d) return;
    deepLinkState.id = d.id || '';
    deepLinkState.status = 'pending';
    deepLinkStartedAt = Date.now();
    /* 좌표만 있는 옛 링크: 그 위치로 이동만 (선택 없음) */
    if (!d.id) {
      var rr0 = guessRegionForPoint(d.lat, d.lng);
      if (rr0 && REGION_BY_CODE[rr0.code]) {
        focusCode = rr0.code; liveBannerHidden = false; syncRegionChipUI(); updateLiveBanner();
        getShard(rr0.code).then(function () { scheduleViewport(60); }).catch(function () {});
      }
      centerMapOnPoint(d.lat, d.lng, 4);
      scheduleViewport(80);
      deepLinkState.status = 'coords';
      return;
    }
    var guardMs = /^api-ulsan-/.test(d.id) ? 24000 : 12000;   // 울산 실시간은 Worker 응답을 기다리느라 조금 더 준다
    var guard = setInterval(function () {
      if (deepLinkState.status !== 'pending') { clearInterval(guard); guard = 0; return; }
      if (Date.now() - deepLinkStartedAt >= guardMs) { clearInterval(guard); guard = 0; deepLinkNotFound(); }
    }, 400);
    resolveSharedSignal(d, function (it) {
      if (guard) { clearInterval(guard); guard = 0; }
      if (deepLinkState.status === 'not-found' || deepLinkState.status === 'opened') return;
      if (!it) { deepLinkNotFound(); return; }
      openSharedSignal(it);
    });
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
      assistMsg('bot', '안녕하세요! 초록불 지도 도우미예요. 지역·신호·측정·출처·보행 안전에 대해 자유롭게 물어보세요. 아래 빠른 버튼을 눌러도 돼요.', { src: currentSourceText() });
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
    applySheetSnap('mid');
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
          toast('내 위치를 찾았어요 · 주변 신호를 가까운 순으로 보여드려요');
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
        if (sheetMode === 'home') { setHomeSeg('near'); if (sheetSnap === 'min') applySheetSnap('mid'); }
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

  function openTicketForm(prefill) {
    $('assistTicket').hidden = false;
    $('asTicketMsg').hidden = true;
    var it = selectedId ? itemById[selectedId] : null;
    var r = it ? REGION_BY_CODE[it.region] : (focusCode ? REGION_BY_CODE[focusCode] : null);
    $('asTicketCtx').textContent = it ? ('대상: ' + it.id + ' · ' + (r ? r.label.replace(' (실시간 데모)', '') : '')) : ('대상: 선택한 신호 없음' + (r ? ' · ' + r.label.replace(' (실시간 데모)', '') : ''));
    if (prefill) $('asTicketType').value = prefill;
    $('asTicketDesc').focus();
  }
  var ticketBusy = false;
  function finishTicket(t, outcome, err) {
    /* outcome: 'cloud' 서버 접수 완료 · 'local' 비로그인/미설정으로 기기에만 · 'failed' 서버 전송 실패로 기기에만 */
    var head, tail, toastTxt, botTxt;
    if (outcome === 'cloud') {
      t.status = '접수 완료';
      head = '문의가 접수됐어요. 접수 번호를 꼭 보관해 주세요.';
      tail = '접수 완료 — 운영자에게 전달됐어요.';
      botTxt = '문의 접수 완료 · ' + t.no;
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
    card.appendChild(ce('b', '', t.no));
    card.appendChild(document.createTextNode('\n유형: ' + t.type + ' · 대상: ' + (t.signalId || '선택 없음') + (t.region ? ' (' + t.region + ')' : '') + '\n' + t.desc + '\n' + tail));
    var m = assistMsg('bot', head, { src: currentSourceText() });
    m.appendChild(card);
    addActivity('오류·수정 문의 접수 ' + t.no + ' (' + t.type + ')');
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
    var loadEl = assistMsg('bot', '답변을 준비하고 있어요…', { loading: true });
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
      }).catch(function () {});
      sb.auth.onAuthStateChange(function (ev, session) {
        if (session && session.user) setCloudUser(session.user);
        else { auth.user = null; auth.nick = ''; updateAuthUI(); }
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
    closeProfile();
    updateAuthUI();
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
    setText($('ipGap'), '표준데이터 공백(부산·대구 0건 · 서울은 동작구만)을 서울특별시 T-GIS 신호등 위치정보(15113147 · 공공누리 제1유형)와 © OpenStreetMap contributors(ODbL)로 보강해 전국 시군구를 수록했어요. 공식 자료와 30m 안에 겹치는 지점은 공식 자료를 우선하고, OSM은 태그가 있는 지점만 담아요. OSM 횡단보도 중 신호 태그가 없는 곳은 「무신호」 칩을 켜야 보여요.');
    var src = $('ipSources'); clearNode(src);
    var rows = [
      ['전국횡단보도표준데이터 (15028201)', '58,852건 · 최신 기준일 2026-11-19 · 공공데이터포털 이용허락범위 안내(출처표시 권장)'],
      ['전국신호등표준데이터 (15028198)', '78,717행 → 좌표 5자리 그룹 45,212지점 · 최신 기준일 2026-11-25 · 동일 라이선스'],
      ['서울 T-GIS 신호등 위치정보 (15113147)', '93,102행 → 좌표 5자리(≈1m) 그룹 34,620곳 중 33,955곳 추가 · 기준일 2026-11-10 · 공공누리 제1유형(출처표시) · 기존 동작구·실시간 씨앗과 30m 내 겹치면 기존 유지'],
      ['OpenStreetMap 전국 보강', 'highway=crossing 62,589곳 + traffic_signals 13,504곳 = 76,093곳 추가(원본 100,377곳 중 30m 중복 24,284곳 제외) · 스냅샷 2027-01-01 · © OpenStreetMap contributors(ODbL)'],
      ['전북 전주시 덕진구 보완 자료', '632곳(횡단보도 556 · 신호등 66 · OSM 10) · 전북특별자치도 2021(제2유형) + © OpenStreetMap contributors(ODbL)'],
      ['실시간 API 연동 (준비 중)', '행안부 15157604 · 울산 C-ITS — 아직 실제 API 연결 전 단계로, 울산 남구에 시뮬레이션 테스트 예시 1건만 표시(실제 API 아님 · 로그인해도 수정 불가)']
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
  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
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
    if (tab === 'saved') {
      savedOrigin = 'saved';
      openSavedList('mid');
      setActiveTab('saved');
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
      if (!searchResults.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var dir = e.key === 'ArrowDown' ? 1 : -1;
        searchIdx = (searchIdx + dir + searchResults.length) % searchResults.length;
        var nodes = $('searchDrop').querySelectorAll('.sdi');
        for (var i = 0; i < nodes.length; i++) nodes[i].classList.toggle('on', i === searchIdx);
        if (nodes[searchIdx]) nodes[searchIdx].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        chooseSearchEntry(searchResults[searchIdx >= 0 ? searchIdx : 0]);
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
      if (f === 'live') {
        if (LIVE.enabled) {
          // 실시간 차량신호(Worker) 모드
          var inLiveView = focusCode === '31140' && viewMode === 'shards';
          if (!filt.live) {
            if (!inLiveView) { openLiveDemo(); return; }
            filt.live = true;
            syncChipUI();
            rebuildActiveMarkers();
            updateNearbyList(); updateSignalHud(); updateLiveBanner();
            livePollTick(true);
            return;
          }
          filt.live = false;
          syncChipUI();
          rebuildActiveMarkers();
          if (selectedId && itemById[selectedId] && itemById[selectedId].vehicleLive) backToHomeSheet('mid');
          updateNearbyList(); updateSignalHud(); updateLiveBanner();
          toast('실시간 차량신호 표시를 껐어요');
          return;
        }
        var inDemoView = focusCode === '31140' && viewMode === 'shards';
        if (!filt.live) {
          // 켜기: 실제 연동 데이터가 있는 곳(현재 울산 남구 예시 1곳)이 없으면 그곳으로 안내
          if (!inDemoView) { openLiveDemo(); return; }
          filt.live = true;
          syncChipUI();
          rebuildActiveMarkers();
          updateNearbyList(); updateSignalHud();
          return;
        }
        // 끄기: 실시간 연동 지점을 지도에서 숨긴다
        filt.live = false;
        syncChipUI();
        rebuildActiveMarkers();
        if (selectedId && itemById[selectedId] && itemById[selectedId].locked) backToHomeSheet('mid');
        updateNearbyList(); updateSignalHud();
        toast('실시간 연동 표시를 껐어요');
        return;
      }
      if (f === 'pedlive') {
        if (!LIVE.enabled || !PED.items.length) {
          toast('서울 실시간 보행신호는 Worker 주소를 연결한 뒤 열려요');
          return;
        }
        if (!filt.pedlive) {
          // 켜기: 서울 실시간 보행신호 샘플로 안내하고 첫 교차로를 바로 조회한다
          var selPed = selectedId && itemById[selectedId] && itemById[selectedId].pedLive;
          if (!selPed) { openSeoulPed(); return; }
          filt.pedlive = true;
          syncChipUI();
          rebuildActiveMarkers();
          updateNearbyList(); updateSignalHud(); updateLiveBanner();
          return;
        }
        filt.pedlive = false;
        syncChipUI();
        rebuildActiveMarkers();
        if (selectedId && itemById[selectedId] && itemById[selectedId].pedLive) backToHomeSheet('mid');
        updateNearbyList(); updateSignalHud(); updateLiveBanner();
        toast('서울 보행신호 표시를 껐어요');
        return;
      }
      filt[f] = !filt[f];
      syncChipUI();
      rebuildActiveMarkers();
      updateNearbyList(); updateSignalHud();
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
    $('myAva').addEventListener('click', function () { if (hasProfileNow()) openProfile(); else openLoginModal(); });
    $('myCardFix').addEventListener('click', function () { openSubView('myfix'); });
    $('myCardCmt').addEventListener('click', function () { openSubView('mycmt'); });
    $('myCardFav').addEventListener('click', openFavListFromMy);
    $('myActFix').addEventListener('click', quickMeasure);
    $('myActLive').addEventListener('click', openLiveDemo);
    $('myActFav').addEventListener('click', openFavListFromMy);
    $('myActAsk').addEventListener('click', openAskFromMy);
    $('myMoreFav').addEventListener('click', openFavListFromMy);
    $('myNoticeBtn').addEventListener('click', openNotice);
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

    // 키보드 Escape
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (cmtEdit) { cancelCommentEdit(); return; }
      if (cmtDel) { cancelDeleteComment(); return; }
      if (!$('noticeModal').hidden) { closeNotice(); return; }
      if (!$('loginModal').hidden) { closeLoginModal(); return; }
      if (!$('profileModal').hidden) { closeProfile(); return; }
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

    // 온라인/오프라인
    function syncOnline() {
      var off = navigator.onLine === false;
      $('offlineBar').hidden = !off;
    }
    window.addEventListener('online', function () { syncOnline(); toast('다시 연결됐어요'); });
    window.addEventListener('offline', function () { syncOnline(); });
    syncOnline();
  }

  /* ─────────── 부팅 ─────────── */
  function boot() {
    sheetEl = $('sheet');
    initLiveConfig();
    loadLocalState();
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
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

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
        savedOrigin: savedOrigin,
        subTitle: $('subTitle') ? $('subTitle').textContent : '',
        noticeOpen: $('noticeModal') ? !$('noticeModal').hidden : false,
        cmtEditing: cmtEdit ? cmtEdit.id : null,
        cmtDeleting: cmtDel ? cmtDel.id : null,
        commentNotice: commentNotice || '',
        activeScroll: (function () { var el = activeScrollEl(); return el ? (el.id || '') : ''; })(),
        filt: { ped: !!filt.ped, sig: !!filt.sig, live: !!filt.live, pedlive: !!filt.pedlive, nosig: !!filt.nosig },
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
    cloudComments: function (id) { return readComments(id || selectedId); },
    search: function (q) { $('searchInput').value = q; updateSearchClear(); renderSearchDrop(q); return searchResults.map(function (e) { return e.label; }); }
  };
})();
