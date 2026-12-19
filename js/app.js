/* 루트로그 RouteLog: 포스팅이 여행가이드가 되고, 가이드를 포크해 다시 공유하는 여행 SNS */
(function () {
  'use strict';

  const CFG = window.RL_CONFIG || {};
  // 안드로이드·iOS 앱(Capacitor) 안에서 실행 중인지
  const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform());
  const NativeShare = NATIVE && window.Capacitor.Plugins && window.Capacitor.Plugins.Share;
  // '현재 위치' 기능. 'auto'면 위치기반서비스사업 신고번호(operator.locationBusinessNumber)가 있을 때만 켠다.
  const LOC_ON = CFG.currentLocation === true || (CFG.currentLocation !== false && !!(CFG.operator && CFG.operator.locationBusinessNumber));
  // '현재 위치'는 안드로이드·iOS 앱에서만 제공한다. 웹에서는 버튼과 가입 동의 항목을 숨기고,
  // 앱에서 동의한 사람이 웹에서도 철회할 수 있도록 프로필의 동의 스위치만 남긴다.
  const LOC_APP = LOC_ON && NATIVE;
  const DB_KEY = 'routelog.v1';
  const TOKYO = [35.6812, 139.7671];
  const CATS = {
    sight: { label: '관광', color: '#0e6b73' },
    food: { label: '식당', color: '#be185d' },
    cafe: { label: '카페', color: '#a16207' },
    shop: { label: '쇼핑', color: '#7c3aed' },
    stay: { label: '숙소', color: '#2563eb' },
    etc: { label: '기타', color: '#64748b' }
  };
  const VIS = { public: '전체 공개', link: '링크가 있는 사람만', private: '나만 보기' };
  const REPORT_REASONS = ['스팸·광고', '허위 정보', '음란·폭력·혐오', '저작권 침해(남의 사진·글)', '개인정보·위치 노출', '기타'];

  /* ---------- 저장소 ----------
   * 로컬 모드: 모든 데이터가 이 브라우저 localStorage 에 있다 (샘플 데이터로 시작).
   * 서버 모드: config.js 에 Supabase 키가 있으면 cloud.js 가 서버에서 읽고 쓴다. db 는 화면용 캐시다. */
  let cloud = null;
  let db = null;
  const emptyDb = () => ({ version: 1, me: null, users: {}, spots: {}, posts: {}, comments: {}, guides: {}, likes: {}, saves: {}, follows: {}, progress: {}, blocks: {}, activeTripId: null, seq: 100 });
  function loadLocal() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) return Object.assign(emptyDb(), JSON.parse(raw));
    } catch (e) { /* 저장소 접근 불가: 샘플로 시작 */ }
    return Object.assign(emptyDb(), window.RL_SEED());
  }
  function save() {
    if (cloud) return true;
    try { localStorage.setItem(DB_KEY, JSON.stringify(db)); return true; } catch (e) {
      toast('기기 저장 공간이 부족해요. 사진 수를 줄여주세요.');
      return false;
    }
  }
  // 서버 쓰기 결과 처리: 화면은 먼저 바꾸고, 실패하면 알려준다
  function push(p) {
    if (!p || !p.then) return p;
    return p.catch(err => {
      console.error(err);
      // 원인을 알 수 있게 서버가 돌려준 코드와 메시지 앞부분을 함께 보여준다
      const detail = err && [err.code || err.statusCode, err.message].filter(Boolean).join(' ').slice(0, 90);
      toast(navigator.onLine === false ? '오프라인이에요. 연결되면 다시 시도해주세요.' : err && err.userMessage || `서버에 저장하지 못했어요.${detail ? ` (${detail})` : ' 잠시 후 다시 시도해주세요.'}`);
      throw err;
    });
  }
  const quiet = p => { if (p && p.catch) p.catch(() => {}); };
  const uid = p => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : p + '_' + Date.now().toString(36) + (db.seq++).toString(36);
  const me = () => db.me ? db.users[db.me] : null;

  /* ---------- 유틸 ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 쓴 돈은 정수로 저장한다. 원·엔은 그 단위 그대로, 달러·위안은 센트·펀(1/100) 단위로 저장한다.
  // 통화가 없는 예전 기록은 엔으로 본다.
  const CURRENCIES = {
    KRW: { label: '원', dec: 0, fmt: v => v + '원' },
    JPY: { label: '엔', dec: 0, fmt: v => v + '엔' },
    USD: { label: '$', dec: 2, fmt: v => '$' + v },
    CNY: { label: '위안', dec: 2, fmt: v => v + '위안' }
  };
  const curOf = c => CURRENCIES[c] ? c : 'JPY';
  // 방문했을 때 날씨. 포스팅할 때 그림으로 고르고, 스팟 화면에서 그곳의 날씨 기록을 모아 보여준다.
  const SUN = '<circle cx="12" cy="12" r="4.2" fill="#f5b301"/><g stroke="#f5b301" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g>';
  const CLOUD = (fill, y = 0) => `<path transform="translate(0 ${y})" d="M7 18.5h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.5 1.6A3.2 3.2 0 0 0 7 18.5z" fill="${fill}"/>`;
  const WEATHER = {
    sunny: { label: '맑음', svg: SUN },
    partly: { label: '구름 조금', svg: '<g transform="translate(-3 -3) scale(.8)">' + SUN + '</g>' + CLOUD('#cfd8dc', 2) },
    cloudy: { label: '흐림', svg: CLOUD('#90a4ae', -1) },
    rain: { label: '비', svg: CLOUD('#78909c', -3) + '<g stroke="#1e88e5" stroke-width="2" stroke-linecap="round"><path d="M8.5 18.5l-1 2.5M12.5 18.5l-1 2.5M16.5 18.5l-1 2.5"/></g>' },
    storm: { label: '뇌우', svg: CLOUD('#607d8b', -3) + '<path d="M12.5 15.5l-3 4.5h3l-1.5 3.5 4-5h-3l1.5-3z" fill="#f5b301"/>' },
    snow: { label: '눈', svg: CLOUD('#b0bec5', -3) + '<g fill="#64b5f6"><circle cx="8.5" cy="19.5" r="1.3"/><circle cx="12.5" cy="21" r="1.3"/><circle cx="16.5" cy="19.5" r="1.3"/></g>' },
    fog: { label: '안개', svg: CLOUD('#b0bec5', -4) + '<g stroke="#90a4ae" stroke-width="2" stroke-linecap="round"><path d="M4 17.5h16M6 21h12"/></g>' }
  };
  const wxIcon = (k, size = 20) => WEATHER[k] ? `<svg class="wx" viewBox="0 0 24 24" width="${size}" height="${size}" role="img" aria-label="${WEATHER[k].label}"><title>${WEATHER[k].label}</title>${WEATHER[k].svg}</svg>` : '';
  const wxChip = k => WEATHER[k] ? `<span class="wx-chip">${wxIcon(k, 18)}${WEATHER[k].label}</span>` : '';
  const wxOf = v => WEATHER[v] ? v : null;
  const toMinor = (v, c) => Math.max(0, Math.round((+v || 0) * (CURRENCIES[curOf(c)].dec ? 100 : 1)));
  function money(n, c) {
    if (!n) return '무료';
    const cur = CURRENCIES[curOf(c)];
    const v = cur.dec ? n / 100 : n;
    return cur.fmt(v.toLocaleString('ko-KR', { minimumFractionDigits: cur.dec && n % 100 ? 2 : 0, maximumFractionDigits: cur.dec }));
  }
  // 통화가 섞인 합계는 통화별로 따로 더해 이어 붙인다
  function moneySum(posts) {
    const by = {};
    posts.forEach(p => { if (p && p.cost) by[curOf(p.currency)] = (by[curOf(p.currency)] || 0) + p.cost; });
    const keys = Object.keys(CURRENCIES).filter(k => by[k]);
    return keys.length ? keys.map(k => money(by[k], k)).join(' + ') : '무료';
  }
  function lastCurrency(set) {
    try {
      if (set) localStorage.setItem('routelog.currency', set);
      return curOf(localStorage.getItem('routelog.currency'));
    } catch (e) { return curOf(set); }
  }
  function fmtTime(iso) {
    // 현지 시차가 적힌 기록(예: +09:00)은 그 현지 시각 그대로 보여준다
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d).*([+-]\d\d:\d\d)$/.exec(iso || '');
    if (m && m[6] !== '+00:00') return `${+m[2]}월 ${+m[3]}일 ${m[4]}:${m[5]}`;
    const d = new Date(iso);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  function ago(iso) {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return '방금';
    if (m < 60) return m + '분 전';
    if (m < 1440) return Math.round(m / 60) + '시간 전';
    if (m < 43200) return Math.round(m / 1440) + '일 전';
    return fmtTime(iso);
  }
  /* 비밀번호 규칙: KISA 권고 수준(문자 종류 조합 + 길이)에 흔한 패턴 차단을 더했다. 서버(Supabase)에도 최소 길이·문자 조건을 같이 건다. */
  const COMMON_PW = ['password', 'passwd', 'qwerty', 'asdf', 'zxcv', '1q2w3e', 'q1w2e3', 'iloveyou', 'admin', 'letmein', 'welcome', 'routelog', 'abc123', '123qwe', 'qwe123', 'p@ssw0rd', 'passw0rd'];
  function passwordRules(pw, email) {
    pw = pw || '';
    const low = pw.toLowerCase();
    const id = String(email || '').split('@')[0].toLowerCase();
    let seq = false;
    for (let i = 0; i + 3 < low.length; i++) {
      const c = [0, 1, 2, 3].map(k => low.charCodeAt(i + k));
      if (c.every((x, k) => !k || x - c[k - 1] === 1) || c.every((x, k) => !k || x - c[k - 1] === -1)) { seq = true; break; }
    }
    return [
      { ok: pw.length >= 10 && pw.length <= 72, text: '10자 이상' },
      { ok: /[a-z]/i.test(pw) && /\d/.test(pw) && /[^a-z0-9\s]/i.test(pw), text: '영문, 숫자, 특수문자를 모두 포함' },
      { ok: pw.length > 0 && !/(.)\1\1/.test(pw) && !seq, text: '같은 문자 3번 반복이나 1234·abcd 같은 연속 문자 없음' },
      { ok: pw.length > 0 && !(id.length >= 3 && low.includes(id)) && !COMMON_PW.some(w => low.includes(w)) && !/\s/.test(pw), text: '이메일 아이디, 흔한 단어(password, qwerty 등), 공백 없음' }
    ];
  }
  const passwordOk = (pw, email) => passwordRules(pw, email).every(r => r.ok);
  function pwRulesHtml(pw, email) {
    return passwordRules(pw, email).map(r => `<li class="${r.ok ? 'ok' : ''}">${r.ok ? '✓' : '·'} ${esc(r.text)}</li>`).join('');
  }
  function pwFields(label) {
    return `<label>${label}<input class="input" type="password" name="password" required minlength="10" maxlength="72" autocomplete="new-password" data-pw></label>
      <ul class="pw-rules" aria-live="polite">${pwRulesHtml('', '')}</ul>
      <label>비밀번호 확인<input class="input" type="password" name="password2" required minlength="10" maxlength="72" autocomplete="new-password"></label>`;
  }
  // 메일 인증번호 입력 칸. type: signup | recovery
  function codeForm(email, type) {
    const recovery = type === 'recovery';
    return `<form class="form flat code-form" data-form="${recovery ? 'reset-code' : 'verify'}" data-email="${esc(email)}">
      <p><b>${esc(email)}</b>로 인증번호를 보냈어요.</p>
      <label>인증번호<input class="input otp" name="token" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" maxlength="10" placeholder="6자리 숫자" aria-describedby="codeHelp"></label>
      ${recovery ? `<input type="hidden" name="email" value="${esc(email)}" data-pw-email>${pwFields('새 비밀번호')}` : ''}
      ${captchaHtml()}
      <button class="btn big block">${recovery ? '비밀번호 바꾸기' : '인증하고 가입 완료'}</button>
      <div class="row between small"><button type="button" class="linkish" data-act="resend-code" data-email="${esc(email)}" data-type="${type}">번호 다시 받기</button><span class="muted" data-cooldown></span></div>
      <p class="small muted" id="codeHelp">메일이 안 보이면 스팸함을 확인해주세요. 메일의 링크를 눌러도 돼요.</p>
    </form>`;
  }
  // 번호 다시 받기는 60초에 한 번
  let codeSentAt = 0;
  function startCooldown() {
    codeSentAt = Date.now();
    const tick = () => {
      const left = 60 - Math.floor((Date.now() - codeSentAt) / 1000);
      document.querySelectorAll('[data-cooldown]').forEach(el => { el.textContent = left > 0 ? `${left}초 후 다시 받을 수 있어요` : ''; });
      if (left > 0) setTimeout(tick, 1000);
    };
    tick();
  }
  const codeError = err => {
    const m = (err && (err.code || '') + ' ' + (err.message || '')) || '';
    // 서버는 틀린 번호와 만료된 번호를 같은 오류(otp_expired)로 돌려준다
    return /rate|limit|too many/i.test(m) ? '시도가 너무 많아요. 잠시 후 다시 시도해주세요.'
      : /expired|invalid|token|otp/i.test(m) ? '번호가 맞지 않거나 만료됐어요. 메일의 숫자를 확인하거나 번호를 다시 받아주세요.'
      : '확인하지 못했어요. 잠시 후 다시 시도해주세요.';
  };
  let codeFails = 0;
  function passwordError(err) {
    const m = (err && ((err.code || '') + ' ' + (err.message || ''))) || '';
    if (/weak|short|characters|pwned|leaked/i.test(m)) return '서버에서 비밀번호가 약하다고 판단했어요. 규칙에 맞게 더 길고 복잡하게 정해주세요.';
    if (/same/i.test(m)) return '지금 비밀번호와 같아요.';
    if (/reauth/i.test(m)) return '보안을 위해 다시 로그인한 뒤 바꿔주세요.';
    return '비밀번호를 저장하지 못했어요.';
  }

  /* ---------- 로봇 확인 (Cloudflare Turnstile) ----------
   * config.js의 turnstileSiteKey가 비어 있으면 아무것도 하지 않는다.
   * Supabase에서 CAPTCHA 보호를 켜면 가입·로그인·비밀번호 재설정·인증번호
   * 재발송에 토큰이 필요하므로, 켜기 전에 사이트 키를 채운 버전을 먼저 배포한다.
   * 앱(Capacitor) 안에서는 출처가 capacitor://localhost(iOS)라 위젯이 직접
   * 뜨지 않을 수 있어, 공개 웹 주소의 captcha.html을 iframe으로 열어 토큰을 받는다. */
  const CAPTCHA_KEY = CFG.turnstileSiteKey || '';
  const captchaHtml = () => CAPTCHA_KEY ? '<div class="captcha-box" data-captcha></div>' : '';
  let turnstileLoading = null;
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve();
    if (!turnstileLoading) turnstileLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true; s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
    return turnstileLoading;
  }
  function mountCaptchas(root) {
    if (!CAPTCHA_KEY || !root) return;
    root.querySelectorAll('[data-captcha]').forEach(box => {
      const form = box.closest('form');
      if (!form || form._captchaMounted) return;
      form._captchaMounted = true;
      if (NATIVE && CFG.publicUrl) {
        const frame = document.createElement('iframe');
        frame.src = CFG.publicUrl.replace(/\/?$/, '/') + 'captcha.html?sitekey=' + encodeURIComponent(CAPTCHA_KEY);
        frame.title = '로봇 확인';
        frame.style.cssText = 'border:0;width:100%;height:76px';
        box.appendChild(frame);
        form._captchaFrame = frame;
      } else {
        loadTurnstile().then(() => {
          form._captchaWidget = window.turnstile.render(box, {
            sitekey: CAPTCHA_KEY,
            callback: token => { form._captchaToken = token; },
            'expired-callback': () => { form._captchaToken = ''; },
            'error-callback': () => { form._captchaToken = ''; }
          });
        }).catch(() => { box.textContent = '로봇 확인을 불러오지 못했어요. 연결을 확인해주세요.'; });
      }
    });
  }
  // 앱 iframe(captcha.html)이 보낸 토큰 받기. 공개 웹 주소에서 온 것만 인정한다.
  window.addEventListener('message', e => {
    if (!CAPTCHA_KEY || !CFG.publicUrl) return;
    let origin = '';
    try { origin = new URL(CFG.publicUrl).origin; } catch (_) { return; }
    if (e.origin !== origin || !e.data || e.data.type !== 'routelog-captcha') return;
    document.querySelectorAll('form').forEach(form => {
      if (form._captchaFrame && form._captchaFrame.contentWindow === e.source) form._captchaToken = e.data.token || '';
    });
  });
  // 토큰은 한 번만 쓸 수 있어 시도할 때마다 위젯을 새로 받는다
  function resetCaptcha(form) {
    if (!form) return;
    form._captchaToken = '';
    if (form._captchaWidget != null && window.turnstile) window.turnstile.reset(form._captchaWidget);
    if (form._captchaFrame && form._captchaFrame.contentWindow) {
      form._captchaFrame.contentWindow.postMessage({ type: 'routelog-captcha-reset' }, '*');
    }
  }
  // 제출 전에 확인: 키가 없으면 통과, 있으면 토큰이 있어야 한다
  function captchaTokenOf(form) {
    if (!CAPTCHA_KEY) return '';
    if (!form._captchaToken) { toast('로봇이 아닌지 확인이 끝난 뒤 다시 눌러주세요.'); return null; }
    return form._captchaToken;
  }
  const captchaError = m => /captcha/i.test(m) ? '로봇 확인에 실패했어요. 다시 시도해주세요.' : null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function avatar(u, size = 36) {
    u = u || { name: '?', color: '#94a3b8' };
    return `<span class="avatar" style="--av:${esc(u.color)};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px">${esc((u.name || '?').slice(0, 1))}</span>`;
  }
  const userOf = id => db.users[id] || { id, name: '알 수 없음', color: '#94a3b8', bio: '' };
  function catChip(cat) {
    const c = CATS[cat] || CATS.etc;
    return `<span class="chip" style="--chip:${c.color}">${c.label}</span>`;
  }
  // zoom: 누르면 사진을 크게 보고 덧글을 다는 창이 열린다
  function photoBox(post, spot, cls = '', zoom = false) {
    if (post && post.photo) {
      const img = `<img class="photo ${cls}" data-photo="${esc(post.id)}" src="${esc(post.photo)}" alt="${esc(spot.name)} 사진" loading="lazy">`;
      return zoom ? `<button type="button" class="photo-btn ${cls}" data-act="view-photo" data-id="${esc(post.id)}" aria-label="${esc(spot.name)} 사진 크게 보기">${img}</button>` : img;
    }
    const c = CATS[spot.cat] || CATS.etc;
    return `<div class="photo ph ${cls}" style="--ph:${c.color}" role="img" aria-label="${esc(spot.name)}"><span>${esc(spot.name)}</span></div>`;
  }
  // 사진이 없는 가이드 커버: 스팟 좌표를 카드 크기에 맞춰 그 가이드의 루트를 그린다
  function routeCover(g) {
    const its = orderedItems(g).filter(it => { const s = itemSpot(it); return s && isFinite(s.lat) && isFinite(s.lng); }).slice(0, 12);
    const pts = its.map(itemSpot);
    const added = addedVsParent(g);
    const W = 320, H = 200, P = 30;
    let seed = 0;
    for (const ch of String(g.id)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
    const roads = [0, 1, 2, 3].map(i => {
      const a = rnd(), b = rnd();
      return i % 2 ? `M${(a * W).toFixed(0)} 0L${(b * W).toFixed(0)} ${H}` : `M0 ${(a * H).toFixed(0)}L${W} ${(b * H).toFixed(0)}`;
    }).join('');
    const wy = (0.55 + rnd() * 0.3) * H;
    const water = `M-10 ${wy.toFixed(0)}C${W * 0.3} ${(wy - 30).toFixed(0)},${W * 0.6} ${(wy + 30).toFixed(0)},${W + 10} ${(wy - 10).toFixed(0)}`;
    let xy = [];
    if (pts.length) {
      const k = Math.cos((pts[0].lat * Math.PI) / 180);
      const xs = pts.map(s => s.lng * k), ys = pts.map(s => -s.lat);
      const x0 = Math.min(...xs), y0 = Math.min(...ys), dx = Math.max(...xs) - x0, dy = Math.max(...ys) - y0;
      // 아래쪽은 커버 배지가 덮으므로 위쪽보다 여백을 더 둔다
      const top = 22, bottom = 52;
      const sc = Math.min(dx ? (W - 2 * P) / dx : Infinity, dy ? (H - top - bottom) / dy : Infinity);
      const s = isFinite(sc) ? sc : 0;
      xy = pts.map((_, i) => [(W - dx * s) / 2 + (xs[i] - x0) * s, top + (H - top - bottom - dy * s) / 2 + (ys[i] - y0) * s]);
    }
    const line = xy.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
    // 포크한 가이드: 원본에 없던 스팟으로 가는 구간은 따로 칠해 원래 동선에서 갈라져 나온 것을 보여준다
    const forkLine = xy.map((p, i) => i && added.has(its[i].id) ? `M${xy[i - 1][0].toFixed(1)} ${xy[i - 1][1].toFixed(1)}L${p[0].toFixed(1)} ${p[1].toFixed(1)}` : '').join('');
    const dots = xy.map((p, i) => `<circle class="rc-dot${added.has(its[i].id) ? ' fork' : ''}${i === xy.length - 1 && i > 0 ? ' last' : ''}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="10"/><text x="${p[0].toFixed(1)}" y="${(p[1] + 4).toFixed(1)}" text-anchor="middle">${i + 1}</text>`).join('');
    return `<span class="route-cover" role="img" aria-label="${esc(g.title)} 루트 지도"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path class="rc-water" d="${water}" stroke-width="22"/><path class="rc-road" d="${roads}" stroke-width="6"/>${xy.length > 1 ? `<path class="rc-halo" d="${line}"/><path class="rc-line" d="${line}"/>${forkLine ? `<path class="rc-fork" d="${forkLine}"/>` : ''}` : ''}${dots}</svg></span>`;
  }
  // 사진 커버 아래에 그 가이드의 동선을 한 줄로 그린다 (루트라인 디자인)
  function routeStrip(g) {
    const its = orderedItems(g).filter(it => { const s = itemSpot(it); return s && isFinite(s.lat) && isFinite(s.lng); }).slice(0, 12);
    if (its.length < 2) return '';
    const added = addedVsParent(g);
    const W = 300, H = 26, P = 6;
    const ys = its.map(it => -itemSpot(it).lat);
    const y0 = Math.min(...ys), dy = Math.max(...ys) - y0 || 1;
    // 가로는 순서대로 고르게, 세로는 실제 위치를 눌러 담아 동선의 오르내림만 남긴다
    const xy = its.map((_, i) => [P + (i * (W - 2 * P)) / (its.length - 1), P + ((ys[i] - y0) / dy) * (H - 2 * P)]);
    const seg = (a, b) => `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
    const base = xy.map((p, i) => (i && !added.has(its[i].id) ? seg(xy[i - 1], p) : '')).join('');
    const fork = xy.map((p, i) => (i && added.has(its[i].id) ? seg(xy[i - 1], p) : '')).join('');
    const dots = xy.map((p, i) => `<circle class="rs-dot${added.has(its[i].id) ? ' fork' : ''}${i === xy.length - 1 ? ' last' : ''}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${i === 0 || i === xy.length - 1 ? 3.6 : 2.4}"/>`).join('');
    return `<svg class="route-strip" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="rs-line" d="${base}"/>${fork ? `<path class="rs-fork" d="${fork}"/>` : ''}${dots}</svg>`;
  }
  function stars(n) {
    if (!n) return '';
    return `<span class="stars" aria-label="별점 ${n}점">${'★'.repeat(n)}<span class="dim">${'★'.repeat(5 - n)}</span></span>`;
  }
  function distM(a, b) {
    const R = 6371000, toR = x => x * Math.PI / 180;
    const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const forkIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6 7v2a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4V7M12 13v4"/></svg>';

  /* ---------- 로그인·동의 확인 ---------- */
  function needsConsent() { return !!(cloud && db.me && me() && !me().termsAgreedAt); }
  // 쓰기 전에 호출: 로그인과 약관 동의가 안 돼 있으면 안내 화면으로 보낸다
  function requireAuth() {
    if (!cloud) return true;
    if (!db.me) {
      sessionStorageSet('routelog.next', location.hash);
      location.hash = '#/login';
      toast('로그인하면 이용할 수 있어요.');
      return false;
    }
    if (needsConsent()) { location.hash = '#/welcome'; return false; }
    return true;
  }
  function sessionStorageSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* noop */ } }
  function sessionStorageTake(k) { try { const v = sessionStorage.getItem(k); sessionStorage.removeItem(k); return v; } catch (e) { return null; } }

  /* ---------- 도메인 ---------- */
  const guidesArr = () => Object.values(db.guides);
  const isMine = g => g.ownerId === db.me;
  // 목록에 보여도 되는 가이드: 공개 + 차단하지 않은 작성자 + 숨김 아님 (내 것은 항상)
  const listable = g => isMine(g) || (g.visibility !== 'private' && g.visibility !== 'link' && !g.hidden && !db.blocks[g.ownerId]);
  const postVisible = p => p && (p.userId === db.me || (!p.hidden && !db.blocks[p.userId]));
  // 피드·프로필·스팟 목록에는 전체 공개 가이드의 포스팅만 (링크 공유 가이드의 포스팅은 그 가이드 안에서만 보인다)
  const postListed = p => postVisible(p) && (p.userId === db.me || p.listed !== false);
  const children = g => guidesArr().filter(x => x.forkedFrom === g.id && listable(x));
  function likeCount(g) { return (g.baseLikes || 0) + (db.likes[g.id] ? 1 : 0); }
  function saveCount(g) { return (g.baseSaves || 0) + (db.saves[g.id] ? 1 : 0); }
  function forkCount(g) {
    let n = 0;
    const seen = new Set();
    const walk = id => guidesArr().forEach(x => { if (x.forkedFrom === id && !seen.has(x.id)) { seen.add(x.id); if (listable(x)) n++; walk(x.id); } });
    walk(g.id);
    return n;
  }
  function days(g) {
    const map = new Map();
    g.items.forEach((it, idx) => {
      if (!map.has(it.day)) map.set(it.day, []);
      map.get(it.day).push({ it, idx });
    });
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }
  const orderedItems = g => days(g).flatMap(([, list]) => list.map(x => x.it));
  const itemSpot = it => db.spots[it.spotId];
  const itemPost = it => {
    const p = it.postId ? db.posts[it.postId] : null;
    return postVisible(p) ? p : null;
  };
  function addedVsParent(g) {
    if (!g.forkedFrom || !db.guides[g.forkedFrom]) return new Set();
    const parentSpots = new Set(db.guides[g.forkedFrom].items.map(i => i.spotId));
    return new Set(g.items.filter(i => !parentSpots.has(i.spotId)).map(i => i.id));
  }
  function coverOf(g) {
    const withPhoto = g.items.map(itemPost).find(p => p && p.photo);
    const first = g.items.find(itemSpot);
    return { post: withPhoto || (first && itemPost(first)), spot: withPhoto ? db.spots[withPhoto.spotId] : (first ? itemSpot(first) : { name: g.title, cat: 'etc' }) };
  }
  function dayOf(g, iso) {
    if (!g.startDate) return 1;
    const start = new Date(g.startDate + 'T00:00:00');
    const d = new Date(iso);
    const n = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - start) / 86400000) + 1;
    return Math.min(60, Math.max(1, n));
  }
  function newGuide(fields) {
    return Object.assign({
      id: uid('g'), ownerId: db.me, title: '', city: '도쿄', desc: '', startDate: new Date().toISOString().slice(0, 10),
      forkedFrom: null, createdAt: new Date().toISOString(), baseLikes: 0, baseSaves: 0, tags: [], items: [], visibility: 'public'
    }, fields);
  }
  const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // 포크본은 원본 포스팅을 담고 있으므로, 공개 범위를 명시하지 않으면 나만 보기로 둔다.
  // (링크 공유 가이드를 포크했을 때 원본 내용이 공개 피드·탐색에 노출되는 것을 막기 위함)
  function fork(g, opts = {}) {
    const ng = newGuide({
      visibility: VIS[opts.visibility] ? opts.visibility : 'private',
      desc: opts.copyDesc ? (g.desc || '').slice(0, 200) : '',
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(opts.startDate || '') ? opts.startDate : todayLocal(),
      title: (g.title + ' (내 버전)').slice(0, 60), city: g.city, forkedFrom: g.id,
      forkedFromTitle: `${userOf(g.ownerId).name}님의 「${g.title}」`.slice(0, 120), tags: [...(g.tags || [])],
      items: g.items.filter(itemSpot).map(it => ({ ...it, id: uid('i') }))
    });
    db.guides[ng.id] = ng;
    save();
    return ng;
  }
  function openForkModal(g) {
    if (!g) return;
    openModal(`<h2>가이드 포크</h2>
      <p class="small muted">「${esc(g.title)}」를 내 버전으로 복사해요. 원본 포스팅이 담겨 있으니 공개 범위는 기본으로 나만 보기로 둬요. 전체 공개로 두면 원본 포스팅도 공개 목록에 보일 수 있어요.</p>
      <form class="form flat" data-form="fork" data-id="${esc(g.id)}">
        <label>여행 시작일<input class="input" type="date" name="startDate" value="${todayLocal()}"></label>
        <label>공개 범위<select class="input" name="visibility">${Object.entries(VIS).map(([k, label]) => `<option value="${k}" ${k === 'private' ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        ${g.desc ? '<label class="check-line"><input type="checkbox" name="copyDesc"> 원본 소개글 복사하기</label>' : ''}
        <div class="row end"><button type="button" class="btn ghost" data-close>취소</button><button class="btn">포크하기</button></div>
      </form>`);
  }
  function findOrCreateSpot({ name, cat, lat, lng, area }) {
    const near = Object.values(db.spots).find(s => s.name.trim() === name.trim() && s.cat === cat && distM(s, { lat, lng }) < 300);
    if (near) return { spot: near, created: false };
    const s = { id: uid('s'), name: name.trim().slice(0, 80), cat, lat, lng, area: (area || '').slice(0, 40) };
    db.spots[s.id] = s;
    return { spot: s, created: true };
  }
  const syncGuide = g => cloud && push(cloud.saveGuide(g));

  /* ---------- 공유 ----------
   * 서버 모드: 가이드 주소를 그대로 공유한다.
   * 로컬 모드: 가이드 전체를 압축해 주소에 담는다 (사진 제외). */
  async function packGuide(g) {
    const ps = {}, ss = {}, us = {};
    g.items.forEach(it => {
      ss[it.spotId] = db.spots[it.spotId];
      const p = itemPost(it);
      if (p) { ps[p.id] = { ...p, photo: null }; us[p.userId] = db.users[p.userId]; }
      if (db.users[it.by]) us[it.by] = db.users[it.by];
    });
    us[g.ownerId] = db.users[g.ownerId];
    const parent = g.forkedFrom && db.guides[g.forkedFrom];
    if (parent) us[parent.ownerId] = db.users[parent.ownerId];
    const payload = { v: 1, g, ps, ss, us, parent: parent ? { id: parent.id, title: parent.title, ownerId: parent.ownerId } : null };
    let bytes = new TextEncoder().encode(JSON.stringify(payload));
    let tag = 'r';
    if ('CompressionStream' in window) {
      const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(cs).arrayBuffer());
      tag = 'z';
    }
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return tag + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function unpackGuide(str) {
    const tag = str[0];
    const bin = atob(str.slice(1).replace(/-/g, '+').replace(/_/g, '/'));
    let bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    if (tag === 'z') {
      const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(ds).arrayBuffer());
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  async function shareUrl(g) {
    const base = (NATIVE && CFG.publicUrl) || location.origin + location.pathname;
    return cloud ? base + '#/guide/' + g.id : base + '#/import/' + await packGuide(g);
  }
  async function shareGuide(g) {
    if (cloud && g.visibility === 'private') { toast('나만 보기 가이드예요. 편집에서 공개 범위를 바꾼 뒤 공유해주세요.'); return; }
    const url = await shareUrl(g);
    try {
      if (NativeShare) {
        await NativeShare.share({ title: g.title, text: `${userOf(g.ownerId).name}님의 여행가이드: ${g.title}`, url, dialogTitle: '가이드 공유' });
        return;
      }
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: g.title, text: `${userOf(g.ownerId).name}님의 여행가이드: ${g.title}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast('공유 링크를 복사했어요. 카톡이나 DM에 붙여넣으세요.');
    } catch (e) {
      if (e && (e.name === 'AbortError' || /cancel/i.test(e.message || ''))) return;
      openModal(`<h2>공유 링크</h2><p class="muted">아래 링크를 복사해 보내주세요.</p><textarea class="input" rows="4" readonly data-select>${esc(url)}</textarea><div class="row end"><button class="btn" data-close>닫기</button></div>`);
    }
  }

  /* ---------- 지도 ---------- */
  // MapTiler 키가 있으면 MapTiler 지도(유료), 없으면 tileUrl(기본 OpenStreetMap)을 쓴다.
  // 웹/앱 키 분리: 플랫폼별 키가 있으면 그걸, 없으면 공용 maptilerKey를 쓴다(하위호환).
  const MAPTILER_KEY = String((NATIVE ? CFG.maptilerKeyApp : CFG.maptilerKeyWeb) || CFG.maptilerKey || '').trim();
  const TILE = MAPTILER_KEY
    ? { url: `https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(MAPTILER_KEY)}`,
        attribution: '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">&copy; MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap contributors</a>' }
    : { url: CFG.tileUrl || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: CFG.tileAttribution || '&copy; OpenStreetMap' };
  // MapTiler 키는 https://mytripatoz.com 출처에서만 쓰도록 제한돼 있다. 앱의 웹뷰는 출처가 localhost라서
  // 거절되므로, 앱에서는 MapTiler 요청을 네이티브 HTTP로 보내고 서비스 주소를 Referer로 붙인다.
  const NativeHttp = NATIVE && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
  const MT_REFERER = CFG.publicUrl || 'https://mytripatoz.com/';
  // User-Agent를 고정해 앱 전용 키를 MapTiler 콘솔의 Allowed user-agent header(RouteLogApp)로 제한할 수 있게 한다.
  const mtNative = (url, responseType) => NativeHttp.request({ method: 'GET', url, headers: { Referer: MT_REFERER, 'User-Agent': 'RouteLogApp/1.0' }, responseType })
    .then(r => { if (r.status !== 200) throw new Error('maptiler ' + r.status); return r.data; });
  const NativeTileLayer = window.L && L.TileLayer.extend({
    createTile(coords, done) {
      const img = document.createElement('img');
      img.alt = ''; img.setAttribute('role', 'presentation');
      img.onload = () => done(null, img); img.onerror = e => done(e, img);
      mtNative(this.getTileUrl(coords), 'blob')
        .then(b64 => { img.src = String(b64).startsWith('data:') ? b64 : 'data:image/png;base64,' + b64; })
        .catch(e => done(e, img));
      return img;
    }
  });
  const maps = [];
  function clearMaps() { while (maps.length) { try { maps.pop().remove(); } catch (e) { /* noop */ } } }
  function makeMap(el, opts = {}) {
    if (!el) return null;
    if (!window.L) { el.innerHTML = '<p class="muted pad">지도를 불러오지 못했어요.</p>'; return null; }
    const m = L.map(el, { zoomControl: !opts.zoomPos, scrollWheelZoom: !!opts.scroll }).setView(opts.center || TOKYO, opts.zoom || 12);
    if (opts.zoomPos) L.control.zoom({ position: opts.zoomPos }).addTo(m);
    const tileOpts = { maxZoom: 19, attribution: TILE.attribution };
    (MAPTILER_KEY && NativeHttp && NativeTileLayer ? new NativeTileLayer(TILE.url, tileOpts) : L.tileLayer(TILE.url, tileOpts)).addTo(m);
    maps.push(m);
    setTimeout(() => m.invalidateSize(), 50);
    return m;
  }
  function pin(label, color, active) {
    return L.divIcon({
      className: 'pin-wrap',
      html: `<span class="pin${active ? ' active' : ''}" style="--pin:${color}">${esc(label)}</span>`,
      iconSize: [28, 28], iconAnchor: [14, 14]
    });
  }
  const dayColor = d => ['#0b3b52', '#1fa39a', '#e0703a', '#4f63b8', '#be185d', '#2f855a'][(d - 1) % 6];
  function drawRoute(m, g, onClick) {
    const pts = [];
    let n = 0;
    days(g).forEach(([day, list]) => {
      const dayPts = [];
      list.forEach(({ it }) => {
        const s = itemSpot(it);
        if (!s) return;
        n++;
        const done = db.progress[g.id] && db.progress[g.id][it.id];
        const mk = L.marker([s.lat, s.lng], { icon: pin(String(n), done ? '#94a3b8' : dayColor(day)), zIndexOffset: 100 }).addTo(m);
        mk.bindTooltip(`Day ${day} · ${s.name}`);
        if (onClick) mk.on('click', () => onClick(it));
        dayPts.push([s.lat, s.lng]);
        pts.push([s.lat, s.lng]);
      });
      // 흰 테두리 위에 날짜 색 선을 겹쳐 지도 위에서도 또렷하게
      if (dayPts.length > 1) {
        L.polyline(dayPts, { color: '#fff', weight: 9, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(m);
        L.polyline(dayPts, { color: dayColor(day), weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(m);
      }
    });
    if (pts.length) m.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
  }

  /* ---------- 내비게이션 ---------- */
  const NAV = [
    { href: '#/', key: 'feed', label: '홈', icon: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>' },
    { href: '#/explore', key: 'explore', label: '탐색', icon: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>' },
    { href: '#/new', key: 'new', label: '포스팅', icon: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/>' },
    { href: '#/trips', key: 'trips', label: '내 여행', icon: '<path d="M4 19c4-1 3-7 8-8s5-5 8-6"/><circle cx="4" cy="19" r="2"/><circle cx="20" cy="5" r="2"/>' },
    { href: '#/me', key: 'me', label: '프로필', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>' }
  ];
  function renderNav(active) {
    const html = NAV.map(n => {
      const label = n.key === 'me' && cloud && !db.me ? '로그인' : n.label;
      return `<a href="${n.href}" class="${n.key === active ? 'on' : ''}${n.key === 'new' ? ' cta' : ''}" ${n.key === active ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${n.icon}</svg><span>${label}</span></a>`;
    }).join('');
    $('#navlinks').innerHTML = html;
    $('#tabbar').innerHTML = html;
    $('#sidefoot').innerHTML = window.RL_LEGAL ? window.RL_LEGAL.footer() : '';
  }

  /* ---------- 공통 조각 ---------- */
  function guideCard(g) {
    const owner = userOf(g.ownerId);
    const c = coverOf(g);
    const parent = g.forkedFrom && db.guides[g.forkedFrom];
    return `<article class="card guide-card">
      <a href="#/guide/${esc(g.id)}" class="cover-link">${c.post && c.post.photo ? photoBox(c.post, c.spot, 'cover') : routeCover(g)}
        <span class="cover-badge">${esc(g.city)} · ${days(g).length}일 · 스팟 ${g.items.length}</span>
        ${isMine(g) && g.visibility !== 'public' ? `<span class="vis-badge">${VIS[g.visibility]}</span>` : ''}</a>
      <div class="card-body">
        ${c.post && c.post.photo ? routeStrip(g) : ''}
        <a href="#/guide/${esc(g.id)}" class="title-link"><h3>${esc(g.title)}</h3></a>
        ${parent ? `<p class="fork-line">${forkIcon}${esc(userOf(parent.ownerId).name)}님의 「${esc(parent.title)}」에서 포크</p>` : ''}
        ${isMine(g) && g.hidden ? '<p class="warn small">신고 누적으로 숨김 처리됐어요. 문의로 검토를 요청할 수 있어요.</p>' : ''}
        <p class="muted clamp2">${esc(g.desc)}</p>
        <div class="meta-row">
          <a class="who" href="#/user/${esc(owner.id)}">${avatar(owner, 24)}<span>${esc(owner.name)}</span></a>
          <span class="stats"><span title="좋아요">♥ ${likeCount(g)}</span><span title="포크">⑂ ${forkCount(g)}</span></span>
        </div>
      </div>
    </article>`;
  }
  function postCard(p) {
    const s = db.spots[p.spotId], u = userOf(p.userId);
    if (!s) return '';
    const inGuides = guidesArr().filter(g => listable(g) && g.items.some(i => i.postId === p.id));
    const mine = p.userId === db.me;
    return `<article class="card post-card">
      <header class="post-head"><a class="who" href="#/user/${esc(u.id)}">${avatar(u, 32)}<span><b>${esc(u.name)}</b><small class="muted">${ago(p.at)}</small></span></a>
        <button class="btn sm ghost more" data-act="post-menu" data-id="${esc(p.id)}" aria-label="더보기">⋯</button></header>
      ${photoBox(p, s, '', true)}
      <div class="card-body">
        <a href="#/spot/${esc(s.id)}" class="spot-line">${catChip(s.cat)}<b>${esc(s.name)}</b><span class="muted">${esc(s.area || '')}</span></a>
        ${mine && p.hidden ? '<p class="warn small">신고 누적으로 숨김 처리된 포스팅이에요.</p>' : ''}
        <p>${esc(p.text)}</p>
        <div class="meta-row">${stars(p.rating)}${wxChip(p.weather)}<span class="muted">${money(p.cost, p.currency)}</span>${cmtLink(p)}</div>
        ${inGuides.length ? `<p class="small muted">수록 가이드: ${inGuides.slice(0, 2).map(g => `<a href="#/guide/${esc(g.id)}">${esc(g.title)}</a>`).join(', ')}${inGuides.length > 2 ? ` 외 ${inGuides.length - 2}개` : ''}</p>` : ''}
      </div>
    </article>`;
  }
  function tripBanner() {
    const g = db.activeTripId && db.guides[db.activeTripId];
    if (!g || !isMine(g)) return '';
    const day = dayOf(g, new Date().toISOString());
    return `<div class="trip-banner"><span class="dot-live"></span><div><b>여행 중 · Day ${day}</b><span>${esc(g.title)}</span></div>
      <a class="btn sm light" href="#/new">지금 포스팅</a><a class="btn sm ghost-light" href="#/guide/${esc(g.id)}">가이드 보기</a></div>`;
  }
  // 여행 중 홈: 오늘 다닌 스팟을 지도와 사진 카드로 보여준다
  const hhmm = iso => { const d = new Date(iso); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  function todayOf(g) {
    const d = dayOf(g, new Date().toISOString());
    const entry = days(g).find(([x]) => x === d);
    return { d, list: entry ? entry[1].map(x => x.it).filter(itemSpot) : [] };
  }
  function todayCard() {
    const g = db.activeTripId && db.guides[db.activeTripId];
    if (!g || !isMine(g)) return '';
    const { d, list } = todayOf(g);
    const posts = list.map(itemPost).filter(Boolean);
    return `<section class="today">
      <div class="map-box" id="todayMap"></div>
      <a class="trip-chip" href="#/guide/${esc(g.id)}"><span class="dot-live"></span>여행 중 · ${esc(g.city || g.title)} ${d}일차</a>
      <div class="sheet">
        <div class="sec-head"><h2>오늘의 루트</h2><a href="#/guide/${esc(g.id)}">전체 보기</a></div>
        <p class="today-meta">스팟 ${list.length}곳${posts.length ? ` · ${moneySum(posts)}` : ''}</p>
        ${list.length ? `<div class="today-row">${list.map((it, i) => {
          const sp = itemSpot(it), p = itemPost(it);
          return `<a href="#/guide/${esc(g.id)}">${photoBox(p, sp)}<b>${i + 1}. ${esc(sp.name)}</b><small>${(CATS[sp.cat] || CATS.etc).label}${p ? ' · ' + hhmm(p.at) : ''}</small></a>`;
        }).join('')}</div>` : '<p class="today-empty">오늘 첫 스팟을 올려보세요. 사진 한 장이면 돼요.</p>'}
        <div class="cta-bar row"><button class="btn ghost" data-act="end-trip">여행 마치기</button><a class="btn big" href="#/new">지금 장소 올리기</a></div>
      </div>
    </section>`;
  }
  function mountFeed() {
    const g = db.activeTripId && db.guides[db.activeTripId];
    const el = $('#todayMap');
    if (!g || !el) return;
    const m = makeMap(el, { zoomPos: 'bottomright' });
    if (!m) return;
    const { d, list } = todayOf(g);
    drawRoute(m, list.length ? Object.assign({}, g, { items: list.map(it => Object.assign({}, it, { day: d })) }) : g, () => { location.hash = '#/guide/' + g.id; });
  }
  const loading = (msg = '불러오는 중…') => `<div class="card pad center loading"><span class="spinner" aria-hidden="true"></span><p>${esc(msg)}</p></div>`;

  /* ---------- 화면: 홈 피드 ---------- */
  function viewFeed() {
    const guides = guidesArr().filter(listable).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 24);
    const posts = Object.values(db.posts).filter(postListed).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 12);
    let introSeen = false;
    try { introSeen = !!localStorage.getItem('routelog.intro'); } catch (e) { /* noop */ }
    return `${todayCard()}
    ${!cloud ? `<p class="demo-note">체험 모드예요. 작성한 내용은 이 브라우저에만 저장돼요.</p>` : ''}
    ${!introSeen && !db.activeTripId ? `<section class="intro card">
      <button class="x" data-act="dismiss-intro" aria-label="닫기">✕</button>
      <h1>여행을 올리면, 가이드가 돼요</h1>
      <p>스팟마다 사진 한 장이면 날짜별 루트가 저절로 완성돼요. 마음에 드는 가이드는 포크해서 내 버전으로 고쳐보세요.</p>
      <div class="row"><a class="btn" href="#/trips">여행 시작하기</a>${db.guides.g_tokyo3 ? '<a href="#/guide/g_tokyo3">샘플 가이드 보기</a>' : '<a href="#/explore">가이드 둘러보기</a>'}</div>
    </section>` : ''}
    <section>
      <div class="sec-head"><h2>새로 올라온 여행가이드</h2><a href="#/explore" class="small">전체 보기</a></div>
      ${guides.length ? `<div class="hscroll">${guides.map(guideCard).join('')}</div>` : '<p class="empty">아직 공개된 가이드가 없어요. 첫 여행을 기록해보세요!</p>'}
    </section>
    <section>
      <div class="sec-head"><h2>최근 스팟 포스팅</h2></div>
      ${posts.length ? `<div class="post-grid">${posts.map(postCard).join('')}</div>` : '<p class="empty">아직 포스팅이 없어요.</p>'}
    </section>`;
  }

  /* ---------- 화면: 탐색 ---------- */
  function viewExplore(q) {
    const qs = (q.get('q') || '').trim();
    const sort = q.get('sort') || 'popular';
    const cat = q.get('cat') || '';
    let list = guidesArr().filter(g => listable(g) && g.visibility !== 'private');
    if (qs) {
      const k = qs.toLowerCase();
      list = list.filter(g => [g.title, g.desc, g.city, ...(g.tags || []), ...g.items.map(i => (itemSpot(i) || {}).name)].join(' ').toLowerCase().includes(k));
    }
    if (cat) list = list.filter(g => g.items.some(i => (itemSpot(i) || {}).cat === cat));
    list.sort((a, b) => sort === 'forks' ? forkCount(b) - forkCount(a) : sort === 'new' ? new Date(b.createdAt) - new Date(a.createdAt) : likeCount(b) - likeCount(a));
    return `<div class="page-head"><h1>탐색</h1></div>
    <form class="search" data-form="search">
      <input class="input" name="q" value="${esc(qs)}" placeholder="도시, 스팟, 태그 검색" aria-label="검색어" maxlength="40">
      <select class="input" name="sort" aria-label="정렬">
        <option value="popular" ${sort === 'popular' ? 'selected' : ''}>인기순</option>
        <option value="forks" ${sort === 'forks' ? 'selected' : ''}>포크 많은 순</option>
        <option value="new" ${sort === 'new' ? 'selected' : ''}>최신순</option>
      </select>
      <button class="btn">검색</button>
    </form>
    <div class="chips-row">
      <a class="chip-btn ${!cat ? 'on' : ''}" href="#/explore?${new URLSearchParams({ q: qs, sort })}">전체</a>
      ${Object.entries(CATS).filter(([k]) => k !== 'etc').map(([k, v]) => `<a class="chip-btn ${cat === k ? 'on' : ''}" href="#/explore?${new URLSearchParams({ q: qs, sort, cat: k })}">${v.label}</a>`).join('')}
    </div>
    <div class="explore-layout">
      <div class="map-box tall" id="exploreMap"></div>
      <div class="guide-list">${list.length ? list.map(guideCard).join('') : '<p class="empty">조건에 맞는 가이드가 없어요.</p>'}</div>
    </div>`;
  }
  function mountExplore() {
    const m = makeMap($('#exploreMap'), { zoom: 11 });
    if (!m) return;
    const pts = [];
    const visible = guidesArr().filter(listable);
    Object.values(db.spots).forEach(s => {
      const n = visible.filter(g => g.items.some(i => i.spotId === s.id)).length;
      if (!n) return;
      L.marker([s.lat, s.lng], { icon: pin(String(n), (CATS[s.cat] || CATS.etc).color) }).addTo(m)
        .bindTooltip(`${s.name} · 가이드 ${n}개`).on('click', () => { location.hash = '#/spot/' + s.id; });
      pts.push([s.lat, s.lng]);
    });
    if (pts.length) m.fitBounds(pts, { padding: [24, 24] });
  }

  /* ---------- 화면: 가이드 상세 ---------- */
  const guideDay = {};
  function viewGuide(id) {
    const g = db.guides[id];
    if (!g) return notFound();
    if (!isMine(g) && db.blocks[g.ownerId]) return `<div class="card pad center"><h2>차단한 사용자의 가이드예요</h2><p class="muted">프로필에서 차단을 풀면 볼 수 있어요.</p><a class="btn" href="#/user/${esc(g.ownerId)}">프로필로</a></div>`;
    const owner = userOf(g.ownerId);
    const mine = isMine(g);
    const parent = g.forkedFrom && db.guides[g.forkedFrom];
    const added = addedVsParent(g);
    const following = !!(db.progress[g.id] && db.progress[g.id].__on);
    const doneMap = db.progress[g.id] || {};
    const total = g.items.length;
    const doneN = g.items.filter(i => doneMap[i.id]).length;
    const nextIt = following ? orderedItems(g).find(i => !doneMap[i.id] && itemSpot(i)) : null;
    const nextSpot = nextIt && itemSpot(nextIt);
    const totalCost = moneySum(g.items.map(itemPost));
    const dayList = days(g);
    const pick = guideDay[g.id] && dayList.some(([d]) => d === guideDay[g.id]) ? guideDay[g.id] : 0;
    const startN = {};
    dayList.reduce((acc, [d, list]) => { startN[d] = acc; return acc + list.filter(({ it }) => itemSpot(it)).length; }, 0);
    const I = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    const heart = I('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>');
    const mark = I('<path d="M7 4h10v16l-5-4-5 4z"/>');
    const shareI = I('<path d="M12 4v11M8 8l4-4 4 4M5 13v6h14v-6"/>');
    const back = I('<path d="m15 5-7 7 7 7"/>');
    const dots = I('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>');
    const traveling = mine && db.activeTripId === g.id;
    const cta = mine
      ? (traveling ? `<button class="btn ghost" data-act="end-trip">여행 마치기</button><a class="btn big" href="#/new">지금 장소 올리기</a>`
        : `<button class="btn big" data-act="resume-trip" data-id="${esc(g.id)}">이 여행 이어서 기록하기</button>`)
      : following
        ? (nextSpot ? `<a class="btn big" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${nextSpot.lat},${nextSpot.lng}">다음 스팟 길찾기 · ${esc(nextSpot.name)}</a>` : `<button class="btn big" data-act="fork" data-id="${esc(g.id)}">완주! 포크해서 내 기록 더하기</button>`)
        : `<button class="btn big" data-act="follow" data-id="${esc(g.id)}">이 가이드 따라가기</button>`;

    return `<div class="guide-page">
    <div class="g-hero">
      <div class="map-box" id="guideMapM"></div>
      <a class="fab l" href="#/" data-act="back" aria-label="뒤로">${back}</a>
      <button class="fab r" data-act="guide-menu" data-id="${esc(g.id)}" aria-label="더보기">${dots}</button>
    </div>
    <div class="guide-main sheet">
      <header class="guide-head">
        <div class="g-top"><a class="back" href="#/" data-act="back">← 뒤로</a><button class="btn sm ghost g-more" data-act="guide-menu" data-id="${esc(g.id)}" aria-label="가이드 메뉴">${dots}${mine ? '편집·삭제' : '더보기'}</button></div>
        <div class="g-badges">${parent || g.forkedFromTitle ? `<span class="badge">${forkIcon}포크한 가이드</span>` : ''}${forkCount(g) ? `<span class="badge">${forkIcon}${forkCount(g)}명이 포크</span>` : ''}${(g.tags || []).map(t => `<a class="tag" href="#/explore?q=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}${mine && g.visibility !== 'public' ? `<span class="tag">${VIS[g.visibility]}</span>` : ''}</div>
        <h1>${esc(g.title)}</h1>
        <div class="g-meta"><a class="who" href="#/user/${esc(owner.id)}">${avatar(owner, 26)}<b>${esc(owner.name)}</b></a><span>${esc(g.city)} · ${dayList.length}일 · 스팟 ${total}곳 · 약 ${totalCost}</span></div>
        ${parent ? `<p class="fork-line big">${forkIcon}원본: <a href="#/guide/${esc(parent.id)}">${esc(userOf(parent.ownerId).name)}님의 「${esc(parent.title)}」</a>${added.size ? ` · 새로 추가한 스팟 ${added.size}곳` : ''}</p>` : (g.forkedFromTitle ? `<p class="fork-line big">${forkIcon}원본: ${esc(g.forkedFromTitle)}</p>` : '')}
        ${mine && g.hidden ? '<p class="warn">신고 누적으로 다른 사람에게 숨김 처리된 가이드예요. 문의로 검토를 요청할 수 있어요.</p>' : ''}
        ${g.desc ? `<p class="g-desc">${esc(g.desc)}</p>` : ''}
        <div class="g-actions">
          <button class="like ${db.likes[g.id] ? 'on' : ''}" data-act="like" data-id="${esc(g.id)}" aria-pressed="${!!db.likes[g.id]}" aria-label="좋아요">${heart}${likeCount(g)}</button>
          <button class="${db.saves[g.id] ? 'on' : ''}" data-act="save" data-id="${esc(g.id)}" aria-pressed="${!!db.saves[g.id]}" aria-label="저장">${mark}${saveCount(g)}</button>
          <button data-act="fork" data-id="${esc(g.id)}" title="이 가이드를 복사해 내 버전으로 고치기">${forkIcon}포크</button>
          <button data-act="share" data-id="${esc(g.id)}">${shareI}공유</button>
        </div>
      </header>

      ${following ? `<div class="follow-box">
        <div class="row between"><b>따라가기 진행 ${doneN}/${total}</b><button class="btn sm ghost" data-act="follow" data-id="${esc(g.id)}">따라가기 끄기</button></div>
        <div class="bar"><span style="width:${total ? Math.round(doneN / total * 100) : 0}%"></span></div>
        <p class="small muted">방문한 스팟을 체크하세요.</p>
      </div>` : ''}

      ${dayList.length > 1 ? `<nav class="day-tabs" aria-label="날짜">
        <a href="#" data-act="guide-day" data-id="${esc(g.id)}" data-day="0" class="${!pick ? 'on' : ''}">전체</a>
        ${dayList.map(([d]) => `<a href="#" data-act="guide-day" data-id="${esc(g.id)}" data-day="${d}" class="${pick === d ? 'on' : ''}" style="--day:${dayColor(d)}"><i></i>Day ${d}</a>`).join('')}
      </nav>` : ''}

      <ol class="timeline">
        ${dayList.filter(([d]) => !pick || d === pick).map(([day, list]) => {
          let n = startN[day];
          return `<li class="day" style="--day:${dayColor(day)}">
          <h2 class="day-head">Day ${day}${g.startDate ? `<small>${dateOfDay(g.startDate, day)}</small>` : ''}</h2>
          <ol class="stops">
          ${list.map(({ it }) => {
            const s = itemSpot(it);
            if (!s) return '';
            n++;
            const p = itemPost(it), by = db.users[it.by];
            const done = doneMap[it.id];
            const c = CATS[s.cat] || CATS.etc;
            return `<li class="stop ${done ? 'done' : ''}" id="stop-${esc(it.id)}">
              <span class="num">${n}</span>
              <div class="stop-row">
                ${photoBox(p, s, 'thumb', true)}
                <div class="stop-info">
                  <a href="#/spot/${esc(s.id)}" class="stop-name">${esc(s.name)}</a>${added.has(it.id) ? ' <span class="badge-new">포크에서 추가</span>' : ''}
                  <p class="stop-meta">${c.label}${p ? ` · ${fmtTime(p.at)}` : ''}${p && p.rating ? ` · <span class="st">★ ${p.rating}</span>` : ''}${p && WEATHER[p.weather] ? ` · ${wxIcon(p.weather, 16)}` : ''}</p>
                  ${p && p.text ? `<p class="stop-text clamp2">${esc(p.text)}</p>` : ''}
                  ${it.note ? `<p class="note">메모: ${esc(it.note)}</p>` : ''}
                  ${p ? `<p class="stop-links">${by && by.id !== g.ownerId ? `<span>${esc(by.name)}님의 기록</span>` : ''}${cmtLink(p)}${p.userId === db.me ? `<a href="#/post/${esc(p.id)}/edit">수정</a><button type="button" class="linkish" data-act="delete-post" data-id="${esc(p.id)}">삭제</button>` : ''}</p>` : ''}
                </div>
                <div class="stop-end">${p ? `<span>${money(p.cost, p.currency)}</span>` : ''}
                  ${following ? `<label class="check"><input type="checkbox" data-act="done" data-g="${esc(g.id)}" data-i="${esc(it.id)}" ${done ? 'checked' : ''} aria-label="${esc(s.name)} 방문"> 방문</label>` : ''}</div>
              </div>
            </li>`;
          }).join('')}
          </ol>
        </li>`;
        }).join('')}
      </ol>
      ${!g.items.length ? `<p class="empty">아직 스팟이 없어요. ${mine ? '<a href="#/new">첫 포스팅</a>을 올리면 여기에 쌓여요.' : ''}</p>` : ''}

      <div class="cta-bar${traveling ? ' row' : ''}">${cta}</div>

      <section class="lineage card">
        <h2>계보</h2>
        ${lineageTree(g)}
      </section>
    </div>
    <aside class="guide-side"><div class="map-box sticky" id="guideMap"></div></aside>
    </div>`;
  }
  function dateOfDay(start, day) {
    const d = new Date(start + 'T00:00:00');
    d.setDate(d.getDate() + day - 1);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }
  function lineageTree(g) {
    let root = g;
    const seen = new Set([g.id]);
    while (root.forkedFrom && db.guides[root.forkedFrom] && !seen.has(root.forkedFrom)) { root = db.guides[root.forkedFrom]; seen.add(root.id); }
    const node = (x, depth) => {
      const kids = depth < 8 ? children(x) : [];
      const u = userOf(x.ownerId);
      return `<li><a href="#/guide/${esc(x.id)}" class="${x.id === g.id ? 'here' : ''}">${avatar(u, 20)} ${esc(x.title)}</a> <span class="small muted">${esc(u.name)} · 스팟 ${x.items.length}</span>
        ${kids.length ? `<ul>${kids.map(k => node(k, depth + 1)).join('')}</ul>` : ''}</li>`;
    };
    return `<p class="small muted">원본에서 갈라져 나온 가이드 ${forkCount(root)}개</p><ul class="tree">${node(root, 0)}</ul>`;
  }
  function mountGuide(id) {
    const g = db.guides[id];
    if (!g) return;
    const go = it => {
      const el = document.getElementById('stop-' + it.id);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); }
    };
    const desktop = matchMedia('(min-width: 1024px)').matches;
    const m = makeMap(desktop ? $('#guideMap') : $('#guideMapM'), desktop ? {} : { zoomPos: 'bottomright' });
    if (m) drawRoute(m, g, go);
    document.title = `${g.title} · 루트로그`;
  }

  /* ---------- 화면: 가이드 편집 (리믹스) ---------- */
  function viewEdit(id) {
    const g = db.guides[id];
    if (!g) return notFound();
    if (!isMine(g)) return `<p class="empty">내 가이드만 편집할 수 있어요. 먼저 포크해주세요.</p>`;
    let n = 0;
    return `<a class="back" href="#/guide/${esc(g.id)}">← 가이드로</a>
    <div class="page-head"><h1>가이드 편집</h1></div>
    <form class="card form" data-form="guide-meta" data-id="${esc(g.id)}">
      <label>제목<input class="input" name="title" value="${esc(g.title)}" required maxlength="60"></label>
      <label>소개<textarea class="input" name="desc" rows="2" maxlength="200">${esc(g.desc)}</textarea></label>
      <div class="grid3">
        <label>도시<input class="input" name="city" value="${esc(g.city)}" maxlength="40"></label>
        <label>시작일<input class="input" type="date" name="startDate" value="${esc(g.startDate || '')}"></label>
        <label>공개 범위<select class="input" name="visibility">${Object.entries(VIS).map(([k, v]) => `<option value="${k}" ${(g.visibility || 'public') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      <label>태그 (쉼표로 구분)<input class="input" name="tags" value="${esc((g.tags || []).join(', '))}" maxlength="100"></label>
      <div class="row end"><button class="btn">정보 저장</button></div>
    </form>

    <div class="sec-head"><h2>스팟 순서</h2><button class="btn sm" data-act="add-spot" data-id="${esc(g.id)}">+ 가게·쇼핑·스팟 추가</button></div>
    <ul class="edit-list">
      ${days(g).map(([day, list]) => list.map(({ it, idx }) => {
        const s = itemSpot(it);
        if (!s) return '';
        n++;
        return `<li class="card edit-item">
          <span class="num" style="--pin:${(CATS[s.cat] || CATS.etc).color}">${n}</span>
          <div class="grow"><b>${esc(s.name)}</b> ${catChip(s.cat)}${it.postId && db.posts[it.postId] && db.posts[it.postId].userId === db.me ? ` <a class="small" href="#/post/${esc(it.postId)}/edit">포스팅 수정</a>` : ''}<br>
            <input class="input sm" data-act="note" data-g="${esc(g.id)}" data-i="${esc(it.id)}" value="${esc(it.note)}" maxlength="200" placeholder="메모 추가 (예: 오전 10시 입장 추천)" aria-label="${esc(s.name)} 메모"></div>
          <label class="day-sel">Day <input class="input sm" type="number" min="1" max="60" value="${day}" data-act="setday" data-g="${esc(g.id)}" data-i="${esc(it.id)}"></label>
          <div class="btns">
            <button class="btn sm ghost" data-act="up" data-g="${esc(g.id)}" data-idx="${idx}" aria-label="위로">↑</button>
            <button class="btn sm ghost" data-act="down" data-g="${esc(g.id)}" data-idx="${idx}" aria-label="아래로">↓</button>
            <button class="btn sm danger" data-act="remove" data-g="${esc(g.id)}" data-i="${esc(it.id)}">삭제</button>
          </div>
        </li>`;
      }).join('')).join('')}
    </ul>
    <div class="row end"><a class="btn" href="#/guide/${esc(g.id)}">완료</a><button class="btn danger ghost" data-act="delete-guide" data-id="${esc(g.id)}">가이드 삭제</button></div>`;
  }

  function openAddSpot(gid) {
    const g = db.guides[gid];
    const maxDay = Math.max(1, ...g.items.map(i => i.day));
    openModal(`<h2>스팟 추가</h2>
      <form class="form" data-form="add-spot" data-id="${esc(gid)}">
        <label>기존 스팟에서 고르기
          <select class="input" name="existing"><option value="">새 스팟 직접 입력</option>
          ${Object.values(db.spots).sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(s => `<option value="${esc(s.id)}">${esc(s.name)}${s.area ? ` (${esc(s.area)})` : ''}</option>`).join('')}</select></label>
        <div class="new-spot">
          <div class="grid2"><label>이름<input class="input" name="name" placeholder="예: 돈키호테 시부야점" maxlength="80"></label>
          <label>종류<select class="input" name="cat">${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label></div>
          <p class="small muted">지도 위 검색창에서 장소를 찾거나, 지도를 눌러 위치를 정하세요.</p>
          ${pickMapHtml('pickMap')}
          <input type="hidden" name="lat"><input type="hidden" name="lng">
        </div>
        <div class="grid2"><label>Day<input class="input" type="number" name="day" min="1" max="60" value="${maxDay}"></label>
        <label>메모<input class="input" name="note" placeholder="왜 추천하나요?" maxlength="200"></label></div>
        <div class="row end"><button type="button" class="btn ghost" data-close>취소</button><button class="btn">추가</button></div>
      </form>`);
    const m = makeMap($('#pickMap'), { zoom: 12, zoomPos: 'bottomright' });
    if (m) { const f = $('#modal form'); attachPlaceSearch($('#modal .place-search'), m, attachPicker(m, f), f); }
    $('#modal select[name=existing]').addEventListener('change', e => {
      $('#modal .new-spot').style.display = e.target.value ? 'none' : '';
    });
  }
  /* ---------- 장소 검색 (지오코딩) ----------
   * MapTiler 키가 있으면 MapTiler Geocoding, 없으면 OpenStreetMap Nominatim을 쓴다.
   * Nominatim은 무료지만 초당 1회·자동완성 금지 정책이 있어, 사용자가 검색 버튼을 누를 때만 요청한다. */
  function geocodeKey() {
    if (CFG.geocodeKey) return CFG.geocodeKey;
    if (MAPTILER_KEY) return MAPTILER_KEY;
    const m = /api\.maptiler\.com.*[?&]key=([^&]+)/.exec(CFG.tileUrl || '');
    return m ? m[1] : '';
  }
  const OSM_CAT = { restaurant: 'food', fast_food: 'food', food_court: 'food', bar: 'food', pub: 'food', izakaya: 'food', cafe: 'cafe', ice_cream: 'cafe', bakery: 'cafe', hotel: 'stay', hostel: 'stay', guest_house: 'stay', motel: 'stay', apartment: 'stay' };
  function guessCat(cls, type) {
    if (OSM_CAT[type]) return OSM_CAT[type];
    if (cls === 'shop') return 'shop';
    if (cls === 'tourism' || cls === 'historic' || cls === 'leisure' || cls === 'natural') return type === 'hotel' ? 'stay' : 'sight';
    return '';
  }
  let lastGeocode = 0;
  async function geocode(q, near) {
    const key = geocodeKey();
    if (key) {
      const u = new URL(`https://api.maptiler.com/geocoding/${encodeURIComponent(q)}.json`);
      u.search = new URLSearchParams({ key, language: 'ko', limit: '6', ...(near ? { proximity: `${near.lng},${near.lat}` } : {}) });
      let j;
      if (MAPTILER_KEY && NativeHttp && key === MAPTILER_KEY) { j = await mtNative(u.toString(), 'json'); if (typeof j === 'string') j = JSON.parse(j); }
      else { const r = await fetch(u); if (!r.ok) throw new Error('geocode ' + r.status); j = await r.json(); }
      return (j.features || []).map(f => ({
        name: f.text || f.place_name, addr: f.place_name || '', lat: f.center[1], lng: f.center[0],
        cat: guessCat('', ((f.properties && f.properties.categories) || [])[0] || '')
      }));
    }
    const wait = 1100 - (Date.now() - lastGeocode);
    if (wait > 0) await new Promise(res => setTimeout(res, wait));
    lastGeocode = Date.now();
    const u = new URL('https://nominatim.openstreetmap.org/search');
    const params = { q, format: 'jsonv2', limit: '6', 'accept-language': 'ko,en', addressdetails: '0' };
    if (near) { const d = 0.6; params.viewbox = [near.lng - d, near.lat + d, near.lng + d, near.lat - d].join(','); }
    u.search = new URLSearchParams(params);
    const r = await fetch(u); if (!r.ok) throw new Error('geocode ' + r.status);
    return (await r.json()).map(x => ({ name: x.name || String(x.display_name).split(',')[0], addr: x.display_name || '', lat: +x.lat, lng: +x.lon, cat: guessCat(x.category, x.type) }));
  }
  // 지도 위에 겹쳐 놓는 검색창. 지도 요소의 형제라서 검색창 클릭이 지도 클릭(핀 찍기)으로 번지지 않는다.
  function pickMapHtml(id) {
    return `<div class="map-wrap">
      <div class="place-search">
        <div class="place-bar"><span aria-hidden="true">🔍</span><input class="input" type="search" data-place-q placeholder="장소·주소로 위치 찾기" aria-label="장소 검색" enterkeyhint="search" autocomplete="off"><button type="button" class="btn sm" data-place-go>검색</button></div>
        <ul class="place-results" data-place-results hidden></ul>
      </div>
      <div class="map-box pick-map" id="${id}"></div>
    </div>`;
  }
  // 검색 결과를 누르면 핀을 옮기고, 이름·종류 칸이 비어 있으면 채운다
  function attachPlaceSearch(box, m, set, form, label) {
    if (!box || !m) return;
    const qEl = box.querySelector('[data-place-q]'), list = box.querySelector('[data-place-results]');
    let results = [];
    const run = async () => {
      const q = qEl.value.trim();
      if (q.length < 2) { toast('검색어를 두 글자 이상 입력해주세요.'); return; }
      list.hidden = false; list.innerHTML = '<li class="muted">찾는 중…</li>';
      try {
        // 검색 기준점은 지도 중심을 약 1km 단위로 반올림해서 보낸다(현재 위치가 그대로 전달되지 않게).
        const c = m.getCenter(), r2 = x => Math.round(x * 100) / 100;
        results = await geocode(q, { lat: r2(c.lat), lng: r2(c.lng) });
        list.innerHTML = results.length ? results.map((r, i) => `<li><button type="button" data-place-pick="${i}"><b>${esc(r.name)}</b><small>${esc(r.addr)}</small></button></li>`).join('')
          : '<li class="muted">검색 결과가 없어요. 다른 이름이나 주소로 찾거나 지도를 눌러 정해주세요.</li>';
      } catch (err) {
        console.error(err);
        list.innerHTML = '<li class="muted">검색하지 못했어요. 잠시 후 다시 시도하거나 지도를 눌러 정해주세요.</li>';
      }
    };
    qEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    box.querySelector('[data-place-go]').addEventListener('click', run);
    list.addEventListener('click', e => {
      const b = e.target.closest('[data-place-pick]');
      if (!b) return;
      const r = results[+b.dataset.placePick];
      set(r.lat, r.lng); m.setView([r.lat, r.lng], 16);
      if (form.name && !form.name.value.trim()) form.name.value = r.name.slice(0, 80);
      if (form.cat && r.cat) form.cat.value = r.cat;
      list.hidden = true; qEl.value = r.name; qEl.blur();
      if (label) label.textContent = '검색한 위치를 넣었어요. 핀을 끌어 조정할 수 있어요.';
    });
  }
  function attachPicker(m, form, start, onSet) {
    let mk = null;
    const set = (lat, lng) => {
      form.lat.value = lat.toFixed(6); form.lng.value = lng.toFixed(6);
      if (onSet) onSet();
      if (mk) mk.setLatLng([lat, lng]);
      else mk = L.marker([lat, lng], { draggable: true, icon: pin('●', '#0e6b73', true) }).addTo(m).on('dragend', e => { const p = e.target.getLatLng(); set(p.lat, p.lng); });
    };
    m.on('click', e => set(e.latlng.lat, e.latlng.lng));
    if (start) { set(start[0], start[1]); m.setView(start, 15); }
    return set;
  }

  /* ---------- 화면: 포스팅 ---------- */
  // 새 포스팅과 포스팅 수정이 같은 폼을 쓴다. editId가 있으면 그 포스팅 값으로 채운다.
  function viewNew(editId) {
    const p = editId ? db.posts[editId] : null;
    if (editId && !p) return notFound();
    if (p && p.userId !== db.me) return `<p class="empty">내 포스팅만 수정할 수 있어요.</p>`;
    const sp = p ? db.spots[p.spotId] : null;
    const mine = guidesArr().filter(isMine);
    const active = db.activeTripId;
    const when = p ? new Date(p.at) : new Date();
    const local = new Date(when - when.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const cur = p ? curOf(p.currency) : lastCurrency();
    const costVal = p && p.cost ? (CURRENCIES[cur].dec ? p.cost / 100 : p.cost) : '';
    const rating = p && p.rating ? p.rating : 5;
    const activeG = active && db.guides[active];
    return `${p ? `<a class="back" href="#/" data-act="back">← 뒤로</a><div class="page-head"><h1>포스팅 수정</h1></div>` : ''}
    <form class="post-form" data-form="post"${p ? ` data-id="${esc(p.id)}"` : ''}>
      <ol class="steps" id="postSteps" aria-label="진행 단계">
        <li data-step="photo"><i><span>1</span></i>사진</li><li data-step="place"><i><span>2</span></i>장소</li><li data-step="note"><i><span>3</span></i>기록</li>
      </ol>
      <label class="photo-drop" id="photoDrop">
        <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" name="photo" hidden>
        <span id="photoPreview" class="photo-preview">${p && p.photo ? `<img data-photo="${esc(p.id)}" src="${esc(p.photo)}" alt="지금 사진">` : `<b>사진 고르기</b><small>탭해서 사진 선택 · 촬영 위치 정보는 지워져요</small>`}</span>
      </label>
      <section class="group">
        <h2>장소</h2>
        <div class="grid2">
          <label>스팟 이름<input class="input" name="name" required maxlength="80" placeholder="예: 시부야 스카이" list="spotNames" value="${sp ? esc(sp.name) : ''}"></label>
          <label>종류<select class="input" name="cat">${Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${sp && sp.cat === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        </div>
        <label>지역·도시<input class="input" name="area" maxlength="40" placeholder="예: 도쿄 시부야" value="${sp ? esc(sp.area || '') : ''}"></label>
        <datalist id="spotNames">${Object.values(db.spots).map(s => `<option value="${esc(s.name)}">`).join('')}</datalist>
        ${pickMapHtml('postMap')}
        <div class="row between"><span class="small muted" id="locLabel">검색하거나 지도를 눌러 위치를 정해주세요.</span>${LOC_APP ? '<button type="button" class="btn sm ghost" data-act="geo">현재 위치</button>' : ''}</div>
        <input type="hidden" name="lat"><input type="hidden" name="lng">
      </section>
      <section class="group">
        <h2>기록</h2>
        <div class="field-row first"><span>별점</span><div class="star-pick" role="radiogroup" aria-label="별점">${[5, 4, 3, 2, 1].map(n => `<input type="radio" name="rating" id="rate${n}" value="${n}" ${n === rating ? 'checked' : ''}><label for="rate${n}" title="${n}점" aria-label="${n}점">★</label>`).join('')}</div></div>
        <div class="field-row"><span>날씨</span><div class="wx-pick" role="radiogroup" aria-label="날씨">${Object.entries(WEATHER).map(([k, w]) => `<input type="radio" name="weather" id="wx${k}" value="${k}" ${p && p.weather === k ? 'checked' : ''}><label for="wx${k}" title="${w.label}">${wxIcon(k, 28)}<small>${w.label}</small></label>`).join('')}</div></div>
        <div class="field-row"><span>지출</span><span class="money-input"><input class="input" type="number" name="cost" min="0" max="100000000" step="any" inputmode="decimal" placeholder="0" value="${costVal}" aria-label="쓴 돈"><span class="cur-seg" role="radiogroup" aria-label="통화">${Object.entries(CURRENCIES).map(([k, c]) => `<input type="radio" name="currency" id="cur${k}" value="${k}" ${k === cur ? 'checked' : ''}><label for="cur${k}">${c.label}</label>`).join('')}</span></span></div>
        <div class="field-row"><span>한 줄</span><textarea class="input" name="text" rows="2" maxlength="300" placeholder="여기서 뭐가 좋았나요?">${p ? esc(p.text) : ''}</textarea></div>
        <details class="more-fields"><summary>방문 시각 · 태그</summary><div>
          <label>방문 시각<input class="input" type="datetime-local" name="at" value="${local}"></label>
          <label>태그 (쉼표로 구분)<input class="input" name="tags" placeholder="야경, 예약필수" maxlength="100" value="${p ? esc((p.tags || []).join(', ')) : ''}"></label>
        </div></details>
      </section>
      ${p ? `<div class="cta-bar row"><button type="button" class="btn ghost big" data-act="back">취소</button><button class="btn big grow" type="submit">저장</button></div>` : `
      <section class="group">
        <label>담을 가이드
          <select class="input" name="guide">
            <option value="__new" ${!active ? 'selected' : ''}>새 여행 가이드 만들기</option>
            ${mine.map(g => `<option value="${esc(g.id)}" ${g.id === active ? 'selected' : ''}>${esc(g.title)}${g.id === active ? ' (여행 중)' : ''}</option>`).join('')}
            <option value="__none">가이드에 넣지 않기</option>
          </select></label>
        <div id="guideFields" class="guide-fields">
          <label>가이드 제목<input class="input" name="g_title" maxlength="60" placeholder="비우면 첫 스팟 이름으로 지어요"></label>
          <div class="grid2">
            <label>도시<input class="input" name="g_city" maxlength="40" placeholder="예: 도쿄"></label>
            <label>여행 시작일<input class="input" type="date" name="g_start"></label>
          </div>
          <label>공개 대상<select class="input" name="g_vis">${Object.entries(VIS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label>가이드 소개 (선택)<textarea class="input" name="g_desc" rows="2" maxlength="200" placeholder="어떤 여행인지 한두 줄로 적어주세요"></textarea></label>
          <label>가이드 태그 (쉼표로 구분)<input class="input" name="g_tags" maxlength="100" placeholder="먹방, 2박3일"></label>
        </div>
        <p class="small muted" id="visHint">공개 가이드에 담긴 포스팅은 다른 사람에게 보여요. 남의 사진이나 다른 사람 얼굴이 크게 나온 사진은 올리지 말아주세요.</p>
      </section>
      ${activeG ? `<p class="post-hint">${esc(activeG.title)} ${dayOf(activeG, new Date().toISOString())}일차에 쌓여요</p>` : ''}
      <div class="cta-bar row"><button type="button" class="btn ghost big" data-act="cancel-new">취소</button><button class="btn big grow" type="submit">올리기</button></div>`}
    </form>`;
  }
  let postPicker = null;
  function mountNew(editId) {
    const form = $('form[data-form=post]');
    if (!form) return;
    const p = editId ? db.posts[editId] : null;
    const sp = p ? db.spots[p.spotId] : null;
    // 위 단계 표시: 사진 → 장소 → 기록 중 어디까지 채웠는지
    const steps = () => {
      const has = { photo: !!(form.dataset.photo || (p && p.photo)), place: !!(form.lat.value && form.name.value.trim()) };
      const now = !has.photo ? 'photo' : !has.place ? 'place' : 'note';
      document.querySelectorAll('#postSteps li').forEach(li => {
        const k = li.dataset.step;
        li.className = has[k] ? 'done' : k === now ? 'now' : '';
      });
    };
    form.addEventListener('input', steps);
    // 날씨는 고르지 않아도 된다: 고른 그림을 한 번 더 누르면 선택이 풀린다
    const wx = form.querySelector('.wx-pick');
    if (wx) wx.addEventListener('click', e => {
      const lb = e.target.closest('label');
      if (!lb) return;
      const inp = form.querySelector('#' + lb.htmlFor);
      if (inp && inp.checked) { e.preventDefault(); inp.checked = false; }
    });
    // 담을 가이드를 고르면 그 가이드의 제목·도시·공개 대상을 채워 바로 고칠 수 있게 한다
    const fillGuide = () => {
      if (!form.guide) return;
      const id = form.guide.value, g = db.guides[id];
      $('#guideFields').hidden = id === '__none';
      if (id === '__none') return;
      const recent = guidesArr().filter(isMine).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
      form.g_title.value = g ? g.title : '';
      form.g_city.value = g ? g.city || '' : (recent && recent.city) || '도쿄';
      form.g_start.value = g ? g.startDate || '' : (form.at.value || new Date().toISOString()).slice(0, 10);
      form.g_vis.value = g ? g.visibility || 'public' : 'public';
      form.g_desc.value = g ? g.desc || '' : '';
      form.g_tags.value = g ? (g.tags || []).join(', ') : '';
      if (!form.area.value || form.area.dataset.auto) { form.area.value = form.g_city.value; form.area.dataset.auto = '1'; }
    };
    if (form.guide) {
      form.guide.addEventListener('change', fillGuide);
      form.g_city.addEventListener('input', () => { if (form.area.dataset.auto) form.area.value = form.g_city.value; });
      form.area.addEventListener('input', () => { delete form.area.dataset.auto; });
      fillGuide();
    }
    const m = makeMap($('#postMap'), { zoom: 12, zoomPos: 'bottomright' });
    if (m) { postPicker = attachPicker(m, form, sp ? [sp.lat, sp.lng] : null, steps); attachPlaceSearch(form.querySelector('.place-search'), m, postPicker, form, $('#locLabel')); }
    else if (sp) { form.lat.value = sp.lat; form.lng.value = sp.lng; }
    if (sp) $('#locLabel').textContent = '지금 위치예요. 지도를 누르거나 핀을 끌어 바꿀 수 있어요.';
    const input = form.photo;
    input.addEventListener('change', async () => {
      const f = input.files[0];
      if (!f) return;
      if (f.size > 25 * 1024 * 1024) { toast('25MB 이하 사진만 올릴 수 있어요.'); return; }
      try {
        const data = await resizeImage(f, 1280, 0.8);
        form.dataset.photo = data;
        $('#photoPreview').innerHTML = `<img src="${data}" alt="미리보기">`;
        steps();
      } catch (e) { toast('이 사진 형식은 읽지 못했어요. JPG나 PNG로 올려주세요.'); }
    });
    form.name.addEventListener('change', () => {
      const s = Object.values(db.spots).find(x => x.name === form.name.value.trim());
      if (s && s.area) { form.area.value = s.area; delete form.area.dataset.auto; }
      if (s && postPicker && m) { form.cat.value = s.cat; postPicker(s.lat, s.lng); m.setView([s.lat, s.lng], 15); $('#locLabel').textContent = '저장된 스팟 위치를 불러왔어요.'; }
      steps();
    });
    steps();
  }
  // 캔버스로 다시 그려서 크기를 줄인다. 이 과정에서 EXIF(촬영 위치 등) 메타데이터가 사라진다.
  function resizeImage(file, max, q) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        let data = c.toDataURL('image/jpeg', q);
        if (data.length > 2.6e6) data = c.toDataURL('image/jpeg', 0.6);
        resolve(data);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  /* ---------- 화면: 내 여행 ---------- */
  function viewTrips() {
    const mine = guidesArr().filter(isMine).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const saved = guidesArr().filter(g => db.saves[g.id] && !isMine(g) && listableOrLinked(g));
    const following = guidesArr().filter(g => db.progress[g.id] && db.progress[g.id].__on && listableOrLinked(g));
    const active = db.activeTripId && db.guides[db.activeTripId];
    const today = new Date().toISOString().slice(0, 10);
    return `<div class="page-head"><h1>내 여행</h1></div>
    ${active ? tripBanner() + `<div class="row end"><button class="btn ghost" data-act="end-trip">여행 마치기</button></div>` : `
    <form class="card form" data-form="start-trip">
      <h2>여행 시작하기</h2>
      <p class="muted small">여행 모드를 켜면 이후 포스팅이 이 가이드에 날짜별로 자동으로 쌓여요.</p>
      <div class="grid3">
        <label>여행 이름<input class="input" name="title" required maxlength="60" placeholder="예: 10월 도쿄 먹방 여행"></label>
        <label>도시<input class="input" name="city" value="도쿄" maxlength="40"></label>
        <label>시작일<input class="input" type="date" name="startDate" value="${today}"></label>
      </div>
      <div class="row end"><button class="btn">여행 모드 켜기</button></div>
    </form>`}
    ${following.length ? `<section><div class="sec-head"><h2>따라가는 중</h2></div><div class="card-grid">${following.map(guideCard).join('')}</div></section>` : ''}
    <section><div class="sec-head"><h2>내 가이드</h2></div>
      ${mine.length ? `<div class="card-grid">${mine.map(guideCard).join('')}</div>` : '<p class="empty">아직 내 가이드가 없어요. 여행을 시작하거나 마음에 드는 가이드를 포크해보세요.</p>'}</section>
    <section><div class="sec-head"><h2>저장한 가이드</h2></div>
      ${saved.length ? `<div class="card-grid">${saved.map(guideCard).join('')}</div>` : '<p class="empty">저장한 가이드가 없어요.</p>'}</section>`;
  }
  const listableOrLinked = g => isMine(g) || (!g.hidden && !db.blocks[g.ownerId] && g.visibility !== 'private');

  /* ---------- 화면: 프로필 / 사용자 ---------- */
  const profileTab = {};
  function viewUser(id) {
    const u = db.users[id];
    if (!u) return notFound();
    const isMe = id === db.me;
    const blocked = !!db.blocks[id];
    const gs = guidesArr().filter(g => g.ownerId === id && (isMe || listable(g)));
    const ps = Object.values(db.posts).filter(p => p.userId === id && (isMe || postListed(p))).sort((a, b) => new Date(b.at) - new Date(a.at));
    const forksOfMine = gs.reduce((s, g) => s + forkCount(g), 0);
    const tab = profileTab[id] === 'posts' ? 'posts' : 'guides';
    const followers = u.followers != null ? u.followers : null;
    return `<section class="profile card">
      ${avatar(u, 76)}
      <div class="grow">
        <h1>${esc(u.name)}${u.sample ? ' <span class="tag">샘플</span>' : ''}</h1>
        <p class="muted">${esc(u.bio || (isMe ? '소개를 적어보세요.' : ''))}</p>
        <div class="p-stats"><span><b>${gs.length}</b>가이드</span><span><b>${ps.length}</b>포스팅</span><span><b>${followers != null ? followers : forksOfMine}</b>${followers != null ? '팔로워' : '포크됨'}</span></div>
      </div>
      <div class="row">
      ${isMe ? `<button class="btn soft" data-act="edit-profile">프로필 수정</button>` : `
        ${blocked ? '' : `<button class="btn ${db.follows[id] ? 'soft' : ''}" data-act="follow-user" data-id="${esc(id)}">${db.follows[id] ? '팔로잉' : '팔로우'}</button>`}
        <button class="btn ghost" data-act="user-menu" data-id="${esc(id)}" aria-label="더보기">⋯</button>`}
      </div>
    </section>
    ${blocked ? '<p class="empty">차단한 사용자예요. 이 사용자의 가이드와 포스팅은 목록에 보이지 않아요.</p>' : `
    <nav class="p-tabs"><a href="#" data-act="profile-tab" data-id="${esc(id)}" data-tab="guides" class="${tab === 'guides' ? 'on' : ''}">가이드 ${gs.length}</a><a href="#" data-act="profile-tab" data-id="${esc(id)}" data-tab="posts" class="${tab === 'posts' ? 'on' : ''}">포스팅 ${ps.length}</a></nav>
    ${tab === 'guides'
      ? `<section>${gs.length ? `<div class="card-grid">${gs.map(guideCard).join('')}</div>` : '<p class="empty">아직 가이드가 없어요.</p>'}</section>`
      : `<section>${ps.length ? `<div class="photo-grid">${ps.map(p => { const sp = db.spots[p.spotId]; return sp ? (p.photo ? photoBox(p, sp, '', true) : `<button type="button" class="photo-btn" data-act="view-photo" data-id="${esc(p.id)}">${photoBox(p, sp)}</button>`) : ''; }).join('')}</div>` : '<p class="empty">아직 포스팅이 없어요.</p>'}</section>`}`}
    ${isMe ? accountSection() : ''}`;
  }
  function accountSection() {
    if (!cloud) {
      return `<section class="card pad"><h2>데이터</h2><p class="small muted">체험 모드라서 서버 없이 이 브라우저에만 저장돼요. 다른 사람과는 공유 링크로 가이드를 주고받아요.</p>
      <div class="row"><button class="btn ghost" data-act="reset">샘플 데이터로 초기화</button></div></section>`;
    }
    const u = me();
    return `<section class="card pad account"><h2>계정</h2>
      <p class="small muted">${esc(cloud.user && cloud.user.email || '')}</p>
      ${LOC_ON && (NATIVE || u.locationAgreedAt) ? `<label class="switch"><input type="checkbox" data-act="toggle-location" ${u.locationAgreedAt ? 'checked' : ''}> 위치기반서비스 이용 동의 (현재 위치 버튼)</label>` : ''}
      <label class="switch"><input type="checkbox" data-act="toggle-marketing" ${u.marketing ? 'checked' : ''}> 이벤트·소식 알림 받기</label>
      <div class="row"><button class="btn ghost" data-act="set-password">${cloud.hasPassword() ? '비밀번호 변경' : '비밀번호 설정'}</button></div>
      <div class="row"><button class="btn ghost" data-act="logout">로그아웃</button><button class="btn danger" data-act="delete-account">회원 탈퇴</button></div>
      <p class="small muted"><a href="#/legal/delete">탈퇴하면 무엇이 지워지나요?</a></p>
    </section>`;
  }

  /* ---------- 화면: 스팟 ---------- */
  // 이 스팟에 남긴 날씨 기록: 최근 날씨와, 달별로 어떤 날씨가 많았는지
  function spotWeather(ps) {
    const w = ps.filter(p => WEATHER[p.weather]);
    if (!w.length) return '';
    const count = {}, byMonth = {};
    w.forEach(p => {
      count[p.weather] = (count[p.weather] || 0) + 1;
      const m = new Date(p.at).getMonth() + 1;
      (byMonth[m] = byMonth[m] || {})[p.weather] = (byMonth[m][p.weather] || 0) + 1;
    });
    const top = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0][0];
    const months = Object.keys(byMonth).map(Number).sort((a, b) => a - b);
    return `<div class="wx-summary">
      <p><b>날씨 기록</b> <span class="muted small">방문한 사람들이 남긴 날씨예요</span></p>
      <p class="wx-latest">최근 ${wxChip(w[0].weather)}<span class="muted small">${ago(w[0].at)}</span></p>
      <div class="wx-counts">${Object.keys(WEATHER).filter(k => count[k]).map(k => `<span>${wxIcon(k, 22)}<small>${WEATHER[k].label} ${count[k]}</small></span>`).join('')}</div>
      ${months.length > 1 ? `<div class="wx-months">${months.map(m => `<span>${wxIcon(top(byMonth[m]), 20)}<small>${m}월</small></span>`).join('')}</div>` : ''}
    </div>`;
  }
  function viewSpot(id) {
    const s = db.spots[id];
    if (!s) return notFound();
    const ps = Object.values(db.posts).filter(p => p.spotId === id && postListed(p)).sort((a, b) => new Date(b.at) - new Date(a.at));
    const gs = guidesArr().filter(g => listable(g) && g.items.some(i => i.spotId === id));
    const rated = ps.filter(p => p.rating);
    const avg = rated.length ? (rated.reduce((a, p) => a + p.rating, 0) / rated.length).toFixed(1) : '-';
    return `<a class="back" href="#/" data-act="back">← 뒤로</a>
    <section class="card pad spot-head">
      <div>${catChip(s.cat)}<h1>${esc(s.name)}</h1><p class="muted">${esc(s.area)}${s.area ? ' · ' : ''}평균 ★ ${avg} · 포스팅 ${ps.length} · 가이드 ${gs.length}</p>
      ${ps[0] ? `<p class="small muted">최근 방문 기록: ${ago(ps[0].at)}. 영업시간·가격은 바뀌었을 수 있어요.</p>` : ''}
      ${spotWeather(ps)}
      <div class="row"><a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}">지도 앱에서 열기</a></div></div>
      <div class="map-box small-map" id="spotMap"></div>
    </section>
    <section><div class="sec-head"><h2>이 스팟이 들어간 가이드</h2></div>${gs.length ? `<div class="card-grid">${gs.map(guideCard).join('')}</div>` : '<p class="empty">아직 없어요.</p>'}</section>
    <section><div class="sec-head"><h2>방문 기록</h2></div>${ps.length ? `<div class="post-grid">${ps.map(postCard).join('')}</div>` : '<p class="empty">아직 없어요.</p>'}</section>`;
  }
  function mountSpot(id) {
    const s = db.spots[id];
    const m = makeMap($('#spotMap'), { center: [s.lat, s.lng], zoom: 15 });
    if (m) L.marker([s.lat, s.lng], { icon: pin('●', (CATS[s.cat] || CATS.etc).color, true) }).addTo(m);
  }

  /* ---------- 화면: 로그인 / 가입 동의 / 약관 ---------- */
  // 소셜 로그인 버튼. 서버(Supabase)에서 켜진 것만 보인다. 서버 목록을 못 읽었으면 config.js의 auth 값을 따른다.
  // 애플 심사 4.8: 다른 소셜 로그인을 넣으면 애플 로그인도 같은 크기로 넣어야 해서 맨 위에 둔다.
  const SOCIAL = [
    ['apple', 'Apple로 계속하기', '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4.1zM13.9 5c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.3 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z"/></svg>'],
    ['google', 'Google로 계속하기', '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.7-4.9h-4v3.1C3.3 21.3 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.3 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.6.4-2.4V6.5h-4C.5 8.2 0 10 0 12s.5 3.8 1.3 5.5l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.3 2.7 1.3 6.5l4 3.1c1-2.8 3.6-4.8 6.7-4.8z"/></svg>'],
    ['facebook', 'Facebook으로 계속하기', '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z"/></svg>'],
    ['kakao', '카카오로 계속하기', '']
  ];
  let providersOn = null;
  const socialOn = (a, k) => providersOn ? !!providersOn[k] : !!a[k];
  const socialButtons = a => SOCIAL.filter(([k]) => socialOn(a, k)).map(([k, label, icon]) =>
    `<button class="btn big block social ${k}" data-act="oauth" data-provider="${k}">${icon}<span>${label}</span></button>`).join('');

  function viewLogin(mode) {
    if (!cloud) return `<div class="card pad center"><h2>체험 모드</h2><p class="muted">지금은 서버 없이 이 브라우저에서만 동작해요.</p><a class="btn" href="#/">홈으로</a></div>`;
    if (db.me) return `<div class="card pad center"><h2>이미 로그인했어요</h2><a class="btn" href="#/">홈으로</a></div>`;
    const a = CFG.auth || { email: true };
    const signup = mode === 'signup';
    return `<div class="auth-box card">
      <h1>${signup ? '회원가입' : '로그인'}</h1>
      <div class="seg" role="tablist"><a href="#/login" role="tab" class="${signup ? '' : 'on'}" aria-selected="${!signup}">로그인</a><a href="#/signup" role="tab" class="${signup ? 'on' : ''}" aria-selected="${signup}">회원가입</a></div>
      ${socialButtons(a)}
      ${a.email !== false ? `${SOCIAL.some(([k]) => socialOn(a, k)) ? '<p class="or"><span>또는</span></p>' : ''}
      ${signup ? `<form class="form flat" data-form="signup">
        <label>이메일<input class="input" type="email" name="email" required autocomplete="email" placeholder="you@example.com" data-pw-email></label>
        ${pwFields('비밀번호')}
        ${captchaHtml()}
        <button class="btn big block">가입하기</button>
        <p class="small muted">다른 사이트에서 쓰는 비밀번호는 피하고, 비밀번호 관리 앱(iCloud 키체인, Google 비밀번호 관리자 등)이 만들어주는 비밀번호를 쓰면 가장 안전해요.</p>
      </form>` : `<form class="form flat" data-form="login">
        <label>이메일<input class="input" type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label>
        <label>비밀번호<input class="input" type="password" name="password" required autocomplete="current-password"></label>
        ${captchaHtml()}
        <button class="btn big block">로그인</button>
        <div class="row between small"><a href="#/signup">처음이면 회원가입</a><button type="button" class="linkish" data-act="forgot-password">비밀번호를 잊었어요</button></div>
      </form>`}` : ''}
      <p class="small muted">${signup ? '가입하면' : '계속하면'} <a href="#/legal/terms">이용약관</a>과 <a href="#/legal/privacy">개인정보처리방침</a>을 확인한 것으로 봐요. 가입 직후 동의 화면이 한 번 더 나와요.</p>
    </div>`;
  }
  function openSetPassword(title) {
    const email = cloud.user && cloud.user.email || '';
    openModal(`<h2>${title || (cloud.hasPassword() ? '비밀번호 변경' : '비밀번호 설정')}</h2><form class="form flat" data-form="password">
      <input type="email" name="email" value="${esc(email)}" autocomplete="username" hidden data-pw-email>
      ${pwFields('새 비밀번호')}
      <div class="row end"><button type="button" class="btn ghost" data-close>취소</button><button class="btn">저장</button></div>
    </form>`);
  }
  function viewWelcome() {
    const u = me();
    if (!u) return viewLogin();
    return `<div class="auth-box card">
      <h1>환영해요!</h1>
      <p class="muted">시작하기 전에 이름과 약관 동의를 확인해주세요.</p>
      <form class="form flat" data-form="consent">
        <label>이름 (다른 사람에게 보여요)<input class="input" name="name" value="${esc(u.name)}" required maxlength="20"></label>
        <label class="check-line"><input type="checkbox" data-act="agree-all"> <b>모두 동의</b></label>
        <hr>
        <label class="check-line"><input type="checkbox" name="age" required> [필수] 만 14세 이상이에요</label>
        <label class="check-line"><input type="checkbox" name="terms" required> [필수] <a href="#/legal/terms" target="_blank">이용약관</a> 동의</label>
        <label class="check-line"><input type="checkbox" name="privacy" required> [필수] <a href="#/legal/privacy" target="_blank">개인정보 수집·이용</a> 동의</label>
        ${LOC_APP ? '<label class="check-line"><input type="checkbox" name="location"> [선택] <a href="#/legal/location" target="_blank">위치기반서비스 이용약관</a> 동의 (현재 위치 버튼)</label>' : ''}
        <label class="check-line"><input type="checkbox" name="marketing"> [선택] 이벤트·소식 알림 받기</label>
        <button class="btn big block">시작하기</button>
      </form>
      <div class="row center"><button class="btn sm ghost" data-act="logout">다른 계정으로 로그인</button></div>
    </div>`;
  }
  function viewLegal(kind) {
    const doc = window.RL_LEGAL && window.RL_LEGAL.docs[kind];
    if (!doc) return notFound();
    return `<a class="back" href="#/" data-act="back">← 뒤로</a><article class="card pad legal"><h1>${doc.title}</h1>${doc.body()}</article>`;
  }

  /* ---------- 화면: 공유 링크 가져오기 (로컬 모드) ---------- */
  let importCache = null;
  async function mountImport(code) {
    const box = $('#importBox');
    try {
      const data = await unpackGuide(code);
      importCache = data;
      const g = data.g, owner = data.us[g.ownerId] || { name: '친구' };
      const exists = db.guides[g.id];
      box.innerHTML = `<h1>${esc(owner.name)}님이 여행가이드를 공유했어요</h1>
        <h2>${esc(g.title)}</h2>
        <p class="muted">${esc(g.city)} · 스팟 ${g.items.length}곳${data.parent ? ` · 원본 「${esc(data.parent.title)}」` : ''}</p>
        <p>${esc(g.desc)}</p>
        <div class="row center">${exists ? `<a class="btn" href="#/guide/${esc(g.id)}">가이드 열기</a>` : `<button class="btn" data-act="import">내 앱에 담고 보기</button>`}</div>
        <p class="small muted">사진은 링크에 담기지 않아요. 스팟·순서·기록은 그대로 옮겨져요.</p>`;
    } catch (e) {
      box.innerHTML = '<h2>링크를 열 수 없어요</h2><p class="muted">링크가 잘렸거나 손상됐을 수 있어요.</p><a class="btn" href="#/">홈으로</a>';
    }
  }
  function doImport() {
    const d = importCache;
    if (!d) return;
    // 상대방의 '나'(u_me)는 내 계정과 겹치지 않게 별도 사용자로 옮긴다
    const remap = id => id === 'u_me' ? 'u_friend_' + d.g.id : id;
    Object.values(d.us).forEach(u => {
      if (!u) return;
      const id = remap(u.id);
      if (!db.users[id]) db.users[id] = { id, name: u.id === 'u_me' && u.name === '나' ? '친구' : String(u.name || '친구').slice(0, 20), bio: String(u.bio || '').slice(0, 80), color: /^#[0-9a-f]{6}$/i.test(u.color) ? u.color : '#0891b2' };
    });
    Object.values(d.ss).forEach(s => { if (s && !db.spots[s.id]) db.spots[s.id] = s; });
    Object.values(d.ps).forEach(p => { if (p && !db.posts[p.id]) db.posts[p.id] = { ...p, photo: null, userId: remap(p.userId) }; });
    const g = { ...d.g, ownerId: remap(d.g.ownerId), items: d.g.items.map(i => ({ ...i, by: remap(i.by) })), baseLikes: d.g.baseLikes || 0, baseSaves: d.g.baseSaves || 0 };
    if (g.forkedFrom && !db.guides[g.forkedFrom] && d.parent) {
      g.forkedFromTitle = `${(d.us[d.parent.ownerId] || {}).name || ''}님의 「${d.parent.title}」`;
      g.forkedFrom = null;
    }
    db.guides[g.id] = g;
    save();
    location.hash = '#/guide/' + g.id;
    toast('가이드를 담았어요. 포크해서 내 버전으로 고쳐보세요.');
  }

  function notFound() { return '<div class="card pad center"><h2>찾을 수 없어요</h2><p class="muted">삭제됐거나 공개 범위가 바뀐 페이지일 수 있어요.</p><a class="btn" href="#/">홈으로</a></div>'; }

  /* ---------- 사진 크게 보기 + 덧글 ---------- */
  const commentsLoaded = new Set();
  const commentsOf = pid => Object.values(db.comments).filter(c => c.postId === pid && (c.userId === db.me || (!c.hidden && !db.blocks[c.userId]))).sort((a, b) => new Date(a.at) - new Date(b.at));
  // 서버 모드에서는 덧글을 불러오기 전에는 개수를 모르니 숫자를 빼고 보여준다
  function cmtLabel(p) {
    const n = commentsOf(p.id).length;
    return n && (!cloud || commentsLoaded.has(p.id)) ? `덧글 ${n}` : '덧글';
  }
  const cmtLink = p => `<button type="button" class="linkish cmt-link" data-act="view-photo" data-id="${esc(p.id)}" data-cmt="${esc(p.id)}">${cmtLabel(p)}</button>`;
  function commentList(p) {
    const list = commentsOf(p.id);
    if (!list.length) return `<li class="muted small">${cloud && !commentsLoaded.has(p.id) ? '불러오는 중…' : '첫 덧글을 남겨보세요.'}</li>`;
    return list.map(c => {
      const u = userOf(c.userId);
      const canDelete = c.userId === db.me || p.userId === db.me;
      return `<li class="cmt">${avatar(u, 28)}<div>
        <p><b>${esc(u.name)}</b> <small class="muted">${ago(c.at)}</small></p>
        <p class="cmt-body">${esc(c.body)}</p>
        <p class="cmt-acts">${canDelete ? `<button type="button" class="linkish" data-act="delete-comment" data-id="${esc(c.id)}">삭제</button>` : ''}${db.me && c.userId !== db.me ? `<button type="button" class="linkish" data-act="report" data-type="comment" data-id="${esc(c.id)}">신고</button>` : ''}</p>
      </div></li>`;
    }).join('');
  }
  function refreshComments(pid) {
    const p = db.posts[pid];
    if (!p) return;
    document.querySelectorAll(`[data-cmt="${CSS.escape(pid)}"]`).forEach(el => { el.textContent = cmtLabel(p); });
    const f = $('#modal .cmt-form');
    if (!f || f.dataset.id !== pid) return;
    $('#cmtList').innerHTML = commentList(p);
    $('#cmtHead').textContent = cmtLabel(p);
  }
  function openViewer(id) {
    const p = db.posts[id], s = p && db.spots[p.spotId];
    if (!s) return;
    const u = userOf(p.userId);
    openModal(`<div class="viewer">
      <button type="button" class="viewer-close" data-close aria-label="닫기">✕</button>
      <figure class="viewer-photo">${p.photo ? `<img data-photo="${esc(p.id)}" src="${esc(p.photo)}" alt="${esc(s.name)} 사진">` : photoBox(p, s)}</figure>
      <div class="viewer-side">
        <div class="who">${avatar(u, 32)}<span><b>${esc(u.name)}</b><small class="muted">${esc(s.name)} · ${ago(p.at)}</small></span></div>
        ${p.text ? `<p class="viewer-text">${esc(p.text)}</p>` : ''}
        <h3 id="cmtHead">${cmtLabel(p)}</h3>
        <ul class="cmts" id="cmtList">${commentList(p)}</ul>
        <form class="cmt-form" data-form="comment" data-id="${esc(id)}">
          <input class="input" name="body" maxlength="300" autocomplete="off" required placeholder="${db.me ? '덧글 달기' : '로그인하고 덧글 달기'}" aria-label="덧글">
          <button class="btn sm">등록</button>
        </form>
      </div>
    </div>`, 'viewer-card');
    if (cloud && !commentsLoaded.has(id)) {
      cloud.listComments(db, id).then(() => { commentsLoaded.add(id); refreshComments(id); }).catch(err => {
        console.error(err);
        const l = $('#modal #cmtList');
        if (l && $('#modal .cmt-form').dataset.id === id) l.innerHTML = `<li class="muted small">${esc(err.userMessage || '덧글을 불러오지 못했어요.')}</li>`;
      });
    }
  }

  /* ---------- 모달 ---------- */
  let lastFocus = null;
  function openModal(html, cls = '') {
    const m = $('#modal');
    lastFocus = document.activeElement;
    m.innerHTML = `<div class="modal-back" data-close></div><div class="modal-card ${cls}" role="dialog" aria-modal="true">${html}</div>`;
    m.hidden = false;
    mountCaptchas(m);
    document.body.classList.add('no-scroll');
    const f = m.querySelector('input:not([type=hidden]), select, textarea, button');
    if (f) f.focus();
  }
  function closeModal() {
    const m = $('#modal');
    if (m.hidden) return;
    m.hidden = true; m.innerHTML = '';
    document.body.classList.remove('no-scroll');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function confirmModal(title, body, okLabel, danger) {
    return new Promise(resolve => {
      openModal(`<h2>${esc(title)}</h2><p>${body}</p><div class="row end"><button class="btn ghost" data-confirm="0">취소</button><button class="btn ${danger ? 'danger solid' : ''}" data-confirm="1">${esc(okLabel)}</button></div>`);
      $('#modal').addEventListener('click', function h(e) {
        const b = e.target.closest('[data-confirm],[data-close]');
        if (!b) return;
        $('#modal').removeEventListener('click', h);
        closeModal();
        resolve(b.dataset.confirm === '1');
      });
    });
  }
  function openReport(type, id) {
    if (!requireAuth()) return;
    openModal(`<h2>신고하기</h2><p class="small muted">신고는 익명으로 처리돼요. 여러 사람이 신고하면 검토 전까지 자동으로 숨겨져요.</p>
      <form class="form flat" data-form="report" data-type="${esc(type)}" data-id="${esc(id)}">
        ${REPORT_REASONS.map((r, i) => `<label class="check-line"><input type="radio" name="reason" value="${esc(r)}" ${i === 0 ? 'checked' : ''}> ${esc(r)}</label>`).join('')}
        <label>자세한 내용 (선택)<textarea class="input" name="detail" rows="2" maxlength="200"></textarea></label>
        <div class="row end"><button type="button" class="btn ghost" data-close>취소</button><button class="btn">신고</button></div>
      </form>`);
  }

  /* ---------- 라우터 ---------- */
  const fetching = new Set(), fetched = new Set();
  // 서버 모드에서 가이드·사용자·스팟을 (한 번) 불러온 뒤 다시 그린다
  function ensure(kind, id) {
    const key = kind + ':' + id;
    if (!cloud || !id || fetching.has(key)) return;
    fetching.add(key);
    const fn = kind === 'guide' ? cloud.ensureGuide : kind === 'user' ? cloud.ensureUser : cloud.ensureSpot;
    fn(db, id).catch(e => console.error(e)).then(() => { fetched.add(key); if (location.hash.includes(id)) route(true); });
  }
  // 'ok' 이면 그리고, 'loading' 이면 불러오는 중, 'missing' 이면 없음
  function status(kind, id, exists) {
    const key = kind + ':' + id;
    if (cloud && (kind !== 'guide' || !exists)) ensure(kind, id);
    if (exists) return 'ok';
    return cloud && !fetched.has(key) ? 'loading' : 'missing';
  }
  function route(keep) {
    const sy = window.scrollY;
    clearMaps();
    closeModal();
    document.title = '루트로그 RouteLog';
    const raw = location.hash.slice(1) || '/';
    const [path, qstr] = raw.split('?');
    const q = new URLSearchParams(qstr || '');
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    const app = $('#app');
    let html = '', mount = null, nav = '';
    const head = parts[0] || '';

    if (needsConsent() && !['welcome', 'legal'].includes(head)) { location.replace('#/welcome'); return; }
    const needLogin = cloud && !db.me && ['new', 'trips', 'me', 'welcome'].includes(head) || (cloud && !db.me && (head === 'guide' || head === 'post') && parts[2] === 'edit');

    if (needLogin) { if (head !== 'welcome') sessionStorageSet('routelog.next', '#' + raw); html = viewLogin(); nav = 'me'; }
    else if (!head) { html = viewFeed(); mount = mountFeed; nav = 'feed'; }
    else if (head === 'explore') { html = viewExplore(q); mount = mountExplore; nav = 'explore'; }
    else if (head === 'new') { html = viewNew(); mount = () => mountNew(); nav = 'new'; }
    else if (head === 'post' && parts[2] === 'edit') { html = viewNew(parts[1]); mount = () => mountNew(parts[1]); nav = 'me'; }
    else if (head === 'trips') { html = viewTrips(); nav = 'trips'; }
    else if (head === 'me') { html = viewUser(db.me); nav = 'me'; }
    else if (head === 'login' || head === 'signup') { html = viewLogin(head); nav = 'me'; }
    else if (head === 'welcome') { html = viewWelcome(); nav = 'me'; }
    else if (head === 'legal') { html = viewLegal(parts[1]); }
    else if (head === 'user') {
      const st = status('user', parts[1], !!db.users[parts[1]]);
      html = st === 'ok' ? viewUser(parts[1]) : st === 'loading' ? loading() : notFound();
      nav = parts[1] === db.me ? 'me' : '';
    }
    else if (head === 'spot') {
      const st = status('spot', parts[1], !!db.spots[parts[1]]);
      html = st === 'ok' ? viewSpot(parts[1]) : st === 'loading' ? loading() : notFound();
      if (st === 'ok') mount = () => mountSpot(parts[1]);
    }
    else if (head === 'guide' && parts[2] === 'edit') { html = viewEdit(parts[1]); nav = 'trips'; }
    else if (head === 'guide') {
      const st = status('guide', parts[1], !!db.guides[parts[1]]);
      html = st === 'ok' ? viewGuide(parts[1]) : st === 'loading' ? loading('가이드를 불러오는 중…') : notFound();
      if (st === 'ok') mount = () => mountGuide(parts[1]);
    }
    else if (head === 'import') { html = `<div class="card pad center" id="importBox">${loading('공유받은 가이드를 여는 중…')}</div>`; mount = () => mountImport(parts.slice(1).join('/')); }
    else html = notFound();

    renderNav(nav);
    app.innerHTML = html + (window.RL_LEGAL ? `<footer class="sitefoot mobile-foot">${window.RL_LEGAL.footer()}</footer>` : '');
    mountCaptchas(app);
    if (mount) mount();
    window.scrollTo(0, keep === true ? sy : 0);
  }

  /* ---------- 이벤트 ---------- */
  // 서명 URL이 만료돼 사진이 깨지면 한 번만 다시 발급받아 교체한다 (#13)
  document.addEventListener('error', e => {
    const img = e.target;
    if (!cloud || !img || img.tagName !== 'IMG' || !img.dataset.photo || img.dataset.retried) return;
    const post = db.posts[img.dataset.photo];
    if (!post) return;
    img.dataset.retried = '1';
    cloud.refreshPhoto(post).then(url => { if (url) img.src = url; }).catch(() => {});
  }, true);
  document.addEventListener('click', async e => {
    const closer = e.target.closest('[data-close]');
    if (closer) { e.preventDefault(); closeModal(); return; }
    // 앱 안에서 새 창 링크(지도 길찾기, 약관 등)는 기기 브라우저나 지도 앱으로 연다
    const ext = NATIVE && e.target.closest('a[target=_blank]');
    if (ext) { e.preventDefault(); if (ext.host === location.host) location.hash = ext.hash; else location.href = ext.href; return; }
    const sel = e.target.closest('[data-select]');
    if (sel) { sel.select(); return; }
    const el = e.target.closest('[data-act]');
    if (!el || el.matches('input')) return;
    const act = el.dataset.act;
    const id = el.dataset.id;
    switch (act) {
      case 'back':
        e.preventDefault();
        if (history.length > 1) history.back(); else location.hash = '#/';
        break;
      case 'cancel-new': {
        e.preventDefault();
        // 사진·장소·글 중 하나라도 채웠으면 버리기 전에 한 번 묻는다
        const f = el.closest('form');
        const dirty = f && (f.dataset.photo || f.name.value.trim() || f.text.value.trim());
        const leave = () => { if (history.length > 1) history.back(); else location.hash = '#/'; };
        if (!dirty) { leave(); break; }
        confirmModal('작성을 취소할까요?', '입력한 사진과 내용은 저장되지 않아요.', '작성 취소', true).then(ok => { if (ok) leave(); });
        break;
      }
      case 'dismiss-intro':
        try { localStorage.setItem('routelog.intro', '1'); } catch (_) { /* noop */ }
        el.closest('.intro').remove();
        break;
      case 'like':
        if (!requireAuth()) break;
        db.likes[id] = !db.likes[id]; save(); route(true);
        if (cloud) quiet(push(cloud.setLike(id, db.likes[id])));
        break;
      case 'save':
        if (!requireAuth()) break;
        db.saves[id] = !db.saves[id]; save(); route(true);
        toast(db.saves[id] ? '내 여행에 저장했어요.' : '저장을 취소했어요.');
        if (cloud) quiet(push(cloud.setSave(id, db.saves[id])));
        break;
      case 'fork': {
        if (!requireAuth()) break;
        closeModal();
        openForkModal(db.guides[id]);
        break;
      }
      case 'follow': {
        if (!requireAuth()) break;
        const p = db.progress[id] || (db.progress[id] = {});
        p.__on = !p.__on; save(); route(true);
        if (p.__on) toast('따라가기를 시작했어요. 방문한 스팟을 체크하세요.');
        if (cloud) quiet(push(cloud.setProgress(id, p)));
        break;
      }
      case 'share': closeModal(); shareGuide(db.guides[id]); break;
      case 'report': openReport(el.dataset.type, id); break;
      case 'post-menu': {
        const p = db.posts[id];
        const mine = p && p.userId === db.me;
        openModal(`<h2>포스팅</h2><div class="menu-list">
          ${mine ? `<button class="btn ghost block" data-act="edit-post" data-id="${esc(id)}">포스팅 수정</button><button class="btn ghost block danger" data-act="delete-post" data-id="${esc(id)}">포스팅 삭제</button>` : `<button class="btn ghost block" data-act="report" data-type="post" data-id="${esc(id)}">신고</button><button class="btn ghost block" data-act="block" data-id="${esc(p.userId)}">${esc(userOf(p.userId).name)}님 차단</button>`}
          <button class="btn ghost block" data-close>닫기</button></div>`);
        break;
      }
      case 'view-photo': openViewer(id); break;
      case 'profile-tab':
        e.preventDefault();
        profileTab[id] = el.dataset.tab; route(true);
        break;
      case 'user-menu': {
        const blocked = !!db.blocks[id];
        openModal(`<h2>${esc(userOf(id).name)}</h2><div class="menu-list">
          <button class="btn ghost block" data-act="block" data-id="${esc(id)}">${blocked ? '차단 해제' : '차단'}</button>
          <button class="btn ghost block danger" data-act="report" data-type="user" data-id="${esc(id)}">신고</button>
          <button class="btn ghost block" data-close>닫기</button></div>`);
        break;
      }
      case 'guide-day':
        e.preventDefault();
        guideDay[id] = +el.dataset.day || 0; route(true);
        break;
      case 'guide-menu': {
        const g = db.guides[id];
        if (!g) break;
        const following = !!(db.progress[id] && db.progress[id].__on);
        openModal(`<h2>${esc(g.title)}</h2><div class="menu-list">
          ${isMine(g) ? `<a class="btn ghost block" href="#/guide/${esc(id)}/edit">가이드 편집</a>${db.activeTripId === id ? '<button class="btn ghost block" data-act="end-trip">여행 마치기</button>' : `<button class="btn ghost block" data-act="resume-trip" data-id="${esc(id)}">이 여행 이어서 기록하기</button>`}` : `<button class="btn ghost block" data-act="follow" data-id="${esc(id)}">${following ? '따라가기 끄기' : '이 가이드 따라가기'}</button>`}
          <button class="btn ghost block" data-act="share" data-id="${esc(id)}">공유</button>
          ${isMine(g) ? `<button class="btn ghost block danger" data-act="delete-guide" data-id="${esc(id)}">가이드 삭제</button>` : `<button class="btn ghost block danger" data-act="report" data-type="guide" data-id="${esc(id)}">신고</button>`}
          <button class="btn ghost block" data-close>닫기</button></div>`);
        break;
      }
      case 'delete-comment': {
        const c = db.comments[id];
        if (!c) break;
        delete db.comments[id]; save(); refreshComments(c.postId);
        toast('덧글을 삭제했어요.');
        if (cloud) push(cloud.deleteComment(id)).catch(() => { db.comments[id] = c; refreshComments(c.postId); });
        break;
      }
      case 'edit-post': {
        closeModal();
        location.hash = '#/post/' + id + '/edit';
        break;
      }
      case 'delete-post': {
        closeModal();
        if (!(await confirmModal('포스팅을 삭제할까요?', '사진과 기록이 지워지고, 이 포스팅이 들어간 가이드에는 스팟만 남아요.', '삭제', true))) break;
        const photoUrl = db.posts[id] && db.posts[id].photo;
        delete db.posts[id];
        Object.values(db.comments).forEach(c => { if (c.postId === id) delete db.comments[c.id]; });
        guidesArr().forEach(g => g.items.forEach(i => { if (i.postId === id) i.postId = null; }));
        save(); route(true); toast('삭제했어요.');
        if (cloud) quiet(push(cloud.deletePost(id, photoUrl)));
        break;
      }
      case 'block': {
        if (!requireAuth()) break;
        closeModal();
        if (id === db.me) break;
        const on = !db.blocks[id];
        if (on && !(await confirmModal(`${userOf(id).name}님을 차단할까요?`, '차단하면 이 사용자의 가이드와 포스팅이 목록에서 보이지 않아요. 상대방에게는 알리지 않아요.', '차단', true))) break;
        db.blocks[id] = on;
        if (on) delete db.follows[id];
        save(); route(true); toast(on ? '차단했어요.' : '차단을 풀었어요.');
        if (cloud) { quiet(push(cloud.setBlock(id, on))); if (on) quiet(cloud.setFollow(id, false)); }
        break;
      }
      case 'up': case 'down': {
        const g = db.guides[el.dataset.g];
        const ordered = orderedItems(g);
        const it = g.items[Number(el.dataset.idx)];
        const pos = ordered.indexOf(it);
        const swap = ordered[act === 'up' ? pos - 1 : pos + 1];
        if (!swap) break;
        if (swap.day !== it.day) it.day = swap.day;
        else {
          const a = g.items.indexOf(it), b = g.items.indexOf(swap);
          [g.items[a], g.items[b]] = [g.items[b], g.items[a]];
        }
        g.items = orderedItems(g);
        save(); route(true); quiet(syncGuide(g));
        break;
      }
      case 'remove': {
        const g = db.guides[el.dataset.g];
        g.items = g.items.filter(i => i.id !== el.dataset.i);
        save(); route(true); toast('스팟을 뺐어요.'); quiet(syncGuide(g));
        break;
      }
      case 'add-spot': openAddSpot(id); break;
      case 'delete-guide':
        if (await confirmModal('이 가이드를 삭제할까요?', '포스팅은 남아요. 이 가이드를 포크한 다른 가이드는 그대로 남고 원본 연결만 끊겨요.', '삭제', true)) {
          const g = db.guides[id];
          children(g).forEach(c => { c.forkedFromTitle = `${userOf(g.ownerId).name}님의 「${g.title}」`; c.forkedFrom = null; });
          delete db.guides[id];
          if (db.activeTripId === id) db.activeTripId = null;
          save(); location.hash = '#/trips';
          if (cloud) quiet(push(cloud.deleteGuide(id)));
        }
        break;
      case 'end-trip': {
        const g = db.guides[db.activeTripId];
        closeModal();
        if (!g || !(await confirmModal('여행을 마칠까요?', `「${esc(g.title)}」 기록을 마쳐요. 나중에 가이드에서 <b>이 여행 이어서 기록하기</b>로 언제든 더할 수 있어요.`, '여행 마치기'))) break;
        db.activeTripId = null; save(); route(); toast('여행을 마쳤어요. 가이드를 공유해보세요!');
        if (cloud) quiet(push(cloud.updateProfile({ active_trip_id: null })));
        break;
      }
      case 'resume-trip': {
        const g = db.guides[id], cur = db.guides[db.activeTripId];
        closeModal();
        if (!g || !isMine(g)) break;
        if (cur && cur.id !== id && !(await confirmModal('여행을 바꿀까요?', `지금 여행 중인 「${esc(cur.title)}」는 마치고 「${esc(g.title)}」에 이어서 기록해요.`, '이어서 기록하기'))) break;
        db.activeTripId = id; save(); route(); toast('다시 여행 중이에요. 이제 올리는 포스팅이 이 가이드에 쌓여요.');
        if (cloud) quiet(push(cloud.updateProfile({ active_trip_id: id })));
        break;
      }
      case 'geo':
        if (!LOC_APP) break;
        if (cloud && me() && !me().locationAgreedAt) {
          if (!(await confirmModal('위치기반서비스 이용에 동의할까요?', '현재 위치는 포스팅의 장소 입력에만 쓰고 따로 저장하지 않아요. <a href="#/legal/location" target="_blank">약관 보기</a>', '동의하고 사용'))) break;
          me().locationAgreedAt = new Date().toISOString();
          quiet(push(cloud.updateProfile({ location_agreed_at: me().locationAgreedAt })));
        }
        if (!navigator.geolocation) { toast('이 브라우저는 위치를 지원하지 않아요.'); break; }
        navigator.geolocation.getCurrentPosition(pos => {
          const { latitude, longitude } = pos.coords;
          if (cloud && db.me) cloud.logLocationUse('post_location').catch(err => console.warn('location log', err));
          if (postPicker) postPicker(latitude, longitude);
          const m = maps[maps.length - 1];
          if (m) m.setView([latitude, longitude], 16);
          const label = $('#locLabel');
          if (label) label.textContent = '현재 위치를 넣었어요. 핀을 끌어 조정할 수 있어요.';
        }, () => toast('위치 권한이 없어 지도로 직접 골라주세요.'), { enableHighAccuracy: true, timeout: 8000 });
        break;
      case 'follow-user':
        if (!requireAuth()) break;
        db.follows[id] = !db.follows[id]; save(); route(true);
        if (cloud) quiet(push(cloud.setFollow(id, db.follows[id])));
        break;
      case 'edit-profile': {
        const u = me();
        openModal(`<h2>프로필 수정</h2><form class="form flat" data-form="profile">
          <label>이름<input class="input" name="name" value="${esc(u.name)}" maxlength="20" required></label>
          <label>소개<input class="input" name="bio" value="${esc(u.bio)}" maxlength="80"></label>
          <div class="row end"><button type="button" class="btn ghost" data-close>취소</button><button class="btn">저장</button></div></form>`);
        break;
      }
      case 'reset':
        if (await confirmModal('샘플 데이터로 초기화할까요?', '내가 만든 가이드와 포스팅이 모두 지워져요.', '초기화', true)) {
          db = Object.assign(emptyDb(), window.RL_SEED()); save(); location.hash = '#/'; route();
        }
        break;
      case 'import': doImport(); break;
      case 'reload': location.reload(); break;
      case 'oauth':
        try { await cloud.signInOAuth(el.dataset.provider); } catch (err) { console.error(err); toast('로그인을 시작하지 못했어요. 잠시 후 다시 시도해주세요.'); }
        break;
      case 'set-password':
        openSetPassword();
        break;
      case 'resend-code': {
        const left = 60 - Math.floor((Date.now() - codeSentAt) / 1000);
        if (left > 0) { toast(`${left}초 후에 다시 받을 수 있어요.`); break; }
        const form = el.closest('form');
        const token = captchaTokenOf(form);
        if (token === null) break;
        try {
          if (el.dataset.type === 'recovery') await cloud.resetPassword(el.dataset.email, token);
          else await cloud.resendSignupCode(el.dataset.email, token);
          codeFails = 0; startCooldown(); toast('인증번호를 다시 보냈어요.');
        } catch (err) { console.error(err); toast(captchaError((err.code || '') + ' ' + (err.message || '')) || codeError(err)); }
        resetCaptcha(form);
        break;
      }
      case 'forgot-password': {
        const em = ($('form[data-form=login] input[name=email]') || {}).value || '';
        openModal(`<h2>비밀번호 재설정</h2><form class="form flat" data-form="forgot">
          <p class="small muted">가입한 이메일로 인증번호를 보내요. 번호를 넣고 새 비밀번호를 정하면 돼요.</p>
          <label>이메일<input class="input" type="email" name="email" required autocomplete="email" value="${esc(em)}"></label>
          ${captchaHtml()}
          <div class="row end"><button type="button" class="btn ghost" data-close>취소</button><button class="btn">인증번호 받기</button></div>
        </form>`);
        break;
      }
      case 'logout':
        await cloud.signOut();
        break;
      case 'delete-account':
        if (!(await confirmModal('정말 탈퇴할까요?', '계정, 프로필, 내가 만든 가이드와 포스팅, 사진이 모두 바로 삭제되고 되돌릴 수 없어요.', '탈퇴', true))) break;
        try {
          $('#app').innerHTML = loading('탈퇴 처리 중…');
          await cloud.flush();
          await cloud.deleteAccount();
          toast('탈퇴가 완료됐어요. 그동안 이용해주셔서 감사해요.');
        } catch (err) {
          console.error(err);
          toast('탈퇴 처리에 실패했어요. 문의 메일로 요청해주세요.');
          route();
        }
        break;
    }
  });

  document.addEventListener('change', e => {
    const el = e.target;
    const act = el.dataset && el.dataset.act;
    if (!act) return;
    if (act === 'done') {
      const p = db.progress[el.dataset.g] || (db.progress[el.dataset.g] = { __on: true });
      p[el.dataset.i] = el.checked; save(); route(true);
      if (cloud) quiet(push(cloud.setProgress(el.dataset.g, p)));
      const g = db.guides[el.dataset.g];
      if (g.items.every(i => p[i.id])) toast('가이드 완주! 포크해서 내 기록을 더해 공유해보세요.');
    } else if (act === 'note' || act === 'setday') {
      const g = db.guides[el.dataset.g];
      const it = g.items.find(i => i.id === el.dataset.i);
      if (act === 'note') it.note = el.value.trim().slice(0, 200);
      else { it.day = Math.max(1, Math.min(60, parseInt(el.value, 10) || 1)); g.items = orderedItems(g); }
      save(); quiet(syncGuide(g));
      if (act === 'setday') route(true); else toast('메모를 저장했어요.');
    } else if (act === 'agree-all') {
      el.form.querySelectorAll('input[type=checkbox]').forEach(c => { c.checked = el.checked; });
    } else if (act === 'toggle-location') {
      me().locationAgreedAt = el.checked ? new Date().toISOString() : null;
      quiet(push(cloud.updateProfile({ location_agreed_at: me().locationAgreedAt })));
      toast(el.checked ? '위치기반서비스 이용에 동의했어요.' : '위치기반서비스 동의를 철회했어요.');
    } else if (act === 'toggle-marketing') {
      me().marketing = el.checked;
      quiet(push(cloud.updateProfile({ marketing_agreed: el.checked })));
      toast(el.checked ? `소식 알림 수신에 동의했어요 (${new Date().toLocaleDateString('ko-KR')}).` : '소식 알림 수신을 거부했어요.');
    }
  });

  document.addEventListener('input', e => {
    const f = e.target.form;
    if (!f || !f.querySelector('[data-pw]') || !(e.target.matches('[data-pw]') || e.target.matches('[data-pw-email]'))) return;
    const ul = f.querySelector('.pw-rules');
    const em = f.querySelector('[data-pw-email]');
    if (ul) ul.innerHTML = pwRulesHtml(f.querySelector('[data-pw]').value, em ? em.value : '');
  });

  document.addEventListener('submit', async e => {
    const f = e.target;
    const kind = f.dataset.form;
    if (!kind) return;
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f).entries());
    const btn = e.submitter || f.querySelector('button:not([type=button])');
    const busy = on => { if (btn) { btn.disabled = on; btn.classList.toggle('busy', on); } };
    const tags = s => (s || '').split(',').map(t => t.trim().slice(0, 20)).filter(Boolean).slice(0, 10);

    if (kind === 'search') {
      if (cloud && v.q.trim()) { busy(true); try { await cloud.search(db, v.q); } catch (err) { console.error(err); } busy(false); }
      location.hash = '#/explore?' + new URLSearchParams({ q: v.q, sort: v.sort });
    } else if (kind === 'login') {
      const token = captchaTokenOf(f);
      if (token === null) return;
      busy(true);
      try {
        await cloud.signInPassword(v.email.trim(), v.password, token);
      } catch (err) {
        console.error(err);
        busy(false);
        resetCaptcha(f);
        const m = (err.code || '') + ' ' + (err.message || '');
        if (/not.?confirmed/i.test(m)) {
          // 가입 인증을 안 끝낸 계정: 입력 칸을 띄운다. 번호 재발송에도 로봇 확인
          // 토큰이 필요해서(CAPTCHA 켠 경우) 자동으로 보내지 않고 버튼으로 받게 한다.
          const email = v.email.trim();
          if (!CAPTCHA_KEY) { try { await cloud.resendSignupCode(email); } catch (e2) { console.error(e2); } }
          f.outerHTML = codeForm(email, 'signup'); mountCaptchas(document);
          if (!CAPTCHA_KEY) startCooldown();
          toast(CAPTCHA_KEY ? '메일 인증이 아직이에요. 로봇 확인 후 "번호 다시 받기"를 눌러주세요.' : '메일 인증이 아직이에요. 메일로 받은 번호를 넣어주세요.');
          return;
        }
        toast(captchaError(m) || (/rate|limit|too many/i.test(m) ? '시도가 너무 많아요. 잠시 후 다시 시도해주세요.' : '이메일 또는 비밀번호가 맞지 않아요.'));
      }
    } else if (kind === 'signup') {
      const email = v.email.trim();
      if (!passwordOk(v.password, email)) { toast('비밀번호 규칙을 모두 지켜주세요.'); return; }
      if (v.password !== v.password2) { toast('두 비밀번호가 달라요.'); return; }
      const token = captchaTokenOf(f);
      if (token === null) return;
      busy(true);
      try {
        const data = await cloud.signUp(email, v.password, token);
        // 이미 가입된 이메일이면 Supabase는 오류 대신 빈 identities로 응답하고 메일을 보내지 않는다.
        if (!data.session && data.user && Array.isArray(data.user.identities) && !data.user.identities.length) {
          busy(false); toast('이미 가입된 이메일이에요. 로그인하거나 "비밀번호를 잊었어요"로 재설정해주세요.'); return;
        }
        if (!data.session) { f.outerHTML = codeForm(email, 'signup'); mountCaptchas(document); startCooldown(); $('.code-form input[name=token]').focus(); }
        // session이 있으면 onAuth(SIGNED_IN)가 동의 화면으로 보낸다
      } catch (err) {
        console.error(err);
        busy(false);
        resetCaptcha(f);
        const m = (err.code || '') + ' ' + (err.message || '');
        toast(captchaError(m) || (/already|exists|registered/i.test(m) ? '이미 가입된 이메일이에요. 로그인해주세요.'
          : /rate|limit|too many/i.test(m) ? '시도가 너무 많아요. 잠시 후 다시 시도해주세요.'
          : /email.*invalid|invalid.*email/i.test(m) ? '이메일 주소를 확인해주세요.'
          : /weak|password/i.test(m) ? passwordError(err) : '가입하지 못했어요. 잠시 후 다시 시도해주세요.'));
      }
    } else if (kind === 'password') {
      if (!passwordOk(v.password, v.email)) { toast('비밀번호 규칙을 모두 지켜주세요.'); return; }
      if (v.password !== v.password2) { toast('두 비밀번호가 달라요.'); return; }
      busy(true);
      try {
        await cloud.setPassword(v.password);
        closeModal(); toast('비밀번호를 저장했어요.'); route(true);
      } catch (err) { console.error(err); busy(false); toast(passwordError(err)); }
    } else if (kind === 'verify' || kind === 'reset-code') {
      const email = f.dataset.email, token = (v.token || '').replace(/\D/g, '');
      if (codeFails >= 5 && Date.now() - codeSentAt < 60000) { toast('여러 번 틀렸어요. 잠시 후 다시 시도해주세요.'); return; }
      if (kind === 'reset-code') {
        if (!passwordOk(v.password, email)) { toast('비밀번호 규칙을 모두 지켜주세요.'); return; }
        if (v.password !== v.password2) { toast('두 비밀번호가 달라요.'); return; }
      }
      busy(true);
      try {
        await cloud.verifyEmailCode(email, token, kind === 'verify' ? 'signup' : 'recovery');
        codeFails = 0;
        if (kind === 'reset-code') {
          await cloud.setPassword(v.password);
          closeModal(); toast('비밀번호를 바꿨어요.');
        } else toast('메일 인증이 끝났어요.');
        // 로그인되면 onAuth(SIGNED_IN)가 동의 화면이나 원래 화면으로 보낸다
      } catch (err) {
        console.error(err); busy(false);
        codeFails++;
        toast(codeError(err));
      }
    } else if (kind === 'forgot') {
      const token = captchaTokenOf(f);
      if (token === null) return;
      busy(true);
      try {
        await cloud.resetPassword(v.email.trim(), token);
        f.outerHTML = codeForm(v.email.trim(), 'recovery'); mountCaptchas(document); startCooldown();
      } catch (err) {
        console.error(err); busy(false); resetCaptcha(f);
        toast(captchaError((err.code || '') + ' ' + (err.message || '')) || (/rate|limit/i.test(err.message || '') ? '잠시 후 다시 시도해주세요. 메일 요청이 너무 잦아요.' : '메일을 보내지 못했어요. 주소를 확인해주세요.'));
      }
    } else if (kind === 'consent') {
      if (!v.age || !v.terms || !v.privacy) { toast('필수 항목에 동의해주세요.'); return; }
      busy(true);
      const now = new Date().toISOString();
      const fields = { name: v.name.trim().slice(0, 20) || '여행자', terms_agreed_at: now, location_agreed_at: v.location ? now : null, marketing_agreed: !!v.marketing };
      try {
        await push(cloud.updateProfile(fields));
        Object.assign(me(), { name: fields.name, termsAgreedAt: now, locationAgreedAt: fields.location_agreed_at, marketing: fields.marketing_agreed });
        toast('가입이 완료됐어요!');
        location.hash = sessionStorageTake('routelog.next') || '#/';
      } catch (err) { busy(false); }
    } else if (kind === 'comment') {
      if (!requireAuth()) return;
      const body = (v.body || '').trim().slice(0, 300);
      if (!body) return;
      const c = { id: uid('c'), postId: f.dataset.id, userId: db.me, body, at: new Date().toISOString() };
      db.comments[c.id] = c;
      if (!save()) { delete db.comments[c.id]; return; }
      f.reset(); refreshComments(c.postId);
      const l = $('#cmtList'); if (l) l.scrollTop = l.scrollHeight;
      if (cloud) {
        try { await push(cloud.addComment(c)); } catch (err) { delete db.comments[c.id]; refreshComments(c.postId); f.body.value = body; }
      }
    } else if (kind === 'report') {
      const reason = (v.reason + (v.detail ? ': ' + v.detail.trim() : '')).slice(0, 300);
      closeModal();
      if (cloud) { try { await push(cloud.report(f.dataset.type, f.dataset.id, reason)); } catch (err) { return; } }
      toast('신고가 접수됐어요. 검토 후 조치할게요.');
    } else if (kind === 'fork') {
      if (!requireAuth()) return;
      const src = db.guides[f.dataset.id];
      if (!src) { closeModal(); toast('가이드를 찾을 수 없어요.'); return; }
      const ng = fork(src, { startDate: v.startDate, visibility: v.visibility, copyDesc: !!v.copyDesc });
      closeModal();
      if (cloud) quiet(syncGuide(ng));
      toast(ng.visibility === 'private' ? '포크했어요. 나만 보기로 만들었으니, 공개하려면 편집에서 공개 범위를 바꿔주세요.' : '포크했어요. 스팟을 더하거나 순서를 바꿔보세요.');
      location.hash = '#/guide/' + ng.id + '/edit';
    } else if (kind === 'start-trip') {
      if (!requireAuth()) return;
      const g = newGuide({ title: v.title.trim().slice(0, 60), city: v.city.trim().slice(0, 40) || '도쿄', startDate: v.startDate || null });
      db.guides[g.id] = g; db.activeTripId = g.id; save();
      if (cloud) { quiet(syncGuide(g)); quiet(push(cloud.updateProfile({ active_trip_id: g.id }))); }
      toast('여행 모드를 켰어요. 스팟에 도착하면 포스팅하세요!');
      location.hash = '#/new';
    } else if (kind === 'guide-meta') {
      const g = db.guides[f.dataset.id];
      Object.assign(g, { title: v.title.trim().slice(0, 60), desc: v.desc.trim().slice(0, 200), city: v.city.trim().slice(0, 40), startDate: v.startDate || null, visibility: VIS[v.visibility] ? v.visibility : 'public', tags: tags(v.tags) });
      save(); toast('저장했어요.'); quiet(syncGuide(g));
    } else if (kind === 'profile') {
      const fields = { name: v.name.trim().slice(0, 20) || '여행자', bio: v.bio.trim().slice(0, 80) };
      Object.assign(me(), fields);
      save(); closeModal(); route();
      if (cloud) quiet(push(cloud.updateProfile(fields)));
    } else if (kind === 'add-spot') {
      const g = db.guides[f.dataset.id];
      let s;
      if (v.existing) s = db.spots[v.existing];
      else {
        if (!v.name.trim()) { toast('스팟 이름을 적어주세요.'); return; }
        if (!v.lat) { toast('장소를 검색하거나 지도를 눌러 위치를 정해주세요.'); return; }
        const r = findOrCreateSpot({ name: v.name, cat: v.cat, lat: +v.lat, lng: +v.lng, area: g.city });
        s = r.spot;
        if (r.created && cloud) quiet(push(cloud.addSpot(s)));
      }
      g.items.push({ id: uid('i'), postId: null, spotId: s.id, day: Math.max(1, Math.min(60, parseInt(v.day, 10) || 1)), note: v.note.trim().slice(0, 200), by: db.me });
      g.items = orderedItems(g);
      save(); closeModal(); route(true); toast(`「${s.name}」을 추가했어요.`);
      quiet(syncGuide(g));
    } else if (kind === 'post' && f.dataset.id) {
      if (!requireAuth()) return;
      const p = db.posts[f.dataset.id];
      if (!p || p.userId !== db.me) return;
      if (!v.name.trim()) { toast('스팟 이름을 적어주세요.'); return; }
      if (!v.lat) { toast('장소를 검색하거나 지도를 눌러 위치를 정해주세요.'); return; }
      busy(true);
      const before = JSON.parse(JSON.stringify(p));
      const old = db.spots[p.spotId];
      const r = findOrCreateSpot({ name: v.name, cat: v.cat, lat: +v.lat, lng: +v.lng, area: v.area.trim() || (old ? old.area : '') });
      const s = r.spot;
      const photo = f.dataset.photo || null;
      Object.assign(p, {
        spotId: s.id, at: v.at ? new Date(v.at).toISOString() : p.at, text: v.text.trim().slice(0, 300), rating: +v.rating || null,
        cost: toMinor(v.cost, v.currency), currency: curOf(v.currency), weather: wxOf(v.weather), tags: tags(v.tags)
      });
      if (photo) p.photo = photo;
      lastCurrency(p.currency);
      // 내 가이드에 담긴 이 포스팅은 스팟과 날짜를 함께 맞추고 방문 시각 순으로 다시 정렬한다
      const touched = guidesArr().filter(g => isMine(g) && g.items.some(i => i.postId === p.id));
      const itemsBefore = touched.map(g => JSON.parse(JSON.stringify(g.items)));
      touched.forEach(g => {
        g.items.forEach(i => { if (i.postId === p.id) { i.spotId = s.id; i.day = dayOf(g, p.at); } });
        g.items.sort((a, b) => a.day - b.day || ((db.posts[a.postId] || {}).at || '').localeCompare((db.posts[b.postId] || {}).at || ''));
      });
      if (cloud) {
        try {
          if (r.created) await push(cloud.addSpot(s));
          const url = await push(cloud.updatePost(p, photo, before.photo));
          if (url) p.photo = url;
          for (const g of touched) await syncGuide(g);
        } catch (err) {
          // 실패하면 화면에서도 되돌린다
          Object.keys(p).forEach(k => delete p[k]);
          Object.assign(p, before);
          touched.forEach((g, n) => { g.items = itemsBefore[n]; });
          busy(false);
          return;
        }
      } else if (!save() && photo) { p.photo = before.photo; save(); }
      toast('포스팅을 고쳤어요.');
      if (history.length > 1) history.back(); else location.hash = '#/';
    } else if (kind === 'post') {
      if (!requireAuth()) return;
      if (!v.lat) { toast('장소를 검색하거나 지도를 눌러 위치를 정해주세요.'); return; }
      busy(true);
      const at = v.at ? new Date(v.at).toISOString() : new Date().toISOString();
      let gid = v.guide;
      let g = null, newTrip = false, gBefore = null;
      const meta = gid === '__none' ? null : {
        title: (v.g_title.trim() || `${v.name.trim()}에서 시작한 여행`).slice(0, 60), city: v.g_city.trim().slice(0, 40) || '도쿄',
        startDate: v.g_start || at.slice(0, 10), visibility: VIS[v.g_vis] ? v.g_vis : 'public', desc: v.g_desc.trim().slice(0, 200), tags: tags(v.g_tags)
      };
      if (gid === '__new') {
        g = newGuide(meta);
        db.guides[g.id] = g; db.activeTripId = g.id; gid = g.id; newTrip = true;
      } else if (gid !== '__none') {
        g = db.guides[gid];
        if (g) {
          gBefore = JSON.parse(JSON.stringify(g));
          Object.assign(g, meta);
          // 시작일이 바뀌면 이미 담긴 스팟의 일차도 다시 맞춘다
          if (gBefore.startDate !== g.startDate) g.items.forEach(i => { const pp = db.posts[i.postId]; if (pp) i.day = dayOf(g, pp.at); });
        }
      }
      const r = findOrCreateSpot({ name: v.name, cat: v.cat, lat: +v.lat, lng: +v.lng, area: v.area.trim() || (g ? g.city : '') });
      const s = r.spot;
      const photo = f.dataset.photo || null;
      const p = {
        id: uid('p'), userId: db.me, spotId: s.id, at, text: v.text.trim().slice(0, 300), rating: +v.rating || null,
        cost: toMinor(v.cost, v.currency), currency: curOf(v.currency), weather: wxOf(v.weather), tags: tags(v.tags), photo
      };
      db.posts[p.id] = p;
      lastCurrency(p.currency);
      if (g) {
        g.items.push({ id: uid('i'), postId: p.id, spotId: s.id, day: dayOf(g, at), note: '', by: db.me });
        // 같은 날 안에서는 방문 시각 순으로 정렬
        g.items.sort((a, b) => a.day - b.day || ((db.posts[a.postId] || {}).at || '').localeCompare((db.posts[b.postId] || {}).at || ''));
      }
      if (cloud) {
        try {
          if (r.created) push(cloud.addSpot(s)).catch(() => {});
          const url = await push(cloud.createPost(p, photo));
          p.photo = url;
          if (g) await syncGuide(g);
          if (newTrip) quiet(push(cloud.updateProfile({ active_trip_id: g.id })));
        } catch (err) {
          // 실패하면 화면에서도 되돌린다
          delete db.posts[p.id];
          if (g) g.items = g.items.filter(i => i.postId !== p.id);
          if (newTrip) { delete db.guides[g.id]; db.activeTripId = null; }
          else if (gBefore) { Object.keys(g).forEach(k => delete g[k]); Object.assign(g, gBefore); }
          busy(false);
          return;
        }
      } else if (!save() && p.photo) { p.photo = null; save(); }
      toast(g ? '올렸어요. 가이드에 추가됐어요.' : '올렸어요.');
      location.hash = g ? '#/guide/' + g.id : '#/';
    }
  });

  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  // 안드로이드 뒤로가기 버튼: 열린 창 닫기 → 작성 중이면 취소 확인 → 이전 화면 → 홈에서는 두 번 눌러 종료
  const NativeApp = NATIVE && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (NativeApp) {
    let exitArmedAt = 0;
    NativeApp.addListener('backButton', ({ canGoBack }) => {
      const m = $('#modal');
      if (m && !m.hidden) {
        // 확인 창은 '취소'를 누른 것처럼 닫아서 기다리던 쪽이 끝나게 한다
        const back = m.querySelector('[data-confirm="0"]') || m.querySelector('.modal-back');
        if (back) back.click(); else closeModal();
        return;
      }
      const cancel = document.querySelector('#app [data-act="cancel-new"]');
      if (cancel) { cancel.click(); return; }
      const h = location.hash;
      if (!h || h === '#' || h === '#/') {
        if (Date.now() - exitArmedAt < 2000) { NativeApp.exitApp(); return; }
        exitArmedAt = Date.now();
        toast('한 번 더 누르면 앱이 종료돼요.');
        return;
      }
      if (canGoBack) history.back(); else location.hash = '#/';
    });
  }
  window.addEventListener('hashchange', () => route());
  window.addEventListener('offline', () => toast('오프라인이에요. 연결되면 다시 저장할 수 있어요.'));
  let lastWide = matchMedia('(min-width: 1024px)').matches;
  window.addEventListener('resize', () => {
    const wide = matchMedia('(min-width: 1024px)').matches;
    if (wide !== lastWide && /^#\/guide\/[^/]+$/.test(location.hash)) route(true);
    lastWide = wide;
  });

  /* ---------- 시작 ---------- */
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  async function boot() {
    if (CFG.supabaseUrl && CFG.supabaseAnonKey) {
      db = emptyDb();
      $('#app').innerHTML = loading();
      try {
        if (!window.supabase) await loadScript('vendor/supabase/supabase.js');
        cloud = window.RLCloud.create(CFG);
        await cloud.init();
        await cloud.loadAll(db);
        if (cloud.authError && !db.me) {
          const e = cloud.authError;
          setTimeout(() => toast(/expired|invalid|otp/i.test(e) ? '메일 링크가 만료됐거나 이미 사용됐어요. 다시 요청해주세요.' : '인증하지 못했어요. 다시 시도해주세요.'), 300);
          if (!location.hash || location.hash === '#/') location.hash = '#/login';
        }
      } catch (err) {
        console.error(err);
        if (cloud) {
          $('#app').innerHTML = `<div class="card pad center"><h2>서버에 연결하지 못했어요</h2><p class="muted">잠시 후 다시 시도해주세요.</p><button class="btn" data-act="reload">다시 시도</button></div>`;
          renderNav('');
          return;
        }
      }
      if (cloud) {
        cloud.onAuth(async (evt, user) => {
          const uidNow = user ? user.id : null;
          if (evt === 'TOKEN_REFRESHED' || evt === 'INITIAL_SESSION' || uidNow === db.me) return;
          db = emptyDb();
          $('#app').innerHTML = loading();
          try { await cloud.loadAll(db); } catch (err) { console.error(err); }
          if (evt === 'SIGNED_IN') {
            const next = sessionStorageTake('routelog.next');
            if (needsConsent()) { sessionStorageSet('routelog.next', next || '#/'); location.hash = '#/welcome'; }
            else if (next && next !== location.hash) location.hash = next;
            else route();
          } else { location.hash = '#/'; route(); }
        });
        route();
        // 서버에서 켠 소셜 로그인 목록을 읽어, 로그인 화면이면 버튼을 다시 그린다
        cloud.providers().then(p => {
          providersOn = p;
          if (/^#\/(login|signup)/.test(location.hash)) route(true);
        }).catch(err => console.warn('providers', err));
        window.addEventListener('routelog:oauth-error', () => toast('소셜 로그인을 마치지 못했어요. 다시 시도해주세요.'));
        if (cloud.recovery && db.me) setTimeout(() => openSetPassword('새 비밀번호 정하기'), 300);
        return;
      }
    }
    db = loadLocal();
    save();
    route();
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !NATIVE) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  boot();
})();
