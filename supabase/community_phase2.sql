-- ============================================================================
-- 초록불 지도(kr-signal) · Phase 2 커뮤니티 SQL (idempotent)
--   신뢰 등급(일반·신뢰·주의) · 친구(친구 코드 · 초대 ?ref=) · 내 길/위치 공유 ·
--   현장 제보 공감(👍 맞아요) · 신뢰 추천
--
-- 실행 방법: Supabase 대시보드 · SQL Editor · New query 에 전체를 붙여넣고 Run.
--   · 여러 번 실행해도 안전합니다(if not exists · create or replace · drop ... if exists).
--   · 이메일은 새 테이블·RPC 어디에도 저장하거나 반환하지 않습니다.
--   · 수정·삭제가 필요한 쓰기는 모두 security definer RPC 또는 RLS 로만 허용합니다.
--   · 이 파일은 준비용이며, 실서버 적용은 사용자(운영자) 승인 후 진행합니다.
-- ============================================================================

-- ────────────────────────────────────────────────────────────────────────────
-- 0) user_profiles (기본 표가 없으면 만들고, 있으면 확장 컬럼만 추가)
--    · admin_users.sql 의 user_profiles(user_id · nickname · created_at)를 그대로 확장합니다.
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.user_profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  nickname   text check (nickname is null or char_length(nickname) between 0 and 40),
  created_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;

alter table public.user_profiles add column if not exists trust_level text not null default 'normal';
alter table public.user_profiles add column if not exists friend_code text;
alter table public.user_profiles add column if not exists referred_by uuid references auth.users(id) on delete set null;
alter table public.user_profiles add column if not exists trust_updated_at timestamptz;
alter table public.user_profiles add column if not exists trust_note text;

alter table public.user_profiles drop constraint if exists user_profiles_trust_level_check;
alter table public.user_profiles
  add constraint user_profiles_trust_level_check
  check (trust_level in ('normal', 'trusted', 'caution'));

alter table public.user_profiles drop constraint if exists user_profiles_trust_note_len;
alter table public.user_profiles
  add constraint user_profiles_trust_note_len
  check (trust_note is null or char_length(trust_note) between 0 and 120);

alter table public.user_profiles drop constraint if exists user_profiles_friend_code_fmt;
alter table public.user_profiles
  add constraint user_profiles_friend_code_fmt
  check (friend_code is null or friend_code ~ '^KR-U-[A-Z0-9]{4,6}$');

alter table public.user_profiles drop constraint if exists user_profiles_no_self_referral;
alter table public.user_profiles
  add constraint user_profiles_no_self_referral
  check (referred_by is null or referred_by != user_id);

create unique index if not exists user_profiles_friend_code_uidx
  on public.user_profiles (friend_code);

-- RLS: 본인 조회 + (기존) 관리자 조회 정책은 그대로 둔다.
revoke insert, update, delete on table public.user_profiles from anon, authenticated;
revoke all on table public.user_profiles from anon;
grant select on table public.user_profiles to authenticated;

drop policy if exists "user_profiles_select_own" on public.user_profiles;
create policy "user_profiles_select_own"
  on public.user_profiles for select to authenticated
  using (user_id = auth.uid());

comment on table public.user_profiles is
  '가입 회원 최소 프로필(user_id · nickname · created_at · trust_level · friend_code · referred_by). 이메일 미저장. 본인/관리자만 SELECT';

comment on column public.user_profiles.trust_level is '신뢰 등급: normal(일반) · trusted(신뢰) · caution(주의) — 최고관리자 RPC 로만 변경';
comment on column public.user_profiles.friend_code is '친구 코드 KR-U-XXXX(대문자 영숫자 4~6자) — 트리거가 자동 발급';
comment on column public.user_profiles.referred_by is '친구 초대(?ref=)로 가입했을 때 초대한 회원의 user_id (1회만 기록)';
comment on column public.user_profiles.trust_note is '관리자 메모(120자 이하)';

-- ────────────────────────────────────────────────────────────────────────────
-- 1) 친구 코드 자동 발급 · user_profiles 정리 트리거
-- ────────────────────────────────────────────────────────────────────────────
create or replace function public.kr_gen_friend_code()
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code  text;
  v_try   int := 0;
  i       int;
begin
  loop
    v_code := 'KR-U-';
    for i in 1..4 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.user_profiles p where p.friend_code = v_code);
    v_try := v_try + 1;
    if v_try = 200 then
      raise exception 'FRIEND_CODE_EXHAUSTED: 친구 코드를 만들지 못했어요.' using errcode = 'P0001';
    end if;
  end loop;
  return v_code;
end;
$$;

create or replace function public.user_profiles_before_write()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.trust_level is null or new.trust_level not in ('normal', 'trusted', 'caution') then
    new.trust_level := 'normal';
  end if;
  if new.trust_note is not null then
    new.trust_note := nullif(left(btrim(new.trust_note), 120), '');
  end if;
  if new.friend_code is null or new.friend_code !~ '^KR-U-[A-Z0-9]{4,6}$' then
    new.friend_code := public.kr_gen_friend_code();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_user_profiles_before_write on public.user_profiles;
create trigger trg_user_profiles_before_write
  before insert or update on public.user_profiles
  for each row execute function public.user_profiles_before_write();

-- 기존 회원 중 user_profiles 행이 없는 사람은 채워 넣고(실패해도 계속), 친구 코드가 없는 행에 코드를 발급한다.
do $$
declare
  r record;
begin
  begin
    insert into public.user_profiles (user_id, created_at)
    select u.id, coalesce(u.created_at, now())
      from auth.users u
    on conflict (user_id) do nothing;
  exception when others then
    raise notice 'user_profiles 누락 회원 채우기를 건너뜁니다: %', sqlerrm;
  end;

  for r in select p.user_id from public.user_profiles p where p.friend_code is null loop
    update public.user_profiles
       set friend_code = public.kr_gen_friend_code()
     where user_id = r.user_id
       and friend_code is null;
  end loop;
end $$;

-- ────────────────────────────────────────────────────────────────────────────
-- 2) trust_endorsements — 다른 회원의 신뢰 추천 (추천한 사람 1인 1표)
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.trust_endorsements (
  target_user_id uuid not null references auth.users(id) on delete cascade,
  endorser_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at     timestamptz not null default now(),
  constraint trust_endorsements_pkey primary key (target_user_id, endorser_id),
  constraint trust_endorsements_no_self check (target_user_id != endorser_id)
);

comment on table public.trust_endorsements is '신뢰 추천 — 다른 회원(target)을 추천(endorser) · 본인 추천 금지 · 이메일 미저장';

create or replace function public.trust_endorsements_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.endorser_id := auth.uid();
  new.created_at := now();
  if new.endorser_id is null then
    raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
  end if;
  if new.target_user_id is null then
    raise exception 'BAD_TARGET: 추천 대상이 비어 있어요.' using errcode = '22023';
  end if;
  if new.target_user_id = new.endorser_id then
    raise exception 'SELF_ENDORSE_FORBIDDEN: 본인은 추천할 수 없어요.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_trust_endorsements_before_insert on public.trust_endorsements;
create trigger trg_trust_endorsements_before_insert
  before insert on public.trust_endorsements
  for each row execute function public.trust_endorsements_before_insert();

alter table public.trust_endorsements enable row level security;
revoke all on table public.trust_endorsements from anon, authenticated;
grant select, insert, delete on table public.trust_endorsements to authenticated;

drop policy if exists "trust_endorsements_select_own" on public.trust_endorsements;
create policy "trust_endorsements_select_own"
  on public.trust_endorsements for select to authenticated
  using (endorser_id = auth.uid() or target_user_id = auth.uid() or public.is_admin());

drop policy if exists "trust_endorsements_insert_own" on public.trust_endorsements;
create policy "trust_endorsements_insert_own"
  on public.trust_endorsements for insert to authenticated
  with check (endorser_id = auth.uid() and target_user_id != auth.uid());

drop policy if exists "trust_endorsements_delete_own" on public.trust_endorsements;
create policy "trust_endorsements_delete_own"
  on public.trust_endorsements for delete to authenticated
  using (endorser_id = auth.uid());

-- ────────────────────────────────────────────────────────────────────────────
-- 3) friendships — 친구 요청/수락 (한 쌍당 1행 · 본인 금지)
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.friendships (
  id           bigserial primary key,
  requester_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'blocked')),
  created_at   timestamptz not null default now(),
  constraint friendships_no_self check (requester_id != addressee_id),
  constraint friendships_pair_key unique (requester_id, addressee_id)
);

-- 방향과 무관하게 같은 두 사람 사이에는 한 줄만 (A→B 와 B→A 동시 존재 금지)
create unique index if not exists friendships_canonical_pair_uidx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists friendships_addressee_idx on public.friendships (addressee_id, status);
create index if not exists friendships_requester_idx on public.friendships (requester_id, status);

comment on table public.friendships is '친구 관계 — pending(요청) · accepted(친구) · blocked(차단) · 한 쌍당 1행 · 이메일 미저장';

create or replace function public.friendships_before_write()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.requester_id := auth.uid();
    new.created_at := now();
    new.status := 'pending';
    if new.requester_id is null then
      raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
    end if;
    if new.addressee_id is null or new.addressee_id = new.requester_id then
      raise exception 'BAD_TARGET: 본인에게는 친구 요청을 보낼 수 없어요.' using errcode = '22023';
    end if;
    return new;
  end if;

  -- UPDATE: 요청자·대상·시각은 바꿀 수 없고, 받은 사람만 pending 에서 accepted/blocked 로 바꾼다.
  if new.id != old.id
     or new.requester_id != old.requester_id
     or new.addressee_id != old.addressee_id
     or new.created_at != old.created_at then
    raise exception 'FORBIDDEN_COLUMN: 친구 관계의 당사자와 시각은 바꿀 수 없어요.' using errcode = '42501';
  end if;
  if new.status != old.status then
    if auth.uid() is null or auth.uid() != old.addressee_id then
      raise exception 'FORBIDDEN_COLUMN: 받은 사람만 수락·거절할 수 있어요.' using errcode = '42501';
    end if;
    if old.status != 'pending' then
      raise exception 'ALREADY_HANDLED: 이미 처리된 친구 요청이에요.' using errcode = 'P0001';
    end if;
    if new.status not in ('accepted', 'blocked') then
      raise exception 'BAD_STATUS: 수락 또는 차단만 선택할 수 있어요.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_friendships_before_write on public.friendships;
create trigger trg_friendships_before_write
  before insert or update on public.friendships
  for each row execute function public.friendships_before_write();

alter table public.friendships enable row level security;
revoke all on table public.friendships from anon, authenticated;
grant select, insert, delete on table public.friendships to authenticated;
grant update (status) on table public.friendships to authenticated;
grant usage, select on sequence public.friendships_id_seq to authenticated;

drop policy if exists "friendships_select_own" on public.friendships;
create policy "friendships_select_own"
  on public.friendships for select to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "friendships_insert_own" on public.friendships;
create policy "friendships_insert_own"
  on public.friendships for insert to authenticated
  with check (requester_id = auth.uid() and addressee_id != auth.uid() and status = 'pending');

drop policy if exists "friendships_update_addressee" on public.friendships;
create policy "friendships_update_addressee"
  on public.friendships for update to authenticated
  using (addressee_id = auth.uid() and status = 'pending')
  with check (addressee_id = auth.uid() and status in ('accepted', 'blocked'));

drop policy if exists "friendships_delete_own" on public.friendships;
create policy "friendships_delete_own"
  on public.friendships for delete to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

-- ────────────────────────────────────────────────────────────────────────────
-- 4) shared_routes — 친구에게 보낸 내 길 (수락된 친구에게만 INSERT · 당사자만 SELECT)
--    · stops jsonb 에 길 정보(출발·도착·신호 목록·경로)를 넣습니다. 민감한 이름 가림은 앱에서 처리.
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.shared_routes (
  id           bigserial primary key,
  sender_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 40),
  stops        jsonb not null default '[]'::jsonb,
  pace_mode    text,
  created_at   timestamptz not null default now(),
  constraint shared_routes_no_self check (sender_id != recipient_id),
  constraint shared_routes_pace_check check (pace_mode is null or pace_mode in ('slow', 'normal', 'fast'))
);

create index if not exists shared_routes_recipient_created_idx
  on public.shared_routes (recipient_id, created_at desc);
create index if not exists shared_routes_sender_created_idx
  on public.shared_routes (sender_id, created_at desc);

comment on table public.shared_routes is '친구에게 공유한 내 길 — 본인 송신/수신만 SELECT, INSERT 는 수락된 친구에게만';

create or replace function public.shared_routes_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.sender_id := auth.uid();
  new.created_at := now();
  if new.sender_id is null then
    raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
  end if;
  if new.recipient_id is null or new.recipient_id = new.sender_id then
    raise exception 'BAD_RECIPIENT: 본인에게는 길을 공유할 수 없어요.' using errcode = '22023';
  end if;
  new.title := left(btrim(coalesce(new.title, '')), 40);
  if char_length(new.title) not between 1 and 40 then
    raise exception 'BAD_TITLE: 길 이름은 1~40자로 적어 주세요.' using errcode = '22023';
  end if;
  if new.pace_mode is not null and new.pace_mode not in ('slow', 'normal', 'fast') then
    new.pace_mode := null;
  end if;
  if new.stops is null then
    new.stops := '[]'::jsonb;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_shared_routes_before_insert on public.shared_routes;
create trigger trg_shared_routes_before_insert
  before insert on public.shared_routes
  for each row execute function public.shared_routes_before_insert();

alter table public.shared_routes enable row level security;
revoke all on table public.shared_routes from anon, authenticated;
grant select, insert, delete on table public.shared_routes to authenticated;
grant usage, select on sequence public.shared_routes_id_seq to authenticated;

drop policy if exists "shared_routes_select_own" on public.shared_routes;
create policy "shared_routes_select_own"
  on public.shared_routes for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

drop policy if exists "shared_routes_insert_friend" on public.shared_routes;
create policy "shared_routes_insert_friend"
  on public.shared_routes for insert to authenticated
  with check (
    sender_id = auth.uid()
    and recipient_id != auth.uid()
    and exists (
      select 1
        from public.friendships f
       where f.status = 'accepted'
         and (
           (f.requester_id = auth.uid() and f.addressee_id = shared_routes.recipient_id)
           or (f.requester_id = shared_routes.recipient_id and f.addressee_id = auth.uid())
         )
    )
  );

drop policy if exists "shared_routes_delete_own" on public.shared_routes;
create policy "shared_routes_delete_own"
  on public.shared_routes for delete to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

-- ────────────────────────────────────────────────────────────────────────────
-- 5) location_pings — 한시적 내 위치 알리기 (1회 / 15분 / 30분 · 수락된 친구 한정)
--    · SELECT: 본인 또는 수락된 친구이면서 active = true 이고 아직 유효한 것
--      (꺾쇠 없이 expires_at between now() and now() + interval '1 day' 로 표현)
--    · UPDATE: 본인만, active 컬럼만 (원클릭 '공유 끄기')
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.location_pings (
  id           bigserial primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  lat          double precision not null check (lat between -90 and 90),
  lon          double precision not null check (lon between -180 and 180),
  expires_at   timestamptz not null,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  constraint location_pings_no_self check (user_id != recipient_id)
);

create index if not exists location_pings_recipient_idx
  on public.location_pings (recipient_id, active, expires_at desc);
create index if not exists location_pings_user_idx
  on public.location_pings (user_id, active, expires_at desc);

comment on table public.location_pings is '한시적 위치 알리기 — 만료 시각이 지나면 친구에게 보이지 않음 · 상시 추적 없음';

create or replace function public.location_pings_before_write()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.created_at := now();
    new.active := true;
    if new.user_id is null then
      raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
    end if;
    if new.recipient_id is null or new.recipient_id = new.user_id then
      raise exception 'BAD_RECIPIENT: 본인에게는 위치를 보낼 수 없어요.' using errcode = '22023';
    end if;
    if new.expires_at is null then
      raise exception 'BAD_EXPIRES: 만료 시각이 필요해요.' using errcode = '22023';
    end if;
    -- 기기 시계가 조금 어긋나도 안전하도록 1분~1일 사이로 맞춘다 (하루를 넘기지 않음)
    new.expires_at := least(greatest(new.expires_at, now() + interval '1 minute'), now() + interval '1 day');
    return new;
  end if;

  -- UPDATE: active 만 바꿀 수 있다.
  if new.id != old.id
     or new.user_id != old.user_id
     or new.recipient_id != old.recipient_id
     or new.lat != old.lat
     or new.lon != old.lon
     or new.expires_at != old.expires_at
     or new.created_at != old.created_at then
    raise exception 'FORBIDDEN_COLUMN: 위치 핑은 활성 상태만 바꿀 수 있어요.' using errcode = '42501';
  end if;
  if new.active is null then
    new.active := old.active;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_location_pings_before_write on public.location_pings;
create trigger trg_location_pings_before_write
  before insert or update on public.location_pings
  for each row execute function public.location_pings_before_write();

alter table public.location_pings enable row level security;
revoke all on table public.location_pings from anon, authenticated;
grant select, insert, delete on table public.location_pings to authenticated;
grant update (active) on table public.location_pings to authenticated;
grant usage, select on sequence public.location_pings_id_seq to authenticated;

drop policy if exists "location_pings_select_visible" on public.location_pings;
create policy "location_pings_select_visible"
  on public.location_pings for select to authenticated
  using (
    user_id = auth.uid()
    or (
      recipient_id = auth.uid()
      and active = true
      and expires_at between now() and now() + interval '1 day'
      and exists (
        select 1
          from public.friendships f
         where f.status = 'accepted'
           and (
             (f.requester_id = auth.uid() and f.addressee_id = location_pings.user_id)
             or (f.requester_id = location_pings.user_id and f.addressee_id = auth.uid())
           )
      )
    )
  );

drop policy if exists "location_pings_insert_friend" on public.location_pings;
create policy "location_pings_insert_friend"
  on public.location_pings for insert to authenticated
  with check (
    user_id = auth.uid()
    and recipient_id != auth.uid()
    and active = true
    and expires_at between now() and now() + interval '1 day'
    and exists (
      select 1
        from public.friendships f
       where f.status = 'accepted'
         and (
           (f.requester_id = auth.uid() and f.addressee_id = location_pings.recipient_id)
           or (f.requester_id = location_pings.recipient_id and f.addressee_id = auth.uid())
         )
    )
  );

drop policy if exists "location_pings_update_own" on public.location_pings;
create policy "location_pings_update_own"
  on public.location_pings for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "location_pings_delete_own" on public.location_pings;
create policy "location_pings_delete_own"
  on public.location_pings for delete to authenticated
  using (user_id = auth.uid() or recipient_id = auth.uid());

-- ────────────────────────────────────────────────────────────────────────────
-- 6) comment_likes — 현장 제보 '👍 맞아요' 공감 (1인 1표 · 토글)
-- ────────────────────────────────────────────────────────────────────────────
create table if not exists public.comment_likes (
  comment_id bigint not null references public.signal_comments(comment_id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint comment_likes_pkey primary key (comment_id, user_id)
);

create index if not exists comment_likes_comment_idx on public.comment_likes (comment_id);

comment on table public.comment_likes is '현장 제보 공감(👍 맞아요) — 로그인 회원 1인 1표, 누구나 개수만 읽음';

create or replace function public.comment_likes_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.user_id := auth.uid();
  new.created_at := now();
  if new.user_id is null then
    raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.signal_comments c
     where c.comment_id = new.comment_id
       and c.moderation_status = 'visible'
  ) then
    raise exception 'COMMENT_NOT_FOUND: 공감할 수 없는 제보예요.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_comment_likes_before_insert on public.comment_likes;
create trigger trg_comment_likes_before_insert
  before insert on public.comment_likes
  for each row execute function public.comment_likes_before_insert();

alter table public.comment_likes enable row level security;
revoke all on table public.comment_likes from anon, authenticated;
grant select on table public.comment_likes to anon, authenticated;
grant insert, delete on table public.comment_likes to authenticated;

drop policy if exists "comment_likes_public_read" on public.comment_likes;
create policy "comment_likes_public_read"
  on public.comment_likes for select to anon, authenticated
  using (true);

drop policy if exists "comment_likes_insert_own" on public.comment_likes;
create policy "comment_likes_insert_own"
  on public.comment_likes for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "comment_likes_delete_own" on public.comment_likes;
create policy "comment_likes_delete_own"
  on public.comment_likes for delete to authenticated
  using (user_id = auth.uid());

-- ────────────────────────────────────────────────────────────────────────────
-- 7) 보안 RPC — 전부 security definer, 이메일은 절대 반환하지 않음
-- ────────────────────────────────────────────────────────────────────────────

-- 7-a) admin_set_trust_level — 최고관리자만 신뢰 등급 변경 (첫 줄 is_admin 검사)
create or replace function public.admin_set_trust_level(
  p_user_id uuid,
  p_level   text,
  p_note    text default null
)
returns public.user_profiles
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.user_profiles;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'USER_ID_REQUIRED: 회원을 골라 주세요.' using errcode = '22023';
  end if;
  if p_level is null or p_level not in ('normal', 'trusted', 'caution') then
    raise exception 'BAD_TRUST_LEVEL: 등급은 normal · trusted · caution 중 하나예요.' using errcode = '22023';
  end if;
  if p_note is not null and not (char_length(btrim(p_note)) between 0 and 120) then
    raise exception 'NOTE_TOO_LONG: 관리자 메모는 120자 이하로 적어 주세요.' using errcode = '22023';
  end if;

  update public.user_profiles
     set trust_level = p_level,
         trust_note = nullif(left(btrim(coalesce(p_note, '')), 120), ''),
         trust_updated_at = now()
   where user_id = p_user_id
  returning * into v_row;

  if v_row.user_id is null then
    raise exception 'USER_NOT_FOUND: 회원 프로필을 찾지 못했어요.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

revoke all on function public.admin_set_trust_level(uuid, text, text) from public, anon;
grant execute on function public.admin_set_trust_level(uuid, text, text) to authenticated;

comment on function public.admin_set_trust_level(uuid, text, text) is
  '최고관리자 전용 신뢰 등급 변경(normal·trusted·caution) + 관리자 메모(120자) — is_admin() 이 아니면 ADMIN_ONLY(42501)';

-- 7-b) lookup_friend_by_code — 친구 코드로 회원 찾기 (닉네임 · user_id · friend_code · trust_level 만)
create or replace function public.lookup_friend_by_code(p_code text)
returns table (
  user_id     uuid,
  nickname    text,
  friend_code text,
  trust_level text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_code text := upper(replace(btrim(coalesce(p_code, '')), ' ', ''));
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
  end if;
  if v_code !~ '^KR-U-' and v_code ~ '^[A-Z0-9]{4,6}$' then
    v_code := 'KR-U-' || v_code;
  end if;
  if v_code !~ '^KR-U-[A-Z0-9]{4,6}$' then
    return;
  end if;

  return query
    select p.user_id,
           coalesce(nullif(btrim(coalesce(p.nickname, '')), ''), '이웃')::text,
           coalesce(p.friend_code, '')::text,
           coalesce(p.trust_level, 'normal')::text
      from public.user_profiles p
     where p.friend_code = v_code
     limit 1;
end;
$$;

revoke all on function public.lookup_friend_by_code(text) from public, anon;
grant execute on function public.lookup_friend_by_code(text) to authenticated;

comment on function public.lookup_friend_by_code(text) is
  '친구 코드(KR-U-XXXX)로 회원 조회 — 닉네임·user_id·friend_code·trust_level 만 반환(이메일 없음)';

-- 7-c) accept_invite_ref — ?ref= 초대 코드 1회 등록 + 친구 요청 자동 생성
--      · 내 referred_by 가 비어 있을 때만 1회 등록합니다.
--      · 같은 두 사람 사이에 반대 방향 친구 요청이 이미 있으면 상호 요청으로 보고 바로 accepted 로 잇습니다.
create or replace function public.accept_invite_ref(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid         uuid := auth.uid();
  v_code        text := upper(replace(btrim(coalesce(p_code, '')), ' ', ''));
  v_inviter     record;
  v_referred    uuid;
  v_fr          record;
  v_status      text := 'none';
  v_nick        text;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
  end if;
  if v_code !~ '^KR-U-' and v_code ~ '^[A-Z0-9]{4,6}$' then
    v_code := 'KR-U-' || v_code;
  end if;
  if v_code !~ '^KR-U-[A-Z0-9]{4,6}$' then
    return jsonb_build_object('ok', false, 'status', 'bad_code', 'message', '초대 코드 형식을 확인해 주세요.');
  end if;

  -- 내 프로필 행이 없으면 만든다 (닉네임은 가입 메타데이터에서만, 이메일 없음)
  v_nick := nullif(left(coalesce(jsonb_extract_path_text(coalesce(auth.jwt(), '{}'::jsonb), 'user_metadata', 'nickname'), ''), 40), '');
  insert into public.user_profiles (user_id, nickname)
  values (v_uid, v_nick)
  on conflict (user_id) do nothing;

  select p.user_id, p.nickname, p.friend_code
    into v_inviter
    from public.user_profiles p
   where p.friend_code = v_code
   limit 1;

  if v_inviter.user_id is null then
    return jsonb_build_object('ok', false, 'status', 'not_found', 'message', '초대 코드를 찾을 수 없어요.');
  end if;
  if v_inviter.user_id = v_uid then
    return jsonb_build_object('ok', false, 'status', 'self', 'message', '내 초대 코드예요.');
  end if;

  select p.referred_by into v_referred from public.user_profiles p where p.user_id = v_uid;

  if v_referred is not null then
    return jsonb_build_object(
      'ok', true,
      'invited', false,
      'already', true,
      'status', 'already',
      'inviter_nickname', coalesce(nullif(btrim(coalesce(v_inviter.nickname, '')), ''), '이웃'),
      'message', '이미 초대 코드를 등록했어요.'
    );
  end if;

  update public.user_profiles
     set referred_by = v_inviter.user_id
   where user_id = v_uid
     and referred_by is null;

  -- 친구 요청 자동 생성 (양방향: 이미 반대 방향 요청이 있으면 상호 요청으로 보고 바로 연결)
  select f.id, f.status, f.requester_id
    into v_fr
    from public.friendships f
   where (f.requester_id = v_uid and f.addressee_id = v_inviter.user_id)
      or (f.requester_id = v_inviter.user_id and f.addressee_id = v_uid)
   limit 1;

  if v_fr.id is null then
    insert into public.friendships (requester_id, addressee_id, status)
    values (v_uid, v_inviter.user_id, 'pending');
    v_status := 'requested';
  elsif v_fr.status = 'accepted' then
    v_status := 'friend';
  elsif v_fr.status = 'pending' and v_fr.requester_id = v_inviter.user_id then
    update public.friendships set status = 'accepted' where id = v_fr.id;
    v_status := 'accepted';
  elsif v_fr.status = 'pending' then
    v_status := 'pending';
  else
    v_status := 'blocked';
  end if;

  return jsonb_build_object(
    'ok', true,
    'invited', true,
    'already', false,
    'status', v_status,
    'inviter_nickname', coalesce(nullif(btrim(coalesce(v_inviter.nickname, '')), ''), '이웃'),
    'friend_code', v_code,
    'message', '초대 코드를 등록했어요.'
  );
end;
$$;

revoke all on function public.accept_invite_ref(text) from public, anon;
grant execute on function public.accept_invite_ref(text) to authenticated;

comment on function public.accept_invite_ref(text) is
  '?ref= 초대 코드 1회 등록(referred_by) + 친구 요청 자동 생성 · 이메일 미반환';

-- 7-d) get_my_community_summary — 내 신뢰 등급·친구 코드·활동 요약
create or replace function public.get_my_community_summary()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_row     public.user_profiles;
  v_nick    text;
  v_endorse int := 0;
  v_invite  int := 0;
  v_edit    int := 0;
  v_comment int := 0;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
  end if;

  select p.* into v_row from public.user_profiles p where p.user_id = v_uid;
  if v_row.user_id is null then
    v_nick := nullif(left(coalesce(jsonb_extract_path_text(coalesce(auth.jwt(), '{}'::jsonb), 'user_metadata', 'nickname'), ''), 40), '');
    insert into public.user_profiles (user_id, nickname)
    values (v_uid, v_nick)
    on conflict (user_id) do nothing;
    select p.* into v_row from public.user_profiles p where p.user_id = v_uid;
  end if;

  select count(*)::int into v_endorse from public.trust_endorsements t where t.target_user_id = v_uid;
  select count(*)::int into v_invite  from public.user_profiles p where p.referred_by = v_uid;
  select count(*)::int into v_edit    from public.signal_edits e where e.editor_id = v_uid;
  select count(*)::int into v_comment from public.signal_comments c where c.author_id = v_uid and c.moderation_status = 'visible';

  return jsonb_build_object(
    'ok', true,
    'user_id', v_uid,
    'nickname', coalesce(nullif(btrim(coalesce(v_row.nickname, '')), ''), '이웃'),
    'trust_level', coalesce(v_row.trust_level, 'normal'),
    'friend_code', coalesce(v_row.friend_code, ''),
    'endorsement_count', v_endorse,
    'invite_count', v_invite,
    'edit_count', v_edit,
    'comment_count', v_comment
  );
end;
$$;

revoke all on function public.get_my_community_summary() from public, anon;
grant execute on function public.get_my_community_summary() to authenticated;

comment on function public.get_my_community_summary() is
  '내 신뢰 등급·친구 코드·추천/초대/보정/댓글 수 — 본인 것만 반환(이메일 없음)';

-- 7-e) list_my_friends — 내 친구 목록(닉네임 + 신뢰 등급, 이메일 없음)
--      user_profiles RLS 는 본인/관리자만 열려 있으므로, 친구 표시에 필요한 최소 정보만 이 RPC 로 돌려줍니다.
create or replace function public.list_my_friends()
returns table (
  friendship_id bigint,
  direction     text,
  status        text,
  other_user_id uuid,
  nickname      text,
  friend_code   text,
  trust_level   text,
  created_at    timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED: 로그인이 필요해요.' using errcode = '42501';
  end if;

  return query
    select f.id,
           (case when f.addressee_id = v_uid then 'in' else 'out' end)::text,
           f.status,
           (case when f.requester_id = v_uid then f.addressee_id else f.requester_id end)::uuid,
           coalesce(nullif(btrim(coalesce(p.nickname, '')), ''), '이웃')::text,
           coalesce(p.friend_code, '')::text,
           coalesce(p.trust_level, 'normal')::text,
           f.created_at
      from public.friendships f
      left join public.user_profiles p
        on p.user_id = case when f.requester_id = v_uid then f.addressee_id else f.requester_id end
     where f.requester_id = v_uid or f.addressee_id = v_uid
     order by f.created_at desc
     limit 200;
end;
$$;

revoke all on function public.list_my_friends() from public, anon;
grant execute on function public.list_my_friends() to authenticated;

comment on function public.list_my_friends() is
  '내 친구 요청·친구 목록 — 닉네임·친구 코드·신뢰 등급만 반환(이메일 없음) · 본인 관계만';

-- ────────────────────────────────────────────────────────────────────────────
-- 8) Realtime 발행 테이블 등록(idempotent) · 스키마 캐시 새로고침
-- ────────────────────────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach t in array array['friendships', 'shared_routes', 'location_pings', 'comment_likes'] loop
    if not exists (
      select 1
        from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

alter table public.friendships    replica identity full;
alter table public.shared_routes   replica identity full;
alter table public.location_pings  replica identity full;
alter table public.comment_likes   replica identity full;

notify pgrst, 'reload schema';

-- ────────────────────────────────────────────────────────────────────────────
-- 9) 확인용 (적용 후 주석을 풀고 실행해 보기)
-- ────────────────────────────────────────────────────────────────────────────
-- select user_id, nickname, trust_level, friend_code from public.user_profiles limit 10;
-- select policyname, cmd from pg_policies where tablename = 'user_profiles';
-- select policyname, cmd from pg_policies where tablename = 'friendships';
-- select proname, prosecdef from pg_proc
--   where pronamespace = 'public'::regnamespace
--     and proname in ('admin_set_trust_level', 'lookup_friend_by_code', 'accept_invite_ref', 'get_my_community_summary', 'list_my_friends', 'is_admin')
--   order by proname;
-- select has_function_privilege('anon', 'public.lookup_friend_by_code(text)', 'execute') as anon_lookup; -- false
