/* =========================================================
   SpeakLoop — core.js
   공통: 설정, 저장소, 날짜, DOM 유틸, 진도(SRS), 효과음, 데이터 불러오기
   (sticktalk 의 store · Leitner SRS · 효과음 구조를 가져와 다듬음)
   ========================================================= */
window.SL = window.SL || {};
(function (SL) {
  'use strict';

  var CONFIG = SL.CONFIG = {
    APP_VERSION: '2.3.2',
    PROGRAM_START: '',               // 목표일 (D-day). 계정 · 스튜디오 설정값으로 바뀐다 (비우면 D-day 숨김)
    PROGRAM_NAME: '',
    LESSON_DESC: '예시 수업',         // 로그인 전(공개 사이트)에 보이는 수업은 사용법을 보여 주는 예시
    /* 서비스(로그인 계정: 카카오 · Google) — Supabase 프로젝트의 주소와 공개(publishable) 키. 비우면 로그인 버튼을 숨긴다.
       공개 키는 화면에 들어가도 되는 값이다 (권한은 RLS · RPC 가 막음). secret key 는 절대 여기에 넣지 않는다. */
    SUPABASE_URL: 'https://szprsepdkieqcwhjopxe.supabase.co',
    SUPABASE_KEY: 'sb_publishable_D3-F-iXihmRLjlhuAMR-VQ_gJuuqJqN',
    ACCOUNTS_OPEN: true,             // 로그인 버튼(카카오 · Google)을 여나. 새 수업 받기는 따로: service.py open/close (notes/launch.md)
    AUTH_KEY: 'speakloop.auth',      // 로그인 세션을 저장하는 localStorage 키
    OPERATOR: 'SpeakLoop 운영자',                    // 운영자(개인정보 보호책임자) 이름 — 개인정보 처리방침 · 약관에 나옴
    CONTACT: 'maesil.app@gmail.com',                     // 문의 연락처 (이메일 등)
    KAKAO_CHANNEL: 'https://pf.kakao.com/_YqAxmX',      // 문의용 카카오톡 채널 (매실) — 처리방침 · 약관 · 사용법 · 기록 탭에 나옴
    DEVELOPERS: ['엄태원', '김건우', '박준석'],          // 만든 사람 — 첫 화면 · 어떻게 만드나요 · 기록 탭 · index.html(정적 소개 · meta author)
    INTERVALS: [1, 3, 7, 14, 30],    // Leitner 상자 1~5 복습 간격(일)
    MASTERED_BOX: 4,
    STORAGE_KEY: 'speakloop.state.v1',
    AUDIO_KEY: 'speakloop.audio.v1',
    AUDIO_CACHE: 'speakloop-audio-v1'
  };

  /* ---------- 저장소 (localStorage 실패 시 메모리) ---------- */
  var store = SL.store = (function () {
    var ok = false, mem = {};
    try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); ok = true; } catch (e) { ok = false; }
    return {
      ok: function () { return ok; },
      get: function (k) { try { var r = ok ? localStorage.getItem(k) : mem[k]; return r == null ? null : JSON.parse(r); } catch (e) { return null; } },
      set: function (k, v) { var s = JSON.stringify(v); mem[k] = s; if (ok) try { localStorage.setItem(k, s); } catch (e) { /* 용량 초과 등 */ } },
      remove: function (k) { delete mem[k]; if (ok) try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } }
    };
  })();

  /* ---------- 날짜 ---------- */
  function dayStr(d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function parseDay(s) { var p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  SL.today = function () { return dayStr(new Date()); };
  SL.addDays = function (s, n) { var d = parseDay(s); d.setDate(d.getDate() + n); return dayStr(d); };
  SL.diffDays = function (a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); };
  SL.fmtDate = function (s) { var d = parseDay(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + '일월화수목금토'[d.getDay()] + ')'; };
  SL.fmtTime = function (sec) { sec = Math.max(0, sec || 0); var m = Math.floor(sec / 60), s = Math.floor(sec % 60); return m + ':' + String(s).padStart(2, '0'); };

  /* ---------- DOM ---------- */
  SL.$ = function (sel, root) { return (root || document).querySelector(sel); };
  SL.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  SL.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  SL.shuffle = function (a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  SL.cleanWord = function (w) { return String(w || '').replace(/[’‘]/g, "'").toLowerCase().replace(/[^a-z']/g, '').replace(/^'+|'+$/g, ''); };

  var toastTimer = null;
  SL.toast = function (msg, ms) {
    var t = SL.$('#toast'); if (!t) return;
    t.textContent = msg; t.hidden = false;
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, ms || 2200);
  };
  var sheetClose = null;
  SL.openSheet = function (html, onBind, onClose) {
    var sh = SL.$('#sheet'), bd = SL.$('#sheet-backdrop');
    if (sheetClose) { var f = sheetClose; sheetClose = null; f(); }
    sh.innerHTML = '<div class="grab"></div><button class="sheet-x" aria-label="닫기">✕</button>' + html;
    sh.hidden = false; bd.hidden = false; sh.scrollTop = 0;
    SL.$('.sheet-x', sh).onclick = SL.closeSheet;
    sheetClose = onClose || null;
    if (onBind) onBind(sh);
  };
  SL.closeSheet = function () {
    SL.$('#sheet').hidden = true; SL.$('#sheet-backdrop').hidden = true;
    if (SL.Clip) SL.Clip.stop();
    if (SL.Voice) SL.Voice.stop();
    if (sheetClose) { var f = sheetClose; sheetClose = null; f(); }
  };

  /* ---------- 진도 상태 ----------
     state.items[id] = { b: 상자, d: 다음 복습일, n: 처음 날, s: 횟수, c: 좋음, w: 다시, l: 마지막 날 }
     state.days[날짜] = { n: 새 항목, r: 복습, a: 연습 횟수, rec: 녹음 수, mp: 최소대립쌍 문제 수 }
     state.mp[패턴] = { a: 문제 수, c: 정답 수 }
  */
  function defaultState() {
    return { v: 1, items: {}, days: {}, mp: {}, streak: { cur: 0, best: 0, last: null }, hidden: {},
      settings: { dailyNew: 10, sfx: true, sr: true, region: 'ca' } };
  }
  function loadState() {
    var base = defaultState(), s = store.get(CONFIG.STORAGE_KEY);
    if (!s || typeof s !== 'object') return base;
    var out = Object.assign(base, s);
    out.settings = Object.assign(defaultState().settings, s.settings || {});
    ['items', 'days', 'mp', 'hidden'].forEach(function (k) { if (!out[k] || typeof out[k] !== 'object') out[k] = {}; });
    return out;
  }
  var state = SL.state = loadState();
  SL.save = function () { store.set(CONFIG.STORAGE_KEY, state); };
  SL.dayRec = function (day) { return state.days[day] || (state.days[day] = { n: 0, r: 0, a: 0, rec: 0, mp: 0 }); };

  function touchStreak() {
    var t = SL.today(), st = state.streak;
    if (st.last === t) return;
    st.cur = (st.last && SL.diffDays(st.last, t) === 1) ? st.cur + 1 : 1;
    st.best = Math.max(st.best, st.cur); st.last = t;
  }
  SL.currentStreak = function () {
    var st = state.streak; if (!st.last) return 0;
    return SL.diffDays(st.last, SL.today()) <= 1 ? st.cur : 0;
  };

  /* grade: 2 = 좋음(다음 상자), 1 = 애매(같은 상자, 내일 다시), 0 = 다시(상자 1) */
  SL.grade = function (id, grade) {
    var t = SL.today(), d = SL.dayRec(t);
    touchStreak(); d.a++;
    var rec = state.items[id], ev = { introduced: false, mastered: false };
    if (!rec) {
      rec = state.items[id] = { b: 1, d: SL.addDays(t, grade === 2 ? CONFIG.INTERVALS[0] : 1), n: t, s: 0, c: 0, w: 0 };
      d.n++; ev.introduced = true;
      if (grade === 2) { rec.b = 2; rec.d = SL.addDays(t, CONFIG.INTERVALS[1]); }
    } else {
      var due = rec.d <= t;
      if (due && rec.rd !== t) { d.r++; rec.rd = t; }
      if (grade === 2 && due) rec.b = Math.min(rec.b + 1, CONFIG.INTERVALS.length);
      else if (grade === 0) rec.b = 1;
      rec.d = SL.addDays(t, grade === 1 ? 1 : CONFIG.INTERVALS[rec.b - 1]);
    }
    rec.s++; if (grade === 2) rec.c++; if (grade === 0) rec.w++;
    rec.l = t;
    if (rec.b >= CONFIG.MASTERED_BOX && !rec.m) { rec.m = t; ev.mastered = true; }
    SL.save();
    return ev;
  };
  SL.statusOf = function (id) {
    var r = state.items[id];
    if (!r) return 'new';
    if (r.b >= CONFIG.MASTERED_BOX) return 'mastered';
    return 'learning';
  };

  /* ---------- 효과음 (Web Audio 합성, 파일 없음) ---------- */
  SL.Sfx = (function () {
    var ctx = null, master = null;
    function ensure() {
      if (ctx) { if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(function () {}); return ctx; }
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
      master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination); return ctx;
    }
    function midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }
    function tone(f, t0, dur, gain, type) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
    }
    function ready() { return state.settings.sfx && ensure() && ctx.state !== 'closed'; }
    return {
      unlock: function () { ensure(); },
      good: function () { if (!ready()) return; var t = ctx.currentTime + 0.01; [84, 88, 91].forEach(function (m, i) { tone(midi(m), t + i * 0.055, 0.26, 0.15); }); },
      bad: function () { if (!ready()) return; tone(midi(55), ctx.currentTime + 0.01, 0.18, 0.2, 'triangle'); },
      done: function () { if (!ready()) return; var t = ctx.currentTime + 0.01; [72, 76, 79, 84].forEach(function (m, i) { tone(midi(m), t + i * 0.1, 0.25, 0.12, 'triangle'); }); [72, 76, 79, 84].forEach(function (m) { tone(midi(m), t + 0.45, 0.9, 0.06, 'triangle'); }); },
      start: function () { if (!ready()) return; tone(midi(88), ctx.currentTime + 0.01, 0.12, 0.1); },
      stop: function () { if (!ready()) return; tone(midi(81), ctx.currentTime + 0.01, 0.12, 0.1); }
    };
  })();

  /* ---------- 데이터 ---------- */
  var cache = {};
  function getJSON(url) {
    if (!cache[url]) cache[url] = fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(function (e) { delete cache[url]; throw e; });
    return cache[url];
  }
  SL.data = {
    lessons: function () { return getJSON('data/lessons.json').catch(function () { return []; }); },
    deck: function () { return getJSON('data/deck.json').then(function (d) { return d.items || []; }).catch(function () { return []; }); },
    transcript: function (id) { return getJSON('data/lessons/' + id + '/transcript.json'); },
    pron: function (id) { return getJSON('data/lessons/' + id + '/pron.json').catch(function () { return null; }); },
    analysis: function (id) { return getJSON('data/lessons/' + id + '/analysis.json').catch(function () { return null; }); },
    media: function (lid) { return 'media/' + lid + '.m4a'; },  // 수업 음성 주소 (계정 모드에서는 서명 URL 약속으로 바뀜)
    reset: function () { cache = {}; }  // 스튜디오에서 새 수업을 추가한 뒤 다시 읽기
  };
  /* 로그인 세션(카카오 · Google)이 이 브라우저에 있나 (또는 로그인하고 막 돌아왔나) — 있으면 account.js 가 계정 모드로 연다 */
  SL.hasAccountSession = function () {
    if (!CONFIG.SUPABASE_URL || !CONFIG.ACCOUNTS_OPEN) return false;
    if (/[?&](code|error)=/.test(location.search)) return true;
    try { return !!localStorage.getItem(CONFIG.AUTH_KEY); } catch (e) { return false; }
  };

  /* ---------- 내 PC 모드 (SpeakLoop 스튜디오) ----------
     Mac에서 pipeline/studio.py 로 연 창(localhost)에서만 업로드·발음 정밀 분석을 켠다.
     공개 사이트(GitHub Pages)와 폰에서는 같은 화면을 '내 PC에서만'으로 잠가 보여 준다.
     SL.mode: 'public'(공개 사이트 · 예시 수업) | 'account'(로그인 — 내 계정의 수업, account.js)
              | 'owner'(사이트 주인의 Mac) | 'personal'(다른 사람이 설치한 Mac — 수업은 그 Mac에만) */
  SL.local = false;
  SL.mode = 'public';
  SL.studio = null;  // api/ping 응답 { mode, settings, engine }
  SL.applySettings = function (st) {
    if (!st) return;
    CONFIG.PROGRAM_NAME = st.goal_name || '';
    CONFIG.PROGRAM_START = st.goal_date || '';
    CONFIG.LESSON_DESC = st.lesson_desc || '내 영어 수업';
  };
  /* 원격 연결 (폰 · 공개 사이트 → 내 Mac): Mac 메뉴 막대 앱의 QR(#/pair)로 받은 { url, key }.
     스튜디오 API 는 SL.Remote.url('api/…') 로 부르고 SL.Remote.headers() 를 붙인다.
     SL.local  = 스튜디오 기능(올리기 · 정밀 분석)을 쓸 수 있음 (이 Mac 창이든 원격이든)
     SL.remote = 원격으로 붙음 · SL.remoteDown = 연결 정보는 있는데 Mac 이 응답 없음(꺼짐 · 잠듦) */
  var REMOTE_KEY = 'speakloop.remote.v1';
  SL.Remote = {
    base: '', key: null,
    cfg: function () { return store.get(REMOTE_KEY); },
    save: function (c) { if (c) store.set(REMOTE_KEY, c); else store.remove(REMOTE_KEY); },
    url: function (path) { return SL.Remote.base + path; },
    headers: function (h) { h = h || {}; if (SL.Remote.key) h.Authorization = 'Bearer ' + SL.Remote.key; return h; },
    media: function (lid) { return SL.Remote.base + 'media/' + lid + '.m4a' + (SL.Remote.key ? '?k=' + encodeURIComponent(SL.Remote.key) : ''); }
  };
  SL.remote = false;
  SL.remoteDown = false;
  SL.pingStudio = function (base, key, ms) {
    var ctl = window.AbortController ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, ms || 4000) : 0;
    return fetch(base + 'api/ping', { cache: 'no-store', headers: key ? { Authorization: 'Bearer ' + key } : {}, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (j) { clearTimeout(t); return j && j.app === 'speakloop-studio' ? j : null; });
  };
  function useStudio(j, base, key) {
    SL.local = true; SL.remote = !!key; SL.remoteDown = false;
    SL.studio = j; SL.mode = j.mode || 'owner';
    SL.Remote.base = base; SL.Remote.key = key || null;
    SL.applySettings(j.settings);
  }
  /* 원격 Mac 에 (다시) 붙기. 반환: 붙었나 */
  SL.connect = function () {
    var c = SL.Remote.cfg();
    if (!c || !c.url || !c.key) return Promise.resolve(false);
    return SL.pingStudio(c.url, c.key, 4000).then(function (j) {
      if (j) { useStudio(j, c.url, c.key); return true; }
      SL.remoteDown = true; return false;
    });
  };
  SL.localReady = (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? SL.pingStudio('', null, 3000) : Promise.resolve(null))
    // 로그인한 브라우저는 계정 모드가 우선 (폰 연결은 로그아웃하면 다시 쓰임)
    .then(function (j) { if (j) useStudio(j, '', null); else if (!SL.hasAccountSession()) return SL.connect(); })
    .then(function () {
      document.documentElement.classList.toggle('pc-mode', SL.local);
      if (SL.local && !SL.remote) document.title = 'SpeakLoop 스튜디오';
    });
  SL.PATTERNS = window.PATTERNS || [];
  SL.PAT = {}; SL.PATTERNS.forEach(function (p) { SL.PAT[p.id] = p; });
  SL.patName = function (id) { return (SL.PAT[id] && SL.PAT[id].name) || id; };

  /* 여러 수업의 패턴 집계: { pat: { n, err, rate, perLesson: [[date, rate], ...] } } */
  SL.aggregatePatterns = function (lessons, lastN) {
    var ls = lessons.filter(function (l) { return (l.warn || []).indexOf('me_quiet') < 0; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var recent = lastN ? ls.slice(-lastN) : ls, out = {};
    ls.forEach(function (l) {
      Object.keys(l.pats || {}).forEach(function (k) {
        var o = out[k] || (out[k] = { n: 0, err: 0, rate: 0, perLesson: [] });
        var v = l.pats[k];
        o.perLesson.push([l.date, v[0] ? v[1] / v[0] : 0, v[0]]);
        if (recent.indexOf(l) >= 0) { o.n += v[0]; o.err += v[1]; }
      });
    });
    Object.keys(out).forEach(function (k) { out[k].rate = out[k].n ? out[k].err / out[k].n : 0; });
    return out;
  };
})(window.SL);
