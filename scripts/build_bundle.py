#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
초록불 지도 · GitHub Pages 배포용 단일 데이터 번들 생성기.

배포 워크플로(.github/workflows/pages.yml)는 저장소 루트의
index.html · app.js · styles.css · data.json 4개 파일만 _site/ 로 복사한다.
(워크플로는 수정하지 않는다.) 그래서 data/ 폴더(index.json · eco-legacy.json ·
shards/*.json)는 그대로는 라이브에 올라가지 않으므로, 세 가지를 하나로 묶은
data.json 을 저장소 루트에 만든다. app.js 는 부팅 때 이 data.json 하나만 받아
index 는 화면 구성에, shards 는 지역 샤드가 화면에 들어올 때 꺼내 쓴다.

  data.json = {
    "app": "초록불 지도", "bundleVersion": 1, "generatedAt": "<index.generatedAt>",
    "index":  <data/index.json>,
    "shards": { "eco-legacy.json": <data/eco-legacy.json>,
                "shards/11590.json": <data/shards/11590.json>, ... }
  }

원문 파일 텍스트를 그대로 이어 붙여(숫자 표기 손실 0) 만든 뒤, 다시 파싱해
유효성을 확인한다.  data/ 원본은 그대로 남는다.

사용법:
  python3 scripts/build_bundle.py
"""
import gzip
import json
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent                      # web-apps/eco-signal
DATA = ROOT / 'data'
OUT = ROOT / 'data.json'                # pages.yml 이 _site/ 로 복사하는 파일


def _read_text(p: Path) -> str:
    return p.read_text(encoding='utf-8').strip()


def make_bundle(data_dir=DATA, out=OUT, log=print):
    data_dir = Path(data_dir)
    out = Path(out)
    idx_text = _read_text(data_dir / 'index.json')
    idx = json.loads(idx_text)
    regions = idx.get('regions') or []

    parts, seen = [], set()
    for r in regions:
        key = r['shard']
        if key in seen:
            continue
        seen.add(key)
        p = data_dir / key
        if not p.is_file():
            raise SystemExit('[bundle] index.json 이 가리키는 샤드 파일이 없습니다: %s' % p)
        parts.append((key, _read_text(p)))
    # index.json 이 참조하지 않는 여분 샤드가 있으면 빠짐없이 함께 넣는다.
    for p in sorted((data_dir / 'shards').glob('*.json')):
        key = 'shards/' + p.name
        if key not in seen:
            seen.add(key)
            parts.append((key, _read_text(p)))

    head = ('{"app":' + json.dumps(idx.get('app', '초록불 지도'), ensure_ascii=False)
            + ',"bundleVersion":1,"generatedAt":' + json.dumps(idx.get('generatedAt', ''), ensure_ascii=False)
            + ',"index":')
    chunks = [head, idx_text, ',"shards":{']
    for i, (key, text) in enumerate(parts):
        if i:
            chunks.append(',')
        chunks.append(json.dumps(key, ensure_ascii=False))
        chunks.append(':')
        chunks.append(text)
    chunks.append('}}')
    bundle_text = ''.join(chunks)

    chk = json.loads(bundle_text)          # 유효하지 않으면 여기서 ValueError
    if len(chk.get('shards', {})) != len(parts):
        raise SystemExit('[bundle] shard 개수가 맞지 않습니다')

    tmp = out.with_name(out.name + '.tmp')
    tmp.write_text(bundle_text, encoding='utf-8')
    os.replace(tmp, out)

    size = out.stat().st_size
    gz = len(gzip.compress(bundle_text.encode('utf-8'), 9))
    info = {'file': out.name, 'bytes': size, 'gzipBytes': gz, 'shards': len(parts), 'regions': len(regions)}
    log('[bundle] %s  %s bytes (gzip %s) · shards %d · regions %d'
        % (out.name, format(size, ','), format(gz, ','), len(parts), len(regions)))
    return info


if __name__ == '__main__':
    make_bundle()
