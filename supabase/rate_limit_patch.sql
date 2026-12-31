-- ============================================================================
-- 에코시티 보행신호 타이머 · 사용자당 저장 요청 제한 패치 (선택 적용 · 승인 후 실행)
-- ----------------------------------------------------------------------------
-- 목적: 같은 로그인 사용자가 짧은 시간에 보정을 너무 많이 저장하지 못하게 막는다.
--   · 1분에 최대 5회
--   · 1시간에 최대 30회
--   (기존의 "같은 신호는 10초에 한 번" 규칙은 schema.sql의 signal_edits_before_insert
--    트리거가 그대로 담당합니다. 이 파일은 그 규칙을 바꾸지 않고 사용자 단위 제한만 더합니다.)
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → New query → 이 파일 전체를 붙여넣고 Run.
--   · 여러 번 실행해도 안전하도록(idempotent) 작성했습니다.
--   · 앱 코드는 이 패치 없이도 지금과 똑같이 동작합니다. (클라이언트 쪽 "기본 금칙어" 점검은
--     app.js에서 하고, DB 제한은 이 파일을 실행한 뒤부터 효력이 생깁니다.)
--   · 앱(app.js)은 RATE_LIMITED로 시작하는 오류 메시지를 토스트로 그대로 보여 줍니다.
--
-- 되돌리기(적용을 취소하고 싶을 때):
--   drop trigger if exists trg_signal_edits_rate_limit on public.signal_edits;
--   drop function if exists public.signal_edits_rate_limit();
--   drop index if exists public.signal_edits_editor_created_idx;
-- ============================================================================

-- 사용자별 최근 저장 시각 조회를 빠르게 (editor_id + created_at)
create index if not exists signal_edits_editor_created_idx
  on public.signal_edits (editor_id, created_at desc);

-- 1분 5회 · 1시간 30회 제한 트리거 함수
create or replace function public.signal_edits_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_min_cnt  int;
  v_hour_cnt int;
  v_oldest   timestamptz;
  v_wait     int;
begin
  -- 1분에 5회
  select count(*) into v_min_cnt
    from public.signal_edits
   where editor_id = new.editor_id
     and created_at > now() - interval '1 minute';

  if v_min_cnt >= 5 then
    select min(created_at) into v_oldest
      from public.signal_edits
     where editor_id = new.editor_id
       and created_at > now() - interval '1 minute';
    v_wait := greatest(1, ceil(extract(epoch from (v_oldest + interval '1 minute' - now())))::int);
    raise exception 'RATE_LIMITED: 짧은 시간에 너무 많이 저장했어요. 1분에 5번까지 저장할 수 있고, %초 뒤에 다시 시도해 주세요.', v_wait
      using errcode = 'P0001';
  end if;

  -- 1시간에 30회
  select count(*) into v_hour_cnt
    from public.signal_edits
   where editor_id = new.editor_id
     and created_at > now() - interval '1 hour';

  if v_hour_cnt >= 30 then
    select min(created_at) into v_oldest
      from public.signal_edits
     where editor_id = new.editor_id
       and created_at > now() - interval '1 hour';
    v_wait := greatest(1, ceil(extract(epoch from (v_oldest + interval '1 hour' - now())))::int);
    raise exception 'RATE_LIMITED: 한 시간에 30번까지 저장할 수 있어요. %초 뒤에 다시 시도해 주세요.', v_wait
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

comment on function public.signal_edits_rate_limit is '사용자당 보정 저장 제한: 1분 5회 · 1시간 30회 (signal_edits before insert)';

drop trigger if exists trg_signal_edits_rate_limit on public.signal_edits;
create trigger trg_signal_edits_rate_limit
  before insert on public.signal_edits
  for each row execute function public.signal_edits_rate_limit();

-- 확인용 (선택): 적용 후 아래 주석을 풀고 Run
-- select tgname from pg_trigger where tgrelid = 'public.signal_edits'::regclass and not tgisinternal;
-- select indexname from pg_indexes where schemaname = 'public' and tablename = 'signal_edits';
