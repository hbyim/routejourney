/*
 * 루트로그 설정
 * supabaseUrl 과 supabaseAnonKey 를 채우면 실서비스 모드(회원가입, 서버 저장, 사진 업로드)로 동작합니다.
 * 비워두면 지금처럼 브라우저에만 저장하는 체험 모드로 동작합니다.
 * anon key 는 공개용 키라서 이 파일에 넣어 배포해도 됩니다. service_role 키는 절대 넣지 마세요.
 */
window.RL_CONFIG = {
  supabaseUrl: 'https://cubhtvjqpbftgjvclved.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN1Ymh0dmpxcGJmdGdqdmNsdmVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE3MDUzNzUsImV4cCI6MjEwNzI4MTM3NX0.FDQ4glRZJ337Hk8NSuM5KLPzuMPCqjQg6wgFBB7718M',

  // 로그인 수단
  auth: { email: true, google: false, kakao: false },

  // 지도: MapTiler(유료) API 키. 넣으면 지도 타일과 장소 검색을 MapTiler로 씁니다.
  // MapTiler 콘솔에서 허용 출처를 https://mytripatoz.com, https://localhost(안드로이드), capacitor://localhost(iOS)로 제한하세요.
  maptilerKeyWeb: 'ktW8dllXVWoINXj9EmOI',
  maptilerKeyApp: 'LOXxNzKNGeyzhjNQ5cIE',
  // 키가 없을 때 쓰는 지도 타일. OpenStreetMap 기본 타일은 상용 트래픽에 쓸 수 없습니다.
  tileUrl: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution: '&copy; OpenStreetMap',
  // 장소 검색 키. 비워두면 maptilerKey를 쓰고, 그것도 없으면 OpenStreetMap Nominatim(무료, 소량 사용만 허용)을 씁니다.
  geocodeKey: '',
  // 웹/앱 키를 분리하면 아래 두 칸을 채우세요. 비워두면 maptilerKey를 씁니다.
  // 웹 키: MapTiler 콘솔 Allowed HTTP origins에 mytripatoz.com만 등록.
  // 앱 키: Allowed user-agent header에 RouteLogApp 등록(앱이 네이티브 요청에 이 UA를 붙입니다).
  maptilerKeyWeb: '',
  maptilerKeyApp: '',

  // 운영자 정보: 약관, 개인정보처리방침, 화면 하단에 표시됩니다.
  operator: {
    serviceName: '루트로그',
    companyName: 'linkandpick(링크앤픽)', // 상호
    ceo: '장연옥',            // 대표자
    businessNumber: '202-32-02207', // 사업자등록번호
    mailOrderNumber: '',      // 통신판매업 신고번호 (유료 기능 도입 시)
    locationBusinessNumber: '2109', // 위치기반서비스사업 신고번호
    address: '서울특별시 광진구 아차산로70길 62, 303동 205호(광장동, 현대아파트)',
    email: 'support@mytripatoz.com', // 고객 문의 및 신고 접수
    privacyOfficer: '장연옥', // 개인정보 보호책임자 이름
    locationOfficer: '',      // 위치정보관리책임자 이름 (비우면 개인정보 보호책임자)
    privacyEmail: ''
  },
  legalEffectiveDate: '2026-11-01',
  // 문서별 시행일과 변경 이력 (없으면 legalEffectiveDate)
  legalDates: { privacy: '2026-12-01', location: '2026-12-01' },
  legalHistory: {
    privacy: '2026-11-01 최초 시행, 2026-11-20 개정(국외 이전·위탁 상세, 법정 보관 정보 추가), 2026-12-01 개정(지도 제공자 MapTiler 위탁·국외 이전 추가)',
    location: '2026-11-01 최초 시행, 2026-11-20 개정(조항 정비), 2026-12-01 개정(현재 위치를 앱에서만 제공)'
  },

  // '현재 위치' 버튼(안드로이드·iOS 앱에서만 표시). 'auto'는 위의 위치기반서비스사업 신고번호를 채우면 자동으로 켜져요.
  // true면 신고번호가 없어도 켜고, false면 항상 숨겨요.
  currentLocation: 'auto',

  // 웹 주소. 안드로이드·iOS 앱 안에서는 페이지 주소가 기기 내부 주소라서, 공유 링크와 메일 링크에 이 주소를 쓴다.
  publicUrl: 'https://mytripatoz.com/'
};
