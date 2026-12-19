# 출시·운영 체크리스트

2026-12-17 기준 현재 상태입니다. 이미 끝난 항목은 체크했고, 확인이 필요한 항목은 그렇게 표시했습니다.

## 현재 상태 (완료)

- [x] Supabase 프로젝트 생성, `supabase/schema.sql` 실행, URL·anon key를 `js/config.js`에 입력
- [x] 이메일 인증 켜짐 (가입 후 인증번호 입력), 비밀번호 규칙 10자 이상·영문+숫자+특수문자 (서버 최소 길이 설정은 대시보드 확인 필요)
- [x] 소셜 로그인: 서버 기준 Google·Facebook 켜짐 (Kakao는 미확인)
- [x] MapTiler 키 발급·입력, 허용 출처 제한 걸림 (타 도메인·무Referer 요청 403 실측)
- [x] 도메인 연결: https://mytripatoz.com (GitHub Pages, main 푸시 시 Actions가 gh-pages로 자동 배포)
- [x] Capacitor 네이티브 앱 (Android·iOS, `.github/workflows/mobile.yml` 빌드)
- [x] 운영자 정보 `config.js`의 `operator`에 입력됨 (공개 저장소에 있으므로 주소가 거주지 주소인지 확인 필요)
- [x] #11 포크 기본 공개 범위: 포크 모달(시작일·공개 범위 기본 나만 보기·소개글 복사 선택) 배포, 이슈 종료
- [x] #12 profiles 공개 열: `public_profiles` 뷰 생성 + 타인 프로필 조회 클라이언트 배포 (본 테이블 잠금은 모바일 업데이트 후, 아래 참조)
- [x] #13 사진 서명 URL 패치 main 반영·배포, `photo_path` 열 추가·백필 SQL 실행 완료 (버킷 비공개 전환은 모바일 업데이트 후)
- [x] #14 지도 키 웹/앱 분리 패치 반영, MapTiler 월 지출 상한 설정, 새 키 2개 발급·`js/config.js` 입력 완료 (웹 키 출처 제한·앱 키 User-Agent 제한 실측)
- [x] #15 Turnstile CAPTCHA 패치 반영, 위젯 생성·사이트 키 입력 완료, 사용자 브라우저에서 확인 완료 (Supabase 활성화는 모바일 업데이트 후)
- [x] 앱 버전 1.1.1로 bump (Android versionName·iOS MARKETING_VERSION, iOS 빌드 번호 2. 2026-12-19 루트라인 디자인을 넣으며 1.1.0에서 올림). Google Play 현재 버전 1.0.41, iOS 스토어 버전은 미확인

## 확인·결정 필요

- [ ] 비밀번호 재설정 메일용 SMTP 연결 여부 (Resend, AWS SES 등)
- [ ] 위치기반서비스사업 신고번호가 `operator.locationBusinessNumber`에 들어가 있는지 (`현재 위치` 버튼 표시 조건)
- [ ] `js/legal.js` 약관·방침 법률 검토와 `legalEffectiveDate` 확정
- [ ] 신고 운영자 알림 방식 결정 (메일/웹훅) — #15, 현재 신고 3인 자동 숨김만 동작
- [ ] 오류 수집(Sentry 등)과 방문 분석 도입 여부. 도입하면 개인정보처리방침 위탁 항목에 추가
- [ ] 백업 상태 확인 (아래 "백업" 참조) — #16
- [ ] 사진 버킷 백업 방식 결정 — #16
- [ ] 운영자 주소가 거주지 주소인지 확인 (공개 저장소 `js/config.js`의 `operator.address`)
- [ ] iOS 스토어 현재 버전 확인 (App Store Connect)

## 모바일 업데이트 묶음 (P0 #12~#15)

구버전 앱이 깨지는 변경을 한 번의 스토어 업데이트(1.1.1)로 묶습니다. 준비 패치는 모두 main에 반영됐습니다.

### 1. 빌드에 포함할 코드 패치 — 완료, 앱 빌드·스토어 배포만 남음

- [x] #13 사진 서명 URL 패치 main 반영 (서명 URL 표시+폴백, `photo_path` 저장), `photo_path` SQL 실행 완료
- [x] #14 지도 키 분리 패치 반영 + 새 키 2개 발급·입력, MapTiler 월 지출 상한 설정 완료
- [x] #15 CAPTCHA 패치 반영 + Turnstile 위젯 생성·사이트 키 입력, 사용자 브라우저 확인 완료 (비밀 키는 활성화 시점에 Supabase에만 입력)
- [x] #11 포크 모달·#12 `public_profiles` 뷰 조회 main 포함 확인
- [x] 루트라인 디자인(#39) main 반영: 아이콘 색, 떠 있는 탭바, 포크 동선 표시
- [x] 버전 1.1.1 bump (Google Play 현재 1.0.41, iOS 스토어 버전 미확인 — 제출 전 확인)
- [ ] 앱 빌드·스토어 배포: GitHub Actions `routelog-android` 아티팩트(1.1.1은 버전 코드 52, 업로드 키 서명 확인됨) 또는 로컬 빌드로 Play Console 제출, iOS는 Xcode Archive로 App Store Connect 제출
- [ ] 실기기 검증: 루트라인 디자인(탭바, 가이드 카드 동선, 다크 모드), 지도 타일·장소 검색(앱 키), 로그인 폼 Turnstile iframe·로그인 성공, 사진 표시, 포크 기본값 나만 보기, 타인 프로필·댓글 작성자 표시

### 2. 스토어 배포 후 실행할 서버 작업 (순서 중요)

1. [x] #13 `photo_path` 열 추가·백필 SQL (`supabase/migrations/20261215_photo_path.sql`) — 2026-12-17 실행 완료
2. [ ] #12 profiles 본 테이블 잠금 SQL `routelog-issue12-stage2.sql` (= `supabase/migrations/20261215_profiles_lock.sql`)
   - 검증: anon으로 profiles 민감 열 조회 차단, `public_profiles` 공개 열 조회 정상, 타인 프로필 표시 정상
3. [ ] #13 사진 버킷 비공개 전환 SQL (`supabase/migrations/20261215_photos_private.sql`, 패치에 포함)
   - 검증: 비공개 사진 옛 공개 주소 400/404, 공개 가이드 사진 비로그인 표시, 링크 가이드·본인 비공개 사진 표시, 타인 서명 발급 거부
   - 주의: `supabase/schema.sql`의 버킷 `public=true` 절을 이때 함께 수정 (재실행 시 재공개 방지)
4. [ ] #15 rate limit SQL `routelog-issue15-ratelimit.sql` (= 패치의 `supabase/migrations/20261215_rate_limit.sql`)
   - 검증: 확인 쿼리로 트리거 존재 확인, 정상 포스팅·편집이 막히지 않는지 확인
5. [ ] #15 Supabase Authentication > Attack Protection(Bot and Abuse Protection)에서 CAPTCHA 켜기 (Turnstile 비밀 키 입력)
   - 검증: 가입·비밀번호 로그인·비밀번호 재설정·인증번호 재발송 실측. 문제 시 토글을 끄면 즉시 복구
6. [ ] 구 공용 MapTiler 키 삭제 (웹 배포 후 캐시된 옛 웹이 구 키를 쓰므로 기간을 두고 삭제)
   - 검증: 웹·앱 지도 타일과 장소 검색 정상

주의: 2·3·5를 스토어 업데이트 배포 전에 실행하면 구버전 앱에서 타인 프로필이 비고, 사진이 깨지고, 가입·로그인이 거부됩니다.

## 백업

- Supabase 자동 백업은 유료 플랜만: Pro 일일 백업 7일 보관, Team 14일, Enterprise 최대 30일. Free는 자동 백업 없음. PITR은 유료 애드온(7일 창 약 $100/월)이며 켜면 일일 백업이 대체됩니다.
- 확인 위치: Supabase 대시보드 > Database > Backups (최신 백업 날짜 확인), 조직 플랜은 Billing에서 확인.
- **사진 버킷 파일은 DB 백업에 포함되지 않습니다** (메타데이터 행만 포함). 별도 복사가 필요합니다.
- 수동 백업: `supabase db dump`(스키마) + `--data-only`(데이터) 또는 `pg_dump`. 사진은 Storage > Settings에서 S3 액세스 키를 만들어 rclone 등으로 버킷 복사.
- 복원 절차: 대시보드 Database > Backups에서 복원(유료) 또는 새 프로젝트에 덤프 복원 후 사진 파일을 같은 버킷·경로로 복사. 복원 후 가이드·포스트·사진 표시와 로그인 확인.
- 최소 대안(백업이 없을 때): 주 1회 DB 덤프 + 사진 버킷 복사를 외부 저장소에 보관하고, 날짜별 폴더로 최근 4주치 유지. 분기 1회 새 프로젝트에 복원해 보는 훈련 권장.
