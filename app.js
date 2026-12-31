/* 에코시티 보행신호 타이머 — Kakao Maps 기반 정적 웹앱
 * 데이터: 전북특별자치도 공식 횡단보도·신호등 현황(2021) + OpenStreetMap 보완
 * 신호 초는 예시값이며, 사용자가 현장에서 실측해 보정할 수 있다.
 */
(function () {
  'use strict';

  /* ─────────── 상수 ─────────── */
  var DEFAULT_GREEN = 30, DEFAULT_RED = 75, DEFAULT_CROSS = 18;
  // 범위는 Supabase 스키마(supabase/schema.sql)의 CHECK 제약과 맞춰 둔다.
  var LIMITS = { green: [5, 180], red: [5, 300], crossSec: [5, 45] };
  var BASE_ANCHOR = Date.parse('2026-01-01T00:00:00+09:00');
  var CENTER = { lat: 35.8752, lon: 127.1302 };
  var INIT_LEVEL = 4;
  var LS = { cfg: 'ecoweb_cfg_', fav: 'ecoweb_fav_', vibe: 'ecoweb_vibe' };
  var STAGE_LABEL = { green: '지금 초록', blink: '지금 점멸', red: '지금 빨강' };
  var VIS_COLOR = { green: '#10b981', blinkA: '#f59e0b', blinkB: '#fbbf24', red: '#f87171', gray: '#94a3b8' };
  var DEMO_COLOR = '#94a3b8';   // 실측 전 예시값: 차분한 슬레이트 그레이
  var NOSIG_COLOR = '#cbd5e1';
  var LAYER_ORDER = ['ped', 'sig', 'osm', 'nosig'];
  // 작고 정갈한 반투명 슬레이트 링 배지 (28~36px, crisp 흰 테두리, tabular 숫자)
  function clusterStyle(px, fs, fw, bg) {
    return {
      minWidth: px + 'px', height: px + 'px', padding: '0 4px',
      background: bg, color: '#ffffff', textAlign: 'center', lineHeight: px + 'px',
      borderRadius: Math.round(px / 2) + 'px', fontSize: fs + 'px', fontWeight: fw,
      whiteSpace: 'nowrap', letterSpacing: '-.1px',
      fontVariantNumeric: 'tabular-nums', fontFamily: 'inherit',
      border: '1.5px solid rgba(255,255,255,.95)',
      boxShadow: '0 1px 2px rgba(15,23,42,.18), 0 3px 8px rgba(15,23,42,.16)',
      backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
      boxSizing: 'border-box',
      // 지도를 회전해도 클러스터 숫자는 항상 정방향 유지
      transform: 'rotate(var(--map-rot, 0deg))'
    };
  }
  var CLUSTER_STYLES = [
    clusterStyle(26, 11, 600, 'rgba(15,23,42,.72)'),
    clusterStyle(28, 11.5, 600, 'rgba(15,23,42,.75)'),
    clusterStyle(31, 12, 600, 'rgba(15,23,42,.78)'),
    clusterStyle(34, 12.5, 700, 'rgba(15,23,42,.82)')
  ];

  /* ─────────── 유틸 ─────────── */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function setText(el, txt) { if (el && el._t !== txt) { el._t = txt; el.textContent = txt; } }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clampInt(v, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(v))); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function yn(b) { return b ? '있음' : '없음'; }

  function fmtMMSS(ms) {
    var sec = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + pad2(s);
  }
  function fmtDur(ms) {
    var sec = Math.max(0, Math.ceil(ms / 1000));
    if (sec >= 60) return fmtMMSS(ms);
    return sec + '초';
  }
  function fmtDist(m) {
    if (m == null) return '';
    if (m < 1000) return Math.round(m) + 'm';
    return (m / 1000).toFixed(1) + 'km';
  }
  function haversine(lat1, lng1, lat2, lng2) {
    var R = 6371000, toR = Math.PI / 180;
    var dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function fmtSw(ms) {
    ms = Math.max(0, ms);
    var sec = ms / 1000;
    if (sec < 60) return sec.toFixed(1) + '초';
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  /* ─────────── 상태 ─────────── */
  var data = null;
  var items = [];
  var byId = {};
  var layers = { ped: [], sig: [], osm: [], nosig: [] };
  var filt = { ped: true, sig: true, osm: true, nosig: false, favOnly: false };
  var layerBuilt = {};
  var markers = {};        // id -> { marker, item, visKey }
  var activeIds = [];      // 현재 클러스터러에 올라간 id 목록
  var activeMarkers = [];  // 현재 클러스터러에 올라간 kakao Marker 목록
  var imgCache = {};
  var map = null, clusterer = null, mapReady = false;
  /* 지도 회전 상태 (커스텀 회전 스테이지) */
  var rotDeg = 0, rotAnimId = 0, rotDraggable = null, lastDragEndAt = 0;
  var stageEl = null, viewEl = null, touchPan = null, twistState = null, mouseDrag = null;
  var selectedId = null;
  var sheetOpen = false, focusOpen = false, drawerOpen = false;
  var lastPos = null, tracking = false, geoWatchId = null, meOverlay = null;
  var pendingNear = false;
  var vibeOn = false, vibeFiredKey = '';
  var lastMarkerClickAt = 0;
  var tickTimer = null;
  var sw = { running: false, startMs: 0, lap1Ms: null };
  var swFor = null;

  /* 클라우드(Supabase) · 로그인 · 실시간 공유 상태 */
  var CFG = { url: '', key: '', ready: false, libMissing: false };
  var sb = null;                                  // supabase-js 클라이언트
  var auth = { user: null, nick: '' };
  var cloud = { statesRequested: false, channel: null, connected: false, saving: {} };
  var editsCache = {};                            // signalId -> 최근 보정 5건
  var editsLoading = {};
  var editsError = {};
  var pendingGate = null;                         // 로그인 후 이어서 실행할 동작
  var loginMode = 'in';                           // 'in' | 'up'
  var authBusy = false;
  var sheetTab = 'info';                          // 'info' | 'history'
  var authRedirect = null;                        // 이메일 인증 링크로 돌아왔을 때의 URL 정보
  var authNoticeShown = false;
  var authNoticeTimer = 0;

  /* ─────────── 신호 계산 (미니앱과 동일한 모델) ─────────── */
  function blinkSecOf(cfg) {
    var g = cfg.green;
    var v = Math.max(3, Math.min(10, Math.round(g * 0.30)));
    return Math.min(v, Math.max(1, Math.floor(g / 2)));
  }
  function stateAt(cfg, now) {
    var g = cfg.green * 1000, r = cfg.red * 1000, cyc = g + r;
    var t = ((now - cfg.anchorMs) % cyc + cyc) % cyc;
    var phase, remainMs;
    if (cfg.anchorPhase === 'green') {
      if (t < g) { phase = 'green'; remainMs = g - t; }
      else { phase = 'red'; remainMs = cyc - t; }
    } else {
      if (t < r) { phase = 'red'; remainMs = r - t; }
      else { phase = 'green'; remainMs = cyc - t; }
    }
    var bl = Math.max(1, Math.min(cfg.warnSec || blinkSecOf(cfg), Math.max(1, cfg.green - 1)));
    var stage = phase === 'red' ? 'red' : (remainMs <= bl * 1000 ? 'blink' : 'green');
    var toRedMs = stage === 'red' ? null : remainMs;
    var toGreenMs = stage === 'red' ? remainMs : remainMs + r;
    var toBlinkMs = stage === 'red' ? remainMs + Math.max(0, cfg.green - bl) * 1000
      : (stage === 'green' ? Math.max(0, remainMs - bl * 1000) : 0);
    return { phase: phase, stage: stage, remainMs: remainMs, blinkSec: bl, toRedMs: toRedMs, toGreenMs: toGreenMs, toBlinkMs: toBlinkMs };
  }
  function subText(it, st) {
    if (st.stage === 'red') return '점멸까지 ' + fmtDur(st.toBlinkMs) + ' · 초록 ' + it.green + '초';
    if (st.stage === 'blink') return '점멸 중 · 빨강까지 ' + fmtDur(st.toRedMs);
    return '빨강까지 ' + fmtDur(st.toRedMs) + ' · 초록 ' + it.green + '초';
  }

  /* ─────────── localStorage ─────────── */
  function readCfg(id) {
    try {
      var raw = localStorage.getItem(LS.cfg + id);
      if (!raw) return null;
      var o = JSON.parse(raw);
      return (o && typeof o === 'object') ? o : null;
    } catch (e) { return null; }
  }
  function readFav(id) {
    try { return localStorage.getItem(LS.fav + id) === '1'; } catch (e) { return false; }
  }
  function clampWarnSec(w, green) {
    var hi = Math.max(3, Math.min(60, green - 1));
    var v = Number(w);
    if (!isFinite(v)) v = blinkSecOf({ green: green });
    return clampInt(v, 3, hi);
  }
  function applyStoredCfg(it, o) {
    if (!o) return;
    if (isNum(o.green)) it.green = clampInt(o.green, LIMITS.green[0], LIMITS.green[1]);
    if (isNum(o.red)) it.red = clampInt(o.red, LIMITS.red[0], LIMITS.red[1]);
    if (isNum(o.crossSec)) it.crossSec = clampInt(o.crossSec, LIMITS.crossSec[0], LIMITS.crossSec[1]);
    it.warnSec = isNum(o.warnSec) ? clampWarnSec(o.warnSec, it.green) : blinkSecOf({ green: it.green });
    if (isNum(o.anchorMs)) it.anchorMs = o.anchorMs;
    if (o.anchorPhase === 'green' || o.anchorPhase === 'red') it.anchorPhase = o.anchorPhase;
    it.measured = !!o.measured;
    it.anchored = !!o.anchored;
    it.syncCount = isNum(o.syncCount) ? Math.max(0, Math.round(o.syncCount)) : (it.anchored ? 1 : 0);
    it.cloud = !!o.cloud && it.anchored;
    it.tempOnly = !!o.tempOnly;
    it.editorNick = o.editorNick ? String(o.editorNick).slice(0, 20) : '';
    it.updatedAt = o.updatedAt ? String(o.updatedAt) : '';
    it.stored = true;
  }
  function persist(it) {
    try {
      localStorage.setItem(LS.cfg + it.id, JSON.stringify({
        green: it.green, red: it.red, crossSec: it.crossSec, warnSec: it.warnSec,
        anchorMs: it.anchorMs, anchorPhase: it.anchorPhase,
        measured: it.measured, anchored: it.anchored,
        syncCount: it.syncCount || 0,
        cloud: !!it.cloud, tempOnly: !!it.tempOnly,
        editorNick: it.editorNick || '',
        updatedAt: it.cloud ? (it.updatedAt || '') : '',
        savedAt: Date.now()
      }));
    } catch (e) {}
    it.stored = true;
  }

  /* ─────────── 데이터 → 항목 ─────────── */
  function buildItems(d) {
    var idx = 0;
    function initCfg(it) {
      it.idx = idx++;
      it.green = DEFAULT_GREEN; it.red = DEFAULT_RED; it.crossSec = DEFAULT_CROSS;
      it.warnSec = blinkSecOf({ green: DEFAULT_GREEN });
      it.anchorMs = BASE_ANCHOR + it.idx * 11000; it.anchorPhase = 'green';
      it.measured = false; it.anchored = false; it.syncCount = 0; it.stored = false;
      it.cloud = false; it.tempOnly = false; it.editorNick = ''; it.updatedAt = '';
      applyStoredCfg(it, readCfg(it.id));
      it.fav = readFav(it.id);
    }
    function add(it) { items.push(it); byId[it.id] = it; layers[it.layer].push(it); }

    d.crosswalks.forEach(function (c) {
      var it = {
        id: 'c-' + c.seq, layer: c.ped ? 'ped' : 'nosig', kind: c.ped ? 'ped' : 'nosig',
        type: 'crosswalk', osm: false, timer: !!c.ped,
        title: c.name, road: c.road || '', jibun: c.jibun || '',
        lat: c.lat, lon: c.lon, raw: c
      };
      initCfg(it); add(it);
    });
    d.signals.forEach(function (s) {
      var it = {
        id: 's-' + s.no, layer: 'sig', kind: 'sig',
        type: 'signal', osm: false, timer: s.pedHeads > 0,
        title: s.road || '신호등 그룹 ' + s.no, road: s.road || '', jibun: s.jibun || '',
        lat: s.lat, lon: s.lon, raw: s
      };
      initCfg(it); add(it);
    });
    d.osm.crosswalks.forEach(function (o) {
      var it = {
        id: 'o-' + o.osmId, layer: 'osm', kind: 'ped',
        type: 'osmCrosswalk', osm: true, timer: true,
        title: o.name, road: o.road || '', jibun: o.road ? o.road + ' (OSM 신설 보완)' : 'OSM 신설 보완',
        lat: o.lat, lon: o.lon, raw: o
      };
      initCfg(it); add(it);
    });
    d.osm.signals.forEach(function (o) {
      var it = {
        id: 'o-' + o.osmId, layer: 'osm', kind: 'sig',
        type: 'osmSignal', osm: true, timer: true,
        title: o.name, road: o.road || '', jibun: o.road ? o.road + ' (OSM 신설 보완)' : 'OSM 신설 보완',
        lat: o.lat, lon: o.lon, raw: o
      };
      initCfg(it); add(it);
    });
    try { vibeOn = localStorage.getItem(LS.vibe) === '1'; } catch (e) { vibeOn = false; }
  }

  function selItem() { return selectedId ? byId[selectedId] || null : null; }

  function kindLabel(it) {
    if (it.type === 'crosswalk') return it.layer === 'ped' ? '보행신호 횡단보도' : '무신호 횡단보도';
    if (it.type === 'signal') return '신호등 그룹 · ' + it.raw.no + '번';
    if (it.type === 'osmCrosswalk') return '신설 보완 (OSM) · 횡단보도';
    return '신설 보완 (OSM) · 신호등';
  }
  function kindShort(it) {
    if (it.type === 'crosswalk') return it.layer === 'ped' ? '보행신호 횡단보도' : '무신호 횡단보도';
    if (it.type === 'signal') return '신호등 그룹 ' + it.raw.no + '번';
    if (it.type === 'osmCrosswalk') return 'OSM 횡단보도';
    return 'OSM 신호등';
  }
  function noTimerStage(it) { return it.type === 'signal' ? '보행등 없음' : '보행신호 없음'; }
  function noTimerLine(it) {
    return it.type === 'signal'
      ? '보행등이 없는 차량 신호 그룹이에요.'
      : '공식 자료상 보행신호기가 없는 횡단보도예요.';
  }

  /* ─────────── 상태 배지 · 보정 시각 ─────────── */
  function calibText(it, now) {
    var d = new Date(it.anchorMs), n = new Date(now);
    var sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    var core = pad2(d.getHours()) + '시 ' + pad2(d.getMinutes()) + '분 ' + pad2(d.getSeconds()) + '초';
    var datePart = sameDay ? '' : (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ';
    return '보정 시각: ' + datePart + core + ' · ' + (it.syncCount || 1) + (it.cloud ? '명 확인' : '회 측정');
  }
  function renderBadge(badgeEl, metaEl, it) {
    if (!badgeEl) return;
    if (it.tempOnly) {
      badgeEl.className = 'meas-badge temp';
      badgeEl.textContent = '내 폰에만 임시 적용';
      if (metaEl) metaEl.textContent = '공유 안 됨 · 로그인하면 모두에게 반영돼요';
    } else if (it.anchored) {
      badgeEl.className = 'meas-badge measured';
      badgeEl.textContent = '실측 완료';
      if (metaEl) metaEl.textContent = (it.editorNick ? it.editorNick + '님 · ' : '') + calibText(it, Date.now());
    } else if (it.measured) {
      badgeEl.className = 'meas-badge demo';
      badgeEl.textContent = '시각 미동기화';
      if (metaEl) metaEl.textContent = '주기만 실측 · 시각 기준 없음';
    } else if (!it.timer) {
      badgeEl.className = 'meas-badge none';
      badgeEl.textContent = '보행신호 없음 · 타이머 대상 아님';
      if (metaEl) metaEl.textContent = '공식 데이터 기준';
    } else {
      badgeEl.className = 'meas-badge demo';
      badgeEl.textContent = '예시값 · 실측 필요';
      if (metaEl) metaEl.textContent = '예시 주기: 초록 ' + it.green + '초 · 빨강 ' + it.red + '초';
    }
  }
  function calibShort(it, now) {
    if (it.tempOnly) return '보정: 내 폰에만 임시 적용 (공유 안 됨)';
    if (it.anchored) return (it.editorNick ? it.editorNick + '님 · ' : '') + calibText(it, now);
    if (it.measured) return '보정: 주기만 실측 (시각 미동기화)';
    if (!it.timer) return '보정: 타이머 대상 아님';
    return '보정: 미실측 (예시 주기)';
  }

  /* ─────────── 마커 SVG 이미지 ─────────── */
  function starPath(cx, cy, R, r) {
    var pts = [];
    for (var i = 0; i < 10; i++) {
      var ang = -Math.PI / 2 + i * Math.PI / 5;
      var rad = (i % 2 === 0) ? R : r;
      pts.push((cx + Math.cos(ang) * rad).toFixed(2) + ',' + (cy + Math.sin(ang) * rad).toFixed(2));
    }
    return 'M' + pts.join('L') + 'Z';
  }
  function markerSvg(kind, vis, sel, fav, osm, muted) {
    var color = muted ? (kind === 'nosig' ? NOSIG_COLOR : DEMO_COLOR) : (VIS_COLOR[vis] || VIS_COLOR.gray);
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">';
    var inset = sel ? 6 : 5;
    if (sel) {
      if (kind === 'sig') s += '<rect x="2" y="2" width="60" height="60" rx="17" fill="none" stroke="#2563eb" stroke-width="3"/>';
      else s += '<circle cx="32" cy="32" r="29.5" fill="none" stroke="#2563eb" stroke-width="3"/>';
    }
    if (kind === 'sig') {
      var w = 64 - inset * 2;
      s += '<rect x="' + inset + '" y="' + inset + '" width="' + w + '" height="' + w + '" rx="13" fill="' + color + '" stroke="#ffffff" stroke-width="3.2"/>';
      var topO = vis === 'red' ? 1 : 0.2;
      var botO = (vis === 'green' || vis === 'blinkA' || vis === 'blinkB') ? 1 : 0.2;
      s += '<rect x="23" y="12.5" width="18" height="39" rx="6" fill="#ffffff"/>' +
        '<circle cx="32" cy="21" r="4.2" fill="#ef4444" opacity="' + topO + '"/>' +
        '<circle cx="32" cy="32" r="4.2" fill="#f59e0b" opacity="0.22"/>' +
        '<circle cx="32" cy="43" r="4.2" fill="#10b981" opacity="' + botO + '"/>';
    } else {
      var r = 32 - inset - 1.6;
      s += '<circle cx="32" cy="32" r="' + r + '" fill="' + color + '" stroke="#ffffff" stroke-width="3.2"/>';
      if (kind === 'nosig') {
        s += '<g fill="#475569" transform="rotate(-18 32 32)">' +
          '<rect x="20.6" y="13" width="5.6" height="38" rx="2.8"/>' +
          '<rect x="29.2" y="13" width="5.6" height="38" rx="2.8"/>' +
          '<rect x="37.8" y="13" width="5.6" height="38" rx="2.8"/></g>';
      } else if (vis === 'red') {
        s += '<circle cx="32" cy="19.4" r="4.4" fill="#fff"/>' +
          '<path d="M32 25.2 L32 38.2 M32 38.2 L26.6 49.4 M32 38.2 L37.4 49.4 M32 29 L25.6 36.4 M32 29 L38.4 36.4" fill="none" stroke="#fff" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>';
      } else if (vis === 'gray') {
        s += '<circle cx="32" cy="32" r="8.4" fill="none" stroke="#ffffff" stroke-width="3.6"/>';
      } else {
        s += '<circle cx="33.8" cy="20.6" r="4.4" fill="#fff"/>' +
          '<path d="M32.6 26.4 L30.7 38.4 M30.7 38.4 L25.6 49.2 M30.7 38.4 L37.6 46.6 M32.3 29.8 L38.8 34.6 M31.8 29.8 L25.4 33" fill="none" stroke="#fff" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round"/>';
      }
    }
    if (fav) {
      s += '<circle cx="13" cy="13" r="9.6" fill="#f59e0b" stroke="#ffffff" stroke-width="2.4"/>' +
        '<path d="' + starPath(13, 13, 6, 2.7) + '" fill="#ffffff"/>';
    }
    if (osm) {
      s += '<circle cx="51" cy="13" r="9.6" fill="#6366f1" stroke="#ffffff" stroke-width="2.4"/>' +
        '<path d="M51 8.4 L51 17.6 M46.4 13 L55.6 13" stroke="#ffffff" stroke-width="3" stroke-linecap="round" fill="none"/>';
    }
    s += '</svg>';
    return s;
  }
  function getMarkerImage(it, vis, sel) {
    var kind = it.kind;
    // 실측(보정)된 신호만 색이 들어가고, 예시값·무신호는 차분한 슬레이트 그레이로 둔다.
    var muted = !(it.measured || it.anchored || it.tempOnly);
    var key = kind + '|' + vis + '|' + (sel ? 1 : 0) + '|' + (it.fav ? 1 : 0) + '|' + (it.osm ? 1 : 0) + '|' + (muted ? 1 : 0);
    if (imgCache[key]) return imgCache[key];
    var disp = sel ? (kind === 'nosig' ? 30 : 38) : (kind === 'nosig' ? 22 : 28);
    var svg = markerSvg(kind, vis, sel, !!it.fav, !!it.osm, muted);
    var uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    var img = new kakao.maps.MarkerImage(uri, new kakao.maps.Size(disp, disp), { offset: new kakao.maps.Point(disp / 2, disp / 2) });
    imgCache[key] = img;
    return img;
  }
  function visualFor(it, now, parity) {
    if (!it.timer) return 'gray';
    var st = stateAt(it, now);
    if (st.stage === 'red') return 'red';
    if (st.stage === 'blink') return parity ? 'blinkA' : 'blinkB';
    return 'green';
  }

  /* ─────────── 마커 · 클러스터러 ─────────── */
  function buildLayer(layer) {
    if (layerBuilt[layer]) return;
    layerBuilt[layer] = true;
    layers[layer].forEach(function (it) {
      var marker = new kakao.maps.Marker({
        position: new kakao.maps.LatLng(it.lat, it.lon),
        clickable: true
      });
      kakao.maps.event.addListener(marker, 'click', function () {
        lastMarkerClickAt = Date.now();
        selectItem(it.id, {});
      });
      markers[it.id] = { marker: marker, item: it, visKey: '' };
    });
  }

  function applyFilters() {
    if (!clusterer) return;
    LAYER_ORDER.forEach(function (layer) { if (filt[layer]) buildLayer(layer); });
    if (activeMarkers.length) {
      if (clusterer.removeMarkers) clusterer.removeMarkers(activeMarkers);
      else clusterer.clear();
    }
    activeMarkers = [];
    activeIds = [];
    LAYER_ORDER.forEach(function (layer) {
      if (!filt[layer]) return;
      layers[layer].forEach(function (it) {
        if (filt.favOnly && !it.fav) return;
        var m = markers[it.id];
        if (!m) return;
        activeIds.push(it.id);
        activeMarkers.push(m.marker);
      });
    });
    if (activeMarkers.length) clusterer.addMarkers(activeMarkers);
    updateMarkerStates(Date.now(), Math.floor(Date.now() / 450) % 2, true);
    syncChipUI();
  }

  function updateMarkerStates(now, parity, force) {
    for (var i = 0; i < activeIds.length; i++) {
      var id = activeIds[i];
      var m = markers[id];
      if (!m) continue;
      var vis = visualFor(m.item, now, parity);
      var sel = (id === selectedId);
      var key = vis + (sel ? '|s' : '') + (m.item.fav ? '|f' : '');
      if (!force && m.visKey === key) continue;
      m.visKey = key;
      m.marker.setImage(getMarkerImage(m.item, vis, sel));
      m.marker.setZIndex(sel ? 30 : (m.item.fav ? 5 : 1));
    }
  }

  function refreshMarkerVisual(id, force) {
    var m = markers[id];
    if (!m) return;
    var now = Date.now();
    var parity = Math.floor(now / 450) % 2;
    var vis = visualFor(m.item, now, parity);
    var sel = (id === selectedId);
    var key = vis + (sel ? '|s' : '') + (m.item.fav ? '|f' : '');
    if (!force && m.visKey === key) return;
    m.visKey = key;
    m.marker.setImage(getMarkerImage(m.item, vis, sel));
    m.marker.setZIndex(sel ? 30 : (m.item.fav ? 5 : 1));
  }

  /* ─────────── 필터 칩 ─────────── */
  function updateFavCount() {
    var n = 0;
    for (var i = 0; i < items.length; i++) if (items[i].fav) n++;
    setText($('favCnt'), n ? ' (' + n + ')' : '');
    $('chipFav').setAttribute('aria-label', '즐겨찾기만 보기 (' + n + '곳)');
  }
  function syncChipUI() {
    LAYER_ORDER.forEach(function (layer) {
      var chip = $('chip' + layer.charAt(0).toUpperCase() + layer.slice(1));
      if (!chip) return;
      chip.classList.toggle('on', !!filt[layer]);
      chip.setAttribute('aria-pressed', filt[layer] ? 'true' : 'false');
    });
    var cf = $('chipFav');
    cf.classList.toggle('on', !!filt.favOnly);
    cf.setAttribute('aria-pressed', filt.favOnly ? 'true' : 'false');
  }
  function setChipCounts(d) {
    setText($('cntPed'), String(d.counts.pedSignal));
    setText($('cntSig'), String(d.counts.signalGroups));
    setText($('cntOsm'), String(d.counts.osmTotal));
    setText($('cntNosig'), String(d.counts.noSignal));
    updateFavCount();
  }
  function toggleLayer(layer) {
    if (!map) return;
    filt[layer] = !filt[layer];
    applyFilters();
    var n = layers[layer].length;
    toast((filt[layer] ? '표시: ' : '숨김: ') + $('chip' + layer.charAt(0).toUpperCase() + layer.slice(1)).textContent.replace(/\s+/g, ' ').trim() + ' · ' + n + '곳');
  }
  function toggleFavFilter() {
    if (!map) return;
    if (!filt.favOnly) {
      var n = 0;
      for (var i = 0; i < items.length; i++) if (items[i].fav) n++;
      if (!n) { toast('즐겨찾기가 아직 없어요. 신호를 열고 ★를 눌러 추가해 보세요.'); return; }
      filt.favOnly = true;
    } else {
      filt.favOnly = false;
    }
    applyFilters();
    toast(filt.favOnly ? '★ 즐겨찾기만 보는 중' : '전체 표시로 돌아왔어요');
  }

  /* ─────────── 하단 시트 ─────────── */
  function row(label, value, wide) {
    if (value === undefined || value === null || value === '') return '';
    return '<div class="off-cell' + (wide ? ' wide' : '') + '"><div class="k">' + esc(label) + '</div><div class="v">' + esc(String(value)) + '</div></div>';
  }

  function renderOfficial(it) {
    var el = $('shOfficial');
    var html = '';
    if (it.type === 'crosswalk') {
      var c = it.raw;
      html += '<div class="off-title"><b>공식 데이터 · 횡단보도</b><span>전북특별자치도 · 기준일 ' + esc(c.baseDate || '') + '</span></div><div class="off-grid">';
      html += row('보행신호기', yn(c.ped));
      html += row('유형', c.type);
      html += row('횡단보도 길이', isNum(c.lengthM) ? c.lengthM + 'm' : '');
      html += row('횡단보도 폭', isNum(c.widthM) ? c.widthM + 'm' : '');
      html += row('차로 수', isNum(c.lanes) ? c.lanes + '차로' : '');
      html += row('안전섬', yn(c.island));
      html += row('무단경사로', yn(c.curbRamp));
      html += row('점자블록', yn(c.braille));
      html += row('고원식', yn(c.raised));
      html += row('자전거횡단도', yn(c.bike));
      html += row('관리기관', c.manager);
      if (c.roadAddr) html += row('도로명주소', c.roadAddr, true);
      html += '</div>';
      if (c.nearSignal && byId['s-' + c.nearSignal]) {
        var ns = byId['s-' + c.nearSignal], s = ns.raw;
        html += '<div class="near-sig"><div class="ns-head"><span>가까운 신호등 그룹(참고) · ' + esc(s.no) + '번</span>' +
          '<button type="button" class="ns-btn" data-jump="' + esc(ns.id) + '">보기</button></div>' +
          '<div class="ns-body">' + esc(ns.title) + ' · 약 ' + c.nearSignalM + 'm<br>' +
          '잔여시간 표시기 ' + yn(s.countdownTimer) + ' · 음향신호기 ' + yn(s.audibleSignal) + ' · 눌림버튼 ' + yn(s.pedPushButton) + ' · 심야점멸 ' + (s.nightBlink ? esc(s.nightBlinkStart + '~' + s.nightBlinkEnd) : '없음') +
          '</div></div>';
      }
      if (!c.ped) {
        html += '<div class="osm-note">무신호 횡단보도예요. 공식 자료에 보행신호기가 없는 곳이라 타이머를 표시하지 않습니다.</div>';
      }
    } else if (it.type === 'signal') {
      var g = it.raw;
      html += '<div class="off-title"><b>공식 데이터 · 신호등 그룹</b><span>전북특별자치도 · 기준일 ' + esc(g.baseDate || '') + '</span></div><div class="off-grid">';
      html += row('관리번호', g.no + '번');
      html += row('차량등', g.vehicleHeads + '기');
      html += row('보행등', g.pedHeads + '기');
      html += row('신호등 총수', g.heads + '기');
      html += row('잔여시간 표시기', yn(g.countdownTimer));
      html += row('음향신호기', yn(g.audibleSignal));
      html += row('보행자 눌림버튼', yn(g.pedPushButton));
      html += row('심야점멸', g.nightBlink ? (g.nightBlinkStart + ' ~ ' + g.nightBlinkEnd) : '없음');
      html += row('교차로 유형', g.intersectionType);
      html += row('도로 종류', g.roadKind);
      html += row('제어 방식', g.control);
      html += row('광원', g.lightSource);
      html += row('신호 순서', g.sequence);
      html += '</div>';
      if (!it.timer) {
        html += '<div class="osm-note">보행등이 없는 차량 신호 그룹이에요. 보행자 타이머를 표시하지 않습니다.</div>';
      }
    } else {
      var o = it.raw;
      html += '<div class="off-title"><b>OSM 보완 데이터</b><span>OpenStreetMap · 2026-12 현재</span></div><div class="off-grid">';
      html += row('이름', o.name, true);
      html += row('도로', o.road);
      html += row('OSM ID', o.osmId);
      html += row('공식 자료 최근접 거리', isNum(o.nearestOfficialM) ? o.nearestOfficialM + 'm' : '');
      html += row('출처', 'OpenStreetMap (© OSM contributors)');
      html += row('기준', '2021 공식 자료에 없음 (신설 추정)');
      html += row('OSM 보완 구성', '횡단보도 ' + data.counts.osmCrosswalks + ' · 신호등 ' + data.counts.osmSignals + ' (전체 ' + data.counts.osmTotal + ')', true);
      html += '</div>';
      html += '<div class="osm-note">2021 공식 자료에 없는 신설 지점이에요. 보행신호 유무를 현장에서 확인해 주세요. 신호 초는 예시값입니다.</div>';
    }
    el.innerHTML = html;
  }

  function renderSheet() {
    var it = selItem();
    if (!it) return;
    setText($('shKind'), kindLabel(it));
    setText($('shTitle'), it.title);
    setText($('shJibun'), it.jibun || '');
    setText($('shDist'), lastPos ? ' · 내 위치에서 ' + fmtDist(haversine(lastPos.lat, lastPos.lon, it.lat, it.lon)) : '');
    var fb = $('shFav');
    fb.classList.toggle('on', !!it.fav);
    fb.setAttribute('aria-pressed', it.fav ? 'true' : 'false');
    fb.setAttribute('aria-label', it.fav ? '즐겨찾기 해제' : '즐겨찾기 추가');
    fb.innerHTML = it.fav
      ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l2.68 5.7 6.2.76-4.58 4.28 1.2 6.14L12 17.04l-5.5 3.04 1.2-6.14L3.12 9.66l6.2-.76z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l2.68 5.7 6.2.76-4.58 4.28 1.2 6.14L12 17.04l-5.5 3.04 1.2-6.14L3.12 9.66l6.2-.76z"/></svg>';

    var board = $('board');
    if (!it.timer) {
      board.setAttribute('data-stage', 'none');
      setText($('shStage'), noTimerStage(it));
      setText($('shCount'), '—');
      setText($('shNext'), noTimerLine(it));
      setText($('shSub'), '공식 자료(2021) 기준');
    } else {
      updateSheetLive(Date.now());
    }
    renderBadge($('shBadge'), $('shMeta'), it);
    renderOfficial(it);
    $('sheetFoot').hidden = !it.timer;
    $('soonBadge').hidden = true;
    updateHistCount();
    if (sheetTab === 'history') renderHistory();
  }
  function updateSheetLive(now) {
    var it = selItem();
    if (!it || !it.timer) return;
    var st = stateAt(it, now);
    var board = $('board');
    if (board.getAttribute('data-stage') !== st.stage) board.setAttribute('data-stage', st.stage);
    setText($('shStage'), STAGE_LABEL[st.stage]);
    setText($('shCount'), String(Math.max(0, Math.ceil(st.remainMs / 1000))));
    setText($('shNext'), '다음 초록까지 ' + fmtMMSS(st.toGreenMs));
    setText($('shSub'), subText(it, st));
  }

  function openSheet() {
    sheetOpen = true;
    $('sheet').classList.add('open');
    $('sheet').setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    positionDrawerTab();
    setTimeout(positionDrawerTab, 320);
  }
  function closeSheet() {
    sheetOpen = false;
    $('sheet').classList.remove('open');
    $('sheet').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('sheet-open');
    positionDrawerTab();
    $('soonBadge').hidden = true;
  }

  function selectItem(id, opts) {
    opts = opts || {};
    var it = byId[id];
    if (!it) return;
    if (opts.reveal) {
      var changed = false;
      if (!filt[it.layer]) { filt[it.layer] = true; changed = true; }
      if (filt.favOnly && !it.fav) { filt.favOnly = false; changed = true; }
      if (changed) applyFilters();
    }
    if (drawerOpen) closeDrawer();
    var prev = selectedId;
    selectedId = id;
    vibeFiredKey = '';
    if (prev && markers[prev]) refreshMarkerVisual(prev, true);
    if (markers[id]) refreshMarkerVisual(id, true);
    prefetchHistory(id);
    renderSheet();
    openSheet();
    if (opts.pan && map) {
      if (map.getLevel() > 3) { try { map.setLevel(3); } catch (e) {} }
      try { map.panTo(new kakao.maps.LatLng(it.lat, it.lon)); } catch (e) {}
    }
  }

  function toggleFav(id) {
    var it = byId[id];
    if (!it) return;
    it.fav = !it.fav;
    try {
      if (it.fav) localStorage.setItem(LS.fav + id, '1');
      else localStorage.removeItem(LS.fav + id);
    } catch (e) {}
    updateFavCount();
    if (markers[id]) refreshMarkerVisual(id, true);
    if (selectedId === id && sheetOpen) renderSheet();
    if (filt.favOnly) applyFilters();
    toast(it.fav ? '★ 즐겨찾기에 추가했어요' : '즐겨찾기에서 뺐어요');
  }

  /* ─────────── 크게 보기 ─────────── */
  function openFocus() {
    var it = selItem();
    if (!it) return;
    focusOpen = true;
    $('focus').hidden = false;
    renderFocusStatic();
    updateFocusLive(Date.now());
  }
  function closeFocus() {
    focusOpen = false;
    $('focus').hidden = true;
  }
  function renderFocusStatic() {
    var it = selItem();
    if (!it) return;
    setText($('fcKind'), kindLabel(it));
    setText($('fcTitle'), it.title);
    renderBadge($('fcBadge'), null, it);
    setText($('fcCalib'), calibShort(it, Date.now()));
  }
  function updateFocusLive(now) {
    var it = selItem();
    if (!it) return;
    var card = $('focusCard');
    if (!it.timer) {
      if (card.getAttribute('data-stage') !== 'none') card.setAttribute('data-stage', 'none');
      setText($('fcStageTxt'), noTimerStage(it));
      setText($('fcNum'), '—');
      setText($('fcNext'), noTimerLine(it));
      $('fcSoon').hidden = true;
      return;
    }
    var st = stateAt(it, now);
    if (card.getAttribute('data-stage') !== st.stage) card.setAttribute('data-stage', st.stage);
    setText($('fcStageTxt'), STAGE_LABEL[st.stage]);
    setText($('fcNum'), String(Math.max(0, Math.ceil(st.remainMs / 1000))));
    setText($('fcNext'), '다음 초록까지 ' + fmtMMSS(st.toGreenMs));
  }

  /* ─────────── 신호 조정 드로어 ─────────── */
  function positionDrawerTab() {
    var tab = $('drawerTab');
    if (!tab) return;
    var ctrls = $('mapCtrls');
    var topbarBottom = $('topbar').getBoundingClientRect().bottom;
    var th = tab.offsetHeight || 70;
    var top;
    if (sheetOpen) {
      // 시트가 열리면 지도 버튼은 숨겨지므로 시트 위쪽에 바짝 붙인다
      var sh = $('sheet').offsetHeight;
      top = Math.round(window.innerHeight - sh - th - 10);
      if (top < Math.round(topbarBottom + 10)) top = Math.round(topbarBottom + 10);
    } else {
      // 지도 버튼 레일 바로 아래 — 절대 겹치지 않게
      var tb = ctrls ? ctrls.getBoundingClientRect().bottom : topbarBottom;
      top = Math.round(tb + 12);
    }
    var maxTop = Math.round(window.innerHeight - th - 10);
    if (maxTop > 0 && top > maxTop) top = maxTop;
    tab.style.top = Math.max(8, top) + 'px';
  }
  function openDrawer() {
    if (!map) return;
    closeSheet();
    drawerOpen = true;
    var d = $('drawer');
    d.classList.add('open');
    d.setAttribute('aria-hidden', 'false');
    $('drawerTab').setAttribute('aria-expanded', 'true');
    document.body.classList.add('drawer-open');
    $('drawerBackdrop').classList.add('show');
    renderDrawer();
  }
  function closeDrawer() {
    drawerOpen = false;
    var d = $('drawer');
    d.classList.remove('open');
    d.setAttribute('aria-hidden', 'true');
    $('drawerTab').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('drawer-open');
    $('drawerBackdrop').classList.remove('show');
  }
  function renderDrawer() {
    var it = selItem();
    $('drEmpty').hidden = !!it;
    $('drContent').hidden = !it;
    var vos = document.querySelectorAll('.dr-timer');
    for (var i = 0; i < vos.length; i++) vos[i].style.display = (it && it.timer) ? '' : 'none';
    $('drNoTimer').hidden = !(it && !it.timer);
    if (!it) { setText($('drTarget'), '선택한 신호 없음'); return; }
    setText($('drTarget'), it.title + ' · ' + kindShort(it));
    if (it.timer) {
      setText($('drGreenV'), it.green + '초');
      setText($('drRedV'), it.red + '초');
    }
    renderBadge($('drBadge'), $('drMeta'), it);
    $('drReset').disabled = !it.timer;
    $('drReset').style.display = (it.timer && !it.cloud) ? '' : 'none';
    updateDrawerAuthHint();
    if (swFor !== it.id) {
      swFor = it.id;
      swReset();
    }
    updateDrawerLive(Date.now());
  }
  function updateDrawerLive(now) {
    var it = selItem();
    if (!it) return;
    var el = $('drState');
    if (!it.timer) {
      el.setAttribute('data-stage', 'none');
      setText(el, noTimerStage(it));
      setText($('drNext'), noTimerLine(it));
      return;
    }
    var st = stateAt(it, now);
    el.setAttribute('data-stage', st.stage);
    setText(el, STAGE_LABEL[st.stage] + ' · ' + Math.max(0, Math.ceil(st.remainMs / 1000)) + '초');
    setText($('drNext'), '다음 초록까지 ' + fmtMMSS(st.toGreenMs));
  }

  function quickSync(phase) {
    var it = selItem();
    if (!it) { toast('먼저 지도에서 신호를 선택하세요.'); return; }
    if (!it.timer) { toast('보행신호가 없는 지점이라 시간을 맞출 수 없어요.'); return; }
    gateEdit(function () {
      var snap = snapshotOf(it);
      snap.anchorMs = Date.now();
      snap.anchorPhase = phase;
      snap.measured = true;
      snap.anchored = true;
      commitSnapshot(it, snap, phase === 'green' ? '지금 초록 시작' : '지금 빨강 시작',
        phase === 'green'
          ? '지금 초록 시작에 맞췄어요 · ' + it.green + '초 카운트다운'
          : '지금 빨강 시작에 맞췄어요 · ' + it.red + '초 카운트다운');
    });
  }
  function nudge(key, d) {
    var it = selItem();
    if (!it || !it.timer) return;
    var lim = LIMITS[key];
    var v = clampInt(it[key] + d, lim[0], lim[1]);
    if (v === it[key]) { toast((key === 'green' ? '초록' : '빨강') + ' 시간은 ' + lim[0] + '~' + lim[1] + '초 범위예요'); return; }
    gateEdit(function () {
      var snap = snapshotOf(it);
      snap[key] = v;
      if (key === 'green') snap.warnSec = clampWarnSec(snap.warnSec, snap.green);
      commitSnapshot(it, snap,
        (key === 'green' ? '초록 ' : '빨강 ') + (d > 0 ? '+' : '') + d + '초',
        (key === 'green' ? '초록' : '빨강') + ' ' + snap[key] + '초' + (snap.anchored ? '' : ' (예시값 조정)'));
    });
  }
  function resetDemo() {
    var it = selItem();
    if (!it) return;
    if (it.cloud) {
      toast('모두에게 공유 중인 보정값이에요 · 새로 맞추거나 되돌리기로 바꿀 수 있어요.');
      return;
    }
    try { localStorage.removeItem(LS.cfg + it.id); } catch (e) {}
    it.green = DEFAULT_GREEN; it.red = DEFAULT_RED; it.crossSec = DEFAULT_CROSS;
    it.warnSec = blinkSecOf({ green: DEFAULT_GREEN });
    it.anchorMs = BASE_ANCHOR + it.idx * 11000; it.anchorPhase = 'green';
    it.measured = false; it.anchored = false; it.syncCount = 0; it.stored = false;
    it.cloud = false; it.tempOnly = false; it.editorNick = ''; it.updatedAt = '';
    refreshItem(it);
    toast('예시값으로 되돌렸어요 · 초록 ' + DEFAULT_GREEN + '초 · 빨강 ' + DEFAULT_RED + '초');
  }
  function refreshItem(it) {
    if (!it) return;
    refreshMarkerVisual(it.id, true);
    if (selectedId !== it.id) return;
    if (focusOpen) { renderFocusStatic(); updateFocusLive(Date.now()); }
    if (sheetOpen) renderSheet();
    if (drawerOpen) renderDrawer();
  }

  /* ─────────── 스톱워치 ─────────── */
  function swUpdateUI() {
    var st = $('swStart'), lap = $('swLap'), ap = $('swApply'), rs = $('swReset'), note = $('swNote');
    if (!st) return;
    st.disabled = sw.running;
    setText(st, sw.running ? '측정 중…' : (sw.lap1Ms != null ? '다시 시작' : '스톱워치 시작'));
    lap.disabled = !(sw.running && sw.lap1Ms == null);
    ap.disabled = !(sw.lap1Ms != null);
    rs.disabled = !(sw.running || sw.lap1Ms != null);
    if (sw.lap1Ms != null) {
      setText(note, '초록 ' + fmtSw(sw.lap1Ms) + ' 측정됨. 빨강이 끝나고 다시 초록이 켜지는 순간 ‘주기 적용’을 누르세요.');
    } else if (sw.running) {
      setText(note, '측정 중… 빨강으로 바뀌는 순간 ‘초록 끝’을 누르세요.');
    } else {
      setText(note, '초록이 켜지는 순간 ‘스톱워치 시작’ → 빨강으로 바뀌면 ‘초록 끝’ → 다시 초록이 켜지면 ‘주기 적용’. 잰 값이 이 신호의 초록·빨강 시간이 돼요.');
    }
  }
  function swReset() {
    sw.running = false; sw.startMs = 0; sw.lap1Ms = null;
    setText($('swTime'), '0.0초');
    swUpdateUI();
  }
  function swStartClick() {
    var it = selItem();
    if (!it || !it.timer) { toast('보행신호가 있는 지점에서만 스톱워치를 쓸 수 있어요.'); return; }
    if (sw.running) return;
    sw.running = true; sw.startMs = Date.now(); sw.lap1Ms = null;
    setText($('swTime'), '0.0초');
    swUpdateUI();
  }
  function swLapClick() {
    if (!sw.running || sw.lap1Ms != null) return;
    sw.lap1Ms = Date.now() - sw.startMs;
    swUpdateUI();
  }
  function swApplyClick() {
    if (sw.lap1Ms == null) return;
    var it = selItem();
    if (!it || !it.timer) return;
    var total = Date.now() - sw.startMs;
    var redMs = total - sw.lap1Ms;
    if (redMs < 2000) { toast('빨강 구간을 조금 더 잰 뒤 ‘주기 적용’을 눌러 주세요.'); return; }
    var g = clampInt(Math.round(sw.lap1Ms / 1000), LIMITS.green[0], LIMITS.green[1]);
    var r = clampInt(Math.round(redMs / 1000), LIMITS.red[0], LIMITS.red[1]);
    gateEdit(function () {
      var snap = snapshotOf(it);
      snap.green = g; snap.red = r;
      snap.warnSec = clampWarnSec(blinkSecOf({ green: g }), g);
      snap.anchorMs = Date.now(); snap.anchorPhase = 'green';
      snap.measured = true; snap.anchored = true;
      commitSnapshot(it, snap, '스톱워치 실측', '실측 완료 · 초록 ' + g + '초 · 빨강 ' + r + '초', function () { swReset(); });
    });
  }
  function updateStopwatch(now) {
    if (!sw.running) return;
    setText($('swTime'), fmtSw(now - sw.startMs));
  }

  /* ─────────── 진동 · 곧 초록불 ─────────── */
  function checkSoon(now) {
    var sb = $('soonBadge'), fs = $('fcSoon');
    var it = selItem();
    var soon = false;
    if (vibeOn && it && it.timer) {
      var st = stateAt(it, now);
      soon = st.stage === 'red' && st.toGreenMs <= 5000 && st.toGreenMs > 0;
      if (soon) {
        var cyc = (it.green + it.red) * 1000;
        var ci = Math.floor((now - it.anchorMs) / cyc);
        var key = it.id + '|' + ci;
        if (vibeFiredKey !== key) {
          vibeFiredKey = key;
          try { if (navigator.vibrate) navigator.vibrate([160, 80, 160]); } catch (e) {}
          toast('곧 초록불! 5초 안에 초록으로 바뀌어요.');
        }
      }
    }
    if (sb) sb.hidden = !(soon && sheetOpen);
    if (fs) fs.hidden = !(soon && focusOpen);
  }
  function setVibe(on) {
    vibeOn = !!on;
    try { localStorage.setItem(LS.vibe, vibeOn ? '1' : '0'); } catch (e) {}
    $('vibeToggle').setAttribute('aria-checked', vibeOn ? 'true' : 'false');
    if (!vibeOn) {
      $('soonBadge').hidden = true;
      $('fcSoon').hidden = true;
    }
  }

  /* ─────────── 메인 틱 ─────────── */
  function tick() {
    var now = Date.now();
    var parity = Math.floor(now / 450) % 2;
    updateMarkerStates(now, parity, false);
    if (sheetOpen && selItem()) updateSheetLive(now);
    if (focusOpen && selItem()) updateFocusLive(now);
    if (drawerOpen) updateDrawerLive(now);
    if (sw.running) updateStopwatch(now);
    checkSoon(now);
  }
  function startTick() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(tick, 100);
    tick();
  }

  /* ─────────── 위치 ─────────── */
  function makeMeOverlay(lat, lon) {
    if (meOverlay) {
      try { meOverlay.setPosition(new kakao.maps.LatLng(lat, lon)); } catch (e) {}
      return;
    }
    var el = document.createElement('div');
    el.className = 'me-dot';
    el.innerHTML = '<span class="me-pulse"></span><span class="me-core"></span>';
    meOverlay = new kakao.maps.CustomOverlay({
      position: new kakao.maps.LatLng(lat, lon),
      content: el, xAnchor: 0.5, yAnchor: 0.5, zIndex: 25
    });
    try { meOverlay.setMap(map); } catch (e) {}
  }
  function geoErrToast(err) {
    var code = err && err.code;
    var msg = code === 1 ? '위치 권한이 거부돼 있어요. 브라우저 설정에서 위치를 허용해 주세요.'
      : code === 2 ? '현재 위치를 확인할 수 없어요.'
      : code === 3 ? '위치 확인 시간이 초과됐어요.'
      : '위치를 가져오지 못했어요.';
    toast(msg);
  }
  function onWatchPos(pos) {
    var lat = pos.coords.latitude, lon = pos.coords.longitude;
    var first = !lastPos;
    lastPos = { lat: lat, lon: lon };
    if (!map) return;
    makeMeOverlay(lat, lon);
    if (first) {
      if (map.getLevel() > 3) { try { map.setLevel(3); } catch (e) {} }
      try { map.panTo(new kakao.maps.LatLng(lat, lon)); } catch (e) {}
    }
    if (sheetOpen) renderSheet();
  }
  function onWatchErr(err) {
    geoErrToast(err);
    if (err && err.code === 1) stopTracking();
  }
  function startTracking() {
    if (!navigator.geolocation) { toast('이 브라우저에서는 위치 기능을 사용할 수 없어요.'); return; }
    if (!map) return;
    tracking = true;
    $('locBtn').classList.add('on');
    $('locBtn').setAttribute('aria-pressed', 'true');
    toast('내 위치를 따라가는 중… 다시 누르면 꺼져요');
    try {
      geoWatchId = navigator.geolocation.watchPosition(onWatchPos, onWatchErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    } catch (e) { stopTracking(); toast('위치 기능을 시작하지 못했어요.'); }
  }
  function stopTracking() {
    tracking = false;
    if (geoWatchId != null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(geoWatchId); } catch (e) {}
    }
    geoWatchId = null;
    $('locBtn').classList.remove('on');
    $('locBtn').setAttribute('aria-pressed', 'false');
    if (meOverlay) { try { meOverlay.setMap(null); } catch (e) {} meOverlay = null; }
  }
  function toggleTracking() {
    if (tracking) stopTracking(); else startTracking();
  }

  function runNearest() {
    if (!lastPos) return;
    var best = null, bd = Infinity;
    for (var i = 0; i < activeIds.length; i++) {
      var it = byId[activeIds[i]];
      if (!it) continue;
      var d = haversine(lastPos.lat, lastPos.lon, it.lat, it.lon);
      if (d < bd) { bd = d; best = it; }
    }
    if (!best) { toast('표시 중인 지점이 없어요. 필터를 켜 주세요.'); return; }
    selectItem(best.id, { pan: true });
    toast('가장 가까운 곳 · ' + best.title + ' (' + fmtDist(bd) + ')');
  }
  function findNearest() {
    if (!map) return;
    if (lastPos) { runNearest(); return; }
    if (!navigator.geolocation) { toast('이 브라우저에서는 위치 기능을 사용할 수 없어요.'); return; }
    toast('현재 위치를 확인하는 중…');
    pendingNear = true;
    try {
      navigator.geolocation.getCurrentPosition(function (pos) {
        pendingNear = false;
        lastPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        makeMeOverlay(lastPos.lat, lastPos.lon);
        runNearest();
      }, function (err) {
        pendingNear = false;
        geoErrToast(err);
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
    } catch (e) {
      pendingNear = false;
      toast('위치 기능을 시작하지 못했어요.');
    }
  }

  /* ─────────── 클라우드(Supabase) · 로그인 · 실시간 공유 ─────────── */
  function readCloudConfig() {
    var mu = document.querySelector('meta[name="supabase-url"]');
    var mk = document.querySelector('meta[name="supabase-anon-key"]');
    var u = mu ? String(mu.getAttribute('content') || '').trim() : '';
    var k = mk ? String(mk.getAttribute('content') || '').trim() : '';
    if (!u || !k) return null;
    if (u.indexOf('__') !== -1 || k.indexOf('__') !== -1) return null;
    if (!/^https:\/\/[^\s/]+/i.test(u)) return null;
    return { url: u.replace(/\/+$/, ''), key: k };
  }
  function nickFromUser(u) {
    var meta = (u && u.user_metadata) || {};
    var n = String(meta.nickname || meta.nick || '').trim();
    if (!n) n = '이웃' + String((u && u.id) || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4);
    return n.slice(0, 20);
  }
  function applySession(session) {
    var u = (session && session.user) ? session.user : null;
    auth.user = u || null;
    auth.nick = u ? nickFromUser(u) : '';
  }
  /* ── 이메일 인증 링크 복귀 처리 ── */
  function authParams(str) {
    var o = {};
    if (!str) return o;
    String(str).replace(/^[#?]/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      var k = i < 0 ? kv : kv.slice(0, i);
      var v = i < 0 ? '' : kv.slice(i + 1);
      try { k = decodeURIComponent(k.replace(/\+/g, ' ')); } catch (e) {}
      try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) {}
      if (k && o[k] == null) o[k] = v;
    });
    return o;
  }
  function readAuthRedirect() {
    var hp = authParams(location.hash || '');
    var qp = authParams(location.search || '');
    function pick(k) { return hp[k] != null ? hp[k] : (qp[k] != null ? qp[k] : ''); }
    var err = pick('error'), errCode = pick('error_code'), errDesc = pick('error_description');
    var type = pick('type');
    var cred = !!(pick('access_token') || pick('code') || pick('token_hash'));
    var info = {
      has: false, ok: false,
      error: !!(err || errCode || errDesc),
      errCode: errCode || err, errDesc: errDesc, type: type, hasCred: cred
    };
    if (info.error || type || cred) info.has = true;
    info.ok = !info.error && (!!type || cred);
    return info;
  }
  function clearAuthUrl() {
    try {
      var q = location.search || '';
      var cleaned = q.replace(/([?&])(code|type|token_hash|error|error_code|error_description|access_token|refresh_token)=[^&]*/g, '$1')
        .replace(/[?&]+$/, '').replace(/[?]&/, '?');
      var target = location.pathname + (cleaned && cleaned !== '?' ? cleaned : '');
      // '#'만 남은 주소까지 포함해 깨끗한 주소와 다르면 정리한다
      if (location.href !== location.origin + target) history.replaceState(null, '', target);
    } catch (e) {}
  }
  function showAuthNotice(kind) {
    authNoticeShown = true;
    authRedirect = null;
    var el = $('authNotice');
    if (!el) return;
    clearTimeout(authNoticeTimer);
    var ok = kind === 'ok';
    el.classList.remove('ok', 'err', 'show');
    el.classList.add(ok ? 'ok' : 'err');
    el.setAttribute('role', ok ? 'status' : 'alert');
    setText($('anTitle'), ok ? '이메일 인증이 완료되었습니다!' : '인증 링크가 만료되었거나 이미 사용되었어요.');
    setText($('anBody'), ok ? '이제 로그인된 상태로 신호 초를 바로 맞출 수 있어요.' : '다시 로그인하거나 인증 메일을 재요청해 주세요.');
    var nk = $('anNick');
    if (nk) {
      if (ok && auth.user) { nk.textContent = auth.nick + '님으로 로그인됐어요'; nk.hidden = false; }
      else nk.hidden = true;
    }
    $('anOk').hidden = !ok;
    $('anLogin').hidden = ok;
    el.hidden = false;
    document.body.classList.add('an-open');
    void el.offsetWidth;
    el.classList.add('show');
    if (ok) authNoticeTimer = setTimeout(hideAuthNotice, 7000);
  }
  function hideAuthNotice() {
    clearTimeout(authNoticeTimer);
    var el = $('authNotice');
    if (!el) return;
    el.classList.remove('show');
    document.body.classList.remove('an-open');
    setTimeout(function () { if (el && !el.classList.contains('show')) el.hidden = true; }, 240);
  }
  function resolveAuthRedirect(hasSession) {
    if (!authRedirect || !authRedirect.has || authNoticeShown) { authRedirect = null; clearAuthUrl(); return; }
    if (authRedirect.ok && hasSession) showAuthNotice('ok');
    else showAuthNotice('err');
    // supabase-js가 해시를 늦게 지우며 '#'만 남기는 경우까지 정리
    clearAuthUrl();
    setTimeout(clearAuthUrl, 150);
    setTimeout(clearAuthUrl, 700);
  }

  function initCloud() {
    var c = readCloudConfig();
    if (!c) return;
    CFG.url = c.url; CFG.key = c.key;
    if (!(window.supabase && typeof window.supabase.createClient === 'function')) {
      CFG.libMissing = true;
      return;
    }
    try {
      sb = window.supabase.createClient(CFG.url, CFG.key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      CFG.ready = true;
    } catch (e) {
      sb = null; CFG.libMissing = true;
      return;
    }
    sb.auth.onAuthStateChange(function (evt, session) {
      applySession(session || null);
      setTimeout(function () {
        updateAuthUI();
        updateDrawerAuthHint();
        if (sheetOpen && sheetTab === 'history') renderHistory();
      }, 0);
      if (session && authRedirect && authRedirect.has && !authNoticeShown &&
          (evt === 'SIGNED_IN' || evt === 'USER_UPDATED' || evt === 'INITIAL_SESSION')) {
        setTimeout(function () { resolveAuthRedirect(!!session); }, 0);
      }
    });
    sb.auth.getSession().then(function (res) {
      var s = res && res.data && res.data.session;
      if (s) {
        applySession(s);
        updateAuthUI();
        updateDrawerAuthHint();
      }
      if (!authRedirect || !authRedirect.has) return;
      if (s) {
        resolveAuthRedirect(true);
      } else if (authRedirect.error) {
        setTimeout(function () { resolveAuthRedirect(!!(auth.user && sb)); }, 0);
      } else {
        // 해시·코드 세션 파싱이 아직 끝나지 않았을 수 있어 잠깐 기다렸다가 판단한다.
        setTimeout(function () { resolveAuthRedirect(!!(auth.user && sb)); }, 1200);
      }
    }).catch(function () {
      if (authRedirect && authRedirect.has) setTimeout(function () { resolveAuthRedirect(!!(auth.user && sb)); }, 300);
    });
  }
  function updateAuthUI() {
    var b = $('authBtn'), nk = $('authNick'), lo = $('authLogout');
    if (!b || !nk || !lo) return;
    var logged = !!(auth.user && sb);
    b.hidden = logged;
    nk.hidden = !logged;
    lo.hidden = !logged;
    if (logged) {
      nk.textContent = auth.nick;
      nk.title = auth.nick + '님으로 로그인됨 · 다른 사용자에게는 이 닉네임만 보여요';
    }
  }
  function updateDrawerAuthHint() {
    var el = $('drAuthHint');
    if (!el) return;
    el.classList.remove('signed', 'offline');
    if (!sb) {
      el.classList.add('offline');
      el.textContent = CFG.libMissing
        ? '로그인 모듈을 불러오지 못했어요 · 지금은 내 폰에만 임시로 저장돼요.'
        : '클라우드 미설정 · 지금은 내 폰에만 임시로 저장돼요.';
    } else if (auth.user) {
      el.classList.add('signed');
      el.textContent = auth.nick + '님으로 로그인됨 · 저장하면 모두에게 실시간으로 공유돼요.';
    } else {
      el.textContent = '로그인하고 맞추면 모두에게 실시간으로 공유돼요. (둘러보기는 로그인 없이도 자유)';
    }
  }

  /* ── 클라우드 데이터 ── */
  function cloudRowSig(row) {
    return [row.green_sec, row.red_sec, row.warn_sec, row.phase_epoch_ms, row.phase].join('|');
  }
  function itemSig(it) {
    return [it.green, it.red, it.warnSec, it.anchorMs, it.anchorPhase].join('|');
  }
  function cloudStart() {
    if (!sb) return;
    startRealtime();
    if (cloud.statesRequested) return;
    cloud.statesRequested = true;
    sb.from('signal_states').select('*').then(function (res) {
      if (res && res.error) { cloud.statesRequested = false; return; }
      var rows = (res && res.data) || [];
      for (var i = 0; i < rows.length; i++) applyCloudRow(rows[i]);
    }).catch(function () { cloud.statesRequested = false; });
  }
  function startRealtime() {
    if (!sb || cloud.channel) return;
    try {
      cloud.channel = sb.channel('eco-signal-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'signal_states' }, function (payload) { onRemoteState(payload); })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'signal_edits' }, function (payload) { onRemoteEdit(payload); })
        .subscribe(function (status) { cloud.connected = (status === 'SUBSCRIBED'); });
    } catch (e) { cloud.channel = null; }
  }
  function applyCloudRow(row) {
    if (!row || !row.id) return false;
    var it = byId[row.id];
    if (!it) return false;
    var changed = itemSig(it) !== cloudRowSig(row) || !it.cloud || it.tempOnly;
    it.green = clampInt(Number(row.green_sec), LIMITS.green[0], LIMITS.green[1]);
    it.red = clampInt(Number(row.red_sec), LIMITS.red[0], LIMITS.red[1]);
    it.warnSec = clampWarnSec(row.warn_sec, it.green);
    it.anchorMs = Number(row.phase_epoch_ms);
    it.anchorPhase = row.phase === 'red' ? 'red' : 'green';
    it.measured = true;
    it.anchored = true;
    it.syncCount = Math.max(1, Math.round(Number(row.confirm_count) || 1));
    it.cloud = true;
    it.tempOnly = false;
    it.editorNick = row.editor_nick ? String(row.editor_nick).slice(0, 20) : '';
    it.updatedAt = row.updated_at || '';
    persist(it);
    refreshItem(it);
    return changed;
  }
  function onRemoteState(payload) {
    var row = payload && payload.new;
    if (!row || !row.id) return;
    var it = byId[row.id];
    if (!it) return;
    var isMine = !!(auth.user && row.updated_by === auth.user.id);
    var changed = applyCloudRow(row);
    if (isMine || !changed) return;
    var title = it.title || it.road || '이 신호';
    toast('방금 ' + (row.editor_nick || '누군가') + '님이 ' + title + ' 신호를 맞췄어요');
  }
  function onRemoteEdit(payload) {
    var row = payload && payload.new;
    if (!row || !row.signal_id) return;
    var list = editsCache[row.signal_id];
    if (list) {
      var exists = false;
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].edit_id) === String(row.edit_id)) { exists = true; break; }
      }
      if (!exists) {
        list.push(row);
        list.sort(function (a, b) {
          var ta = Date.parse(a.created_at) || 0, tb = Date.parse(b.created_at) || 0;
          if (tb !== ta) return tb - ta;
          return (Number(b.edit_id) || 0) - (Number(a.edit_id) || 0);
        });
        editsCache[row.signal_id] = list.slice(0, 5);
      }
    }
    if (selectedId === row.signal_id) {
      updateHistCount();
      if (sheetOpen && sheetTab === 'history') renderHistory();
    }
  }

  /* ── 보정 기록(이력) ── */
  function prefetchHistory(signalId) {
    if (!sb || !signalId || editsCache[signalId] || editsLoading[signalId]) return;
    editsLoading[signalId] = true;
    sb.from('signal_edits')
      .select('edit_id,signal_id,green_sec,red_sec,warn_sec,phase_epoch_ms,phase,editor_id,editor_nick,note,created_at')
      .eq('signal_id', signalId)
      .order('created_at', { ascending: false })
      .order('edit_id', { ascending: false })
      .limit(5)
      .then(function (res) {
        editsLoading[signalId] = false;
        if (res && res.error) { editsError[signalId] = true; editsCache[signalId] = []; }
        else { editsError[signalId] = false; editsCache[signalId] = (res && res.data) || []; }
        if (selectedId === signalId) {
          updateHistCount();
          if (sheetOpen && sheetTab === 'history') renderHistory();
        }
      })
      .catch(function () {
        editsLoading[signalId] = false;
        editsError[signalId] = true;
        editsCache[signalId] = [];
        if (selectedId === signalId && sheetOpen && sheetTab === 'history') renderHistory();
      });
  }
  function refreshHistory(signalId) {
    if (!sb || !signalId) return;
    if (!editsCache[signalId] && !editsError[signalId]) return; // 한 번도 안 받은 신호는 그대로 둠
    if (editsLoading[signalId]) { setTimeout(function () { refreshHistory(signalId); }, 250); return; }
    delete editsCache[signalId];
    editsError[signalId] = false;
    prefetchHistory(signalId);
  }
  function fmtWhen(iso) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return '';
    var diff = Math.max(0, Date.now() - t);
    if (diff < 10000) return '방금';
    if (diff < 60000) return Math.max(1, Math.floor(diff / 1000)) + '초 전';
    if (diff < 3600000) return Math.floor(diff / 60000) + '분 전';
    var d = new Date(t), n = new Date();
    var hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return hm;
    var y = new Date(n.getTime() - 86400000);
    if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) return '어제 ' + hm;
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + hm;
  }
  function editMatchesState(it, e) {
    if (!it || !it.cloud || it.tempOnly) return false;
    return Number(e.green_sec) === it.green && Number(e.red_sec) === it.red &&
      Number(e.phase_epoch_ms) === it.anchorMs && (e.phase === 'red' ? 'red' : 'green') === it.anchorPhase;
  }
  function updateHistCount() {
    var el = $('histCount');
    if (!el) return;
    var list = selectedId ? editsCache[selectedId] : null;
    el.textContent = (list && list.length) ? String(list.length) : '';
  }
  function renderHistory() {
    var box = $('histList'), noteEl = $('histNote');
    var it = selItem();
    updateHistCount();
    if (!box) return;
    if (!it) { box.innerHTML = ''; if (noteEl) noteEl.textContent = ''; return; }
    if (!sb) {
      box.innerHTML = '<div class="hist-empty">보정 기록은 클라우드가 연결되면 여기에 보여요.<br>지금은 이 기기에만 임시로 저장됩니다.</div>';
      if (noteEl) noteEl.textContent = '';
      return;
    }
    var list = editsCache[it.id];
    if (!list) {
      box.innerHTML = '<div class="hist-empty"><span class="spinner sm"></span>기록을 불러오는 중…</div>';
      if (noteEl) noteEl.textContent = '';
      prefetchHistory(it.id);
      return;
    }
    if (!list.length) {
      box.innerHTML = '<div class="hist-empty">' + (editsError[it.id] ? '기록을 불러오지 못했어요.<br>잠시 후 다시 열어 보세요.' : '아직 보정 기록이 없어요.<br>첫 실측을 남겨 보세요.') + '</div>';
      if (noteEl) noteEl.textContent = '';
      return;
    }
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var cur = editMatchesState(it, e);
      var nick = e.editor_nick || '이웃';
      var phaseTxt = e.phase === 'red' ? '빨강 시작' : '초록 시작';
      var anchor = new Date(Number(e.phase_epoch_ms));
      var anchorTxt = isFinite(anchor.getTime())
        ? (pad2(anchor.getHours()) + ':' + pad2(anchor.getMinutes()) + ':' + pad2(anchor.getSeconds())) : '';
      html += '<div class="hist-item' + (cur ? ' current' : '') + '">' +
        '<div class="hist-main">' +
          '<div class="hist-top">' +
            '<b class="hist-nick" title="' + esc(nick) + '">' + esc(nick) + '</b>' +
            '<span class="hist-when">' + esc(fmtWhen(e.created_at)) + '</span>' +
            (cur ? '<span class="hist-cur">지금 적용 중</span>' : '') +
          '</div>' +
          '<div class="hist-val">초록 <b class="hg">' + Number(e.green_sec) + '초</b> · 빨강 <b class="hr">' + Number(e.red_sec) + '초</b> · 점멸 ' + Number(e.warn_sec) + '초</div>' +
          '<div class="hist-sub">' + (e.note ? esc(e.note) + ' · ' : '') + phaseTxt + (anchorTxt ? ' ' + anchorTxt + ' 기준' : '') + '</div>' +
        '</div>' +
        (cur ? '' : '<button type="button" class="hist-undo" data-edit="' + esc(String(e.edit_id)) + '">이 값으로 되돌리기</button>') +
        '</div>';
    }
    box.innerHTML = html;
    if (noteEl) {
      noteEl.textContent = auth.user
        ? '되돌리기를 누르면 이 값이 새 보정으로 저장되고 모두에게 공유돼요. (같은 신호는 10초에 한 번)'
        : '되돌리기는 로그인하면 쓸 수 있어요. 누르면 로그인 창이 열려요.';
    }
  }
  function onHistoryClick(ev) {
    var btn = ev.target.closest ? ev.target.closest('.hist-undo') : null;
    if (!btn) return;
    var it = selItem();
    if (!it) return;
    var list = editsCache[it.id] || [];
    var id = String(btn.getAttribute('data-edit'));
    var target = null;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].edit_id) === id) { target = list[i]; break; }
    }
    if (!target) return;
    gateEdit(function () {
      var g = clampInt(Number(target.green_sec), LIMITS.green[0], LIMITS.green[1]);
      var snap = {
        green: g,
        red: clampInt(Number(target.red_sec), LIMITS.red[0], LIMITS.red[1]),
        warnSec: clampWarnSec(target.warn_sec, g),
        anchorMs: Number(target.phase_epoch_ms),
        anchorPhase: target.phase === 'red' ? 'red' : 'green',
        measured: true,
        anchored: true
      };
      commitSnapshot(it, snap, '되돌림 · ' + (target.editor_nick || '이전') + '님 값',
        '이 값으로 되돌렸어요 · 초록 ' + snap.green + '초 · 빨강 ' + snap.red + '초');
    });
  }

  /* ── 보정 저장(공유 또는 내 폰에만 임시) ── */
  function snapshotOf(it) {
    return {
      green: it.green, red: it.red,
      warnSec: it.warnSec || blinkSecOf({ green: it.green }),
      anchorMs: it.anchorMs, anchorPhase: it.anchorPhase,
      measured: !!it.measured, anchored: !!it.anchored
    };
  }
  function applyLocalSnapshot(it, snap) {
    it.green = clampInt(snap.green, LIMITS.green[0], LIMITS.green[1]);
    it.red = clampInt(snap.red, LIMITS.red[0], LIMITS.red[1]);
    it.warnSec = clampWarnSec(snap.warnSec, it.green);
    it.anchorMs = snap.anchorMs;
    it.anchorPhase = snap.anchorPhase === 'red' ? 'red' : 'green';
    it.measured = !!snap.measured;
    it.anchored = !!snap.anchored;
  }
  function anchoredSnapshot(it, snap, now) {
    if (snap.anchored) return snap;
    // 예시 주기에서 바로 ±조정한 경우: 지금 보이는 위상을 그대로 유지하도록 기준 시각을 지금으로 옮김
    var st = stateAt(it, now);
    var durMs = (st.phase === 'green' ? it.green : it.red) * 1000;
    var elapsed = Math.max(0, durMs - st.remainMs);
    var out = {};
    for (var k in snap) out[k] = snap[k];
    out.anchorPhase = st.phase;
    out.anchorMs = Math.round(now - elapsed);
    out.measured = true;
    out.anchored = true;
    return out;
  }
  function commitSnapshot(it, snap, note, okMsg, onDone) {
    if (!it) return;
    if (sb && auth.user) {
      if (cloud.saving[it.id]) { toast('저장 중이에요… 잠시만요'); return; }
      var payload = anchoredSnapshot(it, snap, Date.now());
      cloud.saving[it.id] = true;
      sb.rpc('save_signal_calibration', {
        p_signal_id: it.id,
        p_green_sec: payload.green,
        p_red_sec: payload.red,
        p_warn_sec: payload.warnSec,
        p_phase_epoch_ms: payload.anchorMs,
        p_phase: payload.anchorPhase,
        p_nick: auth.nick,
        p_note: note || null
      }).then(function (res) {
        cloud.saving[it.id] = false;
        if (res && res.error) { handleSaveError(res.error); return; }
        var row = (res && res.data) ? (Array.isArray(res.data) ? res.data[0] : res.data) : null;
        if (row && row.id) {
          applyCloudRow(row);
        } else {
          applyLocalSnapshot(it, payload);
          it.cloud = true; it.tempOnly = false; it.editorNick = auth.nick;
          persist(it); refreshItem(it);
        }
        // 내 저장도 기록 탭에 바로 반영되도록 목록을 새로 받아 온다 (실시간 이벤트와 중복은 edit_id로 걸러냄)
        refreshHistory(it.id);
        toast(okMsg);
        if (onDone) onDone();
      }).catch(function () {
        cloud.saving[it.id] = false;
        toast('저장하지 못했어요 · 인터넷 연결을 확인해 주세요.');
      });
      return;
    }
    // 로그아웃 상태(내 폰에만 임시로 테스트): 공유하지 않고 이 기기에만 저장
    applyLocalSnapshot(it, snap);
    if (it.anchored) it.syncCount = (it.syncCount || 0) + 1;
    it.tempOnly = true;
    it.cloud = false;
    it.editorNick = '';
    persist(it);
    refreshItem(it);
    toast(okMsg + ' · 내 폰에만 임시 저장');
    if (onDone) onDone();
  }
  function handleSaveError(err) {
    var msg = String((err && (err.message || err.error_description || err.details)) || '');
    var code = String((err && (err.code || err.error_code)) || '');
    if (msg.indexOf('RATE_LIMITED') === 0) { toast(msg.replace(/^RATE_LIMITED:\s*/, '')); return; }
    if (msg.indexOf('AUTH_REQUIRED') === 0 || code === 'PGRST301' || code === 'PGRST303' || /jwt|not authenticated|token is expired/i.test(msg)) {
      toast('로그인이 만료됐어요. 다시 로그인해 주세요.');
      openLoginModal({ gate: false });
      return;
    }
    if (msg.indexOf('BAD_RANGE') === 0 || msg.indexOf('BAD_NICKNAME') === 0 || msg.indexOf('BAD_SIGNAL') === 0) {
      toast(msg.replace(/^[A-Z_]+:\s*/, '')); return;
    }
    if (/failed to fetch|networkerror|load failed/i.test(msg)) { toast('저장하지 못했어요 · 인터넷 연결을 확인해 주세요.'); return; }
    toast('저장하지 못했어요 · 잠시 후 다시 시도해 주세요.');
  }
  function gateEdit(fn) {
    if (sb && auth.user) { fn(); return; }
    pendingGate = fn;
    openLoginModal({ gate: true });
  }

  /* ── 로그인 모달 ── */
  function clearLoginMsg() {
    var el = $('lmMsg');
    if (!el) return;
    el.hidden = true; el.className = 'lm-msg'; el.textContent = '';
  }
  function showLoginMsg(type, text) {
    var el = $('lmMsg');
    if (!el) return;
    el.className = 'lm-msg ' + (type === 'ok' ? 'ok' : 'err');
    el.textContent = text;
    el.hidden = false;
  }
  function setLoginBusy(b) {
    authBusy = !!b;
    var btn = $('lmSubmit');
    if (!btn) return;
    btn.disabled = !!b || !sb;
    btn.textContent = b ? '잠시만요…' : (loginMode === 'up' ? '가입하고 시작하기' : '로그인');
  }
  function setLoginMode(mode) {
    loginMode = (mode === 'up') ? 'up' : 'in';
    var up = loginMode === 'up';
    $('lmTabIn').classList.toggle('on', !up);
    $('lmTabUp').classList.toggle('on', up);
    $('lmTabIn').setAttribute('aria-selected', up ? 'false' : 'true');
    $('lmTabUp').setAttribute('aria-selected', up ? 'true' : 'false');
    $('lmTitle').textContent = up ? '회원가입' : '로그인';
    $('lmSub').textContent = up
      ? '닉네임과 이메일, 비밀번호만 정하면 바로 시작할 수 있어요.'
      : '로그인하면 실측한 신호 시간이 모두에게 실시간으로 공유돼요.';
    $('lmNickField').hidden = !up;
    $('lmPwHint').textContent = up ? '6자 이상' : '';
    $('lmPw').setAttribute('autocomplete', up ? 'new-password' : 'current-password');
    var btn = $('lmSubmit');
    if (btn) { btn.textContent = up ? '가입하고 시작하기' : '로그인'; btn.disabled = !sb || authBusy; }
  }
  function openLoginModal(opts) {
    opts = opts || {};
    var gate = !!opts.gate;
    if (!gate) pendingGate = null;
    $('lmGate').hidden = !gate;
    var offline = !sb;
    $('lmOffline').hidden = !offline;
    if (offline) {
      var b = $('lmOffline').querySelector('b'), s = $('lmOffline').querySelector('span');
      if (b) b.textContent = CFG.libMissing ? '로그인 모듈을 불러오지 못했어요' : '아직 클라우드 로그인이 설정되지 않았어요';
      if (s) s.textContent = CFG.libMissing
        ? '인터넷 연결을 확인한 뒤 새로고침해 주세요. 지금은 내 폰에만 임시로 저장할 수 있어요.'
        : '지금은 내 폰에만 임시로 저장할 수 있어요. 관리자가 Supabase를 연결하면 로그인과 실시간 공유가 켜져요.';
    }
    $('lmTemp').hidden = !gate && !offline;
    $('lmSep').hidden = $('lmTemp').hidden;
    $('lmEmail').disabled = offline;
    $('lmPw').disabled = offline;
    $('lmNick').disabled = offline;
    clearLoginMsg();
    setLoginMode(loginMode);
    $('lmSubmit').disabled = offline;
    $('loginModal').hidden = false;
    document.body.classList.add('lm-open');
    setTimeout(function () {
      var f = offline ? $('lmTemp') : (loginMode === 'up' ? $('lmNick') : $('lmEmail'));
      if (f && !f.hidden) { try { f.focus(); } catch (e) {} }
    }, 60);
  }
  function closeLoginModal(keepPending) {
    var m = $('loginModal');
    if (m) m.hidden = true;
    document.body.classList.remove('lm-open');
    if (!keepPending) pendingGate = null;
    clearLoginMsg();
  }
  function mapAuthError(err) {
    var code = String((err && (err.code || err.error_code)) || '');
    var msg = String((err && (err.message || err.error_description || err.msg)) || '');
    var low = msg.toLowerCase();
    if (code === 'invalid_credentials' || low.indexOf('invalid login credentials') !== -1) return '이메일 또는 비밀번호가 맞지 않아요.';
    if (code === 'email_not_confirmed' || low.indexOf('email not confirmed') !== -1) return '이메일 인증을 아직 안 했어요. 받은 메일함의 확인 링크를 눌러 주세요.';
    if (code === 'user_already_exists' || low.indexOf('already registered') !== -1 || low.indexOf('already been registered') !== -1) return '이미 가입된 이메일이에요. 로그인 탭에서 로그인해 주세요.';
    if (code === 'weak_password' || low.indexOf('password should be at least') !== -1 || low.indexOf('password is too short') !== -1) return '비밀번호는 6자 이상으로 정해 주세요.';
    if (code === 'over_email_send_rate_limit' || low.indexOf('rate limit') !== -1) return '잠깐! 요청이 너무 잦아요. 1~2분 뒤에 다시 시도해 주세요.';
    if (code === 'validation_failed' || low.indexOf('unable to validate email') !== -1 || low.indexOf('invalid email') !== -1) return '이메일 형식이 올바르지 않아요.';
    if (low.indexOf('failed to fetch') !== -1 || low.indexOf('networkerror') !== -1 || low.indexOf('load failed') !== -1) return '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
    if (low.indexOf('signups not allowed') !== -1 || low.indexOf('signup is disabled') !== -1) return '지금은 회원가입이 잠겨 있어요. 잠시 후 다시 시도해 주세요.';
    return '문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
  }
  /* ── 닉네임 기본 금칙어 (클라이언트 1차 점검) ── */
  var NICK_BANNED = [
    '시발', '씨발', '씨빨', '시빨', '개새끼', '새끼', '병신', '미친놈', '미친년', '좆', '자지', '보지', '느금마', '니미', '엿먹', '창녀', '걸레', '개년', '호로',
    'ㅅㅂ', 'ㅆㅂ', 'ㅂㅅ', 'ㅈㄴ',
    'fuck', 'shit', 'bitch', 'cunt', 'asshole', 'nigger', 'faggot',
    '관리자', '운영자', '운영팀', 'admin', 'administrator', 'moderator'
  ];
  function nickNormalize(s) {
    return String(s || '').toLowerCase().replace(/[^0-9a-z가-힣ㄱ-ㅎㅏ-ㅣ]/g, '');
  }
  function nickLooksBlocked(nick) {
    var raw = String(nick || '').toLowerCase();
    var flat = nickNormalize(raw).replace(/(.)\1+/g, '$1');  // 씨이발·ㅅㅣ발 같은 늘임표 축약
    for (var i = 0; i < NICK_BANNED.length; i++) {
      var w = NICK_BANNED[i];
      if (raw.indexOf(w) !== -1 || flat.indexOf(w) !== -1) return true;
    }
    return false;
  }
  function submitLogin(ev) {
    if (ev) ev.preventDefault();
    if (authBusy || !sb) return;
    var up = loginMode === 'up';
    var email = $('lmEmail').value.trim();
    var pw = $('lmPw').value;
    var nick = $('lmNick').value.trim().replace(/\s+/g, ' ');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showLoginMsg('err', '이메일 주소를 확인해 주세요.');
      try { $('lmEmail').focus(); } catch (e) {}
      return;
    }
    if (!pw || pw.length < 6) {
      showLoginMsg('err', '비밀번호는 6자 이상으로 정해 주세요.');
      try { $('lmPw').focus(); } catch (e) {}
      return;
    }
    if (up) {
      if (!nick) {
        showLoginMsg('err', '닉네임을 정해 주세요. 다른 사용자에게는 이 이름만 보여요.');
        try { $('lmNick').focus(); } catch (e) {}
        return;
      }
      if (nick.length > 12) { showLoginMsg('err', '닉네임은 12자까지 쓸 수 있어요.'); return; }
      if (nickLooksBlocked(nick)) {
        showLoginMsg('err', '사용할 수 없는 닉네임이에요. 다른 닉네임을 정해 주세요.');
        try { $('lmNick').focus(); } catch (e) {}
        return;
      }
      if (nick.indexOf('@') !== -1 || /\d{3}-?\d{3,4}-?\d{4}/.test(nick)) {
        showLoginMsg('err', '닉네임에는 이메일·전화번호 같은 개인정보를 넣지 말아 주세요.');
        return;
      }
    }
    clearLoginMsg();
    setLoginBusy(true);
    var p = up
      ? sb.auth.signUp({ email: email, password: pw, options: { data: { nickname: nick }, emailRedirectTo: window.location.origin + window.location.pathname } })
      : sb.auth.signInWithPassword({ email: email, password: pw });
    p.then(function (res) {
      setLoginBusy(false);
      if (res && res.error) { showLoginMsg('err', mapAuthError(res.error)); return; }
      var session = res && res.data && res.data.session;
      if (session) {
        applySession(session);
        var fn = pendingGate;
        pendingGate = null;
        updateAuthUI();
        updateDrawerAuthHint();
        closeLoginModal(true);
        $('lmPw').value = '';
        toast((up ? '가입 완료! ' : '') + auth.nick + '님, 로그인됐어요');
        if (sheetOpen && sheetTab === 'history') renderHistory();
        if (fn) setTimeout(fn, 30);
      } else if (up) {
        $('lmPw').value = '';
        showLoginMsg('ok', '가입 확인 메일을 ' + email + '로 보냈어요. 지금 보낸 메일의 인증 링크를 누르시면 이 화면으로 돌아와 ‘인증 완료’ 안내가 떠요! 사람이 몰리면 인증 메일이 몇 분 늦을 수 있어요. 1분 넘게 안 보이면 스팸함도 확인해 주세요.');
      } else {
        showLoginMsg('err', '로그인에 실패했어요. 다시 시도해 주세요.');
      }
    }).catch(function (err) {
      setLoginBusy(false);
      showLoginMsg('err', mapAuthError(err));
    });
  }
  function doLogout() {
    if (!sb) return;
    var done = function () {
      applySession(null);
      updateAuthUI();
      updateDrawerAuthHint();
      if (sheetOpen && sheetTab === 'history') renderHistory();
      toast('로그아웃했어요');
    };
    sb.auth.signOut().then(done).catch(done);
  }

  /* ── 하단 시트 탭(신호 정보 / 보정 기록) ── */
  function setSheetTab(tab) {
    sheetTab = (tab === 'history') ? 'history' : 'info';
    var hist = sheetTab === 'history';
    $('tabInfo').classList.toggle('on', !hist);
    $('tabHistory').classList.toggle('on', hist);
    $('tabInfo').setAttribute('aria-selected', hist ? 'false' : 'true');
    $('tabHistory').setAttribute('aria-selected', hist ? 'true' : 'false');
    $('paneInfo').hidden = hist;
    $('paneHistory').hidden = !hist;
    $('sheetBody').scrollTop = 0;
    if (hist) {
      if (selectedId && editsError[selectedId] && !editsLoading[selectedId]) {
        delete editsCache[selectedId];
        editsError[selectedId] = false;
      }
      prefetchHistory(selectedId);
      renderHistory();
    }
  }

  /* ─────────── 토스트 ─────────── */
  var toastTimer = 0;
  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ─────────── 오류 · 로딩 ─────────── */
  function showError(msg) {
    var b = $('boot'); if (b) b.hidden = true;
    $('mapErrorMsg').textContent = msg;
    $('mapError').hidden = false;
  }
  function hideBoot() { var b = $('boot'); if (b) b.hidden = true; }

  /* ─────────── 지도 회전 (커스텀 회전 스테이지) ─────────── */
  function normDeg(d) {
    d = ((d + 180) % 360 + 360) % 360 - 180;
    return d === -180 ? 180 : d;
  }
  function isRotated() { return Math.abs(rotDeg) > 0.05; }
  function updateStageSize() {
    if (!stageEl) return;
    var w = window.innerWidth || document.documentElement.clientWidth || 390;
    var h = window.innerHeight || document.documentElement.clientHeight || 844;
    // 회전해도 모서리에 빈 공간이 생기지 않도록 뷰포트 대각선(hypot)보다 크게
    var size = Math.ceil(Math.sqrt(w * w + h * h)) + 12;
    stageEl.style.setProperty('--stage-size', size + 'px');
  }
  function syncMapDraggable(force) {
    if (!map || !mapReady) return;
    var want = !isRotated();
    if (!force && rotDraggable === want) return;
    rotDraggable = want;
    try { map.setDraggable(want); } catch (e) {}
  }
  function applyRot(deg) {
    rotDeg = normDeg(deg);
    if (stageEl) {
      stageEl.style.setProperty('--map-deg', rotDeg.toFixed(2) + 'deg');
      stageEl.style.setProperty('--map-rot', (-rotDeg).toFixed(2) + 'deg');
    }
    var on = isRotated();
    if (document.body.classList.contains('rot-on') !== on) document.body.classList.toggle('rot-on', on);
    var btn = $('rotBtn');
    if (btn) {
      btn.style.setProperty('--needle', (-rotDeg).toFixed(2) + 'deg');
      if (btn.classList.contains('rot-on') !== on) {
        btn.classList.toggle('rot-on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      var lbl = on ? ('나침반 · 지도 ' + Math.round(rotDeg) + '° 회전됨 · 탭하면 정북 복귀') : '나침반 · 정북 방향 · 탭하면 정북 복귀';
      if (btn.getAttribute('aria-label') !== lbl) {
        btn.setAttribute('aria-label', lbl);
        btn.title = on ? '탭하면 정북(0°)으로 복귀' : '나침반 (두 손가락 비틀기 · Shift+드래그로 회전)';
      }
    }
    syncMapDraggable();
  }
  function stopRotAnim() {
    if (rotAnimId) { try { cancelAnimationFrame(rotAnimId); } catch (e) {} rotAnimId = 0; }
  }
  function animateRot(target, ms) {
    stopRotAnim();
    var from = rotDeg, delta = normDeg(target - from);
    if (Math.abs(delta) < 0.05) { applyRot(target); return; }
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 0;
    if (!ms) { applyRot(from + delta); return; }
    var t0 = 0;
    function step(ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / ms);
      var e = 1 - Math.pow(1 - p, 3);
      applyRot(from + delta * e);
      if (p < 1) rotAnimId = requestAnimationFrame(step);
      else { rotAnimId = 0; applyRot(target); }
    }
    rotAnimId = requestAnimationFrame(step);
  }
  // 화면(px) 이동량을 현재 회전각만큼 역회전한 지도 로컬 벡터로 바꿔 중심을 옮긴다 → 손가락 방향 그대로 팬
  function panScreen(dx, dy) {
    if (!map || !mapReady) return;
    var th = rotDeg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
    var lx = dx * cos + dy * sin;
    var ly = -dx * sin + dy * cos;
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
      if (da) { stopRotAnim(); applyRot(rotDeg + da * 180 / Math.PI); }
      if ((dmx || dmy) && isRotated()) panScreen(dmx, dmy);
    } else if (e.touches.length === 1 && touchPan && isRotated()) {
      var t = e.touches[0];
      var dx = t.clientX - touchPan.lastX, dy = t.clientY - touchPan.lastY;
      touchPan.lastX = t.clientX; touchPan.lastY = t.clientY;
      if (Math.hypot(t.clientX - touchPan.sx, t.clientY - touchPan.sy) > 6) touchPan.moved = true;
      if (dx || dy) panScreen(dx, dy);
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
      if (isRotated()) touchPan = { lastX: e.touches[0].clientX, lastY: e.touches[0].clientY, sx: e.touches[0].clientX, sy: e.touches[0].clientY, moved: true };
      else touchPan = null;
    } else {
      twistState = null;
      if (touchPan && touchPan.moved) lastDragEndAt = Date.now();
      touchPan = null;
    }
  }
  function onPtrDown(e) {
    if (e.pointerType === 'touch' || !mapReady || e.button !== 0) return;
    if (!viewEl || !viewEl.contains(e.target)) return;
    if (e.shiftKey) {
      mouseDrag = { mode: 'rot', px: e.clientX, py: e.clientY, last: null, moved: false };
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
        mouseDrag.last = Math.atan2(dy, dx) * 180 / Math.PI;
        document.body.classList.add('rot-dragging');
        e.preventDefault();
        return;
      }
      var ang = Math.atan2(dy, dx) * 180 / Math.PI;
      var da = normDeg(ang - mouseDrag.last);
      mouseDrag.last = ang;
      stopRotAnim();
      applyRot(rotDeg + da);
      e.preventDefault();
    } else if (mouseDrag.mode === 'pan') {
      if (!mouseDrag.moved) {
        if (Math.hypot(e.clientX - mouseDrag.sx, e.clientY - mouseDrag.sy) < 5) return;
        mouseDrag.moved = true;
        document.body.classList.add('rot-dragging');
      }
      panScreen(e.clientX - mouseDrag.lx, e.clientY - mouseDrag.ly);
      mouseDrag.lx = e.clientX; mouseDrag.ly = e.clientY;
      e.preventDefault();
    }
  }
  function onPtrUp(e) {
    if (!mouseDrag || e.pointerType === 'touch') return;
    if (mouseDrag.moved) lastDragEndAt = Date.now();
    mouseDrag = null;
    document.body.classList.remove('rot-dragging');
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
  // 카카오맵 스케일·로고 컨트롤을 회전 레이어 밖(#mapChrome)으로 옮겨 뷰포트 왼쪽 아래에 고정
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
    kid.style.position = 'relative';
    kid.style.left = 'auto';
    kid.style.bottom = 'auto';
    kid.style.margin = '0';
  }

  /* ─────────── 지도 초기화 ─────────── */
  function initMap() {
    if (!(window.kakao && kakao.maps && typeof kakao.maps.load === 'function')) {
      showError('카카오맵 SDK를 불러오지 못했어요. 네트워크 연결을 확인한 뒤 새로고침해 주세요.');
      return;
    }
    kakao.maps.load(function () {
      try {
        if (!kakao.maps.Map) throw new Error('Map unavailable');
        stageEl = $('mapStage');
        updateStageSize();
        map = new kakao.maps.Map($('map'), {
          center: new kakao.maps.LatLng(CENTER.lat, CENTER.lon),
          level: INIT_LEVEL,
          mapTypeId: kakao.maps.MapTypeId.ROADMAP,
          draggable: true,
          scrollwheel: true,
          zoomControl: false,
          mapTypeControl: false,
          scaleControl: false,
          logoControl: true
        });
        clusterer = new kakao.maps.MarkerClusterer({
          map: map,
          markers: [],
          gridSize: 56,
          averageCenter: true,
          minLevel: 4,
          disableClickZoom: false,
          calculator: [8, 20, 50],
          styles: CLUSTER_STYLES
        });
        kakao.maps.event.addListener(map, 'click', function () {
          if (Date.now() - lastMarkerClickAt < 350) return;
          if (Date.now() - lastDragEndAt < 300) return;
          if (sheetOpen) closeSheet();
        });
        mapReady = true;
        hideBoot();
        $('mapError').hidden = true;
        pinMapChrome();
        applyRot(0);
        syncMapDraggable(true);
        applyFilters();
        startTick();
      } catch (e) {
        showError('지도를 초기화하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.');
      }
    });
  }

  /* ─────────── UI 바인딩 ─────────── */
  function setInfoPop(open) {
    var pop = $('infoPop'), btn = $('infoBtn');
    if (!pop || !btn) return;
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function updateTopVar() {
    var b = $('topbar').getBoundingClientRect().bottom;
    document.documentElement.style.setProperty('--top-h', Math.round(b) + 'px');
    positionDrawerTab();
  }

  function bindUI() {
    // 필터 칩
    $('chips').addEventListener('click', function (e) {
      var chip = e.target.closest ? e.target.closest('.chip') : null;
      if (!chip) return;
      var f = chip.getAttribute('data-f');
      if (f) toggleLayer(f);
    });
    $('chipNear').addEventListener('click', findNearest);
    $('chipFav').addEventListener('click', toggleFavFilter);

    // 지도 조작
    $('zoomIn').addEventListener('click', function () {
      if (!map) return;
      map.setLevel(Math.max(1, map.getLevel() - 1));
    });
    $('zoomOut').addEventListener('click', function () {
      if (!map) return;
      map.setLevel(Math.min(14, map.getLevel() + 1));
    });
    var skyOn = false;
    $('mapTypeBtn').addEventListener('click', function () {
      if (!map) return;
      var next = !skyOn;
      try {
        var id = next ? (kakao.maps.MapTypeId.SKYVIEW || 'SKYVIEW') : kakao.maps.MapTypeId.ROADMAP;
        map.setMapTypeId(id);
        skyOn = next;
        $('mapTypeBtn').classList.toggle('sky', skyOn);
        $('mapTypeBtn').setAttribute('aria-pressed', skyOn ? 'true' : 'false');
        $('mapTypeBtn').setAttribute('aria-label', skyOn ? '일반 지도로 전환' : '스카이뷰로 전환');
        $('mapTypeBtn').title = skyOn ? '스카이뷰 → 일반 지도' : '일반 지도 → 스카이뷰';
        toast(skyOn ? '스카이뷰로 전환했어요' : '일반 지도로 전환했어요');
      } catch (e) {
        toast('스카이뷰로 전환하지 못했어요.');
      }
    });
    $('locBtn').addEventListener('click', toggleTracking);

    // 회전 버튼 · 나침반 (탭 = 정북 복귀, 마우스로 끌면 회전)
    $('rotLeft').addEventListener('click', function () { animateRot(rotDeg - 30, 260); });
    $('rotRight').addEventListener('click', function () { animateRot(rotDeg + 30, 260); });
    var rotBtn = $('rotBtn');
    var cmpDrag = null;
    if (rotBtn) {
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
        var a = Math.atan2(e.clientY - cmpDrag.cy, e.clientX - cmpDrag.cx);
        var da = normDeg((a - cmpDrag.a) * 180 / Math.PI);
        cmpDrag.a = a;
        stopRotAnim();
        applyRot(rotDeg - da);
        e.preventDefault();
      });
      function cmpEnd(e) {
        if (!cmpDrag || e.pointerId !== cmpDrag.id) return;
        if (cmpDrag.moved) lastDragEndAt = Date.now();
        cmpDrag = null;
      }
      rotBtn.addEventListener('pointerup', cmpEnd);
      rotBtn.addEventListener('pointercancel', cmpEnd);
      rotBtn.addEventListener('click', function () {
        if (Date.now() - lastDragEndAt < 300) return;
        if (!isRotated()) { toast('이미 정북 방향이에요'); return; }
        animateRot(0, 320);
        toast('정북 방향으로 맞췄어요');
      });
    }
    bindRotGestures();

    // 데이터 안내 팝오버
    $('infoBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      setInfoPop($('infoPop').hidden);
    });
    $('infoClose').addEventListener('click', function () { setInfoPop(false); });
    $('infoPop').addEventListener('click', function (e) { e.stopPropagation(); });
    document.addEventListener('click', function () {
      if (!$('infoPop').hidden) setInfoPop(false);
    });

    // 이메일 인증 안내 카드
    $('anOk').addEventListener('click', hideAuthNotice);
    $('anClose').addEventListener('click', hideAuthNotice);
    $('anLogin').addEventListener('click', function () { hideAuthNotice(); openLoginModal({ gate: false }); });

    // 시트
    $('shClose').addEventListener('click', closeSheet);
    $('shFav').addEventListener('click', function () { if (selectedId) toggleFav(selectedId); });
    $('shFocus').addEventListener('click', openFocus);
    $('shAdjust').addEventListener('click', openDrawer);
    $('shGreen').addEventListener('click', function () { quickSync('green'); });
    $('shRed').addEventListener('click', function () { quickSync('red'); });
    $('shOfficial').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-jump]') : null;
      if (!btn) return;
      var jid = btn.getAttribute('data-jump');
      if (jid && byId[jid]) selectItem(jid, { pan: true, reveal: true });
    });

    // 집중 카드
    $('fcClose').addEventListener('click', closeFocus);
    $('focus').addEventListener('click', function (e) { if (e.target === $('focus')) closeFocus(); });

    // 드로어
    $('drawerTab').addEventListener('click', openDrawer);
    $('drClose').addEventListener('click', closeDrawer);
    $('drawerBackdrop').addEventListener('click', closeDrawer);
    $('drGreen').addEventListener('click', function () { quickSync('green'); });
    $('drRed').addEventListener('click', function () { quickSync('red'); });
    $('drawer').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.nbtn') : null;
      if (!btn) return;
      nudge(btn.getAttribute('data-k'), parseInt(btn.getAttribute('data-d'), 10) || 0);
    });
    $('swStart').addEventListener('click', swStartClick);
    $('swLap').addEventListener('click', swLapClick);
    $('swApply').addEventListener('click', swApplyClick);
    $('swReset').addEventListener('click', function () { swReset(); });
    $('vibeToggle').addEventListener('click', function () {
      setVibe(!vibeOn);
      toast(vibeOn ? '초록 5초 전 진동 알림을 켰어요' : '진동 알림을 껐어요');
    });
    $('drReset').addEventListener('click', resetDemo);

    // 로그인 · 로그인 모달
    $('authBtn').addEventListener('click', function () { openLoginModal({ gate: false }); });
    $('authLogout').addEventListener('click', doLogout);
    $('lmClose').addEventListener('click', function () { closeLoginModal(false); });
    $('lmBackdrop').addEventListener('click', function () { closeLoginModal(false); });
    $('lmTabIn').addEventListener('click', function () { setLoginMode('in'); clearLoginMsg(); if (loginMode === 'in' && sb) $('lmEmail').focus(); });
    $('lmTabUp').addEventListener('click', function () { setLoginMode('up'); clearLoginMsg(); if (sb) $('lmNick').focus(); });
    $('lmForm').addEventListener('submit', submitLogin);
    $('lmTemp').addEventListener('click', function () {
      var fn = pendingGate;
      pendingGate = null;
      closeLoginModal(true);
      if (fn) fn();
    });

    // 하단 시트 탭(신호 정보 / 보정 기록)
    $('tabInfo').addEventListener('click', function () { setSheetTab('info'); });
    $('tabHistory').addEventListener('click', function () { setSheetTab('history'); });
    $('histList').addEventListener('click', onHistoryClick);

    // 오류 재시도
    $('mapErrorRetry').addEventListener('click', function () { location.reload(); });

    // 키보드
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('loginModal') && !$('loginModal').hidden) { closeLoginModal(false); return; }
      if ($('infoPop') && !$('infoPop').hidden) { setInfoPop(false); return; }
      if ($('authNotice') && !$('authNotice').hidden) { hideAuthNotice(); return; }
      if (focusOpen) closeFocus();
      else if (drawerOpen) closeDrawer();
      else if (sheetOpen) closeSheet();
    });

    // 리사이즈
    var rsT = 0;
    window.addEventListener('resize', function () {
      updateTopVar();
      updateStageSize();
      positionDrawerTab();
      clearTimeout(rsT);
      rsT = setTimeout(function () {
        if (map && mapReady && map.relayout) { try { map.relayout(); } catch (e) {} }
      }, 160);
    });
    window.addEventListener('orientationchange', function () {
      setTimeout(function () { updateTopVar(); updateStageSize(); positionDrawerTab(); if (map && mapReady && map.relayout) { try { map.relayout(); } catch (e) {} } }, 250);
    });
  }

  /* ─────────── 부팅 ─────────── */
  function boot() {
    authRedirect = readAuthRedirect();
    bindUI();
    initCloud();
    if (authRedirect && authRedirect.has && !sb) {
      // 클라우드 설정이 없는 환경: 주소만 찍히지 않게 정리
      if (authRedirect.error) showAuthNotice('err');
      clearAuthUrl();
      authRedirect = null;
    }
    updateAuthUI();
    updateDrawerAuthHint();
    updateTopVar();
    $('vibeToggle').setAttribute('aria-checked', vibeOn ? 'true' : 'false');
    var sdkTimeout = setTimeout(function () {
      if (!mapReady) showError('지도를 불러오는 데 시간이 오래 걸리고 있어요. 네트워크를 확인한 뒤 새로고침해 주세요.');
    }, 9000);

    fetch('data.json', { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('data ' + r.status);
        return r.json();
      })
      .then(function (d) {
        data = d;
        buildItems(d);
        setChipCounts(d);
        $('vibeToggle').setAttribute('aria-checked', vibeOn ? 'true' : 'false');
        updateTopVar();
        initMap();
        cloudStart();
      })
      .catch(function () {
        clearTimeout(sdkTimeout);
        showError('데이터를 불러오지 못했어요. 잠시 후 새로고침해 주세요.');
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
