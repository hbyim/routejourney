-- #13 마지막 단계: photos 버킷 비공개 전환 + 서명 URL 발급 정책
-- !!! 아직 실행하지 마세요 !!!
-- 전제: 서명 URL을 쓰는 클라이언트(웹+모바일 스토어 업데이트)가 배포된 뒤에만 실행한다.
-- 실행하면 구버전 앱의 사진(공개 주소)이 전부 깨지고, 이미 공유된 사진 직접 링크도 죽는다.
-- 되돌리기: 버킷 public = true 로 되돌리고 photos_read 정책을 using (bucket_id = 'photos') 로 복원.

-- 구버전 앱이 그 사이 올린 사진(photo_path 없음)까지 백필
update public.posts
set photo_path = substring(photo_url from '/object/public/photos/([^?#]+)')
where photo_path is null and photo_url like '%/object/public/photos/%';

-- 이 경로의 사진을 읽어도 되는지: 작성자 본인, 또는 전체 공개·링크 공유 가이드에 들어간 포스팅
-- (posts_read 정책과 같은 기준. 숨김 포스팅은 작성자만)
create or replace function public.can_read_photo(path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.posts p
    where (p.photo_path = path or p.photo_url like '%/object/public/photos/' || path)
      and (p.user_id = auth.uid() or (not p.hidden and public.can_read_post(p.id)))
  )
$$;
revoke all on function public.can_read_photo(text) from public;
grant execute on function public.can_read_photo(text) to anon, authenticated;

-- 서명 URL 발급은 storage.objects SELECT 정책으로 판정된다.
-- 본인 폴더는 항상 허용(목록·삭제·본인 사진), 그 외에는 포스팅 공개 범위를 따른다.
drop policy if exists photos_read on storage.objects;
create policy photos_read on storage.objects for select
  using (bucket_id = 'photos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.can_read_photo(name)));

-- 버킷 비공개: 공개 주소(/object/public/...)가 더 이상 동작하지 않는다
update storage.buckets set public = false where id = 'photos';

-- 확인 쿼리
-- select id, public from storage.buckets where id = 'photos';  -- public = false
-- 비공개 가이드 사진의 옛 공개 주소를 브라우저에서 열면 400/404 여야 한다.
