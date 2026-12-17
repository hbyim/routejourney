-- 루트로그 #15 작성 rate limit
-- ⚠ 아직 실행하지 마세요. 모바일 스토어 업데이트 배포 후 단계입니다.
-- Supabase 대시보드 > SQL Editor 에 전체 붙여넣고 Run. 여러 번 실행해도 안전합니다.
--
-- 목적: 새 계정이 짧은 시간에 대량 포스팅·덧글·가이드를 만들 수 없게 서버(DB)에서 막는다.
-- 클라이언트 검사가 아니라 insert 트리거라 API를 직접 호출해도 걸린다.
--
-- 임계값 (시간당 / 가입 24시간 이내 계정 시간당 / 하루):
--   포스트 30 / 10 / 100, 덧글 30 / 10 / 100, 가이드(포크 포함) 10 / 3 / 30,
--   스팟 30 / 10 / 100, 신고 20 / 10 / 50, 팔로우 60 / 20 / 200,
--   좋아요·저장 각 120 / 60 / 제한 없음
-- 정상 여행 기록(하루 수십 개 포스팅)이나 가이드 편집은 막지 않는 수준이다.
-- 가이드·스팟은 upsert로 저장되므로, 이미 있는 행의 수정은 세지 않는다.
--
-- 함께 하는 것: created_at을 서버 시각으로 강제한다. 지금까지는 클라이언트가
-- created_at을 과거로 넣어 보낼 수 있어, 시간당 개수를 세는 방식이 우회될 수 있었다.
--
-- 초과 시 오류: rate_limit_exceeded (클라이언트가 "짧은 시간에 너무 많이
-- 작성했어요. 잠시 후 다시 시도해주세요."로 바꿔 보여준다 — 준비 패치 포함)

-- ---------- created_at 서버 시각 강제 ----------
create or replace function public.force_created_at() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    -- 가이드·스팟은 upsert 수정 때도 insert 트리거가 먼저 돌므로,
    -- 이미 있는 행이면 원래 created_at을 건드리지 않는다
    if tg_table_name = 'guides' and exists (select 1 from public.guides where id = new.id) then
      return new;
    end if;
    if tg_table_name = 'spots' and exists (select 1 from public.spots where id = new.id) then
      return new;
    end if;
    new.created_at := now();
  end if;
  return new;
end $$;

-- ---------- rate limit 본체 ----------
-- 인자: 작성자 열 이름, 시간당 상한, 신규 계정(24시간 이내) 시간당 상한, 하루 상한(0=없음)
create or replace function public.rate_limit_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
  lim int := tg_argv[1]::int;
  new_lim int := tg_argv[2]::int;
  daily int := tg_argv[3]::int;
  acct timestamptz;
  n int;
begin
  if current_user not in ('authenticated', 'anon') or actor is null then
    return new;
  end if;
  -- 이미 있는 가이드·스팟의 수정(upsert)은 새 작성이 아니므로 세지 않는다
  if tg_table_name = 'guides' and exists (select 1 from public.guides where id = new.id) then
    return new;
  end if;
  if tg_table_name = 'spots' and exists (select 1 from public.spots where id = new.id) then
    return new;
  end if;
  select created_at into acct from public.profiles where id = actor;
  if acct is not null and acct > now() - interval '24 hours' then
    lim := new_lim;
  end if;
  execute format(
    'select count(*) from public.%I where %I = $1 and created_at > now() - interval ''1 hour''',
    tg_table_name, tg_argv[0]) into n using actor;
  if n >= lim then
    raise exception 'rate_limit_exceeded' using errcode = 'P0001',
      hint = tg_table_name || ' hourly limit ' || lim;
  end if;
  if daily > 0 then
    execute format(
      'select count(*) from public.%I where %I = $1 and created_at > now() - interval ''24 hours''',
      tg_table_name, tg_argv[0]) into n using actor;
    if n >= daily then
      raise exception 'rate_limit_exceeded' using errcode = 'P0001',
        hint = tg_table_name || ' daily limit ' || daily;
    end if;
  end if;
  return new;
end $$;

-- ---------- 개수 세기용 인덱스 ----------
create index if not exists posts_user_created_idx on public.posts (user_id, created_at desc);
create index if not exists comments_user_created_idx on public.comments (user_id, created_at desc);
create index if not exists guides_owner_created_idx on public.guides (owner_id, created_at desc);
create index if not exists spots_creator_created_idx on public.spots (created_by, created_at desc);
create index if not exists reports_reporter_created_idx on public.reports (reporter_id, created_at desc);
create index if not exists follows_follower_created_idx on public.follows (follower_id, created_at desc);
create index if not exists likes_user_created_idx on public.likes (user_id, created_at desc);
create index if not exists saves_user_created_idx on public.saves (user_id, created_at desc);

-- ---------- 트리거 연결 ----------
drop trigger if exists posts_force_created on public.posts;
create trigger posts_force_created before insert on public.posts
  for each row execute function public.force_created_at();
drop trigger if exists posts_rate_limit on public.posts;
create trigger posts_rate_limit before insert on public.posts
  for each row execute function public.rate_limit_insert('user_id', '30', '10', '100');

drop trigger if exists comments_force_created on public.comments;
create trigger comments_force_created before insert on public.comments
  for each row execute function public.force_created_at();
drop trigger if exists comments_rate_limit on public.comments;
create trigger comments_rate_limit before insert on public.comments
  for each row execute function public.rate_limit_insert('user_id', '30', '10', '100');

drop trigger if exists guides_force_created on public.guides;
create trigger guides_force_created before insert on public.guides
  for each row execute function public.force_created_at();
drop trigger if exists guides_rate_limit on public.guides;
create trigger guides_rate_limit before insert on public.guides
  for each row execute function public.rate_limit_insert('owner_id', '10', '3', '30');

drop trigger if exists spots_force_created on public.spots;
create trigger spots_force_created before insert on public.spots
  for each row execute function public.force_created_at();
drop trigger if exists spots_rate_limit on public.spots;
create trigger spots_rate_limit before insert on public.spots
  for each row execute function public.rate_limit_insert('created_by', '30', '10', '100');

drop trigger if exists reports_force_created on public.reports;
create trigger reports_force_created before insert on public.reports
  for each row execute function public.force_created_at();
drop trigger if exists reports_rate_limit on public.reports;
create trigger reports_rate_limit before insert on public.reports
  for each row execute function public.rate_limit_insert('reporter_id', '20', '10', '50');

drop trigger if exists follows_force_created on public.follows;
create trigger follows_force_created before insert on public.follows
  for each row execute function public.force_created_at();
drop trigger if exists follows_rate_limit on public.follows;
create trigger follows_rate_limit before insert on public.follows
  for each row execute function public.rate_limit_insert('follower_id', '60', '20', '200');

drop trigger if exists likes_force_created on public.likes;
create trigger likes_force_created before insert on public.likes
  for each row execute function public.force_created_at();
drop trigger if exists likes_rate_limit on public.likes;
create trigger likes_rate_limit before insert on public.likes
  for each row execute function public.rate_limit_insert('user_id', '120', '60', '0');

drop trigger if exists saves_force_created on public.saves;
create trigger saves_force_created before insert on public.saves
  for each row execute function public.force_created_at();
drop trigger if exists saves_rate_limit on public.saves;
create trigger saves_rate_limit before insert on public.saves
  for each row execute function public.rate_limit_insert('user_id', '120', '60', '0');

-- ---------- 확인 쿼리 ----------
-- 1) 트리거가 16개(테이블 8개 x 2) 붙었는지
select event_object_table, trigger_name
from information_schema.triggers
where trigger_schema = 'public'
  and (trigger_name like '%_rate_limit' or trigger_name like '%_force_created')
order by event_object_table, trigger_name;

-- 2) 최근 1시간 작성량이 가장 많은 계정 (상한에 닿는 계정이 있는지 감시용)
select 'posts' as kind, count(*) as last_hour from public.posts where created_at > now() - interval '1 hour'
union all
select 'comments', count(*) from public.comments where created_at > now() - interval '1 hour'
union all
select 'guides', count(*) from public.guides where created_at > now() - interval '1 hour';

-- 되돌리기 (필요할 때만 아래 주석을 풀고 실행):
-- drop trigger if exists posts_rate_limit on public.posts;
-- drop trigger if exists comments_rate_limit on public.comments;
-- drop trigger if exists guides_rate_limit on public.guides;
-- drop trigger if exists spots_rate_limit on public.spots;
-- drop trigger if exists reports_rate_limit on public.reports;
-- drop trigger if exists follows_rate_limit on public.follows;
-- drop trigger if exists likes_rate_limit on public.likes;
-- drop trigger if exists saves_rate_limit on public.saves;
