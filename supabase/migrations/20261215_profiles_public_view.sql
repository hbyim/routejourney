-- 루트로그 이슈 #12 (profiles 공개 열 제한) — 1단계: 공개 뷰 생성
-- 실행 위치: Supabase 대시보드 > SQL Editor > New query 에 전체 붙여넣고 Run
-- 여러 번 실행해도 안전합니다(idempotent). 기존 profiles 정책은 건드리지 않으므로
-- 이 단계만으로는 아무것도 깨지지 않고, 아직 민감 열 노출도 그대로입니다.
-- 다음 순서: (2단계) 타인 프로필을 이 뷰로 읽는 클라이언트 배포 확인
--            (3단계) supabase/migrations/20261215_profiles_lock.sql 실행으로 본 테이블 잠금

-- 공개 열만 담은 뷰. id, name, bio, color 외의 열은 뷰에 아예 없습니다.
-- security_invoker = false(기본값): 뷰 소유자 권한으로 읽으므로, 3단계에서
-- profiles 본 테이블을 본인 행만으로 조인 뒤에도 anon/타인이 공개 열을 읽을 수 있습니다.
-- (security_invoker = true 로 만들면 3단계 후 타인 프로필이 전부 비어 버립니다.)
-- security_barrier: 뷰 밖 조건이 먼저 평가돼 행이 새는 것을 막는 안전장치입니다.
create or replace view public.public_profiles
  with (security_invoker = false, security_barrier = true) as
  select id, name, bio, color
  from public.profiles;

-- 뷰는 읽기 전용으로만 엽니다.
revoke all on public.public_profiles from public;
revoke all on public.public_profiles from anon, authenticated;
grant select on public.public_profiles to anon, authenticated;

-- PostgREST가 새 뷰를 바로 인식하게 스키마 캐시를 새로고침합니다.
notify pgrst, 'reload schema';

-- ---------- 실행 후 확인 ----------
-- 1) 뷰에 공개 열 4개만 있는지 (민감 열이 목록에 없어야 함)
select column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'public_profiles'
order by ordinal_position;

-- 2) anon / authenticated 가 뷰를 읽을 수 있는지 (둘 다 true 여야 함)
select
  has_table_privilege('anon', 'public.public_profiles', 'select') as anon_can_read_view,
  has_table_privilege('authenticated', 'public.public_profiles', 'select') as auth_can_read_view;

-- 3) anon 역할로 실제 조회가 되는지 (공개 열만, 최대 3행)
--    SQL Editor는 기본이 관리자(postgres)라 RLS를 우회하므로, 역할을 바꿔 확인합니다.
set role anon;
select id, name, bio, color from public.public_profiles limit 3;
reset role;

-- 참고: 아래 쿼리는 열이 없어서 오류가 나는 것이 정상입니다(필요하면 따로 실행해 확인).
-- select terms_agreed_at from public.public_profiles limit 1;  -- ERROR: column does not exist
