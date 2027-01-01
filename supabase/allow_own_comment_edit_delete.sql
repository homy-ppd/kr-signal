-- ============================================================================
-- 초록불 지도(전국판) · 내 댓글 수정·삭제 허용 SQL (idempotent)
--
--   · 로그인한 본인(auth.uid() = author_id)이 작성한 signal_comments 행만
--     body(본문)를 수정하거나 삭제할 수 있게 합니다.
--   · 타인 댓글은 RLS 로 차단됩니다.
--   · moderation_status 가 'visible' 인 본인 댓글만 수정·삭제할 수 있고,
--     수정 후에도 'visible' 를 유지해야 합니다(숨김/검토 대기 우회 금지).
--   · 컬럼 권한은 UPDATE(body) 만 부여해 moderation_status · report_count ·
--     author_id · signal_id · created_at 은 바꿀 수 없습니다.
--   · 여러 번 실행해도 안전합니다. Supabase SQL Editor 에 붙여넣고 Run.
--   · 이 파일은 준비용이며, 실서버 적용은 사용자(운영자) 승인 후 진행합니다.
-- ============================================================================

alter table public.signal_comments enable row level security;

-- ① 본인 댓글 수정 정책: 지금 보이는(visible) 본인 댓글만, 수정 후에도 본인·visible 유지
drop policy if exists "signal_comments_update_own" on public.signal_comments;
create policy "signal_comments_update_own"
  on public.signal_comments for update to authenticated
  using (
    auth.uid() is not null
    and author_id = auth.uid()
    and moderation_status = 'visible'
  )
  with check (
    auth.uid() is not null
    and author_id = auth.uid()
    and moderation_status = 'visible'
  );

-- ② 본인 댓글 삭제 정책: 지금 보이는(visible) 본인 댓글만 삭제 가능
--    (신고로 숨김 처리된 댓글은 운영자·트리거만 다룬다)
drop policy if exists "signal_comments_delete_own" on public.signal_comments;
create policy "signal_comments_delete_own"
  on public.signal_comments for delete to authenticated
  using (
    auth.uid() is not null
    and author_id = auth.uid()
    and moderation_status = 'visible'
  );

-- ③ 최소 컬럼 권한: 본문(body)만 UPDATE, DELETE 는 본인 행에 한해 허용
revoke update, delete on public.signal_comments from anon, authenticated;
grant update (body) on public.signal_comments to authenticated;
grant delete on public.signal_comments to authenticated;

-- ④ BEFORE UPDATE 트리거: 본문 정리 + 보호 컬럼 변경 시도 차단 + 숨김 행 수정 차단
create or replace function public.signal_comments_before_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.comment_id is distinct from old.comment_id
     or new.signal_id is distinct from old.signal_id
     or new.author_id is distinct from old.author_id
     or new.moderation_status is distinct from old.moderation_status
     or new.report_count is distinct from old.report_count
     or new.created_at is distinct from old.created_at then
    raise exception 'FORBIDDEN_COLUMN: 댓글은 본문만 수정할 수 있어요.'
      using errcode = '42501';
  end if;

  if old.moderation_status <> 'visible' then
    raise exception 'COMMENT_HIDDEN: 숨김·검토 대기 중인 댓글은 수정할 수 없어요.'
      using errcode = '42501';
  end if;

  new.body := left(btrim(new.body), 80);
  if char_length(new.body) < 2 then
    raise exception 'INVALID_BODY: 내용을 두 글자 이상 적어 주세요.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_signal_comments_before_update on public.signal_comments;
create trigger trg_signal_comments_before_update
  before update on public.signal_comments
  for each row execute function public.signal_comments_before_update();

comment on function public.signal_comments_before_update() is
  '본인 댓글 수정 시 본문 길이 정리 및 숨김 상태·보호 컬럼 우회 차단 (allow_own_comment_edit_delete.sql)';

-- 확인용 (적용 후 실행해 보기):
--   select policyname, cmd from pg_policies where tablename = 'signal_comments';
--   select grantee, privilege_type, column_name from information_schema.column_privileges
--    where table_name = 'signal_comments' and grantee = 'authenticated';
