/* 시험용 가짜 supabase-js: 메모리(localStorage 'fakedb') 위에서 SQL 의 RLS · RPC 규칙을 흉내 낸다 */
(function () {
  var UID = 'u1';
  function load() {
    var raw = localStorage.getItem('fakedb');
    if (!raw) { raw = JSON.stringify(window.__FAKEDB_INIT); localStorage.setItem('fakedb', raw); }
    return JSON.parse(raw);
  }
  function save(db) { localStorage.setItem('fakedb', JSON.stringify(db)); }
  window.__fakedb = { load: load, save: save };
  function err(m, code) { return { data: null, error: { message: m, code: code || 'P0001' } }; }
  function mine(t, r) { return t === 'profiles' ? r.id === UID : t === 'service_config' ? true : r.user_id === UID; }

  function Q(t) { this.t = t; this.f = []; this.ord = []; this.lim = null; this.one = null; this.cols = '*'; }
  Q.prototype.select = function (c) { this.cols = c || '*'; return this; };
  Q.prototype.eq = function (k, v) { this.f.push(function (r) { return String(r[k]) === String(v); }); return this; };
  Q.prototype.neq = function (k, v) { this.f.push(function (r) { return String(r[k]) !== String(v); }); return this; };
  Q.prototype.in = function (k, a) { this.f.push(function (r) { return a.indexOf(r[k]) >= 0; }); return this; };
  Q.prototype.order = function (k, o) { this.ord.push([k, !(o && o.ascending === false)]); return this; };
  Q.prototype.limit = function (n) { this.lim = n; return this; };
  Q.prototype.maybeSingle = function () { this.one = 'maybe'; return this; };
  Q.prototype.single = function () { this.one = 'single'; return this; };
  Q.prototype.run = function () {
    window.__calls = (window.__calls || 0) + 1;
    var db = load(), t = this.t, rows = (db[t] || []).filter(function (r) { return mine(t, r); });
    this.f.forEach(function (f) { rows = rows.filter(f); });
    var ord = this.ord.slice().reverse();
    ord.forEach(function (o) { rows.sort(function (a, b) { var x = a[o[0]], y = b[o[0]]; return (x < y ? -1 : x > y ? 1 : 0) * (o[1] ? 1 : -1); }); });
    if (this.lim != null) rows = rows.slice(0, this.lim);
    if (this.cols !== '*') {
      var cs = this.cols.split(',').map(function (c) { return c.trim(); });
      rows = rows.map(function (r) { var o = {}; cs.forEach(function (c) { o[c] = r[c] === undefined ? null : r[c]; }); return o; });
    }
    rows = JSON.parse(JSON.stringify(rows));
    if (this.one) {
      if (rows.length > 1) return err('multiple rows');
      if (!rows.length) return this.one === 'single' ? err('no rows', 'PGRST116') : { data: null, error: null };
      return { data: rows[0], error: null };
    }
    return { data: rows, error: null };
  };
  Q.prototype.then = function (res, rej) { var self = this; return new Promise(function (r) { setTimeout(function () { r(self.run()); }, 15); }).then(res, rej); };

  var RPC = {
    my_status: function (db) {
      var month = new Date().toISOString().slice(0, 7);
      var used = db.jobs.filter(function (j) { return j.user_id === UID && j.kind !== 'report' && j.created_at.slice(0, 7) === month && ['queued', 'running', 'need_speaker', 'done', 'uploading'].indexOf(j.status) >= 0; }).length;
      var k = (db.api_keys || {})[UID];
      return { open: true, limit: 4, used: used, max_mb: 50, full: false, terms: db.terms, waiting: db.jobs.filter(function (j) { return j.status === 'queued' || j.status === 'running'; }).length, worker: db.worker,
        key: k ? 'sk-ant-…' + k.slice(-4) : null };
    },
    start_account: function (db, a) {
      if (a.p_terms !== db.terms) throw 'terms_mismatch';
      var p = db.profiles.filter(function (x) { return x.id === UID; })[0];
      p.agreed_at = new Date().toISOString(); p.agreed_version = a.p_terms;
      if (!p.sample_added && db.app_sample) {
        var s = db.app_sample;
        db.lessons.push({ user_id: UID, id: s.lesson_id, date: s.lesson_date, kind: 'audio', is_sample: true, summary: s.summary, transcript: s.transcript, pron: s.pron, analysis: s.analysis, audio_path: s.audio_path, created_at: new Date().toISOString() });
        p.sample_added = true; p.deck = s.deck;
      }
      return { ok: true };
    },
    save_settings: function (db, a) {
      var out = {};
      ['goal_name', 'goal_date', 'lesson_desc', 'level'].forEach(function (k) { out[k] = String(a.p[k] || '').trim().slice(0, 40); });
      if (out.goal_date && !/^20\d{2}-\d{2}-\d{2}$/.test(out.goal_date)) throw 'bad_date';
      db.profiles.filter(function (x) { return x.id === UID; })[0].settings = out;
      return out;
    },
    save_progress: function (db, a) {
      var p = db.profiles.filter(function (x) { return x.id === UID; })[0];
      if (p.progress_rev !== a.p_rev) throw 'conflict';
      p.progress = a.p_state; p.progress_rev += 1; return p.progress_rev;
    },
    request_upload: function (db, a) {
      var p = db.profiles.filter(function (x) { return x.id === UID; })[0];
      if (!p.agreed_at) throw 'need_agree';
      var st = RPC.my_status(db);
      if (st.used >= st.limit) throw 'quota';
      if (a.p_size > 50 * 1048576) throw 'too_big';
      var ext = (/\.([A-Za-z0-9]{1,5})$/.exec(a.p_name) || [])[1];
      if (!ext) throw 'bad_type';
      var model = a.p_model == null ? 'sonnet' : a.p_model;
      if (['haiku', 'sonnet', 'opus'].indexOf(model) < 0) throw 'bad_model';
      var jid = 'j' + Math.random().toString(16).slice(2, 10), lid = a.p_date + '-' + Math.random().toString(16).slice(2, 6);
      var path = UID + '/' + jid + '/source.' + ext.toLowerCase();
      db.jobs.push({ id: jid, user_id: UID, lesson_id: lid, date: a.p_date, kind: a.p_kind, file_name: a.p_name, file_path: path, file_size: a.p_size, model: model, report: !!(db.api_keys || {})[UID], status: 'uploading', step: null, steps_done: [], speaker: null, speaker_answer: null, error: null, log: [], result: null, created_at: new Date().toISOString() });
      return { job: jid, lesson_id: lid, path: path };
    },
    save_api_key: function (db, a) {
      if (!a.p_agree) throw 'need_abroad';
      var k = String(a.p_key || '').trim();
      if (!/^sk-ant-[A-Za-z0-9_-]{20,250}$/.test(k)) throw 'bad_key';
      db.api_keys = db.api_keys || {}; db.api_keys[UID] = k;
      return 'sk-ant-…' + k.slice(-4);
    },
    delete_api_key: function (db) { if (db.api_keys) delete db.api_keys[UID]; },
    request_report: function (db, a) {
      if (!(db.api_keys || {})[UID]) throw 'need_key';
      if (['haiku', 'sonnet', 'opus'].indexOf(a.p_model) < 0) throw 'bad_model';
      var l = db.lessons.filter(function (x) { return x.user_id === UID && x.id === a.p_lesson; })[0];
      if (!l) throw 'not_found';
      if (l.is_sample) throw 'bad_state';
      if (db.jobs.some(function (j) { return j.lesson_id === a.p_lesson && ['uploading', 'queued', 'running', 'need_speaker'].indexOf(j.status) >= 0; })) throw 'busy';
      var jid = 'r' + Math.random().toString(16).slice(2, 10);
      db.jobs.push({ id: jid, user_id: UID, lesson_id: a.p_lesson, date: l.date, kind: 'report', file_name: '리포트 쓰기', file_path: '', file_size: 0, model: a.p_model, report: true, status: 'queued', step: null, steps_done: [], speaker: null, speaker_answer: null, error: null, log: [], result: null, created_at: new Date().toISOString() });
      return jid;
    },
    submit_job: function (db, a) {
      var j = db.jobs.filter(function (x) { return x.id === a.p_job && x.user_id === UID; })[0];
      if (!j || j.status !== 'uploading') throw 'bad_state';
      j.status = 'queued';
    },
    answer_speaker: function (db, a) {
      var j = db.jobs.filter(function (x) { return x.id === a.p_job && x.user_id === UID; })[0];
      if (!j || j.status !== 'need_speaker') throw 'bad_state';
      j.speaker_answer = a.p_answer; j.status = 'queued';
    },
    retry_job: function (db, a) { var j = db.jobs.filter(function (x) { return x.id === a.p_job; })[0]; if (!j || j.status !== 'error') throw 'bad_state'; j.status = 'queued'; j.error = null; },
    cancel_job: function (db, a) { var j = db.jobs.filter(function (x) { return x.id === a.p_job; })[0]; if (!j || ['uploading', 'queued', 'need_speaker', 'error'].indexOf(j.status) < 0) throw 'bad_state'; j.status = 'canceled'; return j.file_path; },
    delete_lesson: function (db, a) {
      var i = db.lessons.findIndex(function (l) { return l.user_id === UID && l.id === a.p_id; });
      if (i < 0) throw 'not_found';
      var path = db.lessons[i].audio_path; db.lessons.splice(i, 1);
      var p = db.profiles.filter(function (x) { return x.id === UID; })[0];
      p.deck = p.deck.filter(function (it) { return it.kind === 'word' || it.lid !== a.p_id; });
      return path && path.indexOf('site:') === 0 ? null : path;
    },
    delete_account: function (db) {
      db.profiles = db.profiles.filter(function (x) { return x.id !== UID; });
      db.lessons = db.lessons.filter(function (x) { return x.user_id !== UID; });
      db.jobs = db.jobs.filter(function (x) { return x.user_id !== UID; });
      db.deleted = true;
    }
  };

  function client() {
    return {
      from: function (t) { return new Q(t); },
      rpc: function (name, args) {
        return new Promise(function (r) { setTimeout(r, 15); }).then(function () {
          var db = load();
          (window.__rpc = window.__rpc || []).push(name);
          try { var out = RPC[name](db, args || {}); save(db); return { data: out === undefined ? null : out, error: null }; }
          catch (e) { return err(String(e), e === 'conflict' ? '40001' : 'P0001'); }
        });
      },
      storage: {
        from: function (b) {
          return {
            createSignedUrl: function (path) { return Promise.resolve({ data: { signedUrl: location.origin + '/media/2026-11-20.m4a?signed=' + encodeURIComponent(b + '/' + path) }, error: null }); },
            remove: function (paths) { (window.__removed = window.__removed || []).push.apply(window.__removed, paths.map(function (p) { return b + '/' + p; })); return Promise.resolve({ data: [], error: null }); }
          };
        }
      },
      auth: {
        getSession: getSession,
        refreshSession: getSession,
        // 계정 연결 (설정 → 로그인 방법): 붙은 방법은 localStorage 'fake.providers'
        getUserIdentities: function () {
          return Promise.resolve({ data: { identities: provs().map(function (p, i) {
            return { identity_id: 'iid-' + p, id: p + '-sub', provider: p, identity_data: { email: 'tester@' + (p === 'google' ? 'gmail.com' : 'kakao.test') },
              last_sign_in_at: '2026-12-1' + i + 'T00:00:00Z' };
          }) }, error: null });
        },
        linkIdentity: function (o) {
          window.__link = o;
          if (localStorage.getItem('fake.linkOff')) return Promise.resolve({ data: null, error: { code: 'manual_linking_disabled', message: 'Manual linking is disabled' } });
          return Promise.resolve({ data: { provider: o.provider, url: 'https://fake.oauth.test/' + o.provider }, error: null });   // 진짜는 여기서 그 화면으로 이동
        },
        unlinkIdentity: function (idt) {
          var ps = provs();
          if (ps.length < 2) return Promise.resolve({ data: null, error: { code: 'single_identity_not_deletable', message: 'User must have at least 1 identity after unlinking' } });
          localStorage.setItem('fake.providers', JSON.stringify(ps.filter(function (p) { return p !== idt.provider; })));
          window.__unlinked = idt.identity_id;
          return Promise.resolve({ data: {}, error: null });
        },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signInWithOAuth: function (o) { window.__oauth = o; return Promise.resolve({ data: {}, error: null }); },
        signOut: function () { localStorage.removeItem('speakloop.auth'); return Promise.resolve({ error: null }); }
      }
    };
  }
  function provs() { return JSON.parse(localStorage.getItem('fake.providers') || '["kakao"]'); }
  function getSession() {
    var on = localStorage.getItem('speakloop.auth');
    if (/[?&]code=/.test(location.search)) { localStorage.setItem('speakloop.auth', '1'); on = '1'; history.replaceState(null, '', location.pathname + location.hash); }
    // 예전 supabase-js 처럼 ?error= 를 보면 세션을 지운다 (가장 나쁜 경우: 계정 연결 실패 · 취소 뒤에도 로그인이 남는지 시험)
    if (/[?&]error=/.test(location.search)) { localStorage.removeItem('speakloop.auth'); on = null; }
    return Promise.resolve({ data: { session: on ? { user: { id: UID, user_metadata: { name: '테스터' }, app_metadata: { provider: provs()[0], providers: provs() } }, access_token: 'tok' } : null }, error: null });
  }
  window.supabase = { createClient: function (url, key, opts) { window.__clientOpts = { url: url, key: key, opts: opts }; return client(); } };
})();
