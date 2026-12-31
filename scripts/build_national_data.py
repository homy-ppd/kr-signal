#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
초록불 지도(전국판) 정적 데이터 파이프라인.

data.go.kr 표준데이터 2종(무로그인 다운로드)을 내려받아
시군구 단위 경량 JSON 샤드로 변환한다.

  - 15028201 전국횡단보도표준데이터  -> cw-* (횡단보도)
  - 15028198 전국신호등표준데이터    -> sg-* (좌표 5자리 반올림 그룹 = 신호등 지점)
  - data/eco-legacy.json (기존 에코시티 data.json 원문 그대로) -> 전주 에코시티 레거시 보존 (c-*/s-*/o-* 100% 보존)

출력:
  data/index.json
  data/shards/{sigungu5}.json
  data/eco-legacy.json
  data.json  (위 세 가지를 하나로 묶은 Pages 배포용 번들 · scripts/build_bundle.py 가 생성)

사용법:
  python3 scripts/build_national_data.py            # 다운로드 + 변환 + 원본 정리
  python3 scripts/build_national_data.py --keep-raw # 원본 JSON을 임시 폴더에 남김
"""
import argparse
import base64
import csv
import gzip
import hashlib
import http.cookiejar
import json
import math
import re
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent                      # web-apps/eco-signal (배포 저장소)
WS = ROOT.parent.parent                 # /workspace
OUT_DATA = ROOT / 'data'
# 에코시티 레거시 원본: 이 저장소가 eco-signal 로 덮어써진 뒤에는 data/eco-legacy.json 이 원본이다.
# (덮어쓰기 전 kr-signal 개발 폴더에서는 형제 폴더의 기존 eco-signal/data.json 을 쓴다.)
ECO_SRC = (OUT_DATA / 'eco-legacy.json') if (OUT_DATA / 'eco-legacy.json').is_file() else (ROOT.parent / 'eco-signal' / 'data.json')
RAW_DIR = WS / 'tmp-krsignal' / 'raw'
CODES_CSV = WS / 'tmp-krsignal' / 'district_codes.csv'
CODES_URL = 'https://llmdata.org/datasets/editors/kr-district-codes/rows.csv'

DATASETS = {
    'cw': {'id': '15028201', 'label': '전국횡단보도표준데이터'},
    'sg': {'id': '15028198', 'label': '전국신호등표준데이터'},
}
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36')
KST = timezone(timedelta(hours=9))

# 구 데이터행정구역명 -> 현 행정표준 시도명(2026-12 기준)
SIDO_ALIASES = {
    '전라북도': '전북특별자치도', '전북': '전북특별자치도', '전북특별자치도': '전북특별자치도',
    '강원도': '강원특별자치도', '강원특별자치도': '강원특별자치도',
    '제주도': '제주특별자치도', '제주특별자치도': '제주특별자치도',
    '전라남도': '전남광주통합특별시', '광주광역시': '전남광주통합특별시',
    '전남광주통합특별시': '전남광주통합특별시', '전남광주': '전남광주통합특별시',
    '전남': '전남광주통합특별시',
    '서울': '서울특별시', '서울특별시': '서울특별시',
    '부산': '부산광역시', '부산광역시': '부산광역시',
    '대구': '대구광역시', '대구광역시': '대구광역시',
    '인천': '인천광역시', '인천광역시': '인천광역시',
    '대전': '대전광역시', '대전광역시': '대전광역시',
    '울산': '울산광역시', '울산광역시': '울산광역시',
    '세종': '세종특별자치시', '세종특별자치시': '세종특별자치시',
    '경기': '경기도', '경기도': '경기도',
    '충북': '충청북도', '충청북도': '충청북도',
    '충남': '충청남도', '충청남도': '충청남도',
    '경북': '경상북도', '경상북도': '경상북도',
    '경남': '경상남도', '경상남도': '경상남도',
}
SHORT_SIDO = {
    '서울특별시': '서울', '부산광역시': '부산', '대구광역시': '대구', '인천광역시': '인천',
    '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종', '경기도': '경기',
    '강원특별자치도': '강원', '충청북도': '충북', '충청남도': '충남', '전북특별자치도': '전북',
    '전남광주통합특별시': '전남광주', '경상북도': '경북', '경상남도': '경남', '제주특별자치도': '제주',
}
SIDO_CODE = {
    '서울특별시': '11', '부산광역시': '26', '대구광역시': '27', '인천광역시': '28',
    '대전광역시': '30', '울산광역시': '31', '세종특별자치시': '36', '경기도': '41',
    '강원특별자치도': '51', '충청북도': '43', '충청남도': '44', '전북특별자치도': '52',
    '전남광주통합특별시': '12', '경상북도': '47', '경상남도': '48', '제주특별자치도': '50',
}


def log(*a):
    print(*a, flush=True)


# ─────────────────────────── 다운로드 ───────────────────────────
class DataGoKr(object):
    def __init__(self):
        cj = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
        self.op.addheaders = [('User-Agent', UA), ('Accept-Language', 'ko-KR,ko;q=0.9')]

    def _get(self, url, referer, timeout=180, tries=3):
        hdr = {
            'User-Agent': UA,
            'Accept': 'application/json, text/javascript, */*; q=0.01',
            'Accept-Language': 'ko-KR,ko;q=0.9',
            'X-Requested-With': 'XMLHttpRequest',
            'Referer': referer,
        }
        last = None
        for n in range(tries):
            try:
                r = self.op.open(urllib.request.Request(url, headers=hdr), timeout=timeout)
                return r.read()
            except Exception as e:  # noqa
                last = e
                log(f'   retry {n + 1}/{tries}: {e}')
                time.sleep(2 + n * 3)
        raise RuntimeError(f'download failed: {url[:140]} ({last})')

    def colum_list(self, pk):
        page = f'https://www.data.go.kr/data/{pk}/standard.do'
        self.op.open(page, timeout=60).read()  # JSESSIONID 등 세션 쿠키 발급
        raw = self._get(f'https://www.data.go.kr/download/columList.json?pk={pk}&ext=CSV', page)
        return json.loads(raw)

    def page(self, pk, meta, page_no, per_page=10000):
        cols = meta['tableVO']['colNmList']
        q = [('colNmList', c) for c in cols]
        q += [('perPage', str(per_page)), ('page', str(page_no)),
              ('svcTableNm', meta['tableVO']['svcTableNm']),
              ('totalCount', str(meta['totalCount']))]
        url = f'https://www.data.go.kr/download/standard.json?publicDataPk={pk}&' + urllib.parse.urlencode(q)
        raw = self._get(url, f'https://www.data.go.kr/data/{pk}/standard.do')
        arr = json.loads(raw)
        if not isinstance(arr, list):
            raise RuntimeError(f'unexpected payload page {page_no}: {str(arr)[:200]}')
        return arr


def download_dataset(kind, client, raw_dir, keep_raw):
    pk = DATASETS[kind]['id']
    raw_dir.mkdir(parents=True, exist_ok=True)
    meta = client.colum_list(pk)
    log(f'[{kind}] {DATASETS[kind]["label"]} pk={pk} columns={len(meta["tableVO"]["colNmList"])} totalCount(표기)={meta["totalCount"]}')
    rows = []
    page_no = 1
    while True:
        cache = raw_dir / f'{pk}_p{page_no}.json'
        if cache.exists():
            arr = json.loads(cache.read_text(encoding='utf-8'))
        else:
            arr = client.page(pk, meta, page_no)
            cache.write_text(json.dumps(arr, ensure_ascii=False), encoding='utf-8')
        log(f'[{kind}] page {page_no}: {len(arr)} rows')
        if not arr:
            break
        rows.extend(arr)
        if len(arr) < 10000:
            break
        page_no += 1
        if page_no > 20:
            raise RuntimeError('too many pages')
    log(f'[{kind}] downloaded total {len(rows):,} rows')
    return meta, rows


# ─────────────────────────── 지역 코드 ───────────────────────────
def load_codes():
    if not CODES_CSV.exists():
        CODES_CSV.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(CODES_URL, headers={'User-Agent': UA})
        CODES_CSV.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    rows = []
    with open(CODES_CSV, encoding='utf-8-sig', newline='') as f:
        for r in csv.DictReader(f):
            code = (r.get('code') or '').strip()
            sido = (r.get('sido_ko') or '').strip()
            sgg = (r.get('sigungu_ko') or '').strip()
            if re.fullmatch(r'\d{5}', code) and sido and sgg:
                rows.append({'code': code, 'sido': sido, 'sgg': sgg})
    if len(rows) < 200:
        raise RuntimeError(f'district code table too small: {len(rows)}')
    return rows


class RegionResolver(object):
    def __init__(self, codes):
        self.codes = codes
        self.by_key = {}
        self.by_sgg = defaultdict(list)
        for c in codes:
            self.by_key[(c['sido'], c['sgg'])] = c
            self.by_sgg[c['sgg']].append(c)
        self.unmatched = Counter()

    def resolve(self, sido_raw, sgg_raw):
        sido_raw = (sido_raw or '').strip()
        sgg_raw = (sgg_raw or '').strip()
        sgg_n = re.sub(r'\s+', '', sgg_raw)
        sido_n = SIDO_ALIASES.get(re.sub(r'\s+', '', sido_raw), sido_raw.strip())
        # 0) 세종특별자치시는 시군구가 없어 '없음'으로 제출됨 → 시 전체 코드(36110)
        if sido_n == '세종특별자치시' and sgg_raw in ('없음', '', '세종시'):
            for c in self.codes:
                if c['code'] == '36110':
                    return c
        # 1) 시도 + 시군구 정확
        c = self.by_key.get((sido_n, sgg_raw)) or self.by_key.get((sido_n, sgg_n))
        if c:
            return c
        # 2) 시군구 이름 전국 유일 매치
        cand = self.by_sgg.get(sgg_raw) or self.by_sgg.get(sgg_n) or []
        if len(cand) == 1:
            return cand[0]
        # 같은 시도 안에서만 유일하면 채택
        same = [x for x in cand if x['sido'] == sido_n]
        if len(same) == 1:
            return same[0]
        # 3) '수원시 장안구' 처럼 시+구 결합 / '전주시덕진구'
        for c in self.codes:
            if c['sido'] == sido_n and (sgg_n.endswith(c['sgg']) or sgg_n.startswith(c['sgg'])):
                key = c['sgg']
                if key in ('중구', '동구', '서구', '남구', '북구') and len(sgg_n) <= 2:
                    continue
                return c
        # 4) 구 이름 단독('장안구') → 같은 시도 내 유일
        for c in self.codes:
            if c['sido'] == sido_n and (c['sgg'].endswith(sgg_n) or sgg_n.endswith(c['sgg'])):
                return c
        self.unmatched[(sido_raw, sgg_raw)] += 1
        return None


# ─────────────────────────── 유틸 ───────────────────────────
def num(v, default=0):
    try:
        s = str(v).strip()
        if s == '':
            return default
        f = float(s)
        if not math.isfinite(f):
            return default
        return f
    except Exception:
        return default


def yn(v):
    return str(v or '').strip().upper() in ('Y', '1', 'TRUE', '예')


def clean(v):
    return re.sub(r'\s+', ' ', str(v or '')).strip()


def valid_coord(lat, lon):
    return 33.0 <= lat <= 39.0 and 124.0 <= lon <= 132.5


def h6(key, used=None, n=6):
    h = hashlib.sha1(key.encode('utf-8')).hexdigest()
    if used is None:
        return h[:n]
    k = n
    while h[:k] in used and k < len(h):
        k += 1
    return h[:k]


def strip_prefix(addr, sido, sgg):
    a = clean(addr)
    if not a:
        return ''
    for p in (f'{sido} {sgg}', f'{sido}{sgg}', sido, sgg):
        if p and a.startswith(p):
            a = a[len(p):].strip()
    # '동작구 상도동 123-4' 처럼 구명이 남은 경우도 제거
    if sgg and a.startswith(sgg):
        a = a[len(sgg):].strip()
    return a


# ─────────────────────────── 변환 ───────────────────────────
SIG_FLAG_PED = 1 << 0       # 보행자신호등 있음
SIG_FLAG_AUDIBLE = 1 << 1   # 음향신호기
SIG_FLAG_PUSH = 1 << 2      # 보행자작동신호기
SIG_FLAG_COUNTDOWN = 1 << 3  # 잔여시간표시기
SIG_FLAG_BLINK = 1 << 4     # 야간 점멸 운영
SIG_FLAG_NIGHT = 1 << 5     # 야간 점멸 운영(있음)
SIG_FLAG_VEHICLE = 1 << 6   # 차량신호등 있음

CW_FLAG_PED = 1 << 0
CW_FLAG_AUDIBLE = 1 << 1
CW_FLAG_PUSH = 1 << 2
CW_FLAG_ISLAND = 1 << 3
CW_FLAG_CURB = 1 << 4
CW_FLAG_BRAILLE = 1 << 5
CW_FLAG_RAISED = 1 << 6
CW_FLAG_BIKE = 1 << 7
CW_FLAG_SIGNAL = 1 << 8     # 신호등 있는 곳(보행등 유무와 별개 아님: near signal)
CW_KIND = {'1': 0, '2': 1, '3': 2}  # 일반형/신호등형? 실제 분포에 맞춰 저장(코드 그대로 숫자)


def build(keep_raw=False):
    t0 = time.time()
    OUT_DATA.mkdir(parents=True, exist_ok=True)
    shard_dir = OUT_DATA / 'shards'
    if shard_dir.exists():
        shutil.rmtree(shard_dir)
    shard_dir.mkdir(parents=True)

    client = DataGoKr()
    codes = load_codes()
    resolver = RegionResolver(codes)

    cw_meta, cw_rows = download_dataset('cw', client, RAW_DIR, keep_raw)
    sg_meta, sg_rows = download_dataset('sg', client, RAW_DIR, keep_raw)

    # 시군구별 버킷
    buckets = {}   # code -> dict

    def bucket(c):
        b = buckets.get(c['code'])
        if not b:
            b = {
                'code': c['code'], 'sido': c['sido'], 'sgg': c['sgg'],
                'roads': [], 'road_ix': {}, 'times': [], 'time_ix': {},
                'cw': [], 'sg': [], 'cw_used': set(), 'sg_used': set(),
                'cw_dates': Counter(), 'sg_dates': Counter(),
                'dropped': 0,
            }
            buckets[c['code']] = b
        return b

    def road_idx(b, road):
        road = clean(road)
        if not road:
            return -1
        ix = b['road_ix'].get(road)
        if ix is None:
            ix = len(b['roads'])
            b['road_ix'][road] = ix
            b['roads'].append(road)
        return ix

    def time_idx(b, t):
        t = clean(t)
        if not t:
            return -1
        ix = b['time_ix'].get(t)
        if ix is None:
            ix = len(b['times'])
            b['time_ix'][t] = ix
            b['times'].append(t)
        return ix

    # ── 횡단보도 ──
    n_cw = 0
    for r in cw_rows:
        lat = num(r.get('LATITUDE'), 0.0)
        lon = num(r.get('LONGITUDE'), 0.0)
        if not valid_coord(lat, lon):
            continue
        reg = resolver.resolve(r.get('CTPRVN_NM'), r.get('SIGNGU_NM'))
        if not reg:
            continue
        b = bucket(reg)
        mane = clean(r.get('CRSLK_MANAGE_NO'))
        rlat, rlon = round(lat, 6), round(lon, 6)
        key = f'{reg["code"]}|{mane}|{rlat:.6f}|{rlon:.6f}'
        hid = h6(key, b['cw_used'])
        b['cw_used'].add(hid)
        sid = f'cw-{reg["code"]}-{hid}'
        road = clean(r.get('ROAD_NM')) or ''
        jibun = strip_prefix(r.get('LNMADR'), reg['sido'], reg['sgg'])
        if not jibun:
            jibun = strip_prefix(r.get('RDNMADR'), reg['sido'], reg['sgg'])
        flags = 0
        if yn(r.get('TFCLGHT_YN')): flags |= CW_FLAG_PED
        if yn(r.get('SOND_SGNGNR_YN')): flags |= CW_FLAG_AUDIBLE
        if yn(r.get('FNCTNG_SGNGNR_YN')): flags |= CW_FLAG_PUSH
        if yn(r.get('TFCILND_YN')): flags |= CW_FLAG_ISLAND
        if yn(r.get('FTPTH_LOWER_YN')): flags |= CW_FLAG_CURB
        if yn(r.get('BRLL_BLCK_YN')): flags |= CW_FLAG_BRAILLE
        if yn(r.get('HIGHLAND_YN')): flags |= CW_FLAG_RAISED
        if yn(r.get('BCYCL_CRSLK_CMBNAT_YN')): flags |= CW_FLAG_BIKE
        kind = clean(r.get('CRSLK_KND'))
        width = num(r.get('BT'), 0)
        length = num(r.get('ET'), 0)
        lanes = int(num(r.get('CARTRK_CO'), 0))
        green = int(num(r.get('GREEN_SGNGNR_TIME'), 0))
        red = int(num(r.get('RED_SGNGNR_TIME'), 0))
        date = clean(r.get('REFERENCE_DATE'))
        if date:
            b['cw_dates'][date] += 1
        # [id, lat, lon, roadIdx, jibun, flags, kind, width, length, lanes, green, red]
        b['cw'].append([sid, rlat, rlon, road_idx(b, road), jibun, flags, kind, width, length, lanes, green, red])
        n_cw += 1

    # ── 신호등: 좌표 5자리 반올림 그룹 ──
    groups = {}
    for r in sg_rows:
        lat = num(r.get('LATITUDE'), 0.0)
        lon = num(r.get('LONGITUDE'), 0.0)
        if not valid_coord(lat, lon):
            continue
        reg = resolver.resolve(r.get('CTPRVN_NM'), r.get('SIGNGU_NM'))
        if not reg:
            continue
        bucket(reg)   # 신호등만 있는 시군구도 버킷 생성
        gkey = (reg['code'], round(lat, 5), round(lon, 5))
        g = groups.get(gkey)
        if not g:
            g = {
                'code': reg['code'], 'lat': round(lat, 5), 'lon': round(lon, 5),
                'veh': 0, 'ped': 0, 'other': 0,
                'countdown': False, 'audible': False, 'push': False, 'blink': False,
                'time': '', 'kind': '', 'road': '', 'jibun': '', 'mane': '',
                'color': '', 'ctrl': '', 'dates': Counter(), 'roads': Counter(),
            }
            groups[gkey] = g
        se = clean(r.get('TFCLGHT_SE')).lstrip('0') or '0'
        if se == '1':
            g['veh'] += 1
        elif se == '2':
            g['ped'] += 1
        else:
            g['other'] += 1
        if yn(r.get('REMNDR_IDCT_YN')): g['countdown'] = True
        if yn(r.get('SOND_SGNGNR_YN')): g['audible'] = True
        if yn(r.get('FNCTNG_SGNGNR_YN')): g['push'] = True
        if yn(r.get('OPRATN_YN')): g['blink'] = True
        t = clean(r.get('SGNASP_TIME'))
        if se == '2' and t:            # 보행등 행의 신호시간을 우선 채택
            g['time'] = t
        elif not g['time'] and t:
            g['time'] = t
        road = clean(r.get('ROAD_ROUTE_NM')) or clean(r.get('RDNMADR'))
        if road:
            g['roads'][road] += 1
        if not g['jibun']:
            g['jibun'] = strip_prefix(r.get('LNMADR'), reg['sido'], reg['sgg'])
        if not g['mane']:
            g['mane'] = clean(r.get('TFCLGHT_MANAGE_NO'))
        if not g['color']:
            g['color'] = clean(r.get('TFCLGHT_COLOR_KND'))
        if not g['ctrl']:
            g['ctrl'] = clean(r.get('SIGNL_CTRL_MTHD'))
        d = clean(r.get('REFERENCE_DATE'))
        if d:
            g['dates'][d] += 1

    n_sg_pts = 0
    for g in groups.values():
        reg = {'code': g['code']}
        b = buckets.get(g['code'])
        if b is None:
            # 버킷이 없는 경우(이론상 없음) 스킵
            continue
        road = g['roads'].most_common(1)[0][0] if g['roads'] else ''
        lat, lon = g['lat'], g['lon']
        key = f'{g["code"]}|{g["mane"]}|{lat:.5f}|{lon:.5f}'
        hid = h6(key, b['sg_used'])
        b['sg_used'].add(hid)
        sid = f'sg-{g["code"]}-{hid}'
        flags = 0
        if g['veh']: flags |= SIG_FLAG_VEHICLE
        if g['ped']: flags |= SIG_FLAG_PED
        if g['audible']: flags |= SIG_FLAG_AUDIBLE
        if g['push']: flags |= SIG_FLAG_PUSH
        if g['countdown']: flags |= SIG_FLAG_COUNTDOWN
        if g['blink']: flags |= SIG_FLAG_BLINK
        ti = time_idx(b, g['time'])
        # [id, lat, lon, roadIdx, jibun, flags, veh, ped, other, timeIdx]
        b['sg'].append([sid, lat, lon, road_idx(b, road), g['jibun'], flags, g['veh'], g['ped'], g['other'], ti])
        for d, n in g['dates'].items():
            b['sg_dates'][d] += n
        n_sg_pts += 1

    # ── index용 통계 + 샤드 저장 ──
    regions = []
    total_cw = 0
    total_sg = 0
    total_ped_cw = 0
    shard_bytes = 0
    generated = datetime.now(KST).isoformat(timespec='seconds')

    # 실시간 API 잠금 데모(시뮬레이션) — 실제 API 연동 전 UI 검증용 1건 (index.demoLocked)

    for code in sorted(buckets.keys()):
        b = buckets[code]
        if not b['cw'] and not b['sg']:
            continue
        lats = [r[1] for r in b['cw']] + [r[1] for r in b['sg']]
        lons = [r[2] for r in b['cw']] + [r[2] for r in b['sg']]
        pad_lat = max(0.004, (max(lats) - min(lats)) * 0.03)
        pad_lon = max(0.004, (max(lons) - min(lons)) * 0.03)
        bbox = [round(max(33.0, min(lats) - pad_lat), 5), round(max(124.0, min(lons) - pad_lon), 5),
                round(min(39.0, max(lats) + pad_lat), 5), round(min(132.5, max(lons) + pad_lon), 5)]
        ped_cw = sum(1 for r in b['cw'] if r[5] & CW_FLAG_PED)
        ped_sg = sum(1 for r in b['sg'] if r[5] & SIG_FLAG_PED)
        cw_date = b['cw_dates'].most_common(1)[0][0] if b['cw_dates'] else ''
        sg_date = b['sg_dates'].most_common(1)[0][0] if b['sg_dates'] else ''
        shard = {
            'code': code, 'sido': b['sido'], 'sigungu': b['sgg'],
            'generatedAt': generated,
            'baseDate': max([x for x in (cw_date, sg_date) if x] or ['']),
            'roads': b['roads'], 'times': b['times'],
            'cw': b['cw'], 'sg': b['sg'],
        }
        fn = f'{code}.json'
        p = shard_dir / fn
        p.write_text(json.dumps(shard, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        sz = p.stat().st_size
        shard_bytes += sz
        total_cw += len(b['cw'])
        total_sg += len(b['sg'])
        total_ped_cw += ped_cw
        regions.append({
            'code': code, 'sido': b['sido'], 'sigungu': b['sgg'],
            'label': f'{SHORT_SIDO.get(b["sido"], b["sido"])} {b["sgg"]}',
            'bbox': bbox,
            'center': [round(sum(lats) / len(lats), 5), round(sum(lons) / len(lons), 5)],
            'cw': len(b['cw']), 'sg': len(b['sg']),
            'ped': ped_cw + ped_sg,
            'total': len(b['cw']) + len(b['sg']),
            'locked': False,
            'shard': f'shards/{fn}',
            'bytes': sz,
            'baseDate': shard['baseDate'],
        })

    # ── 실시간 API 잠금 데모(시뮬레이션) 1건 ──
    # 실제 API 연동 전 UI·잠금 규칙 검증용. 울산광역시 남구(31140) 샤드로 넣어
    # 검색·뷰포트 로딩·잠금 배지·읽기 전용 동작을 실제 흐름 그대로 확인할 수 있게 한다.
    demo_locked = [{
        'id': 'api-ulsan-demo-1',
        'kind': 'signal', 'lat': 35.5384, 'lon': 129.3114,
        'road': '삼산로', 'title': '울산 삼산로 실시간 신호(데모)',
        'source': '행안부 15157604 · 울산 C-ITS (시뮬레이션 데모)',
        'green': 28, 'warn': 6, 'red': 62,
        'demo': True,
    }]
    demo_code = '31140'
    existing_demo = next((r for r in regions if r['code'] == demo_code), None)
    if existing_demo is not None:
        # 같은 시군구 표준데이터가 있으면 샤드를 덮어쓰지 않고 locked 배열만 합친다.
        sp = OUT_DATA / existing_demo['shard']
        sh = json.loads(sp.read_text(encoding='utf-8'))
        sh['locked'] = demo_locked
        old_bytes = existing_demo['bytes']
        sp.write_text(json.dumps(sh, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        new_bytes = sp.stat().st_size
        shard_bytes += new_bytes - old_bytes
        existing_demo['bytes'] = new_bytes
        existing_demo['locked'] = True
        existing_demo['lockedDemo'] = 1
        existing_demo['total'] += 1
        existing_demo['note'] = '표준데이터 + 실시간 API 잠금 데모 1건(시뮬레이션)'
    else:
        demo_shard = {
            'code': demo_code, 'sido': '울산광역시', 'sigungu': '남구',
            'generatedAt': generated, 'baseDate': '2026-12-18',
            'roads': ['삼산로'], 'times': [],
            'cw': [], 'sg': [], 'locked': demo_locked,
            'note': '공식 실시간 API(행안부 15157604·울산 C-ITS) 연동 데모 지점 — 로그인해도 수정 불가',
        }
        dp = shard_dir / f'{demo_code}.json'
        dp.write_text(json.dumps(demo_shard, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        dsz = dp.stat().st_size
        shard_bytes += dsz
        regions.append({
            'code': demo_code, 'sido': '울산광역시', 'sigungu': '남구',
            'label': '울산 남구 (실시간 데모)',
            'bbox': [35.52, 129.28, 35.56, 129.34],
            'center': [35.5384, 129.3114],
            'cw': 0, 'sg': 0, 'ped': 0, 'lockedDemo': 1, 'total': 1,
            'locked': True, 'shard': f'shards/{demo_code}.json', 'bytes': dsz, 'baseDate': '2026-12-18',
            'note': '실시간 API 잠금 데모 1건 (시뮬레이션)',
        })

    # ── 에코시티 레거시 보존 ──
    eco = json.loads(ECO_SRC.read_text(encoding='utf-8'))
    eco_dst = OUT_DATA / 'eco-legacy.json'
    if ECO_SRC.resolve() != eco_dst.resolve():
        shutil.copyfile(ECO_SRC, eco_dst)
    eco_bytes = eco_dst.stat().st_size
    eco_n = len(eco['crosswalks']) + len(eco['signals']) + len(eco['osm']['crosswalks']) + len(eco['osm']['signals'])
    eco_ped = sum(1 for c in eco['crosswalks'] if c.get('ped'))
    eco_region = {
        'code': '52113',   # 전북특별자치도 전주시 덕진구
        'sido': '전북특별자치도', 'sigungu': '전주시 덕진구',
        'label': '전주 에코시티(시범)',
        'bbox': [eco['meta']['bbox']['latMin'], eco['meta']['bbox']['lonMin'],
                 eco['meta']['bbox']['latMax'], eco['meta']['bbox']['lonMax']],
        'center': [eco['meta']['center']['lat'], eco['meta']['center']['lon']],
        'cw': len(eco['crosswalks']), 'sg': len(eco['signals']),
        'osm': len(eco['osm']['crosswalks']) + len(eco['osm']['signals']),
        'ped': eco_ped,
        'total': eco_n,
        'locked': False,
        'legacy': True,
        'shard': 'eco-legacy.json',
        'bytes': eco_bytes,
        'baseDate': '2021-09-30',
        'note': '기존 에코시티 데이터(전북 공식 2021 + OSM 보완 10곳) 그대로 보존 · c-*/s-*/o-* ID 호환',
    }
    # 같은 코드(52113)의 표준데이터가 있으면 병합하지 않고 별도 유지(표준데이터에 전주시는 0건)
    duplicate = [r for r in regions if r['code'] == '52113']
    if duplicate:
        for r in duplicate:
            r['legacy'] = False
        eco_region['code'] = '52113'
        # 표준데이터가 전주에 생기면 별도 코드로 보존
        eco_region['code'] = 'eco'
        eco_region['shard'] = 'eco-legacy.json'
    regions.append(eco_region)
    total_cw += len(eco['crosswalks'])
    total_sg += len(eco['signals'])
    total_ped_cw += eco_ped

    # 울산 데모 잠금 지역(데이터 0건이라도 표시) — 인덱스에 명시
    # (실제로 울산 표준데이터는 0건; 잠금 데모는 index.demoLocked 로 제공)
    regions.sort(key=lambda r: (0 if r.get('legacy') else 1, r['sido'], r['sigungu']))

    sido_map = defaultdict(list)
    for r in regions:
        sido_map[r['sido']].append(r['code'])
    sido_list = []
    for sido in sorted(sido_map.keys(), key=lambda s: SIDO_CODE.get(s, '99')):
        sido_list.append({'code': SIDO_CODE.get(sido, ''), 'name': sido,
                          'short': SHORT_SIDO.get(sido, sido),
                          'sigungu': [r['sigungu'] for r in regions if r['sido'] == sido]})

    sido_cov = []
    for s in sido_list:
        rs = [r for r in regions if r['sido'] == s['name']]
        sido_cov.append({
            'sido': s['name'], 'short': s['short'], 'regions': len(rs),
            'crosswalks': sum(r.get('cw', 0) for r in rs),
            'signalPoints': sum(r.get('sg', 0) for r in rs),
            'items': sum(r.get('total', 0) for r in rs),
        })
    sido_cov.sort(key=lambda x: -x['items'])

    index = {
        'app': '초록불 지도',
        'subtitle': '전국 보행신호 지도',
        'version': 1,
        'generatedAt': generated,
        'data': {
            'crosswalkSource': {'id': '15028201', 'name': '전국횡단보도표준데이터',
                                'portal': 'https://www.data.go.kr/data/15028201/standard.do',
                                'license': '이용허락범위 안내(공공데이터법 자유 이용 · 출처표시 권장)'},
            'signalSource': {'id': '15028198', 'name': '전국신호등표준데이터',
                             'portal': 'https://www.data.go.kr/data/15028198/standard.do',
                             'license': '이용허락범위 안내(공공데이터법 자유 이용 · 출처표시 권장)'},
            'legacySource': {'name': '전북특별자치도 횡단보도·신호등 현황 2021 + OSM 보완',
                             'license': '공공저작물 출처표시·상업적 이용금지(제2유형) / © OpenStreetMap contributors (ODbL)'},
            'note': '표준데이터는 지자체 제출 현황이라 지역별 커버리지 차이가 있습니다(서울 동작구만·부산/대구/전주 0건 등). 에코시티는 기존 2021 전북 자료를 그대로 보존합니다.',
        },
        'totals': {
            'regions': len(regions),
            'crosswalks': total_cw,
            'signalPoints': total_sg,
            'pedestrianSignals': total_ped_cw,
            'items': sum(r.get('total', 0) for r in regions),
            'shards': len([r for r in regions if not r.get('legacy')]),
            'shardBytes': shard_bytes,
            'legacyBytes': eco_bytes,
            'lockedDemo': len(demo_locked),
        },
        'coverageBySido': sido_cov,
        'coverageGaps': {
            'missingSido': ['부산광역시', '대구광역시'],
            'note': '표준데이터는 지자체 제출 현황이라 지역 편차가 큽니다. 부산·대구는 0건, 서울은 동작구만, 전북은 군산·진안·무주 중심이며 전주 에코시티는 기존 전북 2021 자료로 보존합니다.',
        },
        'sido': sido_list,
        'regions': regions,
        'demoLocked': demo_locked,
    }
    (OUT_DATA / 'index.json').write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    idx_bytes = (OUT_DATA / 'index.json').stat().st_size

    # ── Pages 배포용 단일 번들(data.json) 갱신 ──
    # pages.yml 이 _site/ 로 복사하는 4개 파일 중 데이터 파일은 data.json 하나뿐이다.
    try:
        import build_bundle
    except ImportError:
        sys.path.insert(0, str(HERE))
        import build_bundle
    build_bundle.make_bundle(log=log)

    # ── 리포트 ──
    def gz_size(path):
        raw = Path(path).read_bytes()
        return len(gzip.compress(raw, 9))

    std_shards = [(r['bytes'], r['code'], r['label'], OUT_DATA / r['shard'].replace('shards/', 'shards/')) for r in regions if not r.get('legacy')]
    std_shards.sort(reverse=True)
    big = std_shards[0] if std_shards else (0, '', '', None)
    per_sido = []
    for s in sido_list:
        rs = [r for r in regions if r['sido'] == s['name']]
        per_sido.append({
            'sido': s['name'], 'short': s['short'], 'regions': len(rs),
            'crosswalks': sum(r.get('cw', 0) for r in rs),
            'signalPoints': sum(r.get('sg', 0) for r in rs),
            'items': sum(r.get('total', 0) for r in rs),
            'labels': [r['label'] for r in rs],
        })
    per_sido.sort(key=lambda x: -x['items'])
    stats = {
        'generatedAt': generated,
        'downloaded': {'crosswalkRows': len(cw_rows), 'signalRows': len(sg_rows), 'totalRawRows': len(cw_rows) + len(sg_rows)},
        'converted': {
            'crosswalkItems': n_cw, 'signalPoints': n_sg_pts,
            'standardPointsTotal': n_cw + n_sg_pts,
            'ecoLegacyItems': eco_n,
            'appPointsTotal': n_cw + n_sg_pts + eco_n,
            'signalRowsGroupedAway': len(sg_rows) - n_sg_pts,
        },
        'regions': len(regions),
        'shards': len([r for r in regions if not r.get('legacy')]),
        'size': {
            'indexBytes': idx_bytes, 'indexGzipBytes': gz_size(OUT_DATA / 'index.json'),
            'shardBytes': shard_bytes, 'shardGzipBytes': sum(gz_size(p) for p in shard_dir.glob('*.json')),
            'ecoLegacyBytes': eco_bytes, 'ecoLegacyGzipBytes': gz_size(eco_dst),
            'totalBytes': idx_bytes + shard_bytes + eco_bytes,
            'largestShard': {'code': big[1], 'label': big[2], 'rawBytes': big[0],
                             'gzipBytes': gz_size(big[3]) if big[3] else 0},
        },
        'coverageBySido': per_sido,
        'coverageGaps': {
            'wholeSidoMissingInStandard': ['부산광역시', '대구광역시'],
            'note': '전북특별자치도는 군산·진안·무주만 표준데이터에 있고 전주시(에코시티)는 기존 전북 2021 자료로 보존. 서울은 동작구만, 인천은 1개 구, 제주는 1개 시 등 지역 편차 큼.',
        },
        'unmatchedRegions': [{'sido': k[0], 'sgg': k[1], 'rows': v} for k, v in resolver.unmatched.most_common(30)],
        'invalidCoords': {'cw': sum(1 for r in cw_rows if not valid_coord(num(r.get('LATITUDE'), 0), num(r.get('LONGITUDE'), 0))),
                          'sg': sum(1 for r in sg_rows if not valid_coord(num(r.get('LATITUDE'), 0), num(r.get('LONGITUDE'), 0)))},
        'topRegions': sorted([{'code': r['code'], 'label': r['label'], 'cw': r['cw'], 'sg': r['sg']} for r in regions],
                             key=lambda x: x['cw'] + x['sg'], reverse=True)[:12],
    }
    (HERE / 'build_report.json').write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding='utf-8')
    log(json.dumps(stats, ensure_ascii=False, indent=2))

    if not keep_raw and RAW_DIR.exists():
        shutil.rmtree(RAW_DIR)
        log('cleaned raw temp files:', RAW_DIR)
    log(f'done in {time.time() - t0:.1f}s')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--keep-raw', action='store_true')
    args = ap.parse_args()
    build(keep_raw=args.keep_raw)
