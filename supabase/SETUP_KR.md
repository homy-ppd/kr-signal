# 초록불 지도(전국판) — Supabase · 실시간 API 설정 안내

이 앱은 **Supabase 설정이 비어 있으면 자동으로 `로컬 미리보기(내 폰 저장)` 모드**로 동작합니다.
(맞춘 신호·즐겨찾기·제보·문의가 이 기기의 `localStorage`에만 저장됩니다.)

Supabase를 연결할 때는 아래 순서대로 진행하세요. **기존 eco-signal 프로젝트를 쓰건 새 프로젝트를 만들건 SQL 파일은 이 폴더의 것을 그대로 실행하면 됩니다.**

---

## 1) 실행 순서 (Supabase Dashboard → SQL Editor)

| 순서 | 파일 | 내용 |
|---|---|---|
| 1 | `../eco-signal/supabase/schema.sql` (기존 프로젝트면 생략) | `signal_states` · `signal_edits` · RLS · 10초 도배 방지 · `save_signal_calibration` RPC |
| 2 | `lock_api_signals.sql` | **실시간 API 잠금**: `locked_signal_prefixes` / `locked_signal_ids` + `is_signal_locked()` + RPC·트리거·RLS 3중 차단 (`READ_ONLY_API_SIGNAL`) |
| 3 | `../eco-signal/supabase/rate_limit_patch.sql` (선택) | 사용자당 1분 5회 · 1시간 30회 저장 제한 |
| 4 | `kr_features.sql` | `signal_comments`(이메일 비공개·길이/금칙어/전화번호/외부링크 차단 CHECK·15초 도배 방지·`moderation_status`) · `signal_reports`(서로 다른 3명 신고 시 `hidden_pending_review`) · `user_profile_stats` 뷰 · (선택) `support_tickets` |

모든 파일은 여러 번 실행해도 안전(idempotent)합니다.

### 실행 후 꼭 확인할 것
```sql
-- 1) API 잠금 판정
select public.is_signal_locked('api-ulsan-demo-1');   -- true  (실시간 데모)
select public.is_signal_locked('cw-11590-abc123');    -- false (일반 표준데이터)

-- 2) 로그인 세션에서 잠금 신호 저장 시도 → READ_ONLY_API_SIGNAL 오류여야 함
select public.save_signal_calibration('api-ulsan-demo-1', 30, 75, 5, 0);

-- 3) 3명 신고 자동 숨김: 서로 다른 계정으로 signal_reports 3건 insert 후
select comment_id, moderation_status, report_count from public.signal_comments where comment_id = :id;
-- → hidden_pending_review
```

### Auth 설정
- **Authentication → URL Configuration**: Site URL에 새 사이트 주소(예: `https://homy-ppd.github.io/kr-signal/`)와 Redirect URL(`.../kr-signal/**`)을 추가합니다.
- **Confirm email(이메일 인증)**: 켜면 가입 확인 메일이 발송됩니다. **Supabase 기본 SMTP는 시간당 약 2통**만 보낼 수 있으니, 테스트·소규모 운영에서는 끄거나(자동 로그인) 커스텀 SMTP(Resend·Brevo 등)를 연결하세요. 앱은 `session`이 없는 가입 응답을 받으면 “가입 확인 메일을 보냈어요” 안내를 띄웁니다.
- 이메일은 **로그인에만** 쓰이고 공개 테이블(`signal_edits.editor_nick`, `signal_comments.author_nick`, `support_tickets`)에는 저장하지 않습니다. 다른 사람에게 보이는 것은 **닉네임뿐**입니다.
- 무료 프로젝트는 1주 미사용 시 일시정지될 수 있고 백업이 없습니다. `signal_edits`는 주기적으로 오래된 이력을 정리하는 것을 권장합니다.

---

## 2) 정적 사이트에 공개 설정 주입 (GitHub Pages 등)

`index.html`의 자리표시자를 배포 시 치환합니다. **`KAKAO_JS_KEY`는 절대 저장소에 하드코딩하지 마세요.**

| 자리표시자 | 값 | 비고 |
|---|---|---|
| `__KAKAO_JS_KEY__` | Kakao Developers → JavaScript 키 | 도메인에 `https://homy-ppd.github.io` 등록 필요 (`App key`의 JS 키) |
| `<meta name="supabase-url">` | `https://<project>.supabase.co` | 비어 있으면 로컬 미리보기 모드 |
| `<meta name="supabase-anon-key">` | publishable/anon 키 | `service_role` 키는 절대 넣지 않음 |

GitHub Actions 예시(`.github/workflows/pages.yml`):
```yaml
- name: Build static site
  run: |
    python3 - <<'PY'
    import os, pathlib
    p = pathlib.Path('index.html'); s = p.read_text(encoding='utf-8')
    s = s.replace('__KAKAO_JS_KEY__', os.environ['KAKAO_JS_KEY'])
    s = s.replace('<meta name="supabase-url" content="">', f'<meta name="supabase-url" content="{os.environ.get("SUPABASE_URL","")}">')
    s = s.replace('<meta name="supabase-anon-key" content="">', f'<meta name="supabase-anon-key" content="{os.environ.get("SUPABASE_ANON_KEY","")}">')
    p.write_text(s, encoding='utf-8')
    PY
```
빈 값이면 자리표시자가 그대로 남아 앱이 자동으로 **로컬 미리보기(내 폰 저장)** 로 동작합니다.

---

## 3) 실시간 API 잠금 신호 (읽기 전용) 규칙

- 앱은 `signal_id`가 `api-`로 시작하면 1차로 수정 UI를 숨기고, DB는 **RPC(`save_signal_calibration`) → 트리거(`signal_edits`/`signal_states`) → RLS 정책** 3중으로 거절합니다.
- 앱 오류 메시지 `READ_ONLY_API_SIGNAL`은 그대로 안내됩니다.
- **연동 지연 상태**: 클라이언트는 마지막 API 수신 시각이 **45초**를 넘기면 배지를 `실시간 연동` → `연동 지연`으로 낮추고 마지막 수신 값을 흐리게 표시합니다. (`app.js`의 `LOCK_STALE_MS`)
- API 잠금 신호는 `signal_states`에 행을 만들지 않는 것을 권장합니다. 실시간 값은 API 응답 + 클라이언트 계산으로만 표시합니다.
- 울산 C-ITS / 서울 T-Data 등 실시간 데이터는 라이선스가 다릅니다(울산 API 15099676은 제2유형: 상업적 이용금지). 수익화 전에 출처별 라이선스를 분리하세요.

---

## 4) Cloudflare Worker 실시간 프록시 배포 가이드 (3단계 API 키 보호)

`apis.data.go.kr`(행안부 15157604)은 CORS가 열려 있지만, `serviceKey` 노출과 5,000회/일 한도 때문에 **정적 페이지에 키를 넣지 말고 Worker 비밀값으로만** 보관합니다.

### 4-1. Worker 코드 (`worker/rti-proxy.js` 예시)
```js
// wrangler.toml:  name = "kr-signal-rti"  main = "rti-proxy.js"
// vars: RTI_BASE = "https://apis.data.go.kr/B551982/rti"
// secret: wrangler secret put RTI_SERVICE_KEY
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname !== '/rti') return new Response('not found', { status: 404 });
    const type = url.searchParams.get('type') === 'map' ? 'crsrd_map_info' : 'tl_drct_info';
    // 엣지 캐시 5~10초: 모든 사용자가 같은 응답을 공유해 일일 한도(5,000)를 아낀다
    const cache = caches.default;
    const cacheKey = new Request(`https://cache.internal/rti?type=${type}`);
    let res = await cache.match(cacheKey);
    if (!res) {
      const api = `${env.RTI_BASE}/${type}?serviceKey=${encodeURIComponent(env.RTI_SERVICE_KEY)}&type=json&numOfRows=1000&pageNo=1`;
      const upstream = await fetch(api);
      res = new Response(await upstream.text(), {
        status: upstream.status,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=10',
          'access-control-allow-origin': 'https://homy-ppd.github.io',
        },
      });
      await cache.put(cacheKey, res.clone());
    }
    return res;
  },
};
```
- Cron Trigger(1분)로 `/rti?type=live`를 호출해 KV에 스냅샷을 저장하면 하루 **1,440회**로 울산 399개 교차로 전량을 1회 호출(`numOfRows=1000`)로 채울 수 있습니다(개발계정 한도 5,000/일의 29%).
- 서울 T-Data(일 1,000회 · CORS 불가)는 교차로별 on-demand + 10초 캐시만 사용합니다(상시 폴링 금지).

### 4-2. 배포
```bash
npm i -g wrangler
wrangler login
wrangler init kr-signal-rti
wrangler secret put RTI_SERVICE_KEY     # data.go.kr serviceKey (인코딩 전 원본)
wrangler deploy
```
배포 후 `https://kr-signal-rti.<subdomain>.workers.dev/rti?type=live` 응답을 확인하고, 앱에서는 공개 URL만 사용합니다.

### 4-3. 앱 연결(향후)
- 앱의 `parseShard()`는 이미 `locked` 항목(`id: api-*`)을 읽습니다. Worker 스냅샷을 `data/shards/31140.json`의 `locked[]`에 주기적으로 반영하거나 클라이언트에서 fetch한 응답으로 갱신하면, 잠금 UI·연동 지연 규칙은 수정 없이 그대로 동작합니다.

---

## 5) 참고 — 클라이언트 모더레이션 규칙 요약

`app.js`의 `moderateText()` / `kr_features.sql`의 CHECK가 같은 규칙을 씁니다.
- 길이: 제보 2~80자 · 문의 3~120자 · 닉네임 1~12자(DB 20자)
- 욕설·비속어, 전화번호(`010-1234-5678` 등), 이메일, 외부 링크(`http`·`https`·`www.`·`bit.ly`·`t.co`·일반 도메인), 운영자·공공기관 사칭, 광고·스팸
- 15초 도배 방지(같은 사용자·같은 교차로)
- AI 2차 필터: 클라이언트 `aiSecondFilter()` 훅 → 서버 Edge Function/Worker에서 판정 시 삭제 대신 `moderation_status = 'hidden_pending_review'`
- 신고 3명 누적 → 자동 `hidden_pending_review` (`signal_reports_after_insert` 트리거)
