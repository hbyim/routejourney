-- #13 준비 1단계: 사진 경로 열 추가와 기존 사진 백필 (언제 실행해도 안전, 재실행 가능)
-- 클라이언트는 이 열이 없어도 동작하므로(폴백) 배포 순서와 무관하게 실행할 수 있다.
alter table public.posts add column if not exists photo_path text;
update public.posts
set photo_path = substring(photo_url from '/object/public/photos/([^?#]+)')
where photo_path is null and photo_url like '%/object/public/photos/%';
create index if not exists posts_photo_path_idx on public.posts (photo_path) where photo_path is not null;

-- 확인: 사진이 있는데 경로가 비어 있는 포스팅 수 (0이어야 함)
-- select count(*) from public.posts where photo_url is not null and photo_path is null;
