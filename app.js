/* 에코시티 보행신호 타이머 — Kakao Maps 기반 정적 웹앱
 * 데이터: 전북특별자치도 공식 횡단보도·신호등 현황(2021) + OpenStreetMap 보완
 * 신호 초는 예시값이며, 사용자가 현장에서 실측해 보정할 수 있다.
 */
(function () {
  'use strict';

  /* ─────────── 상수 ─────────── */
  var DEFAULT_GREEN = 30, DEFAULT_RED = 75, DEFAULT_CROSS = 18;
  var LIMITS = { green: [5, 99], red: [5, 180], crossSec: [5, 45] };
  var BASE_ANCHOR = Date.parse('2026-01-01T00:00:00+09:00');
  var CENTER = { lat: 35.8752, lon: 127.1302 };
  var INIT_LEVEL = 4;
  var LS = { cfg: 'ecoweb_cfg_', fav: 'ecoweb_fav_', vibe: 'ecoweb_vibe' };
  var STAGE_LABEL = { green: '지금 초록', blink: '지금 점멸', red: '지금 빨강' };
  var VIS_COLOR = { green: '#10b981', blinkA: '#f59e0b', blinkB: '#fbbf24', red: '#ef4444', gray: '#94a3b8' };
  var LAYER_ORDER = ['ped', 'sig', 'osm', 'nosig'];
  var CLUSTER_STYLES = [
    { minWidth: '40px', height: '40px', padding: '0 6px', background: 'rgba(25,31,40,.86)', color: '#fff', textAlign: 'center', lineHeight: '40px', borderRadius: '20px', fontSize: '13px', fontWeight: '700', whiteSpace: 'nowrap' },
    { minWidth: '46px', height: '46px', padding: '0 6px', background: 'rgba(25,31,40,.9)', color: '#fff', textAlign: 'center', lineHeight: '46px', borderRadius: '23px', fontSize: '13px', fontWeight: '700', whiteSpace: 'nowrap' },
    { minWidth: '52px', height: '52px', padding: '0 6px', background: 'rgba(37,99,235,.92)', color: '#fff', textAlign: 'center', lineHeight: '52px', borderRadius: '26px', fontSize: '14px', fontWeight: '800', whiteSpace: 'nowrap' },
    { minWidth: '58px', height: '58px', padding: '0 6px', background: 'rgba(37,99,235,.95)', color: '#fff', textAlign: 'center', lineHeight: '58px', borderRadius: '29px', fontSize: '14px', fontWeight: '800', whiteSpace: 'nowrap' }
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
  var selectedId = null;
  var sheetOpen = false, focusOpen = false, drawerOpen = false;
  var lastPos = null, tracking = false, geoWatchId = null, meOverlay = null;
  var pendingNear = false;
  var vibeOn = false, vibeFiredKey = '';
  var lastMarkerClickAt = 0;
  var tickTimer = null;
  var sw = { running: false, startMs: 0, lap1Ms: null };
  var swFor = null;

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
    var bl = blinkSecOf(cfg);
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
  function applyStoredCfg(it, o) {
    if (!o) return;
    if (isNum(o.green)) it.green = clampInt(o.green, LIMITS.green[0], LIMITS.green[1]);
    if (isNum(o.red)) it.red = clampInt(o.red, LIMITS.red[0], LIMITS.red[1]);
    if (isNum(o.crossSec)) it.crossSec = clampInt(o.crossSec, LIMITS.crossSec[0], LIMITS.crossSec[1]);
    if (isNum(o.anchorMs)) it.anchorMs = o.anchorMs;
    if (o.anchorPhase === 'green' || o.anchorPhase === 'red') it.anchorPhase = o.anchorPhase;
    it.measured = !!o.measured;
    it.anchored = !!o.anchored;
    it.syncCount = isNum(o.syncCount) ? Math.max(0, Math.round(o.syncCount)) : (it.anchored ? 1 : 0);
    it.stored = true;
  }
  function persist(it) {
    try {
      localStorage.setItem(LS.cfg + it.id, JSON.stringify({
        green: it.green, red: it.red, crossSec: it.crossSec,
        anchorMs: it.anchorMs, anchorPhase: it.anchorPhase,
        measured: it.measured, anchored: it.anchored,
        syncCount: it.syncCount || 0, updatedAt: Date.now()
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
      it.anchorMs = BASE_ANCHOR + it.idx * 11000; it.anchorPhase = 'green';
      it.measured = false; it.anchored = false; it.syncCount = 0; it.stored = false;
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
    return '보정 시각: ' + datePart + core + ' · ' + (it.syncCount || 1) + '회 측정';
  }
  function renderBadge(badgeEl, metaEl, it) {
    if (!badgeEl) return;
    if (it.anchored) {
      badgeEl.className = 'meas-badge measured';
      badgeEl.textContent = '실측 완료';
      if (metaEl) metaEl.textContent = calibText(it, Date.now());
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
    if (it.anchored) return calibText(it, now);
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
  function markerSvg(kind, vis, sel, fav, osm) {
    var color = VIS_COLOR[vis] || VIS_COLOR.gray;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">';
    var inset = sel ? 6 : 5;
    if (sel) {
      if (kind === 'sig') s += '<rect x="1.5" y="1.5" width="61" height="61" rx="18" fill="none" stroke="#2563eb" stroke-width="3.4"/>';
      else s += '<circle cx="32" cy="32" r="30" fill="none" stroke="#2563eb" stroke-width="3.4"/>';
    }
    if (kind === 'sig') {
      var w = 64 - inset * 2;
      s += '<rect x="' + inset + '" y="' + inset + '" width="' + w + '" height="' + w + '" rx="14" fill="' + color + '" stroke="#ffffff" stroke-width="3.6"/>';
      var topO = vis === 'red' ? 1 : 0.22;
      var botO = (vis === 'green' || vis === 'blinkA' || vis === 'blinkB') ? 1 : 0.22;
      s += '<rect x="22.5" y="12" width="19" height="40" rx="6.5" fill="#ffffff"/>' +
        '<circle cx="32" cy="21" r="4.4" fill="#ef4444" opacity="' + topO + '"/>' +
        '<circle cx="32" cy="32" r="4.4" fill="#f59e0b" opacity="0.24"/>' +
        '<circle cx="32" cy="43" r="4.4" fill="#10b981" opacity="' + botO + '"/>';
    } else {
      var r = 32 - inset - 1.8;
      s += '<circle cx="32" cy="32" r="' + r + '" fill="' + color + '" stroke="#ffffff" stroke-width="3.6"/>';
      if (kind === 'nosig') {
        s += '<g fill="#ffffff" transform="rotate(-18 32 32)">' +
          '<rect x="20.6" y="13" width="5.6" height="38" rx="2.8"/>' +
          '<rect x="29.2" y="13" width="5.6" height="38" rx="2.8"/>' +
          '<rect x="37.8" y="13" width="5.6" height="38" rx="2.8"/></g>';
      } else if (vis === 'red') {
        s += '<circle cx="32" cy="19.4" r="4.4" fill="#fff"/>' +
          '<path d="M32 25.2 L32 38.2 M32 38.2 L26.6 49.4 M32 38.2 L37.4 49.4 M32 29 L25.6 36.4 M32 29 L38.4 36.4" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>';
      } else {
        s += '<circle cx="33.8" cy="20.6" r="4.4" fill="#fff"/>' +
          '<path d="M32.6 26.4 L30.7 38.4 M30.7 38.4 L25.6 49.2 M30.7 38.4 L37.6 46.6 M32.3 29.8 L38.8 34.6 M31.8 29.8 L25.4 33" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>';
      }
    }
    if (fav) {
      s += '<circle cx="13" cy="13" r="10" fill="#fbbf24" stroke="#ffffff" stroke-width="2.4"/>' +
        '<path d="' + starPath(13, 13, 6.2, 2.8) + '" fill="#ffffff"/>';
    }
    if (osm) {
      s += '<circle cx="51" cy="13" r="10" fill="#7c3aed" stroke="#ffffff" stroke-width="2.4"/>' +
        '<path d="M51 8.2 L51 17.8 M46.2 13 L55.8 13" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" fill="none"/>';
    }
    s += '</svg>';
    return s;
  }
  function getMarkerImage(it, vis, sel) {
    var kind = it.kind;
    var key = kind + '|' + vis + '|' + (sel ? 1 : 0) + '|' + (it.fav ? 1 : 0) + '|' + (it.osm ? 1 : 0);
    if (imgCache[key]) return imgCache[key];
    var disp = sel ? (kind === 'nosig' ? 32 : 40) : (kind === 'nosig' ? 24 : 30);
    var svg = markerSvg(kind, vis, sel, !!it.fav, !!it.osm);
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
    fb.textContent = it.fav ? '★' : '☆';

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
    $('soonBadge').hidden = true;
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
    $('drawerTab').style.top = '';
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
    if (sheetOpen) {
      var sh = $('sheet').offsetHeight;
      var tb = $('topbar').getBoundingClientRect().bottom;
      var th = tab.offsetHeight || 92;
      var top = Math.max(Math.round(tb + 8), Math.round(window.innerHeight - sh - th - 8));
      tab.style.top = top + 'px';
    } else if (!drawerOpen) {
      tab.style.top = '';
    }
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
    $('drReset').style.display = it.timer ? '' : 'none';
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
    it.anchorMs = Date.now();
    it.anchorPhase = phase;
    it.measured = true;
    it.anchored = true;
    it.syncCount = (it.syncCount || 0) + 1;
    persist(it);
    refreshItem(it);
    toast(phase === 'green'
      ? '지금 초록 시작에 맞췄어요 · ' + it.green + '초 카운트다운'
      : '지금 빨강 시작에 맞췄어요 · ' + it.red + '초 카운트다운');
  }
  function nudge(key, d) {
    var it = selItem();
    if (!it || !it.timer) return;
    var lim = LIMITS[key];
    var v = clampInt(it[key] + d, lim[0], lim[1]);
    if (v === it[key]) { toast((key === 'green' ? '초록' : '빨강') + ' 시간은 ' + lim[0] + '~' + lim[1] + '초 범위예요'); return; }
    it[key] = v;
    persist(it);
    refreshItem(it);
    toast((key === 'green' ? '초록' : '빨강') + ' ' + v + '초' + (it.anchored ? '' : ' (예시값 조정)'));
  }
  function resetDemo() {
    var it = selItem();
    if (!it) return;
    try { localStorage.removeItem(LS.cfg + it.id); } catch (e) {}
    it.green = DEFAULT_GREEN; it.red = DEFAULT_RED; it.crossSec = DEFAULT_CROSS;
    it.anchorMs = BASE_ANCHOR + it.idx * 11000; it.anchorPhase = 'green';
    it.measured = false; it.anchored = false; it.syncCount = 0; it.stored = false;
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
    it.green = g; it.red = r;
    it.anchorMs = Date.now(); it.anchorPhase = 'green';
    it.measured = true; it.anchored = true;
    it.syncCount = (it.syncCount || 0) + 1;
    persist(it);
    swReset();
    refreshItem(it);
    toast('실측 완료 · 초록 ' + g + '초 · 빨강 ' + r + '초');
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

  /* ─────────── 지도 초기화 ─────────── */
  function initMap() {
    if (!(window.kakao && kakao.maps && typeof kakao.maps.load === 'function')) {
      showError('카카오맵 SDK를 불러오지 못했어요. 네트워크 연결을 확인한 뒤 새로고침해 주세요.');
      return;
    }
    kakao.maps.load(function () {
      try {
        if (!kakao.maps.Map) throw new Error('Map unavailable');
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
          if (sheetOpen) closeSheet();
        });
        mapReady = true;
        hideBoot();
        $('mapError').hidden = true;
        applyFilters();
        startTick();
      } catch (e) {
        showError('지도를 초기화하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.');
      }
    });
  }

  /* ─────────── UI 바인딩 ─────────── */
  function updateTopVar() {
    var b = $('topbar').getBoundingClientRect().bottom;
    document.documentElement.style.setProperty('--top-h', Math.round(b) + 'px');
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
        setText($('mapTypeBtn'), skyOn ? '스카이뷰' : '일반');
        $('mapTypeBtn').setAttribute('aria-pressed', skyOn ? 'true' : 'false');
      } catch (e) {
        toast('스카이뷰로 전환하지 못했어요.');
      }
    });
    $('locBtn').addEventListener('click', toggleTracking);

    // 시트
    $('shClose').addEventListener('click', closeSheet);
    $('shFav').addEventListener('click', function () { if (selectedId) toggleFav(selectedId); });
    $('shFocus').addEventListener('click', openFocus);
    $('shAdjust').addEventListener('click', openDrawer);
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

    // 오류 재시도
    $('mapErrorRetry').addEventListener('click', function () { location.reload(); });

    // 키보드
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (focusOpen) closeFocus();
      else if (drawerOpen) closeDrawer();
      else if (sheetOpen) closeSheet();
    });

    // 리사이즈
    var rsT = 0;
    window.addEventListener('resize', function () {
      updateTopVar();
      positionDrawerTab();
      clearTimeout(rsT);
      rsT = setTimeout(function () {
        if (map && mapReady && map.relayout) { try { map.relayout(); } catch (e) {} }
      }, 160);
    });
    window.addEventListener('orientationchange', function () {
      setTimeout(function () { updateTopVar(); positionDrawerTab(); }, 250);
    });
  }

  /* ─────────── 부팅 ─────────── */
  function boot() {
    bindUI();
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
      })
      .catch(function () {
        clearTimeout(sdkTimeout);
        showError('데이터를 불러오지 못했어요. 잠시 후 새로고침해 주세요.');
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
