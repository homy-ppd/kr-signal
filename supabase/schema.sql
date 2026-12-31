-- ============================================================================
-- 에코시티 보행신호 타이머 · Supabase 스키마
-- ----------------------------------------------------------------------------
-- 실행 방법: Supabase 대시보드 → SQL Editor → New query → 이 파일 전체를 붙여넣고 Run.
-- 여러 번 실행해도 안전하도록(idempotent) 작성했습니다.
--
-- 설계 원칙
--  · 공개 테이블에는 이메일을 절대 저장하지 않습니다. 다른 사용자에게 보이는 건
--    사용자가 고른 닉네임(editor_nick)뿐입니다. (이메일은 auth.users 안에만 있음)
--  · 읽기(SELECT)는 로그인하지 않은 방문자(anon)도 가능합니다.
--  · 쓰기(INSERT/UPDATE)는 로그인한 사용자(authenticated)가 "본인 이름으로" 할 때만 됩니다.
--  · 같은 사용자가 같은 신호를 10초 안에 두 번 저장하면 DB가 거절합니다(도배 방지).
--  · 보정 기록(signal_edits)은 추가만 가능한 append-only 이력입니다.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) 공유 보정 상태 (신호 1개 = 1행)
--    id 예: 'c-6435' (공식 횡단보도), 's-132' (신호등 그룹), 'o-c_8093722267' (OSM 보완)
-- ----------------------------------------------------------------------------
create table if not exists public.signal_states (
  id              text primary key
                  check (char_length(id) between 1 and 64),
  green_sec       int  not null default 30
                  check (green_sec between 5 and 180),
  red_sec         int  not null default 75
                  check (red_sec between 5 and 300),
  warn_sec        int  not null default 9
                  check (warn_sec between 3 and 60),
  -- phase_epoch_ms: phase('green'|'red')가 시작된 시각(Unix epoch, ms).
  -- 이 값과 green_sec·red_sec만 있으면 지금이 어떤 신호인지 언제든 계산할 수 있습니다.
  phase_epoch_ms  bigint not null
                  check (phase_epoch_ms between 1577836800000 and 4102444800000), -- 2020-01-01 ~ 2100-01-01 (ms)
  phase           text not null default 'green'
                  check (phase in ('green', 'red')),
  updated_by      uuid references auth.users(id) on delete set null,
  -- 닉네임만 공개 저장. 1~20자, 이메일 형태(@) 금지.
  editor_nick     text not null
                  check (char_length(btrim(editor_nick)) between 1 and 20
                         and position('@' in editor_nick) = 0),
  updated_at      timestamptz not null default now(),
  -- 몇 명이 이 보정값을 확인했는지 (서로 다른 사용자가 덮어쓸 때마다 +1, 트리거가 관리)
  confirm_count   int  not null default 1
                  check (confirm_count >= 1)
);

comment on table  public.signal_states is '신호별 공유 보정 상태 (신호 1개당 1행, 이메일 저장 금지)';
comment on column public.signal_states.phase_epoch_ms is 'phase(초록/빨강)가 시작된 시각(Unix ms)';
comment on column public.signal_states.confirm_count is '서로 다른 사용자가 확인(덮어쓰기)한 횟수. 트리거가 계산';

-- ----------------------------------------------------------------------------
-- 2) 보정 이력 (append-only) — 마지막 5개를 보여 주고 되돌리기에 사용
-- ----------------------------------------------------------------------------
create table if not exists public.signal_edits (
  edit_id        bigserial primary key,
  signal_id      text not null
                 check (char_length(signal_id) between 1 and 64),
  green_sec      int  not null
                 check (green_sec between 5 and 180),
  red_sec        int  not null
                 check (red_sec between 5 and 300),
  warn_sec       int  not null
                 check (warn_sec between 3 and 60),
  phase_epoch_ms bigint not null
                 check (phase_epoch_ms between 1577836800000 and 4102444800000),
  phase          text not null default 'green'
                 check (phase in ('green', 'red')),
  editor_id      uuid not null references auth.users(id) on delete cascade,
  editor_nick    text not null
                 check (char_length(btrim(editor_nick)) between 1 and 20
                        and position('@' in editor_nick) = 0),
  note           text
                 check (note is null or char_length(note) <= 80),
  created_at     timestamptz not null default now()
);

comment on table public.signal_edits is '신호 보정 이력 (추가만 가능 · 되돌리기용, 이메일 저장 금지)';

create index if not exists signal_edits_signal_created_idx
  on public.signal_edits (signal_id, created_at desc, edit_id desc);

-- 도배 방지 트리거가 "이 사용자가 이 신호에 마지막으로 저장한 시각"을 빨리 찾도록
create index if not exists signal_edits_editor_signal_created_idx
  on public.signal_edits (editor_id, signal_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 3) 트리거 함수
-- ----------------------------------------------------------------------------

-- 3-a) signal_edits: 같은 사용자·같은 신호 10초 제한 + 값 정리
create or replace function public.signal_edits_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_last timestamptz;
  v_wait int;
begin
  -- 서버 시각으로만 기록 (클라이언트가 과거 시각으로 이력을 조작하지 못하게)
  new.created_at := now();

  -- 닉네임/메모 정리
  new.editor_nick := btrim(new.editor_nick);
  if new.note is not null then
    new.note := left(btrim(new.note), 80);
    if new.note = '' then new.note := null; end if;
  end if;

  -- 도배 방지: 같은 사람이 같은 신호를 10초에 한 번만
  select max(created_at) into v_last
    from public.signal_edits
   where editor_id = new.editor_id
     and signal_id = new.signal_id;

  if v_last is not null and v_last > now() - interval '10 seconds' then
    v_wait := greatest(1, ceil(extract(epoch from (v_last + interval '10 seconds' - now())))::int);
    raise exception 'RATE_LIMITED: 같은 신호는 10초에 한 번만 저장할 수 있어요. %초 뒤에 다시 시도해 주세요.', v_wait
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_signal_edits_before_insert on public.signal_edits;
create trigger trg_signal_edits_before_insert
  before insert on public.signal_edits
  for each row execute function public.signal_edits_before_insert();

-- 3-b) signal_states: updated_at·confirm_count 관리 + 직접 쓰기 도배 방지
--     (RPC 저장은 먼저 signal_edits에 이력을 남기므로, 이력 쪽 트리거가 1차 방어,
--      이 트리거는 signal_states를 직접 고치는 경우까지 막는 2차 방어입니다.)
create or replace function public.signal_states_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_wait int;
begin
  new.updated_at := now();
  new.editor_nick := btrim(new.editor_nick);

  if tg_op = 'INSERT' then
    new.confirm_count := 1;
  else
    -- 같은 사람이 10초 안에 또 덮어쓰면 거절 (RPC 경로에서는 이력 트리거가 먼저 걸립니다)
    if old.updated_by is not distinct from new.updated_by
       and old.updated_at > now() - interval '10 seconds' then
      v_wait := greatest(1, ceil(extract(epoch from (old.updated_at + interval '10 seconds' - now())))::int);
      raise exception 'RATE_LIMITED: 같은 신호는 10초에 한 번만 저장할 수 있어요. %초 뒤에 다시 시도해 주세요.', v_wait
        using errcode = 'P0001';
    end if;

    -- confirm_count는 클라이언트가 정하지 못하고 여기서만 바뀝니다.
    if old.updated_by is distinct from new.updated_by then
      new.confirm_count := greatest(coalesce(old.confirm_count, 1), 1) + 1;
    else
      new.confirm_count := greatest(coalesce(old.confirm_count, 1), 1);
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_signal_states_before_write on public.signal_states;
create trigger trg_signal_states_before_write
  before insert or update on public.signal_states
  for each row execute function public.signal_states_before_write();

-- ----------------------------------------------------------------------------
-- 4) Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.signal_states enable row level security;
alter table public.signal_edits  enable row level security;

-- 4-a) 읽기: 누구나 (anon + authenticated). 이메일은 애초에 이 테이블에 없음.
drop policy if exists "signal_states_public_read" on public.signal_states;
create policy "signal_states_public_read"
  on public.signal_states
  for select
  to anon, authenticated
  using (true);

drop policy if exists "signal_edits_public_read" on public.signal_edits;
create policy "signal_edits_public_read"
  on public.signal_edits
  for select
  to anon, authenticated
  using (true);

-- 4-b) 쓰기: 로그인한 사용자가 "본인 이름으로"만
drop policy if exists "signal_states_insert_own" on public.signal_states;
create policy "signal_states_insert_own"
  on public.signal_states
  for insert
  to authenticated
  with check (
    auth.uid() is not null
    and updated_by = auth.uid()
    and green_sec between 5 and 180
    and red_sec between 5 and 300
    and warn_sec between 3 and 60
  );

-- 공유 보정이라 "누구든 로그인한 사람"은 남의 값을 새 값으로 덮어쓸 수 있지만,
-- 덮어쓴 사람이 updated_by에 반드시 자기 uid로 찍혀야 합니다.
drop policy if exists "signal_states_update_signed_in" on public.signal_states;
create policy "signal_states_update_signed_in"
  on public.signal_states
  for update
  to authenticated
  using (auth.uid() is not null)
  with check (
    auth.uid() is not null
    and updated_by = auth.uid()
    and green_sec between 5 and 180
    and red_sec between 5 and 300
    and warn_sec between 3 and 60
  );

drop policy if exists "signal_edits_insert_own" on public.signal_edits;
create policy "signal_edits_insert_own"
  on public.signal_edits
  for insert
  to authenticated
  with check (
    auth.uid() is not null
    and editor_id = auth.uid()
    and green_sec between 5 and 180
    and red_sec between 5 and 300
    and warn_sec between 3 and 60
  );

-- UPDATE/DELETE 정책은 만들지 않음 = 이력은 추가만 가능(수정·삭제 불가).

-- 4-c) 권한 정리 (RLS와 별개로 SQL 권한도 최소화)
revoke all on public.signal_states from anon;
revoke all on public.signal_edits  from anon;
revoke update, delete on public.signal_edits from authenticated;

grant select on public.signal_states to anon, authenticated;
grant select, insert, update on public.signal_states to authenticated;

grant select on public.signal_edits to anon, authenticated;
grant insert on public.signal_edits to authenticated;

grant usage, select on sequence public.signal_edits_edit_id_seq to authenticated;

-- ----------------------------------------------------------------------------
-- 5) 저장 RPC — 이력 남기기 + 상태 덮어쓰기를 한 번에(원자적으로)
--    · security invoker: 위의 RLS가 그대로 적용됩니다.
--    · 앱은 이 함수 하나만 호출하면 됩니다.
-- ----------------------------------------------------------------------------
create or replace function public.save_signal_calibration(
  p_signal_id      text,
  p_green_sec      int,
  p_red_sec        int,
  p_warn_sec       int,
  p_phase_epoch_ms bigint,
  p_phase          text default 'green',
  p_nick           text default null,
  p_note           text default null
)
returns public.signal_states
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_nick  text;
  v_phase text := coalesce(nullif(p_phase, ''), 'green');
  v_state public.signal_states;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = 'P0001';
  end if;

  -- 닉네임: 클라이언트가 보낸 값 → 없으면 가입 때 저장한 메타데이터 → 그래도 없으면 '이웃'
  v_nick := btrim(coalesce(
    nullif(p_nick, ''),
    nullif(auth.jwt() -> 'user_metadata' ->> 'nickname', ''),
    '이웃'
  ));
  if char_length(v_nick) < 1 or char_length(v_nick) > 20 or position('@' in v_nick) > 0 then
    raise exception 'BAD_NICKNAME: 닉네임은 1~20자이며 이메일 주소는 쓸 수 없어요.' using errcode = 'P0001';
  end if;

  if p_signal_id is null or char_length(p_signal_id) not between 1 and 64 then
    raise exception 'BAD_SIGNAL: 신호 id가 올바르지 않아요.' using errcode = 'P0001';
  end if;

  if p_green_sec is null or p_green_sec not between 5 and 180
     or p_red_sec is null or p_red_sec not between 5 and 300
     or p_warn_sec is null or p_warn_sec not between 3 and 60 then
    raise exception 'BAD_RANGE: 초록 5~180초 · 빨강 5~300초 · 점멸 3~60초 범위를 벗어났어요.' using errcode = 'P0001';
  end if;

  if v_phase not in ('green', 'red') then
    raise exception 'BAD_PHASE: phase는 green 또는 red여야 해요.' using errcode = 'P0001';
  end if;

  -- 1) 이력 먼저 (여기서 10초 도배 방지 트리거가 작동)
  insert into public.signal_edits
    (signal_id, green_sec, red_sec, warn_sec, phase_epoch_ms, phase, editor_id, editor_nick, note)
  values
    (p_signal_id, p_green_sec, p_red_sec, p_warn_sec, p_phase_epoch_ms, v_phase, v_uid, v_nick, p_note);

  -- 2) 현재 상태 덮어쓰기 (RLS의 insert/update 정책 통과: updated_by = auth.uid())
  insert into public.signal_states
    (id, green_sec, red_sec, warn_sec, phase_epoch_ms, phase, updated_by, editor_nick, confirm_count)
  values
    (p_signal_id, p_green_sec, p_red_sec, p_warn_sec, p_phase_epoch_ms, v_phase, v_uid, v_nick, 1)
  on conflict (id) do update set
    green_sec      = excluded.green_sec,
    red_sec        = excluded.red_sec,
    warn_sec       = excluded.warn_sec,
    phase_epoch_ms = excluded.phase_epoch_ms,
    phase          = excluded.phase,
    updated_by     = excluded.updated_by,
    editor_nick    = excluded.editor_nick
  returning * into v_state;

  return v_state;
end;
$$;

comment on function public.save_signal_calibration is '보정 저장: signal_edits에 이력 기록 + signal_states 덮어쓰기 (로그인 필요, 10초 도배 방지)';

revoke all on function public.save_signal_calibration(text, int, int, int, bigint, text, text, text) from public, anon;
grant execute on function public.save_signal_calibration(text, int, int, int, bigint, text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6) Supabase Realtime — 두 테이블의 변경을 모든 접속자에게 즉시 전송
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'signal_states'
  ) then
    alter publication supabase_realtime add table public.signal_states;
  end if;

  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'signal_edits'
  ) then
    alter publication supabase_realtime add table public.signal_edits;
  end if;
end $$;

-- UPDATE 이벤트에서도 이전 행 전체를 실시간으로 받을 수 있게 (RLS 필터링에 필요)
alter table public.signal_states replica identity full;
alter table public.signal_edits  replica identity full;

-- ----------------------------------------------------------------------------
-- 7) 확인용 (선택): 아래 주석을 풀고 Run 하면 RLS·트리거·리얼타임 설정을 점검할 수 있어요.
-- ----------------------------------------------------------------------------
-- select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename in ('signal_states','signal_edits');
-- select tablename from pg_publication_tables where pubname = 'supabase_realtime';
-- select tgname from pg_trigger where tgrelid in ('public.signal_states'::regclass, 'public.signal_edits'::regclass) and not tgisinternal;
