-- ============================================================================
-- 초록불 지도(kr-signal) · 내 문의 셀프서비스(수정·삭제) + 운영팀 답장·읽음 SQL (idempotent)
--
--   · support_tickets 에 운영팀 답장 컬럼(admin_reply, admin_replied_at,
--     admin_replied_by)과 updated_at, user_reply_read_at 을 추가합니다.
--   · 로그인한 본인(user_id = auth.uid())은 자기 문의만 수정/삭제할 수 있습니다.
--   · 컬럼 권한과 BEFORE UPDATE 트리거로 다음을 강제합니다.
--       - 일반 사용자: ticket_type · description 만 수정 가능(접수 상태 'open' 이고
--         아직 답장이 없을 때만). user_reply_read_at(답장 읽음) 갱신은 항상 허용.
--       - 일반 사용자는 status · admin_reply · admin_replied_at · admin_replied_by 를
--         바꿀 수 없습니다.
--       - 운영자(is_moderator): status 와 admin_reply(답장)를 쓸 수 있고,
--         문의 원문(ticket_type · description)과 signal_id · region ·
--         user_reply_read_at 은 바꿀 수 없습니다.
--       - ticket_no · user_id · created_at 은 누구도 바꿀 수 없습니다.
--   · 기존 정책(support_tickets_insert_own, select_own, moderator_read,
--     moderator_update)은 그대로 둡니다.
--   · 여러 번 실행해도 안전합니다. Supabase SQL Editor 에 붙여넣고 Run.
--   · 이 파일은 준비용이며, 실서버 적용은 사용자(운영자) 승인 후 진행합니다.
-- ============================================================================

-- ① 컬럼 추가 ----------------------------------------------------------------
alter table public.support_tickets add column if not exists admin_reply text;
alter table public.support_tickets add column if not exists admin_replied_at timestamptz;
alter table public.support_tickets add column if not exists admin_replied_by uuid references auth.users(id) on delete set null;
alter table public.support_tickets add column if not exists updated_at timestamptz not null default now();
alter table public.support_tickets add column if not exists user_reply_read_at timestamptz;

-- 운영팀 답장 길이: null 이거나 trim 후 1~500자
alter table public.support_tickets drop constraint if exists support_tickets_admin_reply_len;
alter table public.support_tickets
  add constraint support_tickets_admin_reply_len
  check (admin_reply is null or char_length(btrim(admin_reply)) between 1 and 500);

-- ② 정책 (기존 insert_own · select_own · moderator_read · moderator_update 는 보존) ---
drop policy if exists "support_tickets_update_own" on public.support_tickets;
create policy "support_tickets_update_own"
  on public.support_tickets for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "support_tickets_delete_own" on public.support_tickets;
create policy "support_tickets_delete_own"
  on public.support_tickets for delete to authenticated
  using (user_id = auth.uid());

-- ③ 컬럼 권한 ----------------------------------------------------------------
--    UPDATE 는 허용한 컬럼만, DELETE 는 RLS(delete_own)로 본인 행만.
revoke update, delete on public.support_tickets from anon, authenticated;
grant update (ticket_type, description, updated_at, user_reply_read_at, status, admin_reply, admin_replied_at, admin_replied_by),
      delete on public.support_tickets to authenticated;

-- ④ BEFORE UPDATE 트리거 (핵심 보안) -----------------------------------------
--    · 일반 사용자는 status/답장 컬럼을 못 바꾸고, 내용 수정은 open + 답장 없음일 때만.
--    · 운영자는 문의 원문·대상·읽음 시각을 못 바꾸고, 답장을 쓰면 시각·작성자를 기록.
create or replace function public.support_tickets_before_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_mod boolean := coalesce(public.is_moderator(), false);
  v_text_changed boolean := false;
begin
  -- 누구도 바꿀 수 없는 식별 컬럼
  if new.ticket_no is distinct from old.ticket_no
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception 'FORBIDDEN_COLUMN: 접수번호·작성자·접수 시각은 바꿀 수 없어요.'
      using errcode = '42501';
  end if;

  if not v_is_mod then
    -- 일반 사용자: 운영 컬럼(status · 운영팀 답장) 변경 금지
    if new.status is distinct from old.status
       or new.admin_reply is distinct from old.admin_reply
       or new.admin_replied_at is distinct from old.admin_replied_at
       or new.admin_replied_by is distinct from old.admin_replied_by then
      raise exception 'FORBIDDEN_COLUMN: 상태와 운영팀 답장은 사용자가 바꿀 수 없어요.'
        using errcode = '42501';
    end if;
    -- 일반 사용자: 대상 신호 · 지역 변경 금지 (컬럼 권한으로도 막히지만 이중 차단)
    if new.signal_id is distinct from old.signal_id
       or new.region is distinct from old.region then
      raise exception 'FORBIDDEN_COLUMN: 문의 대상 신호와 지역은 바꿀 수 없어요.'
        using errcode = '42501';
    end if;

    v_text_changed := (new.ticket_type is distinct from old.ticket_type)
                   or (new.description is distinct from old.description);
    if v_text_changed then
      if old.status is distinct from 'open' or old.admin_reply is not null then
        raise exception 'TICKET_LOCKED_AFTER_REPLY: 답장이 달렸거나 처리가 시작된 문의는 수정할 수 없어요.'
          using errcode = 'P0001';
      end if;
      new.description := btrim(new.description);
      new.updated_at := now();
    else
      -- 내용 변경이 없으면 수정 시각을 임의로 바꾸지 않는다(읽음 처리만 허용)
      new.updated_at := old.updated_at;
    end if;
    -- new.user_reply_read_at 갱신은 항상 허용
    return new;
  end if;

  -- 운영자(is_moderator)
  if new.ticket_type is distinct from old.ticket_type
     or new.description is distinct from old.description
     or new.signal_id is distinct from old.signal_id
     or new.region is distinct from old.region
     or new.user_reply_read_at is distinct from old.user_reply_read_at then
    raise exception 'FORBIDDEN_COLUMN: 운영자는 문의 원문·대상·읽음 시각을 바꿀 수 없어요.'
      using errcode = '42501';
  end if;

  if new.admin_reply is distinct from old.admin_reply then
    if new.admin_reply is null then
      new.admin_reply := null;
      new.admin_replied_at := null;
      new.admin_replied_by := null;
    else
      new.admin_reply := btrim(new.admin_reply);
      if char_length(new.admin_reply) between 1 and 500 then
        new.admin_replied_at := now();
        new.admin_replied_by := auth.uid();
      end if;
    end if;
    new.updated_at := now();
  elsif new.status is distinct from old.status then
    new.admin_replied_at := old.admin_replied_at;
    new.admin_replied_by := old.admin_replied_by;
    new.updated_at := now();
  else
    -- 답장·상태 변경이 없으면 답장 시각·작성자를 임의로 바꾸지 않는다
    new.admin_replied_at := old.admin_replied_at;
    new.admin_replied_by := old.admin_replied_by;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_support_tickets_before_update on public.support_tickets;
create trigger trg_support_tickets_before_update
  before update on public.support_tickets
  for each row execute function public.support_tickets_before_update();

comment on function public.support_tickets_before_update() is
  '내 문의 수정·운영팀 답장 규칙 강제: 허용 컬럼·답장 후 잠금·운영자 구분 (support_tickets_self_service_and_replies.sql)';

-- ⑤ Realtime 발행 테이블 등록(idempotent) · 스키마 캐시 새로고침 -----------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
         from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'support_tickets'
     ) then
    alter publication supabase_realtime add table public.support_tickets;
  end if;
end $$;

alter table public.support_tickets replica identity full;

notify pgrst, 'reload schema';

-- 확인용 (적용 후 실행해 보기):
--   select policyname, cmd from pg_policies where tablename = 'support_tickets';
--   select grantee, privilege_type, column_name from information_schema.column_privileges
--    where table_name = 'support_tickets' and grantee = 'authenticated';
