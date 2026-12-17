/* =========================================================
   account.js — 로그인 계정: 카카오 · Google (서비스 모드, Supabase)
   - SL.Account     : 로그인 · 세션 · 내 정보 · 진도 저장(계정에) · 데이터(내 수업) 바꿔 끼우기
   - SL.AccountUI   : 로그인(#/login) · 동의(#/start) · 수업 추가(#/add, 리포트 모델 고르기) · 내 계정 카드(설정 #/settings) · 수업 지우기
                      · 로그인 버튼 · 미리 보기 안내 막대 · 예시 수업 끝의 '내 수업으로 해 보기'
   로그인 방법(카카오 · Google)은 Supabase 의 /auth/v1/settings 에서 켜진 것만 버튼으로 보인다 (A.providers).
   로그인 전(공개 사이트)에는 사이트에 있는 예시 수업(data/ · media/)을 보여 준다.
   로그인하면 SL.mode = 'account' 가 되고 SL.data 가 내 계정의 수업(Supabase)을 읽는다.
   supabase-js 는 로그인 세션이 있거나 로그인 버튼을 누를 때만 불러온다 (vendor/, 처음 보는 사람은 받지 않음).
   서버 쪽: supabase/migrations/*.sql (RLS · RPC) · 처리 워커 pipeline/service.py
   ========================================================= */
(function (SL) {
  'use strict';
  var $ = SL.$, $$ = SL.$$, esc = SL.esc, C = SL.CONFIG;
  var LIB = 'vendor/supabase-2.120.0.js';
  var A = SL.Account = { sb: null, user: null, profile: null, status: null };
  var UI = SL.AccountUI = {};
  var GUEST_KEY = C.STORAGE_KEY;

  function studioWindow() { return SL.local && !SL.remote; }   // 이 Mac 의 스튜디오 창은 계정을 쓰지 않는다
  A.configured = function () { return !!(C.SUPABASE_URL && C.SUPABASE_KEY && C.ACCOUNTS_OPEN); };
  A.enabled = function () { return A.configured() && !studioWindow(); };
  A.on = function () { return SL.mode === 'account'; };
  A.needAgree = function () {
    if (!A.on() || !A.profile) return false;
    return !A.profile.agreed_at || !!(A.status && A.status.terms && A.profile.agreed_version !== A.status.terms);
  };
  A.nick = function () { return (A.profile && A.profile.nickname) || ''; };

  /* ---------------- supabase-js ---------------- */
  var libP = null;
  function lib() {
    if (!libP) libP = new Promise(function (res, rej) {
      if (window.supabase && window.supabase.createClient) return res(window.supabase);
      var s = document.createElement('script');
      s.src = LIB; s.async = true;
      s.onload = function () { if (window.supabase) res(window.supabase); else rej(new Error('lib')); };
      s.onerror = function () { libP = null; rej(new Error('lib')); };
      document.head.appendChild(s);
    });
    return libP;
  }
  function client() {
    return lib().then(function (supa) {
      if (!A.sb) {
        // PKCE: 로그인하고 돌아올 때 ?code= 로 받는다 (#access_token 방식은 해시 라우터와 겹침)
        A.sb = supa.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, {
          auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: C.AUTH_KEY }
        });
        A.sb.auth.onAuthStateChange(function (ev) {
          // 다른 탭에서 로그아웃 · 세션 만료 → 손님 화면으로
          if (ev === 'SIGNED_OUT' && A.user && !A.leaving) location.reload();
        });
      }
      return A.sb;
    });
  }
  /* supabase-js 결과 { data, error } → 약속 (error 면 거절) */
  function q(p) { return Promise.resolve(p).then(function (r) { if (r && r.error) throw r.error; return r ? r.data : null; }); }
  A.q = q;

  var ERR = {
    login_required: '다시 로그인해 주세요.',
    need_agree: '먼저 약관에 동의해 주세요.',
    closed: '지금은 새 수업을 받지 않아요. 곧 열어요 — 그동안 예시 수업으로 연습해 보세요.',
    bad_model: '리포트 AI 를 다시 골라 주세요.',
    need_abroad: '리포트를 쓰려면 국외 이전(Anthropic) 동의가 필요해요.',
    bad_key: 'Claude API 키 모양이 아니에요. sk-ant- 로 시작하는 키를 붙여 넣어 주세요.',
    need_key: '먼저 설정 탭에서 내 Claude API 키를 넣어 주세요.',
    busy: '이 수업은 지금 처리 중이에요. 끝난 뒤 다시 해 주세요.',
    service_full: '이번 달 서비스 처리량이 다 찼어요. 다음 달 1일에 다시 열려요.',
    quota: '이번 달 올리기 횟수를 다 썼어요. 매달 1일에 다시 채워져요.',
    too_big: '파일이 너무 커요. 50MB 이하로 올려 주세요 (m4a · mp3 권장).',
    bad_type: '녹음(mp3 · m4a · wav …)이나 대화 파일(txt · vtt · srt)만 올릴 수 있어요.',
    bad_date: '수업 날짜를 확인해 주세요 (오늘 이후는 안 돼요).',
    no_file: '파일이 다 올라가지 않았어요. 다시 올려 주세요.',
    bad_state: '이미 처리된 작업이에요. 화면을 새로 고쳐 주세요.',
    not_found: '찾지 못했어요. 이미 지워졌을 수 있어요.',
    conflict: '다른 기기에서 막 저장했어요. 다시 해 주세요.'
  };
  function errText(e) {
    var m = String((e && (e.message || e.error_description || e.msg)) || e || '');
    for (var k in ERR) if (m.indexOf(k) >= 0) return ERR[k];
    if (/Failed to fetch|NetworkError|network/i.test(m)) return '인터넷 연결을 확인해 주세요.';
    return '문제가 생겼어요. 잠시 뒤 다시 해 주세요.';
  }
  A.errText = errText;

  /* 새로 고친 뒤 보여 줄 한 줄 알림 (로그아웃 · 탈퇴 뒤) */
  function flash(msg) { try { sessionStorage.setItem('speakloop.flash', msg); } catch (e) { /* 무시 */ } }
  function takeFlash() {
    try { var m = sessionStorage.getItem('speakloop.flash'); sessionStorage.removeItem('speakloop.flash'); return m; } catch (e) { return null; }
  }
  function afterHash() {
    try { var h = sessionStorage.getItem('speakloop.after'); sessionStorage.removeItem('speakloop.after'); return h && /^#\//.test(h) ? h : '#/home'; } catch (e) { return '#/home'; }
  }

  /* ---------------- 로그인 · 로그아웃 ---------------- */
  var PROVIDERS = { kakao: '카카오', google: 'Google' };
  A.providerName = function (p) { return PROVIDERS[p] || p || ''; };
  // 켜진 로그인 방법 { kakao: true, google: false } — 모르면 null. 한 번 물어 이 탭 동안 기억한다.
  A.prov = (function () { try { return JSON.parse(sessionStorage.getItem('speakloop.prov') || 'null'); } catch (e) { return null; } })();
  var provP = null;
  A.providers = function () {
    if (!A.configured()) return Promise.resolve({});
    if (A.prov) { showProviders(); return Promise.resolve(A.prov); }
    if (!provP) provP = fetch(C.SUPABASE_URL + '/auth/v1/settings', { headers: { apikey: C.SUPABASE_KEY } }).then(function (r) {
      if (!r.ok) throw new Error('settings ' + r.status);
      return r.json();
    }).then(function (st) {
      var e = (st && st.external) || {};
      A.prov = { kakao: !!e.kakao, google: !!e.google };
      try { sessionStorage.setItem('speakloop.prov', JSON.stringify(A.prov)); } catch (x) { /* 무시 */ }
      showProviders();
      return A.prov;
    }).catch(function () { provP = null; return { kakao: true }; });
    return provP;
  };
  function showProviders() {
    if (!A.prov) return;
    $$('[data-login]', document).forEach(function (b) { b.hidden = !A.prov[b.getAttribute('data-login')]; });
  }
  A.login = function (provider) {
    provider = PROVIDERS[provider] ? provider : 'kakao';
    var name = PROVIDERS[provider];
    if (!A.configured()) { SL.toast('계정 기능을 준비하고 있어요. 곧 열려요!', 3000); return; }
    try {
      sessionStorage.setItem('speakloop.after', /^#\/(start|privacy|terms|login)/.test(location.hash) ? '#/home' : (location.hash || '#/home'));
      sessionStorage.removeItem(LINKING);
      localStorage.setItem(LOGIN_WITH, provider);
    } catch (e) { /* 무시 */ }
    SL.toast(name + ' 로그인으로 이동해요…', 4000);
    client().then(function (sb) {
      var opt = { redirectTo: location.origin + location.pathname };
      if (provider === 'google') opt.queryParams = { prompt: 'select_account' };   // 여러 구글 계정 중 고르게
      return sb.auth.signInWithOAuth({ provider: provider, options: opt });
    }).then(function (r) { if (r && r.error) throw r.error; })
      .catch(function () { SL.toast(name + ' 로그인을 열지 못했어요. 잠시 뒤 다시 해 주세요.', 3500); });
  };
  function forgetLocal() {
    if (A.user) { SL.store.remove('speakloop.state.u.' + A.user.id); SL.store.remove(syncedKey()); }
  }

  /* ---------------- 계정 연결: 카카오 · Google 을 한 계정에 (Supabase 수동 연결) ----------------
     로그인한 채로 다른 방법의 로그인 화면에 다녀오면 그 방법이 이 계정에 붙는다 → 어느 쪽으로 로그인해도 같은 계정.
     이미 다른 SpeakLoop 계정에서 쓰는 로그인은 서버가 거절한다(identity_already_exists). */
  var LINKING = 'speakloop.linking', LOGIN_WITH = 'speakloop.loginWith';
  function takeLinking() {
    try { var p = sessionStorage.getItem(LINKING); sessionStorage.removeItem(LINKING); return PROVIDERS[p] ? p : null; } catch (e) { return null; }
  }
  /* 로그인 · 연결이 실패하고 돌아온 주소(?error=… · #error=…)에서 까닭을 읽는다 */
  function redirectError() {
    var qs = new URLSearchParams(location.search), hs = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    var err = qs.get('error') || hs.get('error');
    if (!err) return null;
    var desc = qs.get('error_description') || hs.get('error_description') || '';
    return { code: qs.get('error_code') || hs.get('error_code') || '', desc: desc, cancelled: /access_denied|cancel/i.test(err + ' ' + desc) };
  }
  function linkError(f, p) {
    var name = A.providerName(p) || '그';
    if (f.cancelled) return '계정 연결을 취소했어요.';
    if (f.code === 'identity_already_exists' || /already linked/i.test(f.desc)) {
      return /another user/i.test(f.desc) || !f.desc
        ? '이 ' + name + ' 계정은 이미 다른 SpeakLoop 계정에서 쓰고 있어요. 그 계정으로 로그인해 탈퇴하면 여기에 연결할 수 있어요 (그 계정의 수업을 옮겨야 하면 문의해 주세요).'
        : '이 ' + name + ' 계정은 이미 연결돼 있어요.';
    }
    return name + ' 계정을 연결하지 못했어요. 잠시 뒤 다시 해 주세요.';
  }
  A.link = function (provider, btn) {
    if (!A.on() || !A.sb || !PROVIDERS[provider]) return;
    var name = A.providerName(provider);
    if (navigator.onLine === false) return SL.toast('인터넷에 연결된 상태에서 연결해 주세요.', 3000);
    if (btn) btn.disabled = true;
    try { if (!PROVIDERS[localStorage.getItem(LOGIN_WITH)]) localStorage.setItem(LOGIN_WITH, loginVia()); } catch (e) { /* 무시 */ }
    // 다른 화면에 다녀오기 전에 진도를 먼저 올린다 (오래 걸리면 기다리지 않는다)
    Promise.race([Sync.run(), new Promise(function (r) { setTimeout(r, 8000); })]).then(function () {
      try { sessionStorage.setItem('speakloop.after', '#/settings'); sessionStorage.setItem(LINKING, provider); } catch (e) { /* 무시 */ }
      var opt = { redirectTo: location.origin + location.pathname };
      if (provider === 'google') opt.queryParams = { prompt: 'select_account' };
      SL.toast(name + ' 화면으로 이동해요…', 4000);
      return A.sb.auth.linkIdentity({ provider: provider, options: opt });
    }).then(function (r) { if (r && r.error) throw r.error; }).catch(function (e) {
      try { sessionStorage.removeItem(LINKING); } catch (x) { /* 무시 */ }
      if (btn) btn.disabled = false;
      var off = (e && e.code) === 'manual_linking_disabled' || /manual linking/i.test(String((e && e.message) || ''));
      SL.toast(off ? '계정 연결이 아직 준비되지 않았어요.' : name + ' 연결을 시작하지 못했어요. 잠시 뒤 다시 해 주세요.', 3500);
    });
  };
  /* 이 계정에 붙은 로그인 방법 [{ identity_id, provider, identity_data: { email } … }] — 1분 동안 기억 */
  var ids = { user: null, list: null, at: 0, err: false, p: null };
  A.identities = function (force) {
    var uid = A.user && A.user.id;
    if (ids.user !== uid) ids = { user: uid, list: null, at: 0, err: false, p: null };
    if (ids.p) return ids.p;
    if (!force && ids.list && Date.now() - ids.at < 60000) return Promise.resolve(ids.list);
    var done = function () { ids.p = null; };
    ids.p = Promise.all([q(A.sb.auth.getUserIdentities()), A.providers()]).then(function (r) {
      var list = ((r[0] && r[0].identities) || []).filter(function (i) { return PROVIDERS[i.provider]; });
      if (ids.user === uid) { ids.list = list; ids.at = Date.now(); ids.err = false; }
      done();
      return list;
    }, function (e) { if (ids.user === uid) ids.err = true; done(); throw e; });
    return ids.p;
  };
  A.unlink = function (provider, btn) {
    var list = ids.list || [];
    var one = list.filter(function (i) { return i.provider === provider; })[0];
    var rest = list.filter(function (i) { return i.provider !== provider; }).map(function (i) { return A.providerName(i.provider); });
    if (!one || !rest.length) return;
    var name = A.providerName(provider);
    if (!confirm(name + ' 연결을 끊을까요?\n끊은 뒤에는 ' + rest.join(' · ') + '로 로그인해야 이 계정의 수업 · 진도를 볼 수 있어요.\n' +
      name + '로 로그인하면 새 계정이 따로 만들어져요.')) return;
    btn.disabled = true;
    q(A.sb.auth.unlinkIdentity(one)).then(function () {
      ids.list = list.filter(function (i) { return i !== one; });
      try { if (localStorage.getItem(LOGIN_WITH) === provider) localStorage.removeItem(LOGIN_WITH); } catch (e) { /* 무시 */ }
      // 세션의 로그인 방법 목록(app_metadata)도 새로 받는다
      return Promise.resolve(A.sb.auth.refreshSession()).then(function (r) {
        var s = r && r.data && r.data.session;
        if (s && s.user) A.user = s.user;
      }).catch(function () { /* 다음에 다시 */ });
    }).then(function () {
      paintIds();
      SL.toast(name + ' 연결을 끊었어요');
      A.identities(true).then(paintIds, function () { /* 무시 */ });
    }, function (e) {
      btn.disabled = false;
      SL.toast((e && e.code) === 'single_identity_not_deletable' ? '로그인 방법이 하나뿐이라 끊을 수 없어요.' : '연결을 끊지 못했어요. 잠시 뒤 다시 해 주세요.', 3500);
    });
  };
  A.logout = function (msg, gone) {   // gone: 탈퇴로 서버 세션이 이미 없음 → 이 기기 것만 지움
    A.leaving = true;
    var done = function () {
      forgetLocal();
      try { localStorage.removeItem(C.AUTH_KEY); } catch (e) { /* 무시 */ }
      flash(msg || '로그아웃했어요');
      location.replace(location.pathname + '#/home');
      location.reload();
    };
    (A.sb && !gone ? Promise.resolve(A.sb.auth.signOut({ scope: 'local' })) : Promise.resolve()).then(done, done);
  };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-login]');
    if (b) { e.preventDefault(); A.login(b.getAttribute('data-login')); }
  });

  /* ---------------- 시작: 세션이 있으면 계정 모드로 ---------------- */
  function cleanUrl() {
    if (/[?&](code|error|error_description)=/.test(location.search)) history.replaceState(null, '', location.pathname + afterHash());
  }
  A.ready = SL.localReady.then(function () {
    var linking = takeLinking();   // 계정 연결하러 (카카오 · Google 화면에) 다녀왔는지
    if (!A.enabled() || !SL.hasAccountSession()) return false;
    var back = /[?&](code|error)=/.test(location.search);
    var fail = back ? redirectError() : null;
    var after = null;
    if (back) { try { after = sessionStorage.getItem('speakloop.after'); } catch (e) { /* 무시 */ } }
    // 실패하고 돌아온 주소(?error=…)는 supabase-js 가 보기 전에 지운다 — 예전 supabase-js 는 이 주소를 보면 지금 세션까지 지웠다.
    // 버전이 바뀌어도 계정 연결을 취소했다고 로그아웃되지 않게
    if (fail) history.replaceState(null, '', location.pathname + (after && /^#\//.test(after) ? after : '#/home'));
    return client().then(function (sb) {
      return sb.auth.getSession();   // ?code= 로 돌아왔으면 여기서 세션으로 바꾼다
    }).then(function (r) {
      var session = r && r.data && r.data.session;
      if (back) {  // supabase-js 가 ?code= 를 지운 뒤, 로그인 전에 보던 화면으로
        history.replaceState(null, '', location.pathname + (after && /^#\//.test(after) ? after : '#/home'));
        try { sessionStorage.removeItem('speakloop.after'); } catch (e) { /* 무시 */ }
      }
      if (!session) {
        if (back) SL.toast(fail && fail.cancelled ? '로그인을 취소했어요' : '로그인하지 못했어요. 다시 해 주세요.', 3000);
        return false;
      }
      return enter(session, back && !linking, back && linking ? { provider: linking, fail: fail } : null);
    }).catch(function () { cleanUrl(); return false; });
  }).then(function (on) {
    var m = takeFlash();
    if (m) setTimeout(function () { SL.toast(m, 3000); }, 300);
    if (!on && A.enabled()) A.providers();   // 로그인 전: 켜진 로그인 방법을 미리 알아 둔다
    return on;
  });

  function enter(session, justLoggedIn, link) {
    A.user = session.user;
    A.syncState.at = +(SL.store.get(syncedKey()) || 0);
    SL.mode = 'account'; SL.local = false; SL.remote = false; SL.remoteDown = false;
    document.documentElement.classList.remove('pc-mode');
    document.documentElement.classList.add('acct');
    useData();
    switchState();
    return Promise.all([loadProfile(), loadStatus()]).then(function () {
      SL.applySettings(A.profile.settings || {});
      Sync.run();
      if (justLoggedIn && !A.needAgree()) setTimeout(function () { SL.toast('👋 ' + (A.nick() ? A.nick() + '님, ' : '') + '다시 오셨네요', 2500); }, 300);
      if (link) {   // 계정 연결하고 돌아옴 → 설정 화면에 결과
        A.linkNote = link.fail && !link.fail.cancelled ? linkError(link.fail, link.provider) : '';
        setTimeout(function () {
          SL.toast(link.fail ? linkError(link.fail, link.provider)
            : '✓ ' + A.providerName(link.provider) + ' 로그인을 연결했어요 — 이제 어느 쪽으로 로그인해도 같은 계정이에요', link.fail && !link.fail.cancelled ? 7000 : 4000);
        }, 300);
      }
      return true;
    }).catch(function () {
      A.offline = true;   // 인터넷이 끊김: 계정 모드는 유지하고, 화면이 다시 시도
      return true;
    });
  }
  function loadProfile() {
    return q(A.sb.from('profiles').select('id,nickname,agreed_at,agreed_version,settings,deck,sample_added,created_at').eq('id', A.user.id).maybeSingle())
      .then(function (p) { if (!p) throw new Error('no_profile'); A.profile = p; deckP = Promise.resolve(p.deck || []); return p; });
  }
  function loadStatus() {
    return q(A.sb.rpc('my_status')).then(function (s) { A.status = s; return s; });
  }
  A.reloadStatus = loadStatus;

  /* ---------------- 데이터: 내 계정의 수업 ---------------- */
  var rowP = {}, listP = null, deckP = null, urls = {};
  function row(id) {
    if (!rowP[id]) {
      rowP[id] = q(A.sb.from('lessons').select('id,date,kind,is_sample,transcript,pron,analysis,audio_path').eq('id', id).maybeSingle())
        .then(function (r) { if (!r) throw new Error('not_found'); return r; });
      rowP[id].catch(function () { delete rowP[id]; });
    }
    return rowP[id];
  }
  function signed(bucket, path) {
    var k = bucket + ':' + path, c = urls[k];
    if (c && c.until > Date.now()) return Promise.resolve(c.url);
    return q(A.sb.storage.from(bucket).createSignedUrl(path, 6 * 3600)).then(function (d) {
      urls[k] = { url: d.signedUrl, until: Date.now() + 5 * 3600 * 1000 };
      return d.signedUrl;
    });
  }
  A.signed = signed;
  function audioUrl(path) {
    if (!path) return Promise.resolve(null);
    if (path.indexOf('site:') === 0) return Promise.resolve(path.slice(5));   // 예시 수업: 사이트의 음성 그대로
    return signed('media', path).catch(function () { return null; });
  }
  function useData() {
    var D = SL.data;
    D.lessons = function () {
      if (!listP) {
        listP = q(A.sb.from('lessons').select('id,date,kind,is_sample,summary').order('date', { ascending: false }).order('created_at', { ascending: false }))
          .then(function (rows) {
            return rows.map(function (r) {
              return Object.assign({ duration: 0, me_ratio: 0, me_wpm: 0, flags_high: 0, flags_mid: 0, corrections: 0, pats: {}, warn: [] },
                r.summary || {}, { id: r.id, date: String(r.date).slice(0, 10), kind: r.kind, sample: r.is_sample });
            });
          });
        listP.catch(function () { listP = null; });
      }
      return listP.catch(function () { return []; });
    };
    D.deck = function () {
      if (!deckP) {
        deckP = q(A.sb.from('profiles').select('deck').eq('id', A.user.id).single())
          .then(function (r) { if (A.profile) A.profile.deck = r.deck || []; return r.deck || []; });
        deckP.catch(function () { deckP = null; });
      }
      return deckP.catch(function () { return []; });
    };
    D.transcript = function (id) {
      return row(id).then(function (r) {
        var tr = Object.assign({}, r.transcript, { id: r.id, kind: r.kind, sample: !!r.is_sample });
        tr.date = tr.date || String(r.date).slice(0, 10);
        return audioUrl(r.audio_path).then(function (u) { tr.audio = u; return tr; });
      });
    };
    D.pron = function (id) { return row(id).then(function (r) { return r.pron || null; }).catch(function () { return null; }); };
    D.analysis = function (id) { return row(id).then(function (r) { return r.analysis || null; }).catch(function () { return null; }); };
    D.media = function (lid) { return row(lid).then(function (r) { return audioUrl(r.audio_path); }).catch(function () { return null; }); };
    D.reset = function () { rowP = {}; listP = null; deckP = null; };
  }

  /* ---------------- 진도: 이 기기(사용자별 키) + 내 계정(profiles.progress) ----------------
     합치는 규칙은 remote.js 의 SL.Sync.merge 와 같다 (어느 기기에서 했든 잃지 않게). */
  function userKey() { return 'speakloop.state.u.' + A.user.id; }
  function syncedKey() { return 'speakloop.synced.u.' + (A.user && A.user.id); }
  /* 동기화 상태 (설정 → 내 계정에 보임): idle · syncing · ok · error · offline, at = 마지막으로 맞춘 시각 */
  A.syncState = { status: 'idle', at: 0 };
  function setSync(status) {
    A.syncState.status = status;
    if (status === 'ok' && A.user) { A.syncState.at = Date.now(); SL.store.set(syncedKey(), A.syncState.at); }
    window.dispatchEvent(new Event('sl-sync-state'));
  }
  function replaceState(src) {
    var s = SL.state, keep = s.settings;   // 기기 설정(효과음 · 하루 새 항목 …)은 그대로
    Object.keys(s).forEach(function (k) { delete s[k]; });
    Object.assign(s, { v: 1, items: {}, days: {}, mp: {}, streak: { cur: 0, best: 0, last: null }, hidden: {} }, src || {});
    s.settings = keep;
  }
  function switchState() {
    var mine = SL.store.get(userKey());
    if (!mine) {  // 이 기기에서 이 계정으로 처음 → 둘러보며 한 연습을 (계정이 비어 있으면) 이어 간다
      var guest = SL.store.get(GUEST_KEY);
      A.carry = guest && guest.items && Object.keys(guest.items).length ? guest : null;
    }
    replaceState(mine);
    C.STORAGE_KEY = userKey();
    SL.save = function () { SL.store.set(C.STORAGE_KEY, SL.state); Sync.soon(); };
  }
  var Sync = A.sync = (function () {
    var running = null, again = false, timer = 0;
    function stable(o) {
      if (o === null || typeof o !== 'object') return JSON.stringify(o);
      if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']';
      return '{' + Object.keys(o).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(o[k]); }).join(',') + '}';
    }
    function pick(s) { return SL.Sync.merge(s, null); }
    function apply(m) {
      var s = SL.state;
      ['items', 'days', 'mp', 'hidden', 'streak'].forEach(function (k) { if (m[k]) s[k] = m[k]; });
      if (m.welcomed) s.welcomed = true;
      SL.store.set(C.STORAGE_KEY, s);
    }
    function once() {
      return q(A.sb.from('profiles').select('progress,progress_rev').eq('id', A.user.id).single()).then(function (r) {
        var srv = r.progress && r.progress.items ? r.progress : null;
        var base = SL.state;
        if (A.carry && !srv) base = SL.Sync.merge(SL.state, A.carry);
        A.carry = null;
        var before = stable(pick(SL.state)), merged = SL.Sync.merge(base, srv);
        apply(merged);
        var changed = stable(pick(SL.state)) !== before;
        if (srv && stable(pick(srv)) === stable(pick(SL.state))) return changed;
        return Promise.resolve(A.sb.rpc('save_progress', { p_rev: r.progress_rev, p_state: pick(SL.state) })).then(function (x) {
          if (x && x.error) { if (/conflict/.test(x.error.message || '')) again = true; else throw x.error; }
          return changed;
        });
      }).then(function (changed) {
        if (changed) window.dispatchEvent(new Event('sl-synced'));
        return true;
      });
    }
    function run() {
      clearTimeout(timer);
      if (!A.on() || !A.sb || A.leaving) return Promise.resolve(false);
      if (running) { again = true; return running; }
      setSync('syncing');
      running = once().then(function (r) { setSync('ok'); return r; }, function () {
        setSync(navigator.onLine === false ? 'offline' : 'error');
        return false;
      }).then(function (r) {
        running = null;
        if (again) { again = false; return run(); }
        return r;
      });
      return running;
    }
    function soon() { clearTimeout(timer); timer = setTimeout(run, 2500); }
    return { run: run, soon: soon };
  })();
  document.addEventListener('visibilitychange', function () {
    if (!A.on()) return;
    if (document.visibilityState === 'visible') Sync.run();
  });
  window.addEventListener('pagehide', function () { if (A.on()) Sync.run(); });
  window.addEventListener('online', function () {   // 인터넷이 다시 되면 못 올린 진도를 올린다
    if (A.on() && /offline|error/.test(A.syncState.status)) Sync.run();
  });

  /* ================================================================ 화면 ================================================================ */
  var KAKAO_SVG = '<svg class="kakao-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3C6.48 3 2 6.5 2 10.82c0 2.8 1.87 5.25 4.68 6.64l-.95 3.48c-.08.3.26.55.52.38l4.15-2.74c.52.06 1.05.1 1.6.1 5.52 0 10-3.5 10-7.86S17.52 3 12 3z"/></svg>';
  var GOOGLE_SVG = '<svg class="google-ico" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  /* 로그인 버튼들: 켜진 방법만 (모르면 카카오만 먼저 보이고, 알게 되면 showProviders 가 고침) */
  UI.loginButtons = function (cls) {
    if (!A.configured()) return '<p class="muted sm">🔜 내 녹음으로 쓰는 계정 기능을 곧 열어요.</p>';
    var on = function (p) { return A.prov ? !!A.prov[p] : p === 'kakao'; };
    return '<div class="login-btns' + (cls ? ' ' + cls : '') + '">' +
      '<button class="btn kakao" data-login="kakao"' + (on('kakao') ? '' : ' hidden') + '>' + KAKAO_SVG + '카카오로 시작하기</button>' +
      '<button class="btn google" data-login="google"' + (on('google') ? '' : ' hidden') + '>' + GOOGLE_SVG + 'Google로 시작하기</button>' +
    '</div>';
  };
  /* 로그인 전 화면 위의 안내 막대: 지금은 미리 보기 (예시 수업) → 사용법 · 로그인 */
  UI.guestBar = function () {
    if (SL.mode !== 'public' || SL.local) return '';
    return '<div class="demo-bar"><span>👀 <b>미리 보기</b> — 지금 보는 수업은 예시예요. 둘러보고 로그인하면 내 녹음으로 시작해요.</span>' +
      '<span class="demo-acts"><button class="btn sm" data-tour>▶ 1분 둘러보기</button>' +
      (A.configured() ? '<a class="btn primary sm" href="#/login">로그인</a>' : '') + '</span></div>';
  };

  /* ---------------- #/login 로그인 (처음이면 바로 가입) ---------------- */
  UI.loginScreen = function (view) {
    view.innerHTML = '<header class="page-h"><a class="icon-btn" href="#/home">←</a><h1>로그인</h1>' +
      '<p class="muted">내 계정으로 시작해요. 처음이면 바로 가입돼요.</p></header>' +
      '<section class="card login-card">' +
        '<ul class="plain login-gets">' +
          '<li>📂 내 수업 녹음 · 대화 파일을 올리면 <b>받아 적기 · 발음 분석 · 교정 리포트</b>를 만들어요 (무료, 한 달 올리기 횟수가 정해져 있어요)</li>' +
          '<li>🎁 처음 들어가면 내 계정에 <b>예시 수업 1개</b>를 넣어 드려요</li>' +
          '<li>🔄 진도가 계정에 저장돼 폰 · PC 어디서나 이어져요</li>' +
        '</ul>' + UI.loginButtons('big') +
        '<p class="muted sm">처음 로그인하면 <a href="#/terms" data-legal="terms">이용약관</a> · <a href="#/privacy" data-legal="privacy">개인정보 처리방침</a> 동의를 받아요.</p>' +
      '</section>' +
      '<p class="center muted sm">아직 둘러보는 중이에요? <a href="#/guide">사용법 보기</a> · <a href="#/home">예시 둘러보기</a></p>';
    A.providers();
  };

  /* ---------------- #/start 처음 동의 ---------------- */
  UI.startScreen = function (view) {
    var nick = A.nick();
    var item = function (k, label, more) {
      return '<div class="cs-item"><label><input type="checkbox" data-c="' + k + '"> <span>' + label + '</span></label>' +
        (more ? '<details><summary>자세히</summary>' + more + '</details>' : '') + '</div>';
    };
    view.innerHTML = '<header class="page-h"><h1>👋 반가워요' + (nick ? ', ' + esc(nick) + '님' : '') + '</h1>' +
      '<p class="muted">SpeakLoop를 쓰려면 아래 내용을 확인하고 동의해 주세요.</p></header>' +
      '<section class="card consent">' +
        '<label class="cs-all"><input type="checkbox" data-all> <b>모두 동의해요</b></label>' +
        item('age', '[필수] 만 14세 이상이에요') +
        item('terms', '[필수] <a href="#/terms" data-legal="terms">이용약관</a>에 동의해요') +
        item('privacy', '[필수] <a href="#/privacy" data-legal="privacy">개인정보 수집 · 이용</a>에 동의해요', SL.Legal.collectTable()) +
        '<p class="muted sm">녹음에 다른 사람(선생님 등)의 목소리가 들어 있으면, 그 사람에게 이 서비스로 분석한다는 걸 알리고 올려 주세요.</p>' +
        '<button class="btn primary big" data-agree disabled>동의하고 시작하기</button>' +
        '<p class="muted sm">동의하면 내 계정에 <b>예시 수업 1개</b>를 넣어 드려요. 둘러본 뒤 내 녹음을 올려 보세요.</p>' +
      '</section>' +
      '<p class="center"><button class="btn sm" data-out>동의하지 않고 로그아웃</button></p>';
    var boxes = $$('[data-c]', view), all = $('[data-all]', view), go = $('[data-agree]', view);
    function sync() { var ok = boxes.every(function (b) { return b.checked; }); go.disabled = !ok; all.checked = ok; }
    boxes.forEach(function (b) { b.onchange = sync; });
    all.onchange = function () { boxes.forEach(function (b) { b.checked = all.checked; }); sync(); };
    $('[data-out]', view).onclick = function () { A.logout('로그아웃했어요'); };
    go.onclick = function () {
      go.disabled = true; go.textContent = '준비하는 중…';
      var terms = (A.status && A.status.terms) || '';
      (terms ? Promise.resolve(terms) : loadStatus().then(function (s) { return s.terms; })).then(function (t) {
        return q(A.sb.rpc('start_account', { p_terms: t }));
      }).then(function () { return loadProfile(); }).then(function () {
        SL.data.reset();
        SL.toast('✓ 시작했어요! 예시 수업을 넣어 뒀어요', 3000);
        location.hash = '#/home';
        if (SL.route) SL.route();
      }).catch(function (e) {
        go.disabled = false; go.textContent = '동의하고 시작하기';
        SL.toast(errText(e), 3500);
      });
    };
  };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-legal]');
    if (!a || !SL.Legal) return;
    e.preventDefault();
    SL.openSheet('<div class="legal">' + SL.Legal.html(a.getAttribute('data-legal')) + '</div>');
  });

  /* ---------------- 리포트 AI 고르기 (올릴 때마다, 마지막 고른 것을 기억) ----------------
     값은 pipeline/report.py 의 API_MODELS 와 같아야 한다 (jobs.model check 도) */
  var MODELS = [
    ['haiku', '빠르게', 'Claude Haiku 5.5', '가장 빨라요. 핵심 교정 위주로 가볍게 짚어요.'],
    ['sonnet', '균형 (추천)', 'Claude Sonnet 5.5', '속도와 꼼꼼함이 알맞아요. 처음이면 이걸로 해 보세요.'],
    ['opus', '꼼꼼하게', 'Claude Opus 5.5', '가장 자세하게 써요. 시간이 조금 더 걸려요.']
  ];
  var MODEL_NAME = {};
  MODELS.forEach(function (m) { MODEL_NAME[m[0]] = m[2]; });
  var MODEL_KEY = 'speakloop.model';
  var PRICE = '빠르게 약 15원 · 균형 약 300원 · 꼼꼼하게 약 600원';   // report.py API_MODELS 요금 기준 어림 (notes/launch.md 비용)
  function pickedModel() { var m = SL.store.get(MODEL_KEY); return MODEL_NAME[m] ? m : 'sonnet'; }
  function modelPicker(note) {
    var cur = pickedModel();
    return '<fieldset class="model-pick"><legend>리포트 AI <a href="#/about" class="muted sm">무엇이 다른가요?</a></legend>' +
      '<div class="rm-opts">' + MODELS.map(function (m) {
        return '<label class="rm-opt"><input type="radio" name="report-model" value="' + m[0] + '"' + (m[0] === cur ? ' checked' : '') + '>' +
          '<span><b>' + esc(m[1]) + '</b><small>' + esc(m[2].replace('Claude ', '')) + '</small></span></label>';
      }).join('') + '</div>' +
      '<p class="muted sm" data-model-desc>' + esc(MODELS.filter(function (m) { return m[0] === cur; })[0][3]) + '</p>' +
      (note ? '<p class="muted sm">' + note + ' 요금은 내 Anthropic 계정에 청구돼요 (리포트 1개 ' + PRICE + ').</p>' : '') + '</fieldset>';
  }
  function bindModelPicker(root) {
    $$('input[name="report-model"]', root).forEach(function (r) {
      r.onchange = function () {
        SL.store.set(MODEL_KEY, r.value);
        var m = MODELS.filter(function (x) { return x[0] === r.value; })[0];
        $('[data-model-desc]', root).textContent = m[3];
      };
    });
  }
  /* ---------------- 설정 → 내 계정: 로그인 방법(카카오 · Google 연결) · 동기화 ---------------- */
  // 이 계정에 붙은 로그인 방법: 서버에서 받은 목록, 아직이면 세션의 app_metadata
  function linkedProviders() {
    if (ids.list && ids.user === (A.user && A.user.id)) return ids.list.map(function (i) { return i.provider; });
    var m = (A.user && A.user.app_metadata) || {};
    var ps = (m.providers && m.providers.length ? m.providers : [m.provider || 'kakao']).filter(function (p) { return PROVIDERS[p]; });
    return ps.length ? ps : ['kakao'];
  }
  // 지금 로그인한 방법: 이 기기에서 누른 버튼 → 가장 최근에 쓴 로그인 → 처음 가입한 방법
  function loginVia() {
    var linked = linkedProviders(), p = null;
    try { p = localStorage.getItem(LOGIN_WITH); } catch (e) { /* 무시 */ }
    if (p && linked.indexOf(p) >= 0) return p;
    if (ids.list && ids.list.length) {
      return ids.list.slice().sort(function (a, b) { return String(b.last_sign_in_at || '').localeCompare(String(a.last_sign_in_at || '')); })[0].provider;
    }
    var m = (A.user && A.user.app_metadata) || {};
    return PROVIDERS[m.provider] ? m.provider : linked[0];
  }
  function viaText() {
    var s = A.status || {};
    return esc(A.providerName(loginVia())) + ' 계정으로 로그인' + (s.limit ? ' · 이번 달 올리기 ' + s.used + '/' + s.limit : '');
  }
  function idRows() {
    var list = ids.user === (A.user && A.user.id) ? ids.list : null, linked = linkedProviders();
    var shown = Object.keys(PROVIDERS).filter(function (p) { return linked.indexOf(p) >= 0 || !A.prov || A.prov[p]; });
    return shown.map(function (p) {
      var on = linked.indexOf(p) >= 0;
      var idt = list && list.filter(function (i) { return i.provider === p; })[0];
      var mail = idt && idt.identity_data && idt.identity_data.email;
      var act = on ? (list && linked.length > 1 ? '<button class="link-btn" data-unlink="' + p + '">연결 끊기</button>' : '')
        : '<button class="btn sm" data-link="' + p + '">연결하기</button>';
      return '<div class="id-row' + (on ? ' on' : '') + '" data-id-row="' + p + '"><span class="id-logo ' + p + '">' + (p === 'google' ? GOOGLE_SVG : KAKAO_SVG) + '</span>' +
        '<span class="grow"><b>' + PROVIDERS[p] + '</b><small>' + (on ? '✓ 연결됨' + (mail ? ' · ' + esc(mail) : '') : '연결 안 됨') + '</small></span>' + act + '</div>';
    }).join('') +
      (ids.err && !list ? '<p class="muted sm">연결된 로그인 방법을 불러오지 못했어요. <button class="link-btn inline" data-ids-retry>다시 시도</button></p>' : '');
  }
  function idNote() {
    var linked = linkedProviders(), miss = Object.keys(PROVIDERS).filter(function (p) { return linked.indexOf(p) < 0 && (!A.prov || A.prov[p]); });
    return miss.length ? '<p class="warn-note sm">⚠️ 연결하지 않은 ' + miss.map(A.providerName).join(' · ') + '로 로그인하면 새 계정이 따로 만들어져요. 둘 다 쓰려면 먼저 여기서 연결해 주세요.</p>' : '';
  }
  function paintIds() {
    var box = document.querySelector('[data-id-box]');
    if (box) box.innerHTML = idRows();
    var n = document.querySelector('[data-id-note]');
    if (n) n.innerHTML = idNote();
    var v = document.querySelector('[data-via]');
    if (v) v.innerHTML = viaText();
  }
  function ago(t) {
    var m = Math.floor((Date.now() - t) / 60000);
    if (m < 1) return '방금';
    if (m < 60) return m + '분 전';
    if (m < 1440) return Math.floor(m / 60) + '시간 전';
    return Math.floor(m / 1440) + '일 전';
  }
  function syncLine() {
    var st = A.syncState.status, at = A.syncState.at;
    if (st === 'syncing') return ['busy', '🔄', '동기화하는 중…'];
    if (st === 'offline') return ['off', '📴', '오프라인 · 인터넷이 되면 자동으로 맞춰요'];
    if (st === 'error') return ['error', '⚠️', '동기화하지 못했어요 · ‘지금 동기화’를 눌러 주세요'];
    return ['ok', '☁️', at ? '동기화됨 · ' + ago(at) : '동기화 준비 중'];
  }
  function syncHtml() { var l = syncLine(); return '<span aria-hidden="true">' + l[1] + '</span><span>' + esc(l[2]) + '</span>'; }
  window.addEventListener('sl-sync-state', function () {
    var el = document.querySelector('[data-sync-line]');
    if (el) { el.className = 'sync-line ' + syncLine()[0]; el.innerHTML = syncHtml(); }
  });

  /* ---------------- 내 Claude API 키 (설정 → 내 계정) ----------------
     교정 리포트는 사용자 본인의 키로 쓴다 (운영자 비용 0). 키는 Supabase Vault 에 암호화해 두고 화면에는 끝 4자리만.
     키를 넣을 때 국외 이전(Anthropic) 동의를 받는다. */
  function keyBox(s) {
    var more = '<details class="key-more"><summary>어떻게 쓰이나요?</summary><ul class="plain">' +
      '<li>리포트를 쓸 때만, 받아 적은 글을 <b>내 키로</b> Anthropic(Claude)에 보내요. 요금은 내 Anthropic 계정에 청구돼요 (리포트 1개 ' + PRICE + ').</li>' +
      '<li>키는 암호화해 저장하고, 처리 컴퓨터가 리포트를 쓸 때만 꺼내요. 화면에는 끝 4자리만 보여요. 지우면 바로 없어져요.</li>' +
      '<li>키 만들기: <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a> → API Keys. 결제(Billing)에서 크레딧을 넣고 <b>월 사용 한도</b>를 걸어 두면 안심이에요.</li>' +
      '</ul></details>';
    if (s.key) {
      return '<div class="key-box" data-keybox><h4>🔑 내 Claude API 키</h4>' +
        '<p><code>' + esc(s.key) + '</code> <span class="good-txt sm">저장됨 · 올리는 수업에 교정 리포트까지 만들어요</span></p>' +
        '<div class="set-btns"><button class="btn sm" data-key-edit>바꾸기</button><button class="btn sm" data-key-del>지우기</button></div>' +
        '<div data-key-form hidden>' + keyForm() + '</div>' + more + '</div>';
    }
    return '<div class="key-box" data-keybox><h4>🔑 내 Claude API 키 <span class="muted sm">(선택)</span></h4>' +
      '<p class="muted sm">키가 없으면 받아 적기 · 발음 분석 · 연습까지 만들어요. 키를 넣으면 <b>교정 리포트</b>도 만들어요.</p>' +
      '<div data-key-form>' + keyForm() + '</div>' + more + '</div>';
  }
  function keyForm() {
    return '<input type="password" class="key-in" data-key-in placeholder="sk-ant-…" autocomplete="off" spellcheck="false">' +
      '<label class="key-agree"><input type="checkbox" data-key-agree> <span>[필수] 리포트를 쓸 때 받아 적은 수업 글이 <b>Anthropic(미국)으로 국외 이전</b>되는 것에 동의해요</span></label>' +
      '<details><summary class="muted sm">국외 이전 자세히</summary>' + SL.Legal.abroadTable() + '</details>' +
      '<div class="set-btns"><button class="btn primary sm" data-key-save>키 저장</button></div>';
  }
  function bindKeyBox(root) {
    var box = $('[data-keybox]', root);
    if (!box) return;
    var edit = $('[data-key-edit]', box), del = $('[data-key-del]', box), save = $('[data-key-save]', box);
    if (edit) edit.onclick = function () { $('[data-key-form]', box).hidden = false; edit.hidden = true; $('[data-key-in]', box).focus(); };
    if (del) del.onclick = function () {
      if (!confirm('내 Claude API 키를 지울까요? 앞으로 올리는 수업은 리포트 없이 만들어요.')) return;
      del.disabled = true;
      q(A.sb.rpc('delete_api_key')).then(loadStatus).then(function () { SL.toast('키를 지웠어요'); redraw(); },
        function (e) { del.disabled = false; SL.toast(errText(e), 3000); });
    };
    if (save) save.onclick = function () {
      var k = $('[data-key-in]', box).value.trim(), agree = $('[data-key-agree]', box).checked;
      if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(k)) return SL.toast(ERR.bad_key, 3500);
      if (!agree) return SL.toast(ERR.need_abroad, 3000);
      save.disabled = true;
      q(A.sb.rpc('save_api_key', { p_key: k, p_agree: true })).then(loadStatus).then(function () {
        SL.toast('✓ 키를 저장했어요. 이제 교정 리포트까지 만들어요', 3000); redraw();
      }, function (e) { save.disabled = false; SL.toast(errText(e), 3500); });
    };
    function redraw() {   // 키 칸만 다시 그림
      var tmp = document.createElement('div');
      tmp.innerHTML = keyBox(A.status || {});
      box.replaceWith(tmp.firstChild);
      bindKeyBox(root);
    }
  }
  // 올리기 화면 등의 '내 Claude API 키' 링크 → 설정의 키 칸으로
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-goto-key]');
    if (!a) return;
    try { sessionStorage.setItem('speakloop.gotokey', '1'); } catch (x) { /* 무시 */ }
  });
  UI.focusKey = function (root) {
    var go = false;
    try { go = sessionStorage.getItem('speakloop.gotokey') === '1'; sessionStorage.removeItem('speakloop.gotokey'); } catch (x) { /* 무시 */ }
    var box = go && $('[data-keybox]', root);
    if (box) setTimeout(function () { box.scrollIntoView({ block: 'center' }); var i = $('[data-key-in]', box); if (i && !i.closest('[hidden]')) i.focus(); }, 100);
  };

  /* ---------------- 리포트 없는 내 수업: '리포트 쓰기' (player.js 의 리포트 칸) ---------------- */
  UI.noReport = function (el, tr) {
    if (!A.on() || tr.sample) return false;
    var box = document.createElement('div');
    box.className = 'empty-card no-report';
    box.innerHTML = '<p class="muted sm">확인하는 중…</p>';
    el.appendChild(box);
    var timer = null;
    function draw() {
      clearTimeout(timer);
      if (!box.isConnected) return;
      Promise.all([loadStatus(), q(A.sb.from('jobs').select('id,kind,status,error,result,created_at').eq('lesson_id', tr.id)
        .order('created_at', { ascending: false }).limit(1))]).then(function (r) {
        if (!box.isConnected) return;
        var s = r[0] || {}, last = (r[1] || [])[0], h = '';
        if (last && last.kind === 'report' && (last.status === 'queued' || last.status === 'running')) {
          box.innerHTML = '<p>📝 <b>리포트를 쓰는 중이에요</b> — 보통 1~3분 걸려요. 끝나면 여기에 바로 보여요.</p>' +
            (s.worker === false ? '<p class="muted sm">처리 컴퓨터가 잠시 쉬고 있어요. 켜지면 바로 써요.</p>' : '');
          timer = setTimeout(draw, 5000);
          return;
        }
        if (last && last.kind === 'report' && last.status === 'done') {   // 방금 끝남 → 수업을 다시 읽어 리포트를 보여 줌
          SL.data.reset();
          SL.Player.destroy();   // 같은 수업이면 탭만 바꾸므로, 닫고 새로 연다
          if (SL.route) SL.route();
          return;
        }
        var why = last && last.status === 'error' && last.kind === 'report' ? last.error
          : last && last.result && last.result.report_error;
        h += '<p>이 수업은 아직 <b>교정 리포트</b>가 없어요.</p>' + (why ? '<p class="amber sm">지난번에 못 쓴 이유: ' + esc(why) + '</p>' : '');
        if (s.key) {
          h += modelPicker('내 키(' + esc(s.key) + ')로 써요.') + '<button class="btn primary" data-write>📝 리포트 쓰기</button>';
        } else {
          h += '<p class="muted sm">교정 리포트는 <b>내 Claude API 키</b>로 만들어요 (요금은 내 Anthropic 계정에, 리포트 1개 ' + PRICE + ').</p>' +
            '<a class="btn primary" href="#/settings" data-goto-key>🔑 내 키 넣기</a>';
        }
        box.innerHTML = h;
        bindModelPicker(box);
        var w = $('[data-write]', box);
        if (w) w.onclick = function () {
          w.disabled = true;
          q(A.sb.rpc('request_report', { p_lesson: tr.id, p_model: pickedModel() })).then(function () {
            SL.toast('리포트를 쓰기 시작했어요', 2500); draw();
          }, function (e) { w.disabled = false; SL.toast(errText(e), 3500); });
        };
      }).catch(function () { box.innerHTML = '<p class="muted sm">상태를 읽지 못했어요. 잠시 뒤 다시 열어 주세요.</p>'; });
    }
    draw();
    return true;
  };

  /* ---------------- #/add 수업 추가 ---------------- */
  var AUDIO_EXT = ['mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus', 'flac', 'webm', 'mp4', 'mov', '3gp', 'amr'];
  var TEXT_EXT = ['txt', 'vtt', 'srt'];
  var STEPS = {
    audio: [['fetch', '파일 받기'], ['process', '받아 적기 · 목소리 나누기'], ['speaker', '나 / 상대 확인'], ['pron', '발음 분석'], ['report', '교정 리포트 쓰기'], ['save', '저장']],
    text: [['fetch', '파일 받기'], ['read', '대화 읽기'], ['speaker', '나 / 상대 확인'], ['report', '교정 리포트 쓰기'], ['save', '저장']],
    report: [['report', '교정 리포트 쓰기'], ['save', '저장']]
  };
  var STATUS = { queued: '기다리는 중', running: '처리 중', need_speaker: '확인 필요', done: '완료', error: '멈춤' };
  var poll = 0;
  function extOf(name) { var m = /\.([A-Za-z0-9]{1,5})$/.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
  function kindOf(name) { var x = extOf(name); return TEXT_EXT.indexOf(x) >= 0 ? 'text' : AUDIO_EXT.indexOf(x) >= 0 ? 'audio' : null; }
  function pad(n) { return String(n).padStart(2, '0'); }
  /* 파일 이름의 날짜(2026-12-04 · 2026.12.04 · 20261204) → 없으면 파일 수정일 → 오늘 */
  function guessDate(file) {
    var m = /(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])/.exec(file.name || '');
    var d = m ? m[1] + '-' + m[2] + '-' + m[3] : '';
    if (!d && file.lastModified) { var t = new Date(file.lastModified); d = t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()); }
    if (!d || d > SL.today()) d = SL.today();
    return d;
  }
  function mb(n) { return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + 'MB'; }

  UI.addScreen = function (view) {
    clearTimeout(poll);
    var head = '<header class="page-h"><a class="icon-btn" href="#/lessons">←</a><h1>＋ 수업 추가</h1>' +
      '<p class="muted">영어 수업 녹음이나 대화 파일을 올리면 받아 적기 · 발음 분석 · 교정 리포트를 만들어 ' + (A.on() ? '내 계정에 저장해요.' : '드려요.') +
      ' <a href="#/about">어떻게 만드나요 →</a></p></header>';
    var kinds = '<ul class="plain up-kinds">' +
      '<li>🎧 <b>녹음</b> — mp3 · m4a · wav … (' + ((A.status && A.status.max_mb) || 50) + 'MB · 90분 이하). 나와 상대, 두 사람 대화가 가장 잘 돼요.</li>' +
      '<li>💬 <b>대화 파일</b> — 줌 · 팀즈 · 구글 미트 자막(vtt · srt), 클로바노트 · 카카오톡 대화 내보내기(txt). 음성이 없어서 발음 분석은 빼고 만들어요.</li>' +
    '</ul>';
    if (!A.on()) {
      view.innerHTML = head + UI.guestBar() + '<section class="card">' +
        '<div class="drop disabled"><div class="drop-ico">📂</div><b>녹음 · 대화 파일 올리기</b><span class="muted sm">로그인하면 바로 올릴 수 있어요</span></div>' +
        kinds + '<p class="muted sm">⏱ 한 수업에 보통 5~15분 걸려요. 올린 뒤 창을 닫아도 계속 처리돼요. <a href="#/guide">사용법 보기 →</a></p>' +
        UI.loginButtons('big') + '</section>';
      A.providers();
      return;
    }
    view.innerHTML = head +
      '<section class="card">' +
        '<div data-quota class="quota"></div><div data-report-opt></div>' +
        '<label class="drop" data-drop><input type="file" accept="audio/*,video/mp4,video/quicktime,video/webm,.mp3,.m4a,.wav,.aac,.ogg,.opus,.flac,.webm,.mp4,.mov,.3gp,.amr,.txt,.vtt,.srt,text/plain" multiple hidden data-file>' +
          '<div class="drop-ico">📂</div><b>녹음 · 대화 파일을 여기에 끌어다 놓기</b>' +
          '<span class="muted sm">또는 눌러서 고르기</span></label>' +
        '<div data-pending></div>' + kinds +
        '<p class="muted sm">⏱ 한 수업에 보통 5~15분 걸려요. 올린 뒤 창을 닫아도 계속 처리되고, 중간에 ‘나 / 상대 확인’을 한 번 물어봐요. 원본 파일은 처리가 끝나면 바로 지워요.</p>' +
      '</section>' +
      '<div data-jobs></div>';
    var drop = $('[data-drop]', view), input = $('[data-file]', view);
    input.onchange = function () { take(input.files); input.value = ''; };
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { take(e.dataTransfer.files); });
    view.addEventListener('dragover', function (e) { e.preventDefault(); });
    view.addEventListener('drop', function (e) { e.preventDefault(); if (!drop.contains(e.target)) take(e.dataTransfer.files); });

    function drawQuota() {
      var s = A.status, el = $('[data-quota]', view);
      if (!s || !el) return;
      var left = Math.max(0, s.limit - s.used);
      el.innerHTML = '<span>이번 달 올리기 <b>' + s.used + '</b> / ' + s.limit + '</span>' +
        (!s.open ? '<span class="amber">새 수업 올리기는 곧 열어요 — 그동안 예시 수업으로 연습해 보세요</span>' :
         s.full ? '<span class="red">이번 달 서비스 처리량이 다 찼어요</span>' :
         !left ? '<span class="amber">다음 달 1일에 다시 채워져요</span>' :
         !s.worker ? '<span class="amber">처리 컴퓨터가 잠시 쉬는 중 — 올려 두면 켜지는 대로 처리해요</span>' : '<span class="good-txt">바로 처리해요</span>');
      drop.classList.toggle('disabled', !s.open || s.full || !left);
      var ro = $('[data-report-opt]', view);
      if (ro && ro.getAttribute('data-k') !== String(s.key || '')) {   // 키가 바뀔 때만 다시 그림 (고른 것 유지)
        ro.setAttribute('data-k', String(s.key || ''));
        ro.innerHTML = s.key ? modelPicker('내 키(' + esc(s.key) + ')로 교정 리포트까지 만들어요.')
          : '<div class="key-note">🔑 <b>리포트 없이</b> 받아 적기 · 발음 분석 · 연습까지 만들어요. ' +
            '교정 리포트도 받으려면 <a href="#/settings" data-goto-key>내 Claude API 키</a>를 넣어 주세요 (요금은 내 Anthropic 계정에).</div>';
        bindModelPicker(ro);
      }
    }
    loadStatus().then(drawQuota).catch(function () { /* 무시 */ });

    function take(files) {
      Array.prototype.forEach.call(files || [], function (f) {
        var kind = kindOf(f.name), s = A.status || {};
        if (!kind) return SL.toast(f.name + ': ' + ERR.bad_type, 3500);
        if (f.size > (s.max_mb || 50) * 1048576) return SL.toast(f.name + ': ' + ERR.too_big, 4000);
        if (!f.size) return SL.toast(f.name + ': 빈 파일이에요', 3000);
        ask(f, kind);
      });
    }
    function ask(file, kind) {
      var box = document.createElement('div');
      box.className = 'pending';
      box.innerHTML = '<div><b>' + (kind === 'text' ? '💬 ' : '🎧 ') + esc(file.name) + '</b><div class="muted sm">' + mb(file.size) + ' · 수업한 날을 확인해 주세요</div></div>' +
        '<input type="date" value="' + guessDate(file) + '" max="' + SL.today() + '" data-d><button class="btn primary" data-go>올리기</button><button class="btn" data-x>취소</button>';
      $('[data-pending]', view).appendChild(box);
      $('[data-go]', box).onclick = function () { var d = $('[data-d]', box).value; if (!d) return; send(file, kind, d, box); };
      $('[data-x]', box).onclick = function () { box.remove(); };
    }
    function send(file, kind, date, box) {
      box.innerHTML = '<div><b>' + esc(file.name) + '</b><div class="muted sm">' + esc(SL.fmtDate(date)) + ' 수업 · 올리는 중 <span data-p>0</span>%</div></div><div class="meter"><i data-m></i></div>';
      var job = null;
      q(A.sb.rpc('request_upload', { p_date: date, p_kind: kind, p_name: file.name, p_size: file.size, p_model: pickedModel() })).then(function (r) {
        job = r;
        return put(r.path, file, function (p) {
          var n = Math.round(p * 100);
          $('[data-p]', box).textContent = n; $('[data-m]', box).style.width = n + '%';
        });
      }).then(function () {
        return q(A.sb.rpc('submit_job', { p_job: job.job }));
      }).then(function () {
        box.remove();
        SL.toast('✓ 올렸어요. 처리가 끝나면 수업에 추가돼요', 3000);
        loadStatus().then(drawQuota).catch(function () { /* 무시 */ });
        refresh();
      }).catch(function (e) {
        box.remove();
        if (job) q(A.sb.rpc('cancel_job', { p_job: job.job })).catch(function () { /* 무시 */ });   // 올리다 실패 → 횟수 돌려받기
        SL.toast('올리지 못했어요: ' + errText(e), 4000);
        loadStatus().then(drawQuota).catch(function () { /* 무시 */ });
      });
    }

    var seenDone = {}, first = true;
    function refresh() {
      clearTimeout(poll);
      if (!view.isConnected || !/^#\/add/.test(location.hash)) return;
      q(A.sb.from('jobs').select('id,lesson_id,date,kind,file_name,model,report,status,step,steps_done,speaker,error,log,result,created_at')
        .in('status', ['queued', 'running', 'need_speaker', 'done', 'error']).order('created_at', { ascending: false }).limit(8)).then(function (jobs) {
        if (!view.isConnected || !/^#\/add/.test(location.hash)) return;
        jobs.forEach(function (j) {
          if (j.status === 'done' && !seenDone[j.id]) { if (!first) SL.data.reset(); seenDone[j.id] = 1; }
        });
        first = false;
        drawJobs(jobs);
        var active = jobs.some(function (j) { return j.status === 'queued' || j.status === 'running'; });
        var waiting = jobs.some(function (j) { return j.status === 'need_speaker'; });
        poll = setTimeout(refresh, active ? 3000 : waiting ? 8000 : 30000);
      }).catch(function () { poll = setTimeout(refresh, 8000); });
    }
    function drawJobs(jobs) {
      var el = $('[data-jobs]', view);
      // 나/상대 확인을 듣는 중이면 다시 그리지 않음
      if (jobs.some(function (j) { return j.status === 'need_speaker' && $('.spk[data-job="' + j.id + '"]', el); })) return;
      el.innerHTML = jobs.length ? '<h3 class="sec-h">처리 기록</h3>' + jobs.map(jobCard).join('') : '';
      $$('[data-keep]', el).forEach(function (b) { b.onclick = function () { answer(b.getAttribute('data-keep'), 'keep'); }; });
      $$('[data-swap]', el).forEach(function (b) { b.onclick = function () { answer(b.getAttribute('data-swap'), 'swap'); }; });
      $$('[data-pick]', el).forEach(function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-pick'), r = $('input[name="me-' + id + '"]:checked', el);
          if (!r) return SL.toast('나를 골라 주세요');
          answer(id, r.value);
        };
      });
      $$('[data-retry]', el).forEach(function (b) {
        b.onclick = function () { b.disabled = true; q(A.sb.rpc('retry_job', { p_job: b.getAttribute('data-retry') })).then(refresh, function (e) { SL.toast(errText(e)); refresh(); }); };
      });
      $$('[data-cancel]', el).forEach(function (b) {
        b.onclick = function () {
          if (!confirm('이 작업을 지울까요? 올린 파일도 지워요.')) return;
          q(A.sb.rpc('cancel_job', { p_job: b.getAttribute('data-cancel') })).then(function (path) {
            if (path) A.sb.storage.from('uploads').remove([path]).catch(function () { /* 워커가 나중에 정리 */ });
            loadStatus().then(drawQuota).catch(function () { /* 무시 */ });
            refresh();
          }, function (e) { SL.toast(errText(e)); refresh(); });
        };
      });
      $$('[data-clip]', el).forEach(function (b) {
        b.onclick = function () {
          var a = b.getAttribute('data-clip').split('|');
          var lid = a[0], path = a[3];
          SL.Clip.play(lid, +a[1], +a[2], { pad: 0.1, src: signed('media', path).catch(function () { return null; }) });
        };
      });
    }
    function answer(id, ans) {
      SL.Clip.stop();
      var spk = $('.spk[data-job="' + id + '"]', view); if (spk) spk.removeAttribute('data-job');
      q(A.sb.rpc('answer_speaker', { p_job: id, p_answer: ans })).then(refresh, function (e) { SL.toast(errText(e)); refresh(); });
    }
    function jobCard(j) {
      var done = j.steps_done || [];
      var steps = (STEPS[j.kind] || STEPS.audio).filter(function (s) { return s[0] !== 'report' || j.report; }).map(function (s) {
        var st = done.indexOf(s[0]) >= 0 ? 'done' : (j.step === s[0] ? (j.status === 'error' ? 'err' : j.status === 'running' || j.status === 'need_speaker' ? 'now' : '') : '');
        return '<li class="' + st + '">' + esc(s[1]) + '</li>';
      }).join('');
      var h = '<section class="card job st-' + j.status + '"><div class="job-h"><b>' + (j.kind === 'report' ? '📝 ' : j.kind === 'text' ? '💬 ' : '🎧 ') +
        esc(SL.fmtDate(String(j.date).slice(0, 10))) + ' 수업' + (j.kind === 'report' ? ' 리포트' : '') + '</b>' +
        '<span class="job-st">' + (STATUS[j.status] || j.status) + '</span></div>' +
        '<div class="muted sm">' + (j.kind === 'report' ? '' : esc(j.file_name || '') + ' · ') +
          (j.report && MODEL_NAME[j.model] ? '리포트 ' + esc(MODEL_NAME[j.model]) + ' (내 키)' : '리포트 없이') + '</div>';
      if (j.status !== 'done') h += '<ol class="job-steps">' + steps + '</ol>';
      if (j.status === 'queued') {
        var s = A.status || {};
        h += '<p class="muted sm">' + (s.worker === false ? '처리 컴퓨터가 잠시 쉬고 있어요. 켜지면 차례로 처리해요.' : '차례를 기다리고 있어요' + (s.waiting > 1 ? ' (처리 줄 ' + s.waiting + '개)' : '') + '.') + '</p>';
      }
      if (j.status === 'need_speaker' && j.speaker) h += speakerBox(j);
      if (j.status === 'error') {
        h += '<p class="red">' + esc(j.error || '멈췄어요') + '</p><div class="spk-btns"><button class="btn" data-retry="' + j.id + '">↻ 다시 시도</button>' +
          '<button class="btn" data-cancel="' + j.id + '">지우기</button></div>';
      }
      if (j.status === 'done') {
        var r = j.result || {};
        var hasRep = r.report !== false;   // 예전 작업(report 칸 없음)은 리포트 있음
        h += '<p class="good-txt">✓ ' + (j.kind === 'report' ? '리포트를 썼어요' : '수업을 추가했어요') +
          (r.me_ratio != null && j.kind === 'audio' ? ' · 내 발화 ' + Math.round(r.me_ratio * 100) + '%' : '') +
          (hasRep && r.corrections ? ' · 고칠 점 ' + r.corrections + '개' : '') + '</p>' +
          (r.report_error ? '<p class="amber sm">리포트는 못 썼어요: ' + esc(r.report_error) + '</p>' : '') +
          (hasRep ? '<a class="btn primary" href="#/lesson/' + esc(j.lesson_id) + '/report">리포트 보기 →</a> ' : '') +
          '<a class="btn' + (hasRep ? '' : ' primary') + '" href="#/lesson/' + esc(j.lesson_id) + '">스크립트' + (hasRep ? '' : ' 보기 →') + '</a>';
      }
      if (j.log && j.log.length && (j.status === 'running' || j.status === 'error')) {
        h += '<details class="job-log"><summary>진행 기록</summary><pre>' + esc(j.log.slice(-12).join('\n')) + '</pre></details>';
      }
      return h + '</section>';
    }
    function speakerBox(j) {
      var sp = j.speaker;
      if (sp.kind === 'text') {
        return '<div class="spk" data-job="' + j.id + '"><p><b>대화에서 어느 쪽이 나인가요?</b> 나를 고르면 나머지는 상대(선생님)로 봐요.</p>' +
          (sp.names || []).map(function (o) {
            return '<label class="spk-name"><input type="radio" name="me-' + j.id + '" value="' + esc(o.name) + '"' + (o.name === sp.guess ? ' checked' : '') + '>' +
              '<span><b>' + esc(o.name) + '</b> <small class="muted">' + o.turns + '번 · ' + o.words + '단어</small>' +
              (o.samples && o.samples.length ? '<small class="spk-sample">“' + esc(o.samples[0]) + '”</small>' : '') + '</span></label>';
          }).join('') +
          '<div class="spk-btns"><button class="btn primary" data-pick="' + j.id + '">이 사람이 나예요</button></div></div>';
      }
      var row = function (l) {
        return '<div class="spk-row"><button class="chip-btn sm" data-clip="' + esc(j.lesson_id) + '|' + l.s + '|' + l.e + '|' + esc(sp.media) + '">▶</button><span>' + esc(l.text) + '</span></div>';
      };
      return '<div class="spk" data-job="' + j.id + '"><p><b>누가 나인지 확인해 주세요.</b> ‘나’로 고른 문장이 내 목소리가 맞나요? ▶로 들어 보세요.</p>' +
        '<h4>🙋 나로 고른 목소리</h4>' + (sp.me || []).map(row).join('') +
        '<h4>👩‍🏫 상대(선생님)로 고른 목소리</h4>' + (sp.t || []).map(row).join('') +
        '<div class="spk-btns"><button class="btn primary" data-keep="' + j.id + '">맞아요</button><button class="btn" data-swap="' + j.id + '">반대예요 (바꾸기)</button></div></div>';
    }
    function put(path, file, onp) {
      return Promise.resolve(A.sb.auth.getSession()).then(function (r) {
        var tok = r && r.data && r.data.session && r.data.session.access_token;
        if (!tok) throw new Error('login_required');
        return new Promise(function (res, rej) {
          var x = new XMLHttpRequest();
          x.open('POST', C.SUPABASE_URL + '/storage/v1/object/uploads/' + path.split('/').map(encodeURIComponent).join('/'));
          x.setRequestHeader('Authorization', 'Bearer ' + tok);
          x.setRequestHeader('apikey', C.SUPABASE_KEY);
          x.setRequestHeader('x-upsert', 'false');
          x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
          x.upload.onprogress = function (e) { if (e.lengthComputable) onp(e.loaded / e.total); };
          x.onload = function () { if (x.status >= 200 && x.status < 300) res(); else rej(new Error(x.status === 413 ? 'too_big' : 'upload ' + x.status)); };
          x.onerror = function () { rej(new Error('network')); };
          x.send(file);
        });
      });
    }
    refresh();
  };

  /* ---------------- 설정(#/settings): 내 계정 · 목표 · 내 Claude API 키 · 계정 관리 ---------------- */
  var LEVELS = [['', '정하지 않음'], ['초급', '초급'], ['초중급', '초중급'], ['중급', '중급'], ['중상급', '중상급'], ['고급', '고급']];
  UI.accountCard = function () {
    if (!A.on()) {
      if (SL.mode !== 'public' || SL.local) return '';
      return '<section class="card acct"><h3>👤 내 계정</h3><p class="muted sm">로그인하면 내 녹음 · 대화 파일로 수업을 만들고, 진도가 어느 기기에서나 이어져요.</p>' + UI.loginButtons() + '</section>';
    }
    var st = (A.profile && A.profile.settings) || {}, s = A.status || {}, name = A.nick() || '이름 없음';
    var inp = function (k, label, ph, type) {
      return '<label class="set-row">' + label + ' <input ' + (type ? 'type="' + type + '" ' : '') + 'data-g="' + k + '" maxlength="40" value="' + esc(st[k] || '') + '" placeholder="' + esc(ph || '') + '"></label>';
    };
    var note = A.linkNote;
    A.linkNote = '';
    return '<section class="card acct acct-me" id="account">' +
        '<div class="me-row"><span class="avatar" aria-hidden="true">' + esc(name.charAt(0)) + '</span>' +
          '<div class="grow"><b>' + esc(name) + '</b><small data-via>' + viaText() + '</small></div></div>' +
        '<p class="sync-line ' + syncLine()[0] + '" data-sync-line aria-live="polite">' + syncHtml() + '</p>' +
        '<div class="set-btns"><button class="btn sm" data-sync-now>🔄 지금 동기화</button><button class="btn sm" data-logout>로그아웃</button></div>' +
        '<div class="id-sec"><h4>로그인 방법</h4>' +
          (note ? '<p class="red sm" data-link-note>' + esc(note) + '</p>' : '') +
          '<div data-id-box aria-live="polite">' + idRows() + '</div>' +
          '<div data-id-note>' + idNote() + '</div>' +
          '<p class="muted sm">카카오와 Google을 둘 다 연결해 두면 어느 쪽으로 로그인해도 같은 수업 · 진도가 보여요. ' +
            '휴대폰과 PC에서 같은 계정으로 로그인하면 수업 · 리포트는 그대로, 연습 진도는 자동으로 맞춰져요 (내 연습 녹음은 이 기기에만 있어요).</p>' +
        '</div>' +
      '</section>' +
      '<section class="card acct"><h3>🎯 목표 · 수업 정보</h3>' +
        inp('goal_name', '목표', '예: 캐나다 어학연수 시작') +
        inp('goal_date', '목표 날짜', '', 'date') +
        inp('lesson_desc', '수업 설명', '예: 원어민 선생님과의 화상 수업') +
        '<label class="set-row">내 영어 수준 <select data-g="level">' + LEVELS.map(function (l) {
          return '<option value="' + l[0] + '"' + ((st.level || '') === l[0] ? ' selected' : '') + '>' + l[1] + '</option>';
        }).join('') + '</select></label>' +
        '<div class="set-btns"><button class="btn primary sm" data-save-me>저장</button></div>' +
        '<p class="muted sm">목표 날짜를 넣으면 홈에 D-day가 보여요. 수업 설명 · 수준은 리포트를 쓸 때 AI에게 알려 줘요.</p>' +
      '</section>' +
      '<section class="card acct">' + keyBox(s) + '</section>' +
      '<section class="card acct"><h3>🗂 계정 관리</h3>' +
        '<div class="set-btns"><button class="btn" data-dl>⬇️ 내 데이터 내려받기</button></div>' +
        '<button class="link-btn red" data-bye>회원 탈퇴</button>' +
      '</section>';
  };
  UI.bindAccountCard = function (root) {
    var save = $('[data-save-me]', root);
    if (save) save.onclick = function () {
      var p = {};
      $$('[data-g]', root).forEach(function (el) { p[el.getAttribute('data-g')] = el.value.trim(); });
      save.disabled = true;
      q(A.sb.rpc('save_settings', { p: p })).then(function (out) {
        A.profile.settings = out; SL.applySettings(out);
        SL.toast('저장했어요');
      }, function (e) { SL.toast(errText(e), 3000); }).then(function () { save.disabled = false; });
    };
    bindKeyBox(root);
    var sn = $('[data-sync-now]', root);
    if (sn) sn.onclick = function () {
      sn.disabled = true;
      SL.data.reset();   // 다른 기기에서 올린 수업 · 바뀐 연습 항목도 다시 읽게
      Sync.run().then(function (done) {
        SL.toast(done ? '✓ 동기화했어요' : navigator.onLine === false ? '오프라인이에요. 인터넷이 되면 자동으로 맞춰요.' : '동기화하지 못했어요. 잠시 뒤 다시 해 주세요.', 2500);
        sn.disabled = false;
      });
    };
    var box = $('[data-id-box]', root);
    if (box) {
      box.onclick = function (e) {
        var t = e.target.closest('button');
        if (!t) return;
        if (t.hasAttribute('data-link')) A.link(t.getAttribute('data-link'), t);
        else if (t.hasAttribute('data-unlink')) A.unlink(t.getAttribute('data-unlink'), t);
        else if (t.hasAttribute('data-ids-retry')) A.identities(true).then(paintIds, paintIds);
      };
      A.identities().then(paintIds, paintIds);
    }
    var lo = $('[data-logout]', root);
    if (lo) lo.onclick = function () { A.logout(); };
    var dl = $('[data-dl]', root);
    if (dl) dl.onclick = function () {
      dl.disabled = true; SL.toast('내 데이터를 모으는 중…', 10000);
      Promise.all([
        q(A.sb.from('lessons').select('id,date,kind,is_sample,transcript,pron,analysis,created_at').order('date')),
        q(A.sb.from('profiles').select('nickname,settings,progress,created_at,agreed_at,agreed_version').eq('id', A.user.id).single())
      ]).then(function (r) {
        var out = { format: 'speakloop-account', exported: new Date().toISOString(), profile: r[1], lessons: r[0],
          note: '재생용 음성과 이 기기의 연습 녹음은 들어 있지 않아요 (음성은 수업 화면에서 들을 수 있어요).' };
        var blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'speakloop-내데이터-' + SL.today() + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
        SL.toast('내려받았어요', 2500);
      }, function (e) { SL.toast(errText(e), 3000); }).then(function () { dl.disabled = false; });
    };
    var bye = $('[data-bye]', root);
    if (bye) bye.onclick = function () {
      if (!confirm('정말 탈퇴할까요?\n내 수업 · 리포트 · 음성 · 진도가 모두 지워지고 되돌릴 수 없어요.\n(필요하면 먼저 ‘내 데이터 내려받기’를 해 두세요)')) return;
      if (prompt("확인을 위해 '탈퇴'라고 입력해 주세요.") !== '탈퇴') return;
      SL.toast('지우는 중…', 15000);
      q(A.sb.from('lessons').select('audio_path')).then(function (rows) {
        var paths = rows.map(function (r) { return r.audio_path; }).filter(function (p) { return p && p.indexOf('site:') !== 0; });
        return paths.length ? Promise.resolve(A.sb.storage.from('media').remove(paths)).catch(function () { /* 워커가 정리 */ }) : null;
      }).catch(function () { /* 무시 */ }).then(function () {
        return q(A.sb.rpc('delete_account'));
      }).then(function () {
        A.logout('탈퇴했어요. 그동안 고마웠어요 🙏', true);
      }, function (e) { SL.toast('탈퇴하지 못했어요: ' + errText(e), 4000); });
    };
  };

  /* ---------------- 수업 화면: 이 수업 지우기 ---------------- */
  UI.lessonTools = function (el, tr) {
    if (!A.on()) {
      if (SL.mode !== 'public' || SL.local || !A.configured()) return;
      var cta = document.createElement('section');
      cta.className = 'card cta-card';
      cta.innerHTML = '<h3>✨ 내 수업으로도 만들어 볼까요?</h3>' +
        '<p class="muted sm">지금 본 건 예시 수업이에요. 로그인하고 내 수업 녹음이나 대화 파일을 올리면 이런 스크립트 · 발음 분석 · 리포트를 만들어 드려요.</p>' +
        UI.loginButtons() + '<p class="muted sm"><a href="#/guide">사용법 보기 →</a></p>';
      el.appendChild(cta);
      A.providers();
      return;
    }
    var box = document.createElement('div');
    box.className = 'lesson-tools';
    box.innerHTML = '<button class="link-btn red" data-del>🗑 이 수업 지우기</button>';
    el.appendChild(box);
    $('[data-del]', box).onclick = function () {
      if (!confirm(SL.fmtDate(tr.date) + ' 수업을 지울까요? 스크립트 · 리포트 · 음성이 지워지고 연습 항목에서도 빠져요.')) return;
      q(A.sb.rpc('delete_lesson', { p_id: tr.id })).then(function (path) {
        if (path) Promise.resolve(A.sb.storage.from('media').remove([path])).catch(function () { /* 워커가 정리 */ });
        SL.data.reset();
        SL.toast('지웠어요');
        location.hash = '#/lessons';
      }, function (e) { SL.toast(errText(e), 3000); });
    };
  };
})(window.SL);
