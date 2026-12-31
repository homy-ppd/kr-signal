# Supabase 연결 3단계 (에코시티 보행신호 타이머)

> 로그인과 실시간 공유를 켜는 데 필요한 것은 **딱 세 가지**예요.
> 무료 플랜으로 충분하고, 신용카드 등록은 필요 없어요.

## 1단계 · 프로젝트 만들고 `schema.sql` 실행

1. <https://supabase.com> 에서 **New project** → 이름 `eco-signal`, 리전 **Northeast Asia (Seoul)**, DB 비밀번호는 따로 저장해 두기.
2. 프로젝트가 열리면 왼쪽 **SQL Editor** → **New query**.
3. 이 폴더의 [`schema.sql`](./schema.sql) 파일 내용을 **통째로 붙여넣고** 오른쪽 아래 **Run** (또는 Ctrl/Cmd + Enter).
   - `Success. No rows returned` 가 나오면 OK.
   - 테이블 2개(`signal_states`, `signal_edits`), RLS 정책, 10초 도배 방지 트리거, 저장 함수(`save_signal_calibration`), Realtime 게시가 한 번에 만들어져요.

## 2단계 · 이메일 로그인 켜기 (Authentication)

1. 왼쪽 **Authentication → Sign In / Providers** → **Email** 이 켜져 있는지 확인.
2. **Confirm email(이메일 인증)** 은 취향대로:
   - **끄기** → 가입하면 바로 로그인돼요. (가장 간단)
   - **켜기** → 가입 시 확인 메일의 링크를 눌러야 로그인이 돼요.
3. 왼쪽 **Authentication → URL Configuration** → **Site URL** (또는 Redirect URLs)에
   `https://homy-ppd.github.io/eco-signal/` 를 넣어 주세요.
   (이메일 확인 링크가 이 주소로 돌아옵니다.)

## 3단계 · URL·anon 키 복사해서 GitHub에 넣기

1. 왼쪽 맨 아래 **Project Settings → API** (또는 **Data API**)에서 두 값을 복사:
   - **Project URL** — `https://xxxxxxxx.supabase.co` (이 프로젝트의 `__SUPABASE_URL__` 자리로 들어감)
   - **anon public** 키 — 긴 문자열 하나 (이 프로젝트의 `__SUPABASE_ANON_KEY__` 자리로 들어감)
   - ⚠️ **`service_role` 키는 절대 넣지 마세요.** 그 키는 RLS를 무시하는 관리자 열쇠예요. anon 키는 공개돼도 안전하도록 RLS로 막아 두었습니다.
2. GitHub 저장소 `homy-ppd/eco-signal` → **Settings → Secrets and variables → Actions** → **New repository secret** 로 두 개 추가:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
3. `main`에 배포되면 `.github/workflows/pages.yml` 이 위 값을 `index.html`의 `__SUPABASE_URL__` · `__SUPABASE_ANON_KEY__` 자리에 자동으로 바꿔 넣어요. (값이 없으면 로그인 없이 "내 폰에만 저장" 모드로 배포됩니다.)

---

## 잘 됐는지 확인

- 사이트를 열고 오른쪽 위 **로그인** → **회원가입** (닉네임 + 이메일 + 비밀번호 6자 이상) → 가입되면 상단에 `🌱 닉네임` 배지와 `로그아웃` 버튼이 보여요.
- 지도에서 보행신호를 하나 누르고 → **신호 조정** → **지금 초록 시작** → 토스트가 뜨고 **보정 기록** 탭에 방금 기록이 보임.
- 다른 폰(또는 시크릿 창)으로 같은 신호를 열어 두면, 저장하는 순간 `방금 ○○님이 ○○ 신호를 맞췄어요` 토스트와 함께 초가 바뀜.
- Supabase 대시보드 → **Table Editor** 에서 `signal_states` · `signal_edits` 에 행이 쌓였는지 확인.

## 자주 걸리는 것

| 증상 | 원인 / 해결 |
| --- | --- |
| 로그인 모달에 "아직 클라우드 로그인이 설정되지 않았어요" | `SUPABASE_URL` / `SUPABASE_ANON_KEY` 시크릿이 없거나 아직 배포 전. 3단계 후 다시 배포. |
| `User already registered` / 이미 가입된 이메일 | 로그인 탭에서 로그인하거나, 비밀번호를 대시보드 Authentication → Users에서 재설정. |
| 가입했는데 이메일 인증 안내만 나옴 | Confirm email이 켜져 있음. 메일함의 링크를 누르거나 2단계에서 끄기. |
| "같은 신호는 10초에 한 번만 저장할 수 있어요" | 정상(도배 방지). 10초 뒤 다시. |
| 다른 사람 화면에 바로 안 보임 | Supabase → Database → Publications 에서 `supabase_realtime` 에 두 테이블이 들어 있는지 확인 (`schema.sql` 재실행으로 해결). |
| 이메일이 다른 사람에게 보이나요? | 아니요. 공개 테이블에는 **닉네임만** 저장되고 이메일은 `auth.users`(본인만 접근)에만 있어요. |
