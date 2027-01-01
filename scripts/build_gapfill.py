#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
초록불 지도 · 전국 공백 보강 빌더 (서울 T-GIS + © OpenStreetMap contributors)

기존 `data/`(전국횡단보도·신호등 표준데이터 15028201/15028198 + 전북 전주시 보완 자료)는
그대로 보존하고, 비어 있던 서울 자치구와 전국 시군구의 공백을 무료 공개데이터로 채운다.

  1) 서울특별시_신호등(T_GIS 보유)  data.go.kr 15113147 · 공공누리 제1유형(출처표시)
     - 93,102행(EPSG:5186) → WGS84 → 좌표 5자리(≈1m) 그룹핑 → tgis-{시군구5}-{hash}
     - 기존 서울 동작구(cw-11590-*/sg-11590-*)·실시간 보행신호 씨앗과 30m 안이면 기존 유지
  2) OpenStreetMap (Overpass API 스냅샷 · ODbL · © OpenStreetMap contributors)
     - highway=crossing / highway=traffic_signals 노드 → osm-{시군구5}-{hash}
     - 공식 표준데이터·전북 전주시 보완·서울 T-GIS와 30m 안이면 중복 제거
     - 도로명은 같은 노드가 속한 이름 있는 도로(way)에서 가져옴

출력: data/index.json · data/shards/*.json · data.json(번들) · scripts/gapfill_report.json

사용법:
  python3 scripts/build_gapfill.py                 # 원본 캐시를 쓰고 없으면 내려받음
  python3 scripts/build_gapfill.py --no-fetch      # 캐시만 사용(네트워크 없음)
  KR_GAPFILL_RAW=/path/to/cache python3 scripts/build_gapfill.py
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent                      # web-apps/eco-signal (배포 저장소)
DATA = ROOT / 'data'
DEFAULT_RAW = Path(os.environ.get('KR_GAPFILL_RAW', '/workspace/tmp-krsignal-nation'))

# Overpass API 예절: 한 번에 하나씩, 순차로만 요청한다. User-Agent에 Pickle 금지.
UA = 'kr-signal-map-gapfill/1.0 (+https://homy-ppd.github.io/kr-signal/)'

TGIS_PK = '15113147'
TGIS_UDDI = 'uddi:a17e1e4d-3183-4516-bf67-932d13af990c'
TGIS_NAME = '서울특별시_신호등(T_GIS 보유)_20261110'
TGIS_PORTAL = 'https://www.data.go.kr/data/15113147/fileData.do'
TGIS_LICENSE = '공공누리 제1유형(출처표시)'
TGIS_BASE_DATE = '2026-11-10'
OSM_BASE_DATE = '2027-01-01'
OSM_LICENSE = '© OpenStreetMap contributors (ODbL)'

DEDUPE_M = 30.0
METERS_LAT = 111320.0

CODES_URL = 'https://llmdata.org/datasets/editors/kr-district-codes/rows.csv'

SIDO_CODE = {
    '서울특별시': '11', '부산광역시': '26', '대구광역시': '27', '인천광역시': '28',
    '대전광역시': '30', '울산광역시': '31', '세종특별자치시': '36', '경기도': '41',
    '강원특별자치도': '51', '충청북도': '43', '충청남도': '44', '전북특별자치도': '52',
    '전남광주통합특별시': '12', '경상북도': '47', '경상남도': '48', '제주특별자치도': '50',
}
SHORT_SIDO = {
    '서울특별시': '서울', '부산광역시': '부산', '대구광역시': '대구', '인천광역시': '인천',
    '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종', '경기도': '경기',
    '강원특별자치도': '강원', '충청북도': '충북', '충청남도': '충남', '전북특별자치도': '전북',
    '전남광주통합특별시': '전남광주', '경상북도': '경북', '경상남도': '경남', '제주특별자치도': '제주',
}
# 옛 행안부(MOIS) 행정표준코드 2자리 → 2026-12 행정표준 시도명
MOIS_PREFIX_SIDO = {
    '11': '서울특별시', '26': '부산광역시', '27': '대구광역시', '28': '인천광역시',
    '29': '전남광주통합특별시', '30': '대전광역시', '31': '울산광역시', '36': '세종특별자치시',
    '41': '경기도', '43': '충청북도', '44': '충청남도', '46': '전남광주통합특별시',
    '47': '경상북도', '48': '경상남도', '50': '제주특별자치도', '51': '강원특별자치도',
    '52': '전북특별자치도',
}

# 신호등 지점(sg) 플래그 — app.js parseShard 와 동일
SIG_FLAG_PED = 1
SIG_FLAG_AUDIBLE = 2
SIG_FLAG_PUSH = 4
SIG_FLAG_COUNTDOWN = 8
SIG_FLAG_BLINK = 16
SIG_FLAG_VEHICLE = 64
# 횡단보도(cw) 플래그
CW_FLAG_PED = 1

# 서울 T-Data 10381 실시간 보행신호 씨앗(app.js SEOUL_PED_SEEDS) — 30m 중복 제거 대상
SEOUL_PED_SEEDS = [
    (37.5568793, 126.9093970), (37.5580539, 126.9083109), (37.5542351, 126.9116469),
    (37.5611938, 126.9054551), (37.5518662, 126.9124874), (37.5603006, 126.9162955),
]
KST = timezone(timedelta(hours=9))


def log(*a):
    print(*a, flush=True)


# ─────────────────────────── 원본 내려받기 ───────────────────────────
def _http_get(url, headers=None, timeout=300, tries=4):
    hdr = {'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9'}
    if headers:
        hdr.update(headers)
    last = None
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers=hdr)
            return urllib.request.urlopen(req, timeout=timeout).read()
        except Exception as e:  # noqa
            last = e
            log(f'   retry {n + 1}/{tries}: {e}')
            time.sleep(4 + n * 5)
    raise RuntimeError(f'GET failed {url[:120]} ({last})')


def fetch_district_codes(raw_dir):
    p = raw_dir / 'district_codes.csv'
    if p.exists():
        return p
    log('[codes] 내려받기', CODES_URL)
    p.write_bytes(_http_get(CODES_URL, timeout=120))
    return p


def fetch_tgis(raw_dir):
    """data.go.kr 파일데이터(15113147) 무로그인 다운로드 (세션 쿠키 → 파일 정보 → 파일)."""
    p = raw_dir / 'tgis_15113147.csv'
    if p.exists():
        return p
    log('[tgis] data.go.kr 15113147 다운로드')
    import http.cookiejar
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    base = 'https://www.data.go.kr'
    referer = f'{base}/data/{TGIS_PK}/fileData.do'
    op.addheaders = [('User-Agent', UA), ('Accept-Language', 'ko-KR,ko;q=0.9')]
    op.open(urllib.request.Request(referer, headers={'User-Agent': UA})).read()

    def post(path, data):
        hdr = {'User-Agent': UA, 'Accept': 'application/json, text/javascript, */*; q=0.01',
               'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
               'X-Requested-With': 'XMLHttpRequest', 'Referer': referer, 'Origin': base}
        req = urllib.request.Request(base + path, data=urllib.parse.urlencode(data).encode(), headers=hdr)
        return op.open(req, timeout=120).read()

    r1 = post('/tcs/dss/selectFileDataDownload.do', {
        'publicDataDetailPk': TGIS_UDDI, 'publicDataPk': TGIS_PK, 'atchFileId': '',
        'fileDetailSn': '1', 'publicDataTyCode': 'PR0051', 'publicDataHistSn': '3'})
    info = json.loads(r1)
    if not info.get('status'):
        raise RuntimeError('T-GIS 파일 정보 조회 실패: ' + str(r1[:200]))
    atch, sn = info['atchFileId'], info['fileDetailSn']
    nm = (info.get('dataSetFileDetailInfo') or {}).get('dataNm') or TGIS_NAME
    r2 = json.loads(post('/cmm/cmm/check-limit.json', {'atchFileId': atch, 'fileDetailSn': sn}))
    if r2.get('needCaptcha'):
        raise RuntimeError('T-GIS 다운로드에 보안문자가 필요하다고 응답 — 자동으로 진행하지 않습니다')
    url = base + '/cmm/cmm/fileDownload.do?' + urllib.parse.urlencode(
        {'atchFileId': atch, 'fileDetailSn': sn, 'dataNm': nm})
    data = op.open(urllib.request.Request(url, headers={
        'User-Agent': UA, 'Referer': referer, 'Accept': '*/*'}), timeout=300).read()
    p.write_bytes(data)
    log('[tgis] 저장', p.name, len(data), 'bytes')
    return p


def overpass(query, timeout=300):
    """Overpass API 1회 순차 요청(예의: 호출 사이 5초 대기)."""
    url = 'https://overpass-api.de/api/interpreter'
    body = urllib.parse.urlencode({'data': query}).encode()
    req = urllib.request.Request(url, data=body, headers={
        'User-Agent': UA, 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded'})
    return urllib.request.urlopen(req, timeout=timeout).read()


def fetch_osm(raw_dir):
    """OSM 노드·경계·도로명을 순차 1회씩 내려받아 캐시한다."""
    files = {
        'nodes': raw_dir / 'osm_nodes_kr.json',
        'ways': raw_dir / 'osm_ways_named_kr.json',
        'boundaries': raw_dir / 'osm_boundaries_kr.json',
        'sido': raw_dir / 'osm_sido_kr.json',
    }
    area = 'area["ISO3166-1"="KR"][admin_level=2]->.kr;'
    queries = [
        ('nodes', '[out:json][timeout:240];' + area +
         '(node["highway"="crossing"](area.kr);node["highway"="traffic_signals"](area.kr););out body;'),
        ('ways', '[out:json][timeout:240];' + area +
         'node["highway"~"^(crossing|traffic_signals)$"](area.kr)->.n;way(bn.n)["highway"]["name"]->.w;.w out body;'),
        ('boundaries', '[out:json][timeout:240];' + area +
         '(rel["boundary"="administrative"]["admin_level"~"^(6|7)$"](area.kr);'
         'rel["boundary"="administrative"]["admin_level"="4"]["name"="세종특별자치시"](area.kr););out geom;'),
        ('sido', '[out:json][timeout:180];' + area +
         'rel["boundary"="administrative"]["admin_level"="4"](area.kr);out geom;'),
    ]
    for key, q in queries:
        p = files[key]
        if p.exists():
            continue
        log('[osm] Overpass 요청:', key)
        raw = overpass(q)
        p.write_bytes(raw)
        log('[osm] 저장', p.name, len(raw), 'bytes')
        time.sleep(5)
    return files


# ─────────────────────────── 좌표 변환 (EPSG:5186 → WGS84) ───────────────────────────
_A = 6378137.0
_F = 1.0 / 298.257222101
_E2 = 2 * _F - _F * _F
_EP2 = _E2 / (1 - _E2)
_LAT0 = math.radians(38.0)
_LON0 = math.radians(127.0)
_FE = 200000.0
_FN = 600000.0


def _meridian(phi):
    e2 = _E2
    return _A * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi
                 - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
                 + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi)
                 - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))


_M0 = _meridian(_LAT0)
_E1 = (1 - math.sqrt(1 - _E2)) / (1 + math.sqrt(1 - _E2))


def epsg5186_to_wgs84(x, y):
    """서울 T-GIS X좌표(동쪽)/Y좌표(북쪽) → (lat, lon) 도 단위."""
    xx = x - _FE
    yy = y - _FN
    M = _M0 + yy
    mu = M / (_A * (1 - _E2 / 4 - 3 * _E2 * _E2 / 64 - 5 * _E2 ** 3 / 256))
    phi1 = (mu + (3 * _E1 / 2 - 27 * _E1 ** 3 / 32) * math.sin(2 * mu)
            + (21 * _E1 * _E1 / 16 - 55 * _E1 ** 4 / 32) * math.sin(4 * mu)
            + (151 * _E1 ** 3 / 96) * math.sin(6 * mu)
            + (1097 * _E1 ** 4 / 512) * math.sin(8 * mu))
    sinp, cosp = math.sin(phi1), math.cos(phi1)
    tanp = sinp / cosp
    c1 = _EP2 * cosp * cosp
    t1 = tanp * tanp
    n1 = _A / math.sqrt(1 - _E2 * sinp * sinp)
    r1 = _A * (1 - _E2) / ((1 - _E2 * sinp * sinp) ** 1.5)
    d = xx / n1
    lat = phi1 - (n1 * tanp / r1) * (d * d / 2
                                      - (5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * _EP2) * d ** 4 / 24
                                      + (61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * _EP2 - 3 * c1 * c1) * d ** 6 / 720)
    lon = _LON0 + (d - (1 + 2 * t1 + c1) * d ** 3 / 6
                   + (5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * _EP2 + 24 * t1 * t1) * d ** 5 / 120) / cosp
    return math.degrees(lat), math.degrees(lon)


# ─────────────────────────── 시군구 경계 ───────────────────────────
def load_district_codes(path):
    rows = list(csv.DictReader(open(path, encoding='utf-8-sig')))
    return [r for r in rows if r['code'].isdigit() and len(r['code']) == 5]


def _ring_from_members(members):
    segs = []
    for m in members:
        g = m.get('geometry') or []
        if len(g) < 2:
            continue
        segs.append([(p['lon'], p['lat']) for p in g])
    rings, used = [], [False] * len(segs)
    for i, s in enumerate(segs):
        if used[i]:
            continue
        used[i] = True
        ring = list(s)
        progressed = True
        while progressed and ring[0] != ring[-1]:
            progressed = False
            for j, t in enumerate(segs):
                if used[j]:
                    continue
                if t[0] == ring[-1]:
                    ring.extend(t[1:]); used[j] = True; progressed = True; break
                if t[-1] == ring[-1]:
                    ring.extend(list(reversed(t))[1:]); used[j] = True; progressed = True; break
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        rings.append(ring)
    return rings


def _rings_bbox(rings):
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    return min(xs), min(ys), max(xs), max(ys)


def point_in_rings(lon, lat, rings, bbox=None):
    if bbox and not (bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]):
        return False
    inside = False
    for r in rings:
        n = len(r)
        j = n - 1
        for i in range(n):
            xi, yi = r[i]
            xj, yj = r[j]
            if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-15) + xi):
                inside = not inside
            j = i
    return inside


def build_boundaries(raw_dir, codes):
    """시군구 leaf 코드 → {code, sido, sigungu, kind, rings, bbox, parent_code}."""
    d = json.loads((raw_dir / 'osm_boundaries_kr.json').read_text(encoding='utf-8'))
    ds = json.loads((raw_dir / 'osm_sido_kr.json').read_text(encoding='utf-8'))
    by = {}
    for r in codes:
        by[r['code']] = r
        if r.get('sgis_code'):
            by.setdefault(r['sgis_code'], r)
    # 부모 시(구가 있는 시) 찾기: '수원시 장안구' → '수원시' 행
    city_by_name = {(r['sido_ko'], r['sigungu_ko']): r for r in codes if r['kind'] == 'si_with_gu'}
    parent_of = {}
    for r in codes:
        if r['kind'] == 'gu_of_si' and ' ' in r['sigungu_ko']:
            city = r['sigungu_ko'].rsplit(' ', 1)[0]
            p = city_by_name.get((r['sido_ko'], city))
            if p:
                parent_of[r['code']] = p['code']

    sidos = []
    for e in ds['elements']:
        rings = _ring_from_members(e.get('members', []))
        if rings:
            sidos.append({'name': e['tags'].get('name'), 'rings': rings, 'bbox': _rings_bbox(rings)})

    out = {}
    for e in d['elements']:
        t = e.get('tags', {})
        lvl = t.get('admin_level')
        name = t.get('name') or ''
        rings = _ring_from_members(e.get('members', []))
        if not rings:
            continue
        bbox = _rings_bbox(rings)
        if lvl == '4':
            if name == '세종특별자치시' and '36110' not in out:
                out['36110'] = {'code': '36110', 'sido': '세종특별자치시', 'sigungu': '세종시', 'kind': 'si',
                                'rings': rings, 'bbox': bbox, 'parent_code': None}
            continue
        ref = (t.get('ref:KR:mois:admin') or '').split(';')[0]
        row = None
        if len(ref) >= 5:
            cand = by.get(ref[:5])
            if cand and cand['kind'] != 'si_with_gu':
                row = cand
        sido = None
        if row is None and len(ref) >= 2:
            sido = MOIS_PREFIX_SIDO.get(ref[:2])
        if row is None and not sido:
            pts = rings[0]
            step = max(1, len(pts) // 24)
            hits = Counter()
            for px, py in pts[::step]:
                for s in sidos:
                    if point_in_rings(px, py, s['rings'], s['bbox']):
                        hits[s['name']] += 1
                        break
            if hits:
                sido = hits.most_common(1)[0][0]
        if row is None and not sido:
            continue
        if row is None:
            cands = [r for r in codes if r['sido_ko'] == sido and r['kind'] != 'si_with_gu']
            if lvl == '7':
                cands = [r for r in cands if r['sigungu_ko'].rsplit(' ', 1)[-1] == name]
            else:
                cands = [r for r in cands if r['sigungu_ko'] == name]
            if len(cands) == 1:
                row = cands[0]
        if row is None or row['kind'] == 'si_with_gu' or row['code'] in out:
            continue
        out[row['code']] = {'code': row['code'], 'sido': row['sido_ko'], 'sigungu': row['sigungu_ko'],
                            'kind': row['kind'], 'rings': rings, 'bbox': bbox,
                            'parent_code': parent_of.get(row['code'])}
    # 시도가 직접 경계인 세종특별자치시(36110)도 parent 없음
    return out


def assign_districts(lats, lons, bounds):
    """numpy point-in-polygon → 각 점의 leaf 시군구 코드(없으면 None)."""
    lats = np.asarray(lats, dtype=float)
    lons = np.asarray(lons, dtype=float)
    out = np.array([None] * len(lats), dtype=object)
    for code, b in bounds.items():
        x0, y0, x1, y1 = b['bbox']
        sel = (lons >= x0) & (lons <= x1) & (lats >= y0) & (lats <= y1)
        idxs = np.nonzero(sel)[0]
        if len(idxs) == 0:
            continue
        px, py = lons[idxs], lats[idxs]
        inside = np.zeros(len(idxs), dtype=bool)
        for ring in b['rings']:
            arr = np.asarray(ring, dtype=float)
            rx, ry = arr[:, 0], arr[:, 1]
            for i in range(len(arr) - 1):
                yi, yj = ry[i], ry[i + 1]
                if yi == yj:
                    continue
                inside ^= ((yi > py) != (yj > py)) & (px < (rx[i + 1] - rx[i]) * (py - yi) / (yj - yi) + rx[i])
        out[idxs[inside]] = code
    return out


# ─────────────────────────── 중복 제거 그리드 ───────────────────────────
class Grid:
    def __init__(self, cell=0.0004):
        self.cell = cell
        self.g = defaultdict(list)
        self.n = 0

    def add(self, lat, lon, payload=None):
        self.g[(int(math.floor(lat / self.cell)), int(math.floor(lon / self.cell)))].append((lat, lon, payload))
        self.n += 1

    def nearest(self, lat, lon, r_cells=2):
        best = 1e9
        bestp = None
        c = self.cell
        i0, j0 = int(math.floor(lat / c)), int(math.floor(lon / c))
        cos = math.cos(math.radians(lat))
        for i in range(i0 - r_cells, i0 + r_cells + 1):
            for j in range(j0 - r_cells, j0 + r_cells + 1):
                for la, lo, p in self.g.get((i, j), ()):
                    dy = (la - lat) * METERS_LAT
                    dx = (lo - lon) * METERS_LAT * cos
                    d = math.sqrt(dx * dx + dy * dy)
                    if d < best:
                        best, bestp = d, p
        return best, bestp


# ─────────────────────────── T-GIS ───────────────────────────
_JIMOK = set('대도천임학공동답전철제구잡장종유수주사차답장')


def clean_tgis_jibun(addr, sgg):
    a = re.sub(r'\s+', ' ', str(addr or '')).strip()
    if not a:
        return ''
    if a.startswith(sgg + ' '):
        a = a[len(sgg) + 1:].strip()
    toks = a.split(' ')
    if len(toks) >= 3 and len(toks[-1]) == 1:
        toks = toks[:-1]           # 끝 한 글자 지목(대·도·천·임…) 제거
    elif len(toks) >= 3 and re.fullmatch(r'(\d+(?:-\d+)?)\D', toks[-1]):
        toks[-1] = re.match(r'(\d+(?:-\d+)?)', toks[-1]).group(1)
    return ' '.join(toks).strip()


def load_tgis_groups(path, codes):
    raw = Path(path).read_bytes().decode('cp949', errors='replace')
    rows = list(csv.DictReader(io.StringIO(raw)))
    seoul = {r['sigungu_ko']: r['code'] for r in codes if r['sido_ko'] == '서울특별시'}
    groups = {}
    bad = 0
    for r in rows:
        try:
            x = float(r['X좌표']); y = float(r['Y좌표'])
        except Exception:
            bad += 1
            continue
        lat, lon = epsg5186_to_wgs84(x, y)
        if not (37.3 <= lat <= 37.8 and 126.6 <= lon <= 127.3):
            bad += 1
            continue
        code = seoul.get(r['시군구명'])
        if not code:
            bad += 1
            continue
        key = (code, round(lat, 5), round(lon, 5))
        g = groups.get(key)
        if g is None:
            g = {'code': code, 'sgg': r['시군구명'], 'lat': round(lat, 5), 'lon': round(lon, 5),
                 'ped': 0, 'veh': 0, 'rows': 0, 'push': False, 'audible': False, 'countdown': False,
                 'addr': Counter(), 'led': 0}
            groups[key] = g
        g['rows'] += 1
        kind = (r.get('신호등종류') or '').strip()
        if kind == '보행등':
            g['ped'] += 1
        else:
            g['veh'] += 1
        if r.get('보행자작동신호기유무') == '유': g['push'] = True
        if r.get('음향신호기유무') == '유': g['audible'] = True
        if r.get('잔여시간표시장치유무') == '유': g['countdown'] = True
        if (r.get('광원종류') or '').strip() == 'LED': g['led'] += 1
        a = (r.get('주소') or '').strip()
        if a:
            g['addr'][a] += 1
    for g in groups.values():
        g['jibun'] = clean_tgis_jibun(g['addr'].most_common(1)[0][0] if g['addr'] else '', g['sgg'])
        g['addr'] = None
    return groups, len(rows), bad


# ─────────────────────────── OSM ───────────────────────────
ROAD_RANK = {
    'motorway': 0, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4,
    'motorway_link': 5, 'trunk_link': 6, 'primary_link': 7, 'secondary_link': 8, 'tertiary_link': 9,
    'unclassified': 10, 'residential': 11, 'living_street': 12, 'pedestrian': 13, 'service': 14,
    'track': 15, 'road': 16, 'footway': 17, 'cycleway': 18, 'path': 19, 'steps': 20,
}


def load_osm_road_names(ways_path):
    """노드 id → (도로 등급 순위, 도로명) — 같은 노드가 여러 도로에 걸리면 더 큰 도로 우선."""
    d = json.loads(Path(ways_path).read_text(encoding='utf-8'))
    best = {}
    for w in d['elements']:
        t = w.get('tags', {})
        nm = (t.get('name:ko') or t.get('name') or '').strip()
        if not nm:
            continue
        r = ROAD_RANK.get(t.get('highway'), 50)
        for nid in w.get('nodes', []):
            cur = best.get(nid)
            if cur is None or r < cur[0]:
                best[nid] = (r, nm)
    return best


def crossing_has_signal(tags):
    if 'traffic_signals' in tags:
        return True
    if 'traffic_signals' in (tags.get('crossing') or ''):
        return True
    if tags.get('crossing:signals') == 'yes':
        return True
    return False


def load_osm_nodes(path):
    d = json.loads(Path(path).read_text(encoding='utf-8'))
    nodes = []
    for e in d['elements']:
        if e.get('type') != 'node':
            continue
        nodes.append({'id': e['id'], 'lat': e['lat'], 'lon': e['lon'], 'tags': e.get('tags', {})})
    meta = (d.get('osm3s') or {}).get('timestamp_osm_base', '')
    return nodes, meta


# ─────────────────────────── 빌드 ───────────────────────────
def h6(key, used, n=6):
    h = hashlib.sha1(key.encode('utf-8')).hexdigest()
    k = n
    while h[:k] in used and k < len(h):
        k += 1
    return h[:k]


def make_bbox(lats, lons):
    pad_lat = max(0.004, (max(lats) - min(lats)) * 0.03)
    pad_lon = max(0.004, (max(lons) - min(lons)) * 0.03)
    return [round(max(33.0, min(lats) - pad_lat), 5), round(max(124.0, min(lons) - pad_lon), 5),
            round(min(39.0, max(lats) + pad_lat), 5), round(min(132.5, max(lons) + pad_lon), 5)]


def build(raw_dir=None, allow_fetch=True, log_fn=log):
    t0 = time.time()
    raw = Path(raw_dir or DEFAULT_RAW)
    raw.mkdir(parents=True, exist_ok=True)
    if allow_fetch:
        fetch_district_codes(raw)
        fetch_tgis(raw)
        fetch_osm(raw)
    for fn in ('district_codes.csv', 'tgis_15113147.csv', 'osm_nodes_kr.json',
               'osm_ways_named_kr.json', 'osm_boundaries_kr.json', 'osm_sido_kr.json'):
        if not (raw / fn).exists():
            raise SystemExit(f'[gapfill] 원본 캐시가 없습니다: {raw / fn} (--no-fetch 없이 실행하면 내려받습니다)')

    codes = load_district_codes(raw / 'district_codes.csv')
    idx = json.loads((DATA / 'index.json').read_text(encoding='utf-8'))
    regions = idx['regions']
    region_by_code = {r['code']: r for r in regions if not r.get('legacy')}
    before_cov = {c['sido']: dict(c) for c in idx['coverageBySido']}
    before_totals = dict(idx['totals'])
    before_regions = len(regions)

    # 기존 샤드 로드 (코드 → 샤드 원본)
    shards = {}
    for r in regions:
        if r.get('legacy'):
            continue
        p = DATA / r['shard']
        shards[r['code']] = json.loads(p.read_text(encoding='utf-8'))

    # 기존 지점 그리드(중복 제거 기준) — 기존 ID 100% 우선
    grid = Grid()
    existing_points = 0
    for r in regions:
        sh = shards.get(r['code'])
        if r.get('legacy'):
            sh = json.loads((DATA / r['shard']).read_text(encoding='utf-8'))
            for c in sh['crosswalks']:
                grid.add(c['lat'], c['lon']); existing_points += 1
            for s in sh['signals']:
                grid.add(s['lat'], s['lon']); existing_points += 1
            for o in sh['osm']['crosswalks']:
                grid.add(o['lat'], o['lon']); existing_points += 1
            for o in sh['osm']['signals']:
                grid.add(o['lat'], o['lon']); existing_points += 1
            continue
        for it in sh['cw']:
            grid.add(it[1], it[2]); existing_points += 1
        for it in sh['sg']:
            grid.add(it[1], it[2]); existing_points += 1
        for l in sh.get('locked', []):
            grid.add(l['lat'], l['lon']); existing_points += 1
    for lat, lon in SEOUL_PED_SEEDS:
        grid.add(lat, lon)
    log_fn(f'[gapfill] 기존 지점 {existing_points:,}곳(그리드) · 지역 {len(regions)}개')

    # 새로 만들 지역 버킷
    pending = {}    # target_code -> {'cw': [...], 'sg': [...], 'lats': [], 'lons': [], 'ped': n, 'tgis': n, 'osm': n}
    used_ids = {}

    def used_of(code):
        if code in used_ids:
            return used_ids[code]
        u = set()
        for it in shards.get(code, {}).get('cw', []):
            u.add(it[0].rsplit('-', 1)[-1])
        for it in shards.get(code, {}).get('sg', []):
            u.add(it[0].rsplit('-', 1)[-1])
        used_ids[code] = u
        return u

    def pend(code):
        p = pending.get(code)
        if p is None:
            p = {'cw': [], 'sg': [], 'lats': [], 'lons': [], 'ped': 0, 'tgis': 0, 'osm': 0}
            pending[code] = p
        return p

    def target_region(leaf_code, bounds):
        """leaf 시군구 코드 → 실제로 넣을 지역 코드(기존 지역이 있으면 그 코드, 부모 시가 있으면 부모)."""
        if leaf_code in region_by_code:
            return leaf_code
        b = bounds.get(leaf_code) or {}
        p = b.get('parent_code')
        if p and p in region_by_code:
            return p
        return leaf_code

    # ── 1) 서울 T-GIS ──
    bounds = build_boundaries(raw, codes)
    log_fn(f'[gapfill] OSM 시군구 경계 {len(bounds)}개')
    groups, n_rows, n_bad = load_tgis_groups(raw / 'tgis_15113147.csv', codes)
    tgis_keep = 0
    tgis_drop = 0
    tgis_drop_by = Counter()
    tgis_keep_by = Counter()
    tgis_groups_n = len(groups)
    tgis_added = []          # 나중에 OSM 중복 제거용 그리드에 넣는다(T-GIS끼리는 서로 제외하지 않음)
    for g in sorted(groups.values(), key=lambda x: (x['code'], x['lat'], x['lon'])):
        dist, _ = grid.nearest(g['lat'], g['lon'])
        if dist <= DEDUPE_M:
            tgis_drop += 1
            tgis_drop_by[g['code']] += 1
            continue
        code = g['code']
        tgis_keep += 1
        tgis_keep_by[code] += 1
        p = pend(code)
        flags = SIG_FLAG_VEHICLE if g['veh'] > 0 else 0
        if g['ped'] > 0: flags |= SIG_FLAG_PED
        if g['audible']: flags |= SIG_FLAG_AUDIBLE
        if g['push']: flags |= SIG_FLAG_PUSH
        if g['countdown']: flags |= SIG_FLAG_COUNTDOWN
        key = f"tgis|{code}|{g['lat']:.5f}|{g['lon']:.5f}"
        hh = h6(key, used_of(code))
        used_of(code).add(hh)
        iid = f'tgis-{code}-{hh}'
        # sg 배열: [id, lat, lon, roadIdx, jibun, flags, veh, ped, other, timeIdx]
        p['sg'].append([iid, g['lat'], g['lon'], -1, g['jibun'], flags, g['veh'], g['ped'], 0, -1])
        p['lats'].append(g['lat']); p['lons'].append(g['lon'])
        p['tgis'] += 1
        if flags & SIG_FLAG_PED: p['ped'] += 1
        tgis_added.append((g['lat'], g['lon']))
    # T-GIS끼리는 서로 30m 제외하지 않는다(교차로 모서리의 서로 다른 신호등 기둥).
    # OSM 단계에서는 T-GIS와 30m 안에 겹치는 OSM 노드만 제외한다.
    for la, lo in tgis_added:
        grid.add(la, lo)
    log_fn(f'[gapfill] T-GIS {n_rows:,}행 → 5자리 그룹 {tgis_groups_n:,} · 30m 중복 제외 {tgis_drop:,} · 추가 {tgis_keep:,}')

    # ── 2) OSM ──
    nodes, osm_meta = load_osm_nodes(raw / 'osm_nodes_kr.json')
    road_of = load_osm_road_names(raw / 'osm_ways_named_kr.json')
    lats = [n['lat'] for n in nodes]
    lons = [n['lon'] for n in nodes]
    codes_arr = assign_districts(lats, lons, bounds)
    osm_keep = Counter(); osm_drop = Counter()
    osm_keep_by = Counter()
    osm_road_named = 0
    osm_unassigned = 0
    for n, leaf in zip(nodes, codes_arr):
        if leaf is None:
            osm_unassigned += 1
            continue
        hw = n['tags'].get('highway')
        dist, _ = grid.nearest(n['lat'], n['lon'])
        if dist <= DEDUPE_M:
            osm_drop[hw] += 1
            continue
        code = target_region(str(leaf), bounds)
        # 새 지역이면 leaf 경계의 시도·시군구 이름을 쓴다
        b = bounds.get(str(leaf)) or {}
        osm_keep[hw] += 1
        osm_keep_by[code] += 1
        p = pend(code)
        p.setdefault('leaf_meta', {})[code] = (b.get('sido'), b.get('sigungu'))
        lat, lon = round(n['lat'], 6), round(n['lon'], 6)
        rd = road_of.get(n['id'])
        road = rd[1] if rd else ''
        if road:
            osm_road_named += 1
        key = f"osm|{hw}|{code}|{n['id']}"
        hh = h6(key, used_of(code))
        used_of(code).add(hh)
        iid = f'osm-{code}-{hh}'
        if hw == 'crossing':
            flags = CW_FLAG_PED if crossing_has_signal(n['tags']) else 0
            p['cw'].append([iid, lat, lon, road, '', flags, '', 0, 0, 0, 0, 0])
            if flags & CW_FLAG_PED: p['ped'] += 1
        else:   # traffic_signals
            flags = SIG_FLAG_PED | SIG_FLAG_VEHICLE
            p['sg'].append([iid, lat, lon, road, '', flags, 1, 1, 0, -1])
            p['ped'] += 1
        p['lats'].append(lat); p['lons'].append(lon)
        p['osm'] += 1
    # OSM끼리는 서로 30m 제외하지 않는다(교차로 횡단보도·신호등은 원래 가깝다).
    log_fn(f'[gapfill] OSM 노드 {len(nodes):,} → 추가 crossing {osm_keep.get("crossing", 0):,} · traffic_signals {osm_keep.get("traffic_signals", 0):,}'
           f' · 30m 중복 제외 {sum(osm_drop.values()):,} · 미배정 {osm_unassigned}')

    # ── 3) 샤드에 합치기 ──
    generated = datetime.now(KST).isoformat(timespec='seconds')
    new_regions = []
    added_cw = added_sg = added_ped = 0
    touched = []
    careful_roads = {}   # code -> {name: idx}

    def road_index(code, sh, name):
        if not name or not isinstance(name, str):
            return -1
        rm = careful_roads.get(code)
        if rm is None:
            rm = {n: i for i, n in enumerate(sh.get('roads', []))}
            careful_roads[code] = rm
        ix = rm.get(name)
        if ix is None:
            sh.setdefault('roads', []).append(name)
            ix = len(sh['roads']) - 1
            rm[name] = ix
        return ix

    for code in sorted(pending.keys()):
        p = pending[code]
        if not p['cw'] and not p['sg']:
            continue
        r = region_by_code.get(code)
        if r is None:
            meta = (p.get('leaf_meta') or {}).get(code) or (None, None)
            b = bounds.get(code) or {}
            sido = meta[0] or b.get('sido') or ''
            sgg = meta[1] or b.get('sigungu') or ''
            if not sido or not sgg:
                # 부모 시 코드로 합쳐진 경우: 부모 경계의 이름을 찾는다
                for lc, bb in bounds.items():
                    if bb.get('code') == code:
                        sido, sgg = bb.get('sido'), bb.get('sigungu')
                        break
            sh = {'code': code, 'sido': sido, 'sigungu': sgg, 'generatedAt': generated,
                  'baseDate': TGIS_BASE_DATE if p['tgis'] else OSM_BASE_DATE,
                  'roads': [], 'times': [], 'cw': [], 'sg': []}
            shards[code] = sh
            r = {'code': code, 'sido': sido, 'sigungu': sgg,
                 'label': f'{SHORT_SIDO.get(sido, sido)} {sgg}',
                 'bbox': None, 'center': None,
                 'cw': 0, 'sg': 0, 'ped': 0, 'total': 0, 'locked': False,
                 'shard': f'shards/{code}.json', 'bytes': 0,
                 'baseDate': sh['baseDate'], 'gapfill': True}
            region_by_code[code] = r
            regions.append(r)
            new_regions.append(code)
        else:
            sh = shards[code]
        # 도로명 인덱스로 치환 (T-GIS 처럼 도로명이 없는 항목은 -1 그대로)
        for it in p['cw']:
            it[3] = road_index(code, sh, it[3])
        for it in p['sg']:
            it[3] = road_index(code, sh, it[3])
        sh.setdefault('cw', []).extend(p['cw'])
        sh.setdefault('sg', []).extend(p['sg'])
        # 지역 메타 갱신
        r['cw'] = len(sh['cw']); r['sg'] = len(sh['sg'])
        r['total'] = r['cw'] + r['sg'] + len(sh.get('locked', [])) + (r.get('osm') or 0)
        r['ped'] = (r.get('ped') or 0) + p['ped']
        if p['tgis'] and p['osm']:
            r['src'] = 'tgis+osm'
        elif p['tgis']:
            r['src'] = 'tgis'
        else:
            r['src'] = 'osm'
        old_bbox = r.get('bbox')
        nb = make_bbox(p['lats'], p['lons'])
        if old_bbox:
            r['bbox'] = [min(old_bbox[0], nb[0]), min(old_bbox[1], nb[1]), max(old_bbox[2], nb[2]), max(old_bbox[3], nb[3])]
        else:
            r['bbox'] = nb
            r['center'] = [round(sum(p['lats']) / len(p['lats']), 5), round(sum(p['lons']) / len(p['lons']), 5)]
        if r.get('baseDate') is None:
            r['baseDate'] = sh.get('baseDate', '')
        added_cw += len(p['cw']); added_sg += len(p['sg']); added_ped += p['ped']
        touched.append(code)

    # ── 4) index 재계산 ──
    # 샤드 파일 쓰기 + bytes
    total_shard_bytes = 0
    written = 0
    for code, sh in shards.items():
        pth = DATA / 'shards' / f'{code}.json'
        text = json.dumps(sh, ensure_ascii=False, separators=(',', ':'))
        if (not pth.exists()) or (code in pending):
            pth.write_text(text, encoding='utf-8')
            written += 1
        sz = pth.stat().st_size
        total_shard_bytes += sz
        if code in region_by_code:
            region_by_code[code]['bytes'] = sz
    eco_region = next((r for r in regions if r.get('legacy')), None)
    eco_bytes = (DATA / eco_region['shard']).stat().st_size if eco_region else 0

    regions.sort(key=lambda r: (0 if r.get('legacy') else 1, r['sido'], r['sigungu']))

    sido_map = defaultdict(list)
    for r in regions:
        sido_map[r['sido']].append(r['code'])
    sido_list = []
    for sido in sorted(sido_map.keys(), key=lambda s: SIDO_CODE.get(s, '99')):
        sido_list.append({'code': SIDO_CODE.get(sido, ''), 'name': sido, 'short': SHORT_SIDO.get(sido, sido),
                          'sigungu': [r['sigungu'] for r in regions if r['sido'] == sido]})
    sido_cov = []
    for s in sido_list:
        rs = [r for r in regions if r['sido'] == s['name']]
        sido_cov.append({'sido': s['name'], 'short': s['short'], 'regions': len(rs),
                         'crosswalks': sum(r.get('cw', 0) for r in rs),
                         'signalPoints': sum(r.get('sg', 0) for r in rs),
                         'items': sum(r.get('total', 0) for r in rs)})
    sido_cov.sort(key=lambda x: -x['items'])

    totals = dict(idx['totals'])
    totals.update({
        'regions': len(regions),
        'crosswalks': before_totals['crosswalks'] + added_cw,
        'signalPoints': before_totals['signalPoints'] + added_sg,
        'pedestrianSignals': before_totals['pedestrianSignals'] + added_ped,
        'items': sum(r.get('total', 0) for r in regions),
        'shards': len([r for r in regions if not r.get('legacy')]),
        'shardBytes': total_shard_bytes,
        'legacyBytes': eco_bytes,
        'lockedDemo': before_totals.get('lockedDemo', 0),
    })

    data_meta = dict(idx.get('data') or {})
    data_meta['seoulTgisSource'] = {
        'id': TGIS_PK, 'name': TGIS_NAME, 'portal': TGIS_PORTAL,
        'license': TGIS_LICENSE, 'baseDate': TGIS_BASE_DATE,
        'note': '서울특별시 25개 자치구 신호등 위치(좌표 5자리 ≈1m 그룹). 기존 동작구 표준데이터·실시간 씨앗과 30m 내 겹치면 기존 자료 유지.',
    }
    data_meta['osmSource'] = {
        'name': 'OpenStreetMap (Overpass API 스냅샷)', 'url': 'https://www.openstreetmap.org/copyright',
        'license': OSM_LICENSE, 'baseDate': OSM_BASE_DATE, 'snapshotAt': osm_meta,
        'note': 'highway=crossing·highway=traffic_signals 노드. 표준데이터·전북 전주시 보완·서울 T-GIS와 30m 내 겹치면 제외.',
    }
    data_meta['note'] = ('표준데이터는 지자체 제출 현황이라 지역 편차가 큽니다(부산·대구 0건, 서울 동작구만 등). '
                         '이번에 서울특별시 T-GIS 신호등 위치정보(15113147, 공공누리 제1유형)와 OpenStreetMap(ODbL)으로 '
                         '전국 시군구의 빈 곳을 보강했습니다. 전북 전주시는 기존 2021 전북 자료와 OSM 보완을 함께 수록합니다.')

    idx['generatedAt'] = generated
    idx['totals'] = totals
    idx['coverageBySido'] = sido_cov
    idx['coverageGaps'] = {
        'missingSido': [],
        'note': ('표준데이터만 있던 때는 부산·대구 0건, 서울은 동작구만이었습니다. '
                 '서울특별시 T-GIS(15113147 · 공공누리 제1유형)와 © OpenStreetMap contributors(ODbL) 자료로 '
                 '전국 시군구 공백을 보강했습니다. OSM은 태그가 있는 지점만 수록하며, 공식 자료와 30m 내 겹치는 곳은 공식 자료를 우선합니다.'),
    }
    idx['sido'] = sido_list
    idx['regions'] = regions
    idx['data'] = data_meta

    (DATA / 'index.json').write_text(json.dumps(idx, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    # ── 5) 번들 재생성 ──
    try:
        import build_bundle
    except ImportError:
        sys.path.insert(0, str(HERE))
        import build_bundle
    binfo = build_bundle.make_bundle(log=lambda *a: None)
    bundle_bytes = ROOT / 'data.json'
    bundle_gz = len(gzip.compress(bundle_bytes.read_bytes(), 9))
    log_fn(f'[gapfill] data.json {bundle_bytes.stat().st_size:,} bytes (gzip {bundle_gz:,}) · 샤드 {totals["shards"]}개 · 지역 {totals["regions"]}개')

    report = {
        'generatedAt': generated,
        'dedupeMeters': DEDUPE_M,
        'sources': {'tgis': {'id': TGIS_PK, 'name': TGIS_NAME, 'baseDate': TGIS_BASE_DATE, 'license': TGIS_LICENSE},
                    'osm': {'license': OSM_LICENSE, 'osmBaseTimestamp': osm_meta, 'baseDate': OSM_BASE_DATE}},
        'tgis': {'rows': n_rows, 'badRows': n_bad, 'groups5': tgis_groups_n, 'kept': tgis_keep,
                 'droppedWithin30m': tgis_drop, 'keptByDistrict': dict(sorted(tgis_keep_by.items(), key=lambda kv: -kv[1])),
                 'droppedByDistrict': dict(tgis_drop_by.most_common())},
        'osm': {'nodes': len(nodes), 'keptCrossing': osm_keep.get('crossing', 0),
                'keptTrafficSignals': osm_keep.get('traffic_signals', 0),
                'droppedWithin30m': dict(osm_drop), 'droppedTotal': sum(osm_drop.values()),
                'keptWithRoadName': osm_road_named, 'unassigned': osm_unassigned,
                'districtsWithData': len(set(osm_keep_by)), 'topDistricts': osm_keep_by.most_common(20)},
        'before': {'regions': before_regions, 'totals': before_totals, 'coverageBySido': list(before_cov.values())},
        'after': {'regions': len(regions), 'totals': totals, 'coverageBySido': sido_cov},
        'added': {'cw': added_cw, 'sg': added_sg, 'ped': added_ped, 'newRegions': len(new_regions),
                  'touchedRegions': len(touched)},
        'size': {'indexBytes': (DATA / 'index.json').stat().st_size,
                 'shardBytes': total_shard_bytes,
                 'bundleBytes': bundle_bytes.stat().st_size, 'bundleGzipBytes': bundle_gz,
                 'shardsWritten': written},
    }
    (HERE / 'gapfill_report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    log_fn(f'[gapfill] 추가: 횡단보도 {added_cw:,} · 신호등 지점 {added_sg:,} · 새 지역 {len(new_regions)}개 · 갱신 지역 {len(touched)}개')
    log_fn(f'[gapfill] 완료 {time.time() - t0:.1f}s')
    return report


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', default=None)
    ap.add_argument('--no-fetch', action='store_true')
    args = ap.parse_args()
    build(raw_dir=args.raw, allow_fetch=not args.no_fetch)
