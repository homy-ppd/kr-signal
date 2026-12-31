-- ============================================================================
-- 초록불 지도(전국판) · 실시간 API 연동 신호 "수정 금지" 잠금 패키지
-- ----------------------------------------------------------------------------
-- 대상: 기존 eco-signal Supabase 프로젝트(스키마 공유) 또는 새 프로젝트에
--       schema.sql 적용 후 이 파일을 실행합니다. (여러 번 실행해도 안전 = idempotent)
--
-- 규칙
--   · signal_id 가 `api-` 접두사(예: api-ulsan-…, api-seoul-…)이거나
--     locked_signal_ids 에 등록되면 "공식 실시간 API 연동 신호"로 본다.
--   · 이런 신호는 로그인한 사용자라도 수정할 수 없다 (읽기 전용).
--   · DB 3중 차단: ① RPC(save_signal_calibration) ② 트리거(signal_edits /
--     signal_states) ③ RLS(signal_states·signal_edits insert/update 정책).
--   · 앱은 오류 코드 READ_ONLY_API_SIGNAL 을 안내 토스트로 보여 준다.
--   · API 잠금 신호는 signal_states 에 행 자체를 만들지 않는 것을 권장한다.
--
-- 참고: 기존 rate_limit_patch.sql 과 함께 적용해도 됩니다. 잠금 검사가 먼저
--       실행되도록 함수 맨 앞에 넣었습니다.
-- 되돌리기(잠금만 해제):
--   drop function if exists public.is_signal_locked(text);
--   drop table if exists public.locked_signal_ids;
--   drop table if exists public.locked_signal_prefixes;
--   (그 뒤 schema.sql 의 트리거 함수·정책·RPC 를 다시 실행)
-- ============================================================================

-- 1) 잠금 소스(접두사) + 개별 ID 예외 테이블 --------------------------------
create table if not exists public.locked_signal_prefixes (
  prefix      text primary key,
  source      text not null,
  reason      text not null default '공식 실시간 API 연동 신호 · 수동 보정 금지',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.locked_signal_ids (
  id          text primary key,
  source      text not null,
  reason      text not null default '공식 실시간 API 연동 신호 · 수동 보정 금지',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

alter table public.locked_signal_prefixes enable row level security;
alter table public.locked_signal_ids      enable row level security;

-- 읽기만 공개(누구나). INSERT/UPDATE/DELETE 정책 없음 = 대시보드/service_role 만 변경 가능.
drop policy if exists "locked_prefix_public_read" on public.locked_signal_prefixes;
create policy "locked_prefix_public_read"
  on public.locked_signal_prefixes for select to anon, authenticated using (true);

drop policy if exists "locked_ids_public_read" on public.locked_signal_ids;
create policy "locked_ids_public_read"
  on public.locked_signal_ids for select to anon, authenticated using (true);

revoke all on public.locked_signal_prefixes from anon, authenticated;
revoke all on public.locked_signal_ids      from anon, authenticated;
grant select on public.locked_signal_prefixes to anon, authenticated;
grant select on public.locked_signal_ids      to anon, authenticated;

-- 2) 판정 함수 ----------------------------------------------------------------
create or replace function public.is_signal_locked(p_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_id is not null
    and (
      exists (
        select 1 from public.locked_signal_prefixes p
         where p.active
           and left(p_id, char_length(p.prefix)) = p.prefix
      )
      or exists (
        select 1 from public.locked_signal_ids i
         where i.active and i.id = p_id
      )
      or p_id like 'api-%'
    );
$$;

comment on function public.is_signal_locked(text) is
  '실시간 API 연동(잠금) 신호 판정: api- 접두사 · locked_signal_prefixes · locked_signal_ids';
grant execute on function public.is_signal_locked(text) to anon, authenticated;

-- 3) 시드 --------------------------------------------------------------------
insert into public.locked_signal_prefixes(prefix, source) values
  ('api-ulsan-',      '행안부 15157604 실시간 신호잔여시간(울산 C-ITS)'),
  ('api-seoul-',      '서울 T-Data V2X 실시간 신호'),
  ('api-gyeongchal-', '경찰청 15159340 TOD(인천·대전·대구)'),
  ('api-',            '공식 실시간 API 연동 신호(전체 접두사)')
on conflict (prefix) do nothing;

-- 예시: 개별 에코시티 신호를 나중에 공식 API와 매핑할 때
-- insert into public.locked_signal_ids(id, source) values ('c-6435', '울산 C-ITS 매핑')
-- on conflict (id) do nothing;

-- 4) 트리거 1차 차단 ----------------------------------------------------------
-- 4-a) signal_edits: 기존 10초 제한 + 값 정리 로직 유지 + 잠금 검사 추가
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
  if public.is_signal_locked(new.signal_id) then
    raise exception 'READ_ONLY_API_SIGNAL: 공식 실시간 API 연동 신호는 직접 보정할 수 없어요.'
      using errcode = 'P0001';
  end if;

  new.created_at := now();
  new.editor_nick := btrim(new.editor_nick);
  if new.note is not null then
    new.note := left(btrim(new.note), 80);
    if new.note = '' then new.note := null; end if;
  end if;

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

-- 4-b) signal_states: 기존 로직 유지 + 잠금 검사 추가
create or replace function public.signal_states_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_wait int;
  v_id   text;
begin
  v_id := case when tg_op = 'INSERT' then new.id else old.id end;
  if public.is_signal_locked(v_id) or public.is_signal_locked(new.id) then
    raise exception 'READ_ONLY_API_SIGNAL: 공식 실시간 API 연동 신호는 직접 보정할 수 없어요.'
      using errcode = 'P0001';
  end if;

  new.updated_at := now();
  new.editor_nick := btrim(new.editor_nick);

  if tg_op = 'INSERT' then
    new.confirm_count := 1;
  else
    if old.updated_by is not distinct from new.updated_by
       and old.updated_at > now() - interval '10 seconds' then
      v_wait := greatest(1, ceil(extract(epoch from (old.updated_at + interval '10 seconds' - now())))::int);
      raise exception 'RATE_LIMITED: 같은 신호는 10초에 한 번만 저장할 수 있어요. %초 뒤에 다시 시도해 주세요.', v_wait
        using errcode = 'P0001';
    end if;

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

-- 5) RLS 3차 차단 (방어심층: PostgREST 직접 INSERT/UPDATE 도 거부) -------------
drop policy if exists "signal_states_insert_own" on public.signal_states;
create policy "signal_states_insert_own"
  on public.signal_states for insert to authenticated
  with check (
    auth.uid() is not null and updated_by = auth.uid()
    and green_sec between 5 and 180 and red_sec between 5 and 300 and warn_sec between 3 and 60
    and not public.is_signal_locked(id)
  );

drop policy if exists "signal_states_update_signed_in" on public.signal_states;
create policy "signal_states_update_signed_in"
  on public.signal_states for update to authenticated
  using (auth.uid() is not null and not public.is_signal_locked(id))
  with check (
    auth.uid() is not null and updated_by = auth.uid()
    and green_sec between 5 and 180 and red_sec between 5 and 300 and warn_sec between 3 and 60
    and not public.is_signal_locked(id)
  );

drop policy if exists "signal_edits_insert_own" on public.signal_edits;
create policy "signal_edits_insert_own"
  on public.signal_edits for insert to authenticated
  with check (
    auth.uid() is not null and editor_id = auth.uid()
    and green_sec between 5 and 180 and red_sec between 5 and 300 and warn_sec between 3 and 60
    and not public.is_signal_locked(signal_id)
  );

-- 6) RPC 2차 차단: save_signal_calibration 앞에 잠금 검사 추가 -----------------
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

  -- ★ 실시간 API 잠금 신호는 로그인 사용자도 즉시 거절 (이력에도 남기지 않음)
  if public.is_signal_locked(p_signal_id) then
    raise exception 'READ_ONLY_API_SIGNAL: 공식 실시간 API 연동 신호는 로그인해도 수정할 수 없어요.'
      using errcode = 'P0001';
  end if;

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

  insert into public.signal_edits
    (signal_id, green_sec, red_sec, warn_sec, phase_epoch_ms, phase, editor_id, editor_nick, note)
  values
    (p_signal_id, p_green_sec, p_red_sec, p_warn_sec, p_phase_epoch_ms, v_phase, v_uid, v_nick, p_note);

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

comment on function public.save_signal_calibration(text, int, int, int, bigint, text, text, text) is
  '보정 저장(RPC): 실시간 API 잠금 신호는 READ_ONLY_API_SIGNAL 로 거절 · signal_edits 이력 + signal_states 덮어쓰기';

revoke all on function public.save_signal_calibration(text, int, int, int, bigint, text, text, text) from public, anon;
grant execute on function public.save_signal_calibration(text, int, int, int, bigint, text, text, text) to authenticated;

-- 7) 검증용 쿼리(참고) -------------------------------------------------------
-- select public.is_signal_locked('api-ulsan-demo-1');  -- true
-- select public.is_signal_locked('cw-11590-abc123');  -- false
-- (로그인 세션에서) select public.save_signal_calibration('api-ulsan-demo-1', 30, 75, 5, 0);
--   → ERROR: READ_ONLY_API_SIGNAL: 공식 실시간 API 연동 신호는 로그인해도 수정할 수 없어요.
