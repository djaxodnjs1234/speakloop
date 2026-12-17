/* =========================================================
   remote.js — 폰 · 공개 사이트에서 내 Mac 쓰기 + 진도 맞추기
   - SL.Sync           : 진도 · 내 녹음을 Mac(스튜디오, pipeline/sync.py)과 맞춘다.
                         Mac 이 꺼져 있으면 이 기기에 두었다가 다음에 붙을 때 합친다.
   - SL.RemoteUI.connectScreen : #/connect — Mac에서는 Tailscale · 바깥 연결 준비, 폰에서는 연결 상태
   - SL.RemoteUI.pairScreen    : #/pair?u=…&k=… — Mac 메뉴 막대 앱 QR 로 연 링크. 연결 정보를 이 브라우저에 저장
   연결 정보 · 주소 · 열쇠는 core.js 의 SL.Remote.
   ========================================================= */
(function (SL) {
  'use strict';
  var $ = SL.$, $$ = SL.$$, esc = SL.esc;

  function call(path, opts) {
    opts = opts || {};
    opts.headers = SL.Remote.headers(opts.headers);
    return fetch(SL.Remote.url('api/' + path), opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; });
    });
  }

  /* ---------------- 진도 맞추기 ---------------- */
  SL.Sync = (function () {
    var timer = 0, running = null, again = false, saveLocal = SL.save;
    var KEYS = ['items', 'days', 'mp', 'hidden', 'streak', 'welcomed'];
    function n(x) { return typeof x === 'number' ? x : 0; }
    function pick(s) { var o = {}; KEYS.forEach(function (k) { if (s && s[k] !== undefined) o[k] = s[k]; }); o.v = 1; return o; }
    function stable(o) {
      if (o === null || typeof o !== 'object') return JSON.stringify(o);
      if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']';
      return '{' + Object.keys(o).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(o[k]); }).join(',') + '}';
    }
    function each(a, b, f) { var out = {}; Object.keys(Object.assign({}, a, b)).forEach(function (k) { out[k] = f(a && a[k], b && b[k]); }); return out; }
    /* 두 기기의 진도 합치기 — 어느 쪽에서 했든 잃지 않게 (같은 날 두 기기에서 한 횟수는 큰 쪽) */
    function merge(a, b) {
      if (!b) return pick(a);
      if (!a) return pick(b);
      var out = pick(a);
      out.items = each(a.items, b.items, function (x, y) {
        if (!x || !y) return x || y;
        if (n(x.s) !== n(y.s)) return n(x.s) > n(y.s) ? x : y;   // 더 많이 연습한 기록
        return (x.l || '') >= (y.l || '') ? x : y;
      });
      out.days = each(a.days, b.days, function (x, y) {
        if (!x || !y) return x || y;
        return each(x, y, function (p, q) { return Math.max(n(p), n(q)); });
      });
      out.mp = each(a.mp, b.mp, function (x, y) { if (!x || !y) return x || y; return n(x.a) >= n(y.a) ? x : y; });
      out.hidden = Object.assign({}, b.hidden, a.hidden);
      var sa = a.streak || {}, sb = b.streak || {};
      var late = (sa.last || '') >= (sb.last || '') ? sa : sb;
      out.streak = { cur: n(late.cur), best: Math.max(n(sa.best), n(sb.best)), last: late.last || null };
      out.welcomed = !!(a.welcomed || b.welcomed);
      return out;
    }
    function apply(m) {  // SL.state 를 제자리에서 바꿈 (기기별 settings 는 그대로)
      var s = SL.state;
      ['items', 'days', 'mp', 'hidden', 'streak'].forEach(function (k) { s[k] = m[k] || s[k]; });
      if (m.welcomed) s.welcomed = true;
      saveLocal();
    }
    function takes(srv) {
      var srvKey = {}; (srv || []).forEach(function (x) { srvKey[x.item + '|' + x.t] = x; });
      return SL.Takes.all().then(function (mine) {
        var have = {}; mine.forEach(function (t) { have[t.item + '|' + t.t] = 1; });
        var up = mine.filter(function (t) { return t.blob && !srvKey[t.item + '|' + t.t]; });
        var down = (srv || []).filter(function (x) { return !have[x.item + '|' + x.t]; });
        var chain = Promise.resolve();
        up.forEach(function (t) {
          chain = chain.then(function () {
            var q = 'takes?item=' + encodeURIComponent(t.item) + '&t=' + t.t + '&day=' + encodeURIComponent(t.day || SL.today()) + '&dur=' + n(t.dur);
            return call(q, { method: 'PUT', headers: { 'Content-Type': t.blob.type || 'application/octet-stream' }, body: t.blob });
          });
        });
        return chain.then(function () {
          return Promise.all(down.map(function (x) {
            return fetch(SL.Remote.url('api/takes/' + x.file), { headers: SL.Remote.headers() })
              .then(function (r) { return r.ok ? r.blob() : null; }).catch(function () { return null; })
              .then(function (b) { return b && { item: x.item, t: x.t, day: x.day, dur: x.dur, blob: new Blob([b], { type: x.type }) }; });
          }));
        }).then(function (recs) {
          recs = recs.filter(Boolean);
          return recs.length ? SL.Takes.putMany(recs) : 0;
        });
      });
    }
    function once() {
      return call('sync').then(function (srv) {
        if (srv._status !== 200) throw new Error('sync');
        var before = stable(pick(SL.state)), merged = merge(SL.state, srv.state);
        apply(merged);
        var changed = stable(pick(SL.state)) !== before;
        var save = srv.state && stable(pick(srv.state)) === stable(pick(SL.state)) ? Promise.resolve({ _status: 200 })
          : call('sync', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rev: srv.rev, state: pick(SL.state) }) });
        return save.then(function (r) {
          if (r._status === 409) again = true;   // 그사이 다른 기기가 저장 → 다시 받아 합침
          return takes(srv.takes);
        }).then(function (got) {
          if (changed || got) window.dispatchEvent(new Event('sl-synced'));
          return true;
        });
      });
    }
    function run() {
      if (!SL.local) return Promise.resolve(false);
      if (running) { again = true; return running; }
      running = once().catch(function () { return false; }).then(function (r) {
        running = null;
        if (again) { again = false; return run(); }
        return r;
      });
      return running;
    }
    function soon() { clearTimeout(timer); timer = setTimeout(run, 3000); }
    // 진도가 바뀌거나 녹음이 생기면 잠시 뒤 맞춘다
    SL.save = function () { saveLocal(); soon(); };
    var addTake = SL.Takes.add;
    SL.Takes.add = function () { return addTake.apply(null, arguments).then(function (r) { soon(); return r; }); };
    return { run: run, soon: soon, merge: merge };
  })();

  /* 다시 연결 (잠금 안내의 ↻ 버튼 · 앱으로 돌아왔을 때) */
  function reconnect(show) {
    return SL.connect().then(function (ok) {
      if (show) SL.toast(ok ? '✓ Mac에 연결됐어요' : '아직 Mac에 연결되지 않아요. Mac의 SpeakLoop가 켜져 있는지 확인해 주세요.', 3000);
      if (ok) { document.documentElement.classList.add('pc-mode'); SL.Sync.run(); if (SL.route) SL.route(); }
      return ok;
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-reconnect]');
    if (b) { e.preventDefault(); b.disabled = true; reconnect(true).then(function () { b.disabled = false; }); }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    if (SL.remoteDown) reconnect(false); else SL.Sync.run();
  });
  SL.localReady.then(function () { SL.Sync.run(); });

  /* ---------------- 화면 ---------------- */
  var UI = SL.RemoteUI = {};
  function ok(v, yes, no) { return v ? '<span class="chk ok">✓ ' + (yes || '준비됨') + '</span>' : '<span class="chk no">✗ ' + (no || '아직') + '</span>'; }
  function host(u) { try { return new URL(u).host; } catch (e) { return u || ''; } }

  /* #/connect */
  UI.connectScreen = function (view) {
    var head = '<header class="page-h"><a class="icon-btn" href="#/settings">←</a><h1>📱 내 Mac과 연결</h1>' +
      '<p class="muted">연결하면 폰 · 다른 브라우저의 웹에서도 수업 녹음 올리기와 정밀 발음 분석이 되고, 진도와 내 녹음이 Mac과 똑같이 맞춰져요. Mac이 켜져 있을 때만 돼요.</p></header>';
    var c = SL.Remote.cfg();
    if (SL.remote) {
      view.innerHTML = head + '<section class="card"><p class="good-txt">✓ 내 Mac과 연결되어 있어요</p>' +
        '<p class="muted sm">' + esc(host(SL.Remote.base)) + '</p>' +
        '<div class="set-btns"><button class="btn" data-sync>↻ 지금 진도 맞추기</button><button class="btn" data-forget>이 기기 연결 끊기</button></div></section>';
      bindForget(); bindSync();
      return;
    }
    if (!SL.local) {
      view.innerHTML = head +
        (c ? '<section class="card"><p><b>Mac이 응답하지 않아요</b></p><p class="muted sm">연결한 Mac(' + esc(host(c.url)) + ')이 꺼져 있거나 잠들어 있어요. Mac에서 메뉴 막대의 SpeakLoop가 켜져 있는지 확인해 주세요.</p>' +
          '<div class="set-btns"><button class="btn primary" data-reconnect>↻ 다시 연결</button><button class="btn" data-forget>이 기기 연결 끊기</button></div></section>' : '') +
        '<section class="card"><h3>연결하는 방법</h3><ol class="inst-steps">' +
          '<li>Mac에서 화면 오른쪽 위 메뉴 막대의 <b>SpeakLoop</b> 아이콘을 눌러요.</li>' +
          '<li><b>📱 폰 연결 (QR 코드)</b>을 눌러요. 처음이면 Mac에서 연결 준비를 한 번 해요.</li>' +
          '<li>뜬 QR 코드를 이 폰 카메라로 찍으면 끝이에요.</li></ol>' +
          '<p class="muted sm">Mac에 SpeakLoop가 없다면 <a href="#/install">설치 안내</a>를 봐 주세요.</p></section>';
      bindForget();
      return;
    }
    if (SL.mode !== 'owner') {
      view.innerHTML = head + '<section class="card"><p class="muted">폰 연결은 아직 사이트 주인 Mac에서만 돼요. 이 Mac에서는 이 창(스튜디오)에서 올리고 연습해요.</p></section>';
      return;
    }
    // 이 Mac(스튜디오 창): Tailscale 준비 → 바깥 연결 켜기 → QR
    view.innerHTML = head + '<p class="muted">확인하는 중…</p>';
    var approve = null;
    load(false);
    function load(net) {
      call('remote' + (net ? '?net=1' : '')).then(draw).catch(function () { view.innerHTML = head + '<p class="red">스튜디오에 연결하지 못했어요.</p>'; });
    }
    function draw(st) {
      if (!view.isConnected || !/^#\/connect/.test(location.hash)) return;
      var ts = st.tailscale || {}, running = ts.state === 'Running';
      view.innerHTML = head +
        '<section class="card"><h3>① Tailscale 설치 ' + ok(ts.installed, '설치됨', '설치 안 됨') + '</h3>' +
          '<p class="muted sm">폰이 집 밖에서도 이 Mac을 찾아오게 해 주는 무료 연결 프로그램이에요(개인 무료 요금제). 설치할 때 Mac 비밀번호를 한 번 물어요.</p>' +
          (ts.installed ? '' : '<button class="btn primary" data-app="install">설치 (터미널 창이 열려요)</button>') + '</section>' +
        '<section class="card"><h3>② Tailscale 로그인 ' + ok(running, '로그인됨', ts.installed ? '로그인 필요' : '') + '</h3>' +
          '<p class="muted sm">Google 계정 등으로 로그인해요. 메뉴 막대에 Tailscale 아이콘이 생겨요.</p>' +
          (ts.installed && !running ? '<button class="btn primary" data-app="open">Tailscale 열어서 로그인</button>' : '') + '</section>' +
        '<section class="card"><h3>③ 바깥 연결 켜기 ' + ok(st.funnel, '켜짐', '꺼짐') + '</h3>' +
          '<p class="muted sm">폰에서 이 Mac의 SpeakLoop에 들어올 수 있는 주소를 만들어요. 연결 열쇠가 있는 기기만 쓸 수 있어요.</p>' +
          (st.url ? '<p class="muted sm">주소: <code>' + esc(st.url) + '</code></p>' : '') +
          (approve ? '<p>처음이라 Tailscale에서 허용이 필요해요. <a class="btn sm primary" href="' + esc(approve) + '" target="_blank" rel="noopener">Tailscale에서 허용하기 →</a> 허용한 뒤 [켜기]를 한 번 더 눌러 주세요.</p>' : '') +
          (running ? '<div class="set-btns">' + (st.funnel ? '<button class="btn" data-off>끄기</button><button class="btn" data-test>바깥에서 들어와지는지 확인</button>' : '<button class="btn primary" data-on>켜기</button>') + '</div><div class="muted sm" data-msg></div>' : '') +
        '</section>' +
        '<section class="card"><h3>④ 폰 연결 ' + ok(!!st.pair, 'QR 준비됨', '') + '</h3>' +
          (st.pair ? '<p>Mac 메뉴 막대의 <b>SpeakLoop → 📱 폰 연결 (QR 코드)</b>를 누르면 QR이 떠요. 폰 카메라로 찍으세요.</p>' +
            '<div class="set-btns"><button class="btn" data-copy>링크 복사 (카톡 나에게 보내기용)</button><a class="btn" href="' + esc(st.pair) + '">이 Mac 브라우저도 웹 주소로 쓰기</a></div>' +
            '<p class="muted sm">연결 링크에는 열쇠가 들어 있어요. 다른 사람에게 보내지 마세요. 잃어버렸다면 아래 [새 열쇠]로 바꾸면 예전 연결이 모두 끊겨요.</p>' +
            '<button class="btn sm" data-newkey>새 열쇠 (모든 기기 연결 끊기)</button>'
            : '<p class="muted sm">①~③을 마치면 여기 연결 링크가 생겨요.</p>') +
        '</section>' +
        '<button class="btn" data-reload>↻ 상태 다시 확인</button>';
      var msg = $('[data-msg]', view);
      $('[data-reload]', view).onclick = function () { approve = null; load(false); };
      $$('[data-app]', view).forEach(function (b) {
        b.onclick = function () { call('remote/app?do=' + b.getAttribute('data-app'), { method: 'POST' }).then(function () { SL.toast('끝낸 뒤 [↻ 상태 다시 확인]을 눌러 주세요', 3500); }); };
      });
      var on = $('[data-on]', view);
      if (on) on.onclick = function () {
        on.disabled = true; msg.textContent = '켜는 중… (최대 15초)';
        call('remote/on', { method: 'POST' }).then(function (r) { approve = r.approve_url || null; if (!r.ok && !approve) SL.toast('켜지 못했어요: ' + (r.output || []).join(' ').slice(-120), 5000); load(false); });
      };
      var off = $('[data-off]', view);
      if (off) off.onclick = function () { if (confirm('바깥 연결을 끌까요? 폰에서 올리기 · 정밀 분석이 안 돼요.')) call('remote/off', { method: 'POST' }).then(function () { load(false); }); };
      var test = $('[data-test]', view);
      if (test) test.onclick = function () {
        test.disabled = true; msg.textContent = '확인하는 중…';
        call('remote?net=1').then(function (s) {
          test.disabled = false;
          msg.innerHTML = s.reachable ? '<span class="good-txt">✓ 바깥에서 들어와져요</span>' : '<span class="red">아직 안 들어와져요. 처음 켠 뒤에는 10분쯤 걸릴 수 있어요.</span>';
        });
      };
      var copy = $('[data-copy]', view);
      if (copy) copy.onclick = function () {
        if (navigator.clipboard) navigator.clipboard.writeText(st.pair).then(function () { SL.toast('복사했어요'); });
      };
      var nk = $('[data-newkey]', view);
      if (nk) nk.onclick = function () { if (confirm('새 열쇠를 만들까요? 지금 연결된 폰 · 브라우저는 다시 QR로 연결해야 해요.')) call('remote/newkey', { method: 'POST' }).then(function () { load(false); SL.toast('새 열쇠를 만들었어요'); }); };
    }
  };
  function bindForget() {
    var f = $('[data-forget]');
    if (f) f.onclick = function () { if (confirm('이 기기의 Mac 연결을 끊을까요? 다시 쓰려면 QR로 연결해야 해요.')) { SL.Remote.save(null); location.hash = '#/home'; location.reload(); } };
  }
  function bindSync() {
    var b = $('[data-sync]');
    if (b) b.onclick = function () { b.disabled = true; SL.Sync.run().then(function (r) { b.disabled = false; SL.toast(r ? '✓ 맞췄어요' : '맞추지 못했어요', 2500); }); };
  }

  /* #/pair?u=…&k=… */
  UI.pairScreen = function (view, q) {
    var p = {};
    (q || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
    var url = p.u || '', key = p.k || '';
    var head = '<header class="page-h"><h1>📱 내 Mac과 연결</h1></header>';
    var okUrl = /^https:\/\/[a-z0-9.-]+\/$/i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/$/.test(url);
    if (!okUrl || !/^[A-Za-z0-9_-]{16,}$/.test(key)) {
      view.innerHTML = head + '<section class="card"><p class="red">연결 링크가 올바르지 않아요.</p><p class="muted sm">Mac 메뉴 막대의 SpeakLoop → 📱 폰 연결에서 QR을 다시 찍어 주세요.</p></section>';
      return;
    }
    if (SL.Mic.env.kakao) {  // 카톡 안 브라우저에 저장하면 Chrome · 홈 화면 앱에서는 연결이 안 보인다
      view.innerHTML = head + '<section class="card">' + '<p>카카오톡 안에서 열었어요. 연결은 <b>' + (SL.Mic.env.ios ? 'Safari' : 'Chrome') + '</b>에서 해야 다음에도 유지돼요.</p>' +
        '<a class="btn primary" href="kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) + '">' + (SL.Mic.env.ios ? 'Safari' : 'Chrome') + '로 열기</a>' +
        '<p class="muted sm">버튼이 안 되면: <b>⋮</b> → <b>다른 브라우저로 열기</b></p></section>';
      return;
    }
    SL.Remote.save({ url: url, key: key, at: SL.today() });
    history.replaceState(null, '', location.pathname + '#/connect');  // 열쇠를 주소창에 남기지 않음
    view.innerHTML = head + '<section class="card"><p>연결하는 중…</p></section>';
    reconnect(false).then(function (okc) {
      view.innerHTML = head + '<section class="card">' + (okc
        ? '<p class="good-txt">✓ 연결됐어요!</p><p class="muted sm">이제 이 기기의 웹에서도 수업 녹음 올리기와 정밀 발음 분석이 돼요. 진도와 내 녹음도 Mac과 맞춰져요. Mac이 꺼져 있을 때는 그 두 가지만 잠시 멈춰요.</p>'
        : '<p><b>연결 정보는 저장했어요.</b></p><p class="muted sm">지금은 Mac이 응답하지 않아요. Mac의 SpeakLoop가 켜지면 자동으로 연결돼요.</p>') +
        '<a class="btn primary" href="#/home">홈으로</a></section>';
    });
  };
})(window.SL);
