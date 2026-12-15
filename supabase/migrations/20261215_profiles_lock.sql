-- 루트로그 이슈 #12 (profiles 공개 열 제한) — 3단계: 본 테이블 잠금
-- ⚠️ 실행 시점 주의: 아래 두 가지가 모두 끝난 뒤에만 실행하세요.
--   (1) supabase/migrations/20261215_profiles_public_view.sql 로 public_profiles 뷰를 만들었고,
--   (2) 타인 프로필을 뷰로 읽는 새 클라이언트가 웹에 배포돼 동작을 확인했다.
-- 이 SQL을 실행하면 구버전 클라이언트(스토어 업데이트 전 모바일 앱, 캐시된 옛 웹)는
-- 타인 프로필 이름·소개·색상이 '알 수 없음'으로 보이고 타인 프로필 화면이 비게 됩니다.
-- 본인 프로필 읽기/수정과 데이터 자체는 영향이 없습니다.
-- 실행 위치: Supabase 대시보드 > SQL Editor > New query 에 전체 붙여넣고 Run
-- 여러 번 실행해도 안전합니다(idempotent).

-- 1) 누구나 전체 행을 읽던 정책을 본인 행만으로 교체
drop policy if exists profiles_read on public.profiles;
drop policy if exists profiles_read_own on public.profiles;
create policy profiles_read_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

-- profiles_update 정책(본인 행만 수정)은 그대로 둡니다.

-- 2) 권한도 함께 조입니다(방어 심층화). 정책만으로도 막히지만, anon은 본 테이블에
--    닿을 이유가 없고, 클라이언트는 profiles를 insert/delete 하지 않습니다
--    (프로필 생성은 가입 트리거 handle_new_user가 security definer로 수행).
revoke all on public.profiles from anon;
revoke insert, delete, truncate, references, trigger on public.profiles from authenticated;
grant select, update on public.profiles to authenticated;

-- 3) 공개 뷰 권한이 그대로인지 다시 보장합니다(뷰는 소유자 권한으로 읽으므로
--    위에서 anon의 본 테이블 권한을 회수해도 뷰 조회는 계속 됩니다).
revoke all on public.public_profiles from public;
grant select on public.public_profiles to anon, authenticated;

notify pgrst, 'reload schema';

-- ---------- 실행 후 확인 ----------
-- 1) profiles 정책이 본인 행만인지 확인
--    profiles_read_own (SELECT, authenticated, id = auth.uid()) 와
--    profiles_update 만 있어야 하고, using(true) 정책이 없어야 합니다.
select policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public' and tablename = 'profiles'
order by policyname;

-- 2) anon은 본 테이블을 못 읽고, 뷰는 읽을 수 있어야 합니다.
select
  has_table_privilege('anon', 'public.profiles', 'select') as anon_can_read_profiles,       -- false 여야 함
  has_table_privilege('anon', 'public.public_profiles', 'select') as anon_can_read_view;     -- true 여야 함

-- 3) anon 역할로 실제 조회 확인: 뷰는 공개 열이 나오고, 본 테이블은 권한 오류가 정상입니다.
set role anon;
select id, name, bio, color from public.public_profiles limit 3;
reset role;

-- 참고: 아래 쿼리는 권한 오류(permission denied)가 나는 것이 정상입니다(따로 실행해 확인).
-- set role anon;
-- select id, terms_agreed_at, marketing_agreed, active_trip_id from public.profiles limit 1;
-- reset role;

-- 되돌리기(문제가 생겼을 때만): 아래를 실행하면 예전 상태로 돌아갑니다.
-- drop policy if exists profiles_read_own on public.profiles;
-- create policy profiles_read on public.profiles for select using (true);
-- grant select on public.profiles to anon;
-- notify pgrst, 'reload schema';
