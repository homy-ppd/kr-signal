-- ============================================================================
-- 초록불 지도(전국판) · 확장 기능 SQL 패키지
--   ① signal_comments  : 교차로 한 줄 현장 제보 (이메일 비공개 · 길이/금칙어/
--                         전화번호/외부링크 차단 CHECK · 15초 도배 방지 · moderation_status)
--   ② signal_reports   : 제보 신고 (서로 다른 3명 누적 시 자동 hidden_pending_review)
--   ③ user_profile_stats : 프로필 통계 뷰
--   ④ support_tickets  : (선택) AI 도우미 '오류·수정 문의' 접수 티켓
--
-- 실행 순서: schema.sql → lock_api_signals.sql → (rate_limit_patch.sql) → kr_features.sql
--   · 여러 번 실행해도 안전(idempotent)합니다. Supabase SQL Editor 에 전체 붙여넣고 Run.
--   · 이메일은 signal_comments / signal_reports / support_tickets 어디에도 저장하지
--     않습니다(작성자 식별은 auth.users uuid만). 다른 사용자에게 보이는 것은 닉네임뿐.
--   · AI 2차 모더레이션은 행을 "삭제"하지 않고 moderation_status 를
--     'hidden_pending_review' 로 바꿔 숨김(검토 대기) 처리합니다.
-- ============================================================================

-- ① 한 줄 제보 ---------------------------------------------------------------
create table if not exists public.signal_comments (
  comment_id         bigserial primary key,
  signal_id          text not null check (char_length(signal_id) between 1 and 64),
  author_id          uuid not null references auth.users(id) on delete cascade,
  author_nick        text not null check (
                       char_length(btrim(author_nick)) between 1 and 20
                       and author_nick !~* '@'
                       and author_nick !~* '(https?://|www\.|bit\.ly|t\.co)'
                     ),
  body               text not null check (
                       char_length(btrim(body)) between 2 and 80
                       -- 욕설·비속어
                       and body !~* '(시발|씨발|씨팔|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|개새끼|개새|좆|존나|조낸|염병|fuck|shit|bitch)'
                       -- 전화번호 (010-1234-5678, 010.1234.5678, 01012345678 등)
                       and body !~* '01[016789][[:space:].-]?[0-9]{3,4}[[:space:].-]?[0-9]{4}'
                       and body !~* '(^|[^0-9])[0-9]{2,3}[[:space:].-][0-9]{3,4}[[:space:].-][0-9]{4}'
                       -- 이메일
                       and body !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
                       -- 외부 링크 (http/https/www/단축 도메인/일반 도메인)
                       and body !~* '(https?://|www\.|bit\.ly|t\.co|tinyurl|goo\.gl|url\.kr|\.(com|net|org|ly|me|io|gg)([^A-Za-z]|$))'
                       -- 운영자·공공기관 사칭
                       and body !~* '(관리자|운영자|운영팀|경찰|공무원|구청장|시장|교통경찰|초록불[[:space:]]?지도[[:space:]]?운영)'
                     ),
  moderation_status  text not null default 'visible'
                     check (moderation_status in ('visible', 'hidden_pending_review', 'removed')),
  report_count       int not null default 0,
  created_at         timestamptz not null default now()
);

create index if not exists signal_comments_signal_created_idx
  on public.signal_comments (signal_id, created_at desc);
create index if not exists signal_comments_author_created_idx
  on public.signal_comments (author_id, created_at desc);

-- 15초 도배 방지 + 서버 시각 강제 + 닉네임/본문 정리
create or replace function public.signal_comments_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_last timestamptz;
  v_wait int;
begin
  new.created_at := now();
  new.author_nick := left(btrim(new.author_nick), 20);
  new.body := left(btrim(new.body), 80);
  new.moderation_status := 'visible';
  new.report_count := 0;

  -- 같은 사람이 같은 교차로에 15초 안에 두 번 → 거절
  select max(created_at) into v_last
    from public.signal_comments
   where author_id = new.author_id and signal_id = new.signal_id;

  if v_last is not null and v_last > now() - interval '15 seconds' then
    v_wait := greatest(1, ceil(extract(epoch from (v_last + interval '15 seconds' - now())))::int);
    raise exception 'RATE_LIMITED: 같은 교차로에는 15초에 한 번만 제보할 수 있어요. %초 뒤에 다시 시도해 주세요.', v_wait
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_signal_comments_before_insert on public.signal_comments;
create trigger trg_signal_comments_before_insert
  before insert on public.signal_comments
  for each row execute function public.signal_comments_before_insert();

-- RLS: 보이는(visible) 제보만 누구나 읽기, 쓰기는 로그인한 본인만
alter table public.signal_comments enable row level security;

drop policy if exists "signal_comments_public_read" on public.signal_comments;
create policy "signal_comments_public_read"
  on public.signal_comments for select to anon, authenticated
  using (moderation_status = 'visible');

drop policy if exists "signal_comments_insert_own" on public.signal_comments;
create policy "signal_comments_insert_own"
  on public.signal_comments for insert to authenticated
  with check (
    auth.uid() is not null
    and author_id = auth.uid()
    and moderation_status = 'visible'
    and char_length(btrim(body)) between 2 and 80
  );

drop policy if exists "signal_comments_select_own" on public.signal_comments;
create policy "signal_comments_select_own"
  on public.signal_comments for select to authenticated
  using (author_id = auth.uid());

revoke all on public.signal_comments from anon, authenticated;
grant select on public.signal_comments to anon, authenticated;
grant insert on public.signal_comments to authenticated;
grant usage, select on sequence public.signal_comments_comment_id_seq to authenticated;
-- UPDATE/DELETE 정책 없음 = 사용자는 숨김/수정 불가. AI·신고 트리거(security definer)와 대시보드만 변경.

-- ② 신고 -----------------------------------------------------------------------
create table if not exists public.signal_reports (
  report_id     bigserial primary key,
  comment_id    bigint references public.signal_comments(comment_id) on delete cascade,
  signal_id     text not null check (char_length(signal_id) between 1 and 64),
  reporter_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason        text check (reason is null or char_length(reason) <= 200),
  created_at    timestamptz not null default now(),
  unique (comment_id, reporter_id)
);

create index if not exists signal_reports_comment_idx
  on public.signal_reports (comment_id, reporter_id);

-- 서로 다른 3명이 같은 제보를 신고하면 자동으로 숨김(검토 대기)
create or replace function public.signal_reports_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cnt int;
begin
  new.reporter_id := coalesce(new.reporter_id, auth.uid());
  if new.comment_id is not null then
    select count(distinct reporter_id) into v_cnt
      from public.signal_reports
     where comment_id = new.comment_id;
    update public.signal_comments
       set report_count = v_cnt,
           moderation_status = case
             when v_cnt >= 3 and moderation_status = 'visible' then 'hidden_pending_review'
             else moderation_status
           end
     where comment_id = new.comment_id;
  end if;
  return new;
end;
$$;

-- BEFORE INSERT: reporter_id 강제 + created_at 서버 시각
create or replace function public.signal_reports_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.reporter_id := auth.uid();
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists trg_signal_reports_before_insert on public.signal_reports;
create trigger trg_signal_reports_before_insert
  before insert on public.signal_reports
  for each row execute function public.signal_reports_before_insert();

drop trigger if exists trg_signal_reports_after_insert on public.signal_reports;
create trigger trg_signal_reports_after_insert
  after insert on public.signal_reports
  for each row execute function public.signal_reports_after_insert();

alter table public.signal_reports enable row level security;

drop policy if exists "signal_reports_insert_own" on public.signal_reports;
create policy "signal_reports_insert_own"
  on public.signal_reports for insert to authenticated
  with check (auth.uid() is not null and reporter_id = auth.uid());

drop policy if exists "signal_reports_select_own" on public.signal_reports;
create policy "signal_reports_select_own"
  on public.signal_reports for select to authenticated
  using (reporter_id = auth.uid());

revoke all on public.signal_reports from anon, authenticated;
grant insert on public.signal_reports to authenticated;
grant select on public.signal_reports to authenticated;
grant usage, select on sequence public.signal_reports_report_id_seq to authenticated;

-- ③ 프로필 통계 뷰 -------------------------------------------------------------
--    프로필 모달의 "내가 맞춘 신호 수 · 제보 수 · 최근 기여"를 서버에서 집계.
--    security_invoker: 원 테이블의 RLS를 그대로 따릅니다. (이메일 컬럼 없음)
create or replace view public.user_profile_stats
with (security_invoker = true) as
with e as (
  select editor_id as user_id,
         count(*)::int as calibration_edits,
         count(distinct signal_id)::int as signals_calibrated,
         max(created_at) as last_edit_at
    from public.signal_edits
   group by editor_id
),
c as (
  select author_id as user_id,
         count(*) filter (where moderation_status = 'visible')::int as comments,
         max(created_at) as last_comment_at
    from public.signal_comments
   group by author_id
),
r as (
  select reporter_id as user_id,
         count(*)::int as reports_sent
    from public.signal_reports
   group by reporter_id
)
select coalesce(e.user_id, c.user_id, r.user_id) as user_id,
       coalesce(e.calibration_edits, 0) as calibration_edits,
       coalesce(e.signals_calibrated, 0) as signals_calibrated,
       coalesce(c.comments, 0) as comments,
       coalesce(r.reports_sent, 0) as reports_sent,
       greatest(e.last_edit_at, c.last_comment_at) as last_active_at
  from e
  full join c on c.user_id = e.user_id
  full join r on r.user_id = coalesce(e.user_id, c.user_id);

grant select on public.user_profile_stats to authenticated;

comment on view public.user_profile_stats is '프로필 통계: 사용자별 보정 수·맞춘 신호 수·제보 수·신고 수 (이메일 비공개)';

-- ④ (선택) 오류·수정 문의 티켓 ---------------------------------------------------
--    앱의 AI 도우미 '오류·수정 문의' 폼은 지금 로컬 접수 번호(KR-YYYYMMDD-XXXX)를
--    발급해 localStorage에 저장합니다. Supabase가 연결되면 이 테이블로 전송하도록
--    app.js 의 submitTicket() 안 TODO 지점에서 insert 하면 됩니다.
create table if not exists public.support_tickets (
  ticket_no    text primary key check (ticket_no ~ '^KR-[0-9]{8}-[A-Z0-9]{4}$'),
  user_id      uuid references auth.users(id) on delete set null,
  ticket_type  text not null check (ticket_type in (
                 '신호 위치·누락', '시간 오차', 'API 잠금 신호 오류', '댓글·악용 신고', '기능 건의'
               )),
  description  text not null check (
                 char_length(btrim(description)) between 3 and 120
                 and description !~* '01[016789][[:space:].-]?[0-9]{3,4}[[:space:].-]?[0-9]{4}'
                 and description !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
                 and description !~* '(https?://|www\.|bit\.ly|t\.co|tinyurl)'
               ),
  signal_id    text,
  region       text,
  status       text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'closed')),
  created_at   timestamptz not null default now()
);

alter table public.support_tickets enable row level security;

drop policy if exists "support_tickets_insert_own" on public.support_tickets;
create policy "support_tickets_insert_own"
  on public.support_tickets for insert to authenticated
  with check (auth.uid() is not null and user_id = auth.uid());

drop policy if exists "support_tickets_select_own" on public.support_tickets;
create policy "support_tickets_select_own"
  on public.support_tickets for select to authenticated
  using (user_id = auth.uid());

revoke all on public.support_tickets from anon, authenticated;
grant insert, select on public.support_tickets to authenticated;

-- ⑤ AI 2차 모더레이션 훅(참고) ---------------------------------------------------
-- Edge Function / Cloudflare Worker 가 판정한 제보를 "삭제"하지 않고 숨김 처리:
--   update public.signal_comments
--      set moderation_status = 'hidden_pending_review'
--    where comment_id = :comment_id;
-- (service_role 키로만 실행; 앱 클라이언트에는 노출하지 않습니다.)

-- 검증용(참고)
-- select * from public.user_profile_stats limit 5;
-- select signal_id, body, moderation_status from public.signal_comments order by created_at desc limit 5;
