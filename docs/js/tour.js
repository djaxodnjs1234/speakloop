/* =========================================================
   SpeakLoop — tour.js : 로그인 전 '1분 둘러보기' (SL.Tour)
   예시 수업의 실제 화면을 차례로 옮겨 다니며 한 곳씩 밝히고 짧게 설명한다.
   - 시작: [data-tour] 버튼(첫 화면 #/intro · 미리 보기 막대 · 사용법) 또는 #/tour
   - 단계마다 STEP_MS 가 지나면 다음으로. ⏸ 멈춤 · 다음 › · ✕(끝내기) · 키보드 ← → Esc
   - 마지막: 로그인(카카오 · Google) · 다시 보기 · 직접 둘러보기
   - 둘러보는 중에 사용자가 주소를 바꾸면(뒤로 가기 등) 조용히 끝낸다.
   ========================================================= */
(function (SL) {
  'use strict';
  var $ = SL.$, esc = SL.esc;
  var T = SL.Tour = {};
  var STEP_MS = 7000;

  function lid() { return SL.DEMO_LESSON || '2026-11-20'; }

  // go: 보여 줄 주소 · el(): 밝힐 곳(요소 또는 요소 배열, 없으면 null) · t: 제목 · d: 설명(HTML) · act: 버튼 하나(선택)
  T.steps = function () {
    var L = lid();
    return [
      { go: '#/lessons',
        el: function () { return $('#view .lesson-row[href="#/lesson/' + L + '"]') || $('#view .lesson-row'); },
        t: '수업을 올리면', d: '수업 녹음이나 줌 · 카톡 대화 파일을 올리면 이렇게 수업이 하나씩 쌓여요.' },
      { go: '#/lesson/' + L,
        el: function () { var w = $('#view .ln.me .w.fl-high'); return w ? w.closest('.ln') : $('#view .ln.me'); },
        t: '문장마다 받아 적기', d: '누가 무슨 말을 했는지 적어 줘요. <b class="tour-red">빨간 단어</b>는 한국어식으로 들린 내 발음이에요.',
        act: { label: '▶ 이 문장 듣기', run: function (el) { var m = $('.ln-meta', el); if (m) m.click(); } } },
      { go: '#/lesson/' + L + '/report',
        el: function () { return $('#view [data-p=report] .corr'); },
        t: '교정 리포트', d: '선생님이 고쳐 준 말, 어색했던 표현과 더 자연스러운 말을 AI가 정리해요.' },
      { go: '#/lesson/' + L + '/pron',
        el: function () { return $('#view [data-p=pron] .bars'); },
        t: '발음 분석', d: '어떤 소리를 한국어식으로 냈는지 수업마다 비율로 보여 줘요.' },
      { go: '#/practice/today',
        el: function () {
          var c = $('#view .item-card'); if (!c) return null;
          var parts = [$('.card-head', c)].concat([].slice.call(c.querySelectorAll('.blk'), 0, 2)).filter(Boolean);
          return parts.length ? parts : c;
        },
        t: '연습 카드', d: '틀린 단어 · 문장이 카드가 돼요. 수업 속 내 발음과 원어민 발음을 듣고 따라 녹음해요.' },
      { go: '#/home',
        el: function () { return $('#view .card.today'); },
        t: '매일 복습', d: '오늘 할 연습을 골라 주고, 약한 발음이 줄어드는지 기록해요.' },
      { go: '#/add',
        el: function () { return $('#view .drop'); },
        t: '이제 내 수업으로', d: '로그인하면 여기서 내 녹음을 올려요. 5~15분 뒤 방금 본 화면이 내 수업으로 생겨요.' }
    ];
  };
  T.STEP_MS = STEP_MS;

  var S = null;   // 둘러보는 중의 상태
  T.active = function () { return !!S; };
  T.index = function () { return S ? S.i : -1; };

  T.start = function () {
    if (S) T.end();
    SL.closeSheet();
    var root = document.createElement('div');
    root.className = 'tour no-spot';
    root.innerHTML = '<div class="tour-block"></div><div class="tour-spot" hidden></div>' +
      '<div class="tour-bub" role="dialog" aria-modal="true" aria-label="1분 둘러보기"></div>';
    document.body.appendChild(root);
    document.body.classList.add('touring');
    S = { i: -1, steps: T.steps(), root: root, spot: $('.tour-spot', root), bub: $('.tour-bub', root),
          elapsed: 0, paused: false, raf: 0, last: 0, expect: null, el: null, token: 0, placing: 0 };
    root.addEventListener('click', onClick);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('resize', schedulePlace);
    window.addEventListener('scroll', schedulePlace, { passive: true });
    document.addEventListener('keydown', onKey, true);
    go(0);
  };

  T.end = function () {
    if (!S) return;
    cancelAnimationFrame(S.raf); cancelAnimationFrame(S.placing);
    S.token++;
    S.root.remove();
    document.body.classList.remove('touring');
    window.removeEventListener('hashchange', onHash);
    window.removeEventListener('resize', schedulePlace);
    window.removeEventListener('scroll', schedulePlace);
    document.removeEventListener('keydown', onKey, true);
    SL.Player.pause();
    S = null;
  };

  function quiet() { SL.Player.pause(); SL.Clip.stop(); SL.Voice.stop(); }

  function go(i) {
    if (!S) return;
    quiet();
    cancelAnimationFrame(S.raf);
    if (i < 0) i = 0;
    if (i >= S.steps.length) return finish();
    var st = S.steps[i], tok = ++S.token;
    S.i = i; S.elapsed = 0; S.el = null; S.paused = false;
    S.bub.classList.remove('is-end');
    draw(st);
    S.spot.hidden = true; S.root.classList.add('no-spot');
    S.expect = st.go;
    if (location.hash !== st.go) location.hash = st.go;
    waitFor(st.el, 8000).then(function (el) {
      if (!S || tok !== S.token) return;
      S.el = el;
      if (el) scrollToEl(el);
      place();
      S.last = performance.now();
      tick();
    });
  }

  function finish() {
    S.token++;
    S.i = S.steps.length; S.el = null; S.expect = null;
    S.spot.hidden = true; S.root.classList.add('no-spot');
    S.bub.classList.add('is-end');
    S.bub.innerHTML = '<div class="tour-end">' +
      '<button class="tour-x" data-tour-end aria-label="둘러보기 끝내기">✕</button>' +
      '<div class="tour-emoji">🎉</div><h3>이렇게 쓰는 서비스예요</h3>' +
      '<p>카카오 · Google로 바로 시작해요. 가입하면 내 계정에 <b>예시 수업 1개</b>를 넣어 드려요.</p>' +
      SL.AccountUI.loginButtons('big') +
      '<div class="tour-acts"><button class="btn sm" data-tour-again>↺ 다시 보기</button><span class="tour-sp"></span>' +
        '<button class="btn sm" data-tour-home>직접 둘러볼게요</button></div>' +
    '</div>';
    SL.Account.providers();
    place();
  }

  function draw(st) {
    var n = S.steps.length;
    S.bub.innerHTML =
      '<div class="tour-segs" aria-hidden="true">' + S.steps.map(function (_, k) {
        return '<i class="' + (k < S.i ? 'done' : '') + '"><b' + (k === S.i ? ' data-fill' : '') + '></b></i>';
      }).join('') + '</div>' +
      '<div class="tour-head"><span class="tour-n">1분 둘러보기 · ' + (S.i + 1) + ' / ' + n + '</span>' +
        '<button class="tour-x" data-tour-end aria-label="둘러보기 끝내기">✕</button></div>' +
      '<h3>' + esc(st.t) + '</h3><p>' + st.d + '</p>' +
      '<div class="tour-acts">' +
        (st.act ? '<button class="btn sm" data-tour-act>' + esc(st.act.label) + '</button>' : '') +
        '<span class="tour-sp"></span>' +
        '<button class="btn sm tour-pause" data-tour-pause aria-label="멈춤">⏸</button>' +
        '<button class="btn primary sm" data-tour-next>' + (S.i === n - 1 ? '마치기 ›' : '다음 ›') + '</button>' +
      '</div>';
    var nx = $('[data-tour-next]', S.bub);
    if (nx) nx.focus({ preventScroll: true });
  }

  function setPaused(p) {
    if (!S) return;
    S.paused = p;
    var b = $('[data-tour-pause]', S.bub);
    if (b) { b.textContent = p ? '▶' : '⏸'; b.setAttribute('aria-label', p ? '계속' : '멈춤'); }
  }

  function tick() {
    cancelAnimationFrame(S.raf);
    S.raf = requestAnimationFrame(function loop(now) {
      if (!S) return;
      var dt = now - S.last; S.last = now;
      if (!S.paused && !document.hidden) S.elapsed += Math.min(dt, 100);
      var f = $('[data-fill]', S.bub);
      if (f) f.style.width = Math.min(100, S.elapsed / STEP_MS * 100) + '%';
      if (S.elapsed >= STEP_MS) return go(S.i + 1);
      S.raf = requestAnimationFrame(loop);
    });
  }

  // 화면이 그려져 밝힐 곳이 보일 때까지 (라우터가 다음 화면을 그리기 전의 옛 요소를 잡지 않게 보이는 것만)
  function shown(el) {
    var a = Array.isArray(el) ? el[0] : el;
    return !!(a && a.isConnected && a.getClientRects().length && !a.closest('[hidden]'));
  }
  function waitFor(fn, ms) {
    var t0 = Date.now();
    return new Promise(function (res) {
      (function poll() {
        if (!S) return res(null);
        var el = null;
        try { el = fn(); } catch (e) { el = null; }
        if (el && shown(el)) return res(el);
        if (Date.now() - t0 > ms) return res(null);
        setTimeout(poll, 120);
      })();
    });
  }

  function rectOf(el) {
    var list = Array.isArray(el) ? el : [el], r = null;
    list.forEach(function (e) {
      var b = e.getBoundingClientRect();
      if (!b.width && !b.height) return;
      r = r ? { top: Math.min(r.top, b.top), left: Math.min(r.left, b.left), bottom: Math.max(r.bottom, b.bottom), right: Math.max(r.right, b.right) }
            : { top: b.top, left: b.left, bottom: b.bottom, right: b.right };
    });
    return r;
  }

  function scrollToEl(el) {
    var r = rectOf(el); if (!r) return;
    var h = r.bottom - r.top, vh = innerHeight;
    // 밝힐 곳을 화면 위쪽 40% 즈음에 (아래에 설명 상자 자리) · 화면보다 크면 맨 위를 맞춤
    var y = scrollY + (h > vh * 0.55 ? r.top - 70 : r.top + h / 2 - vh * 0.36);
    window.scrollTo(0, Math.max(0, y));
  }

  function schedulePlace() {
    if (!S) return;
    cancelAnimationFrame(S.placing);
    S.placing = requestAnimationFrame(place);
  }

  function place() {
    if (!S) return;
    var vw = document.documentElement.clientWidth, vh = innerHeight, bub = S.bub;
    var bw = bub.offsetWidth, bh = bub.offsetHeight, pad = 6, gap = 12, top, left;
    var r = S.el && S.el !== null ? rectOf(S.el) : null;
    if (r && (r.bottom < 0 || r.top > vh)) r = null;   // 화면 밖으로 밀려남
    if (!r) {
      S.spot.hidden = true; S.root.classList.add('no-spot');
      top = Math.max(12, (vh - bh) / 2); left = (vw - bw) / 2;
    } else {
      var t = Math.max(r.top - pad, 4), b = Math.min(r.bottom + pad, vh - 4);
      var l = Math.max(r.left - pad, 4), rt = Math.min(r.right + pad, vw - 4);
      // 밝힐 곳이 너무 커서 위 · 아래 · 옆 어디에도 설명 상자 자리가 없으면 윗부분만 밝힌다 (상자가 덮지 않게)
      var side = vw - rt >= bw + gap + 10 || l >= bw + gap + 10;
      if (b + gap + bh > vh - 8 && t - gap - bh < 8 && !side) b = Math.max(t + 90, vh - bh - gap - 12);
      S.spot.hidden = false; S.root.classList.remove('no-spot');
      S.spot.style.top = t + 'px'; S.spot.style.left = l + 'px';
      S.spot.style.width = Math.max(0, rt - l) + 'px'; S.spot.style.height = Math.max(0, b - t) + 'px';
      left = Math.min(Math.max((l + rt) / 2 - bw / 2, 10), vw - bw - 10);
      var mid = Math.min(Math.max((t + b) / 2 - bh / 2, 12), vh - bh - 12);
      if (b + gap + bh <= vh - 8) top = b + gap;                                   // 아래
      else if (t - gap - bh >= 8) top = t - gap - bh;                              // 위
      else if (vw - rt >= bw + gap + 10) { top = mid; left = rt + gap; }           // 오른쪽 (넓은 화면)
      else if (l >= bw + gap + 10) { top = mid; left = l - gap - bw; }             // 왼쪽
      else top = vh - bh - 12;                                                     // 자리가 없으면 아래에 겹쳐서
    }
    bub.style.top = Math.round(top) + 'px';
    bub.style.left = Math.round(left) + 'px';
  }

  function onClick(e) {
    if (!S) return;
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-tour-next')) go(S.i + 1);
    else if (b.hasAttribute('data-tour-end')) T.end();
    else if (b.hasAttribute('data-tour-pause')) setPaused(!S.paused);
    else if (b.hasAttribute('data-tour-act')) {
      var st = S.steps[S.i];
      if (st && st.act && S.el) { st.act.run(Array.isArray(S.el) ? S.el[0] : S.el); setPaused(true); }
    }
    else if (b.hasAttribute('data-tour-again')) T.start();
    else if (b.hasAttribute('data-tour-home')) { T.end(); location.hash = '#/home'; }
    // [data-login] 은 account.js 의 문서 클릭 처리로 넘어간다
  }

  function onHash() { if (S && location.hash !== S.expect) T.end(); }

  function onKey(e) {
    if (!S) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); T.end(); }
    else if (e.key === 'ArrowRight' && S.i < S.steps.length) { e.preventDefault(); e.stopPropagation(); go(S.i + 1); }
    else if (e.key === 'ArrowLeft' && S.i > 0) { e.preventDefault(); e.stopPropagation(); go(Math.min(S.i, S.steps.length) - 1); }
  }

  // [data-tour] 버튼 → 시작
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-tour]');
    if (!b) return;
    e.preventDefault();
    T.start();
  });
})(window.SL);
