/* =========================================================
   player.js — 수업 플레이어
   스크립트(말풍선) · 문장 클릭 재생 · 문장/단어 하이라이트 · 자동 스크롤
   속도 · 문장 반복 · 문장마다 멈춤 · 가리기(먼저 듣기) · 필터 · 받아쓰기 · 섀도잉
   내 말 속 문제 단어(빨강 확정 / 노랑 후보) → 단어 카드
   리포트(analysis.json) · 발음(pron.json) 탭
   ========================================================= */
(function (SL) {
  'use strict';
  var $ = SL.$, $$ = SL.$$, esc = SL.esc;
  var P = SL.Player = {};
  var cur = null; // 현재 열린 수업 상태

  P.pause = function () { if (cur && cur.audio) cur.audio.pause(); };
  P.destroy = function () {
    if (!cur) return;
    cur.alive = false; cancelAnimationFrame(cur.raf);
    ['scroll', 'wheel', 'touchmove'].forEach(function (ev) { window.removeEventListener(ev, cur.onScroll); });
    try { cur.audio.pause(); cur.audio.removeAttribute('src'); cur.audio.load(); } catch (e) { /* 무시 */ }
    document.removeEventListener('keydown', cur.onKey);
    cur = null;
  };

  var SPEEDS = [1, 0.75, 0.9, 1.25];

  P.open = function (root, id, opts) {
    opts = opts || {};
    if (cur && cur.id === id && cur.jump && root.contains(cur.box)) {
      // 같은 수업 안에서 이동: 리포트 · 발음 탭이나 줄로만 옮긴다
      var tb = opts.pane ? $('.seg[data-pane="' + opts.pane + '"]', root) : null;
      if (tb) tb.click(); else if (opts.line != null) cur.jump(opts.line);
      return;
    }
    P.destroy();
    root.innerHTML = '<div class="center pad"><div class="spinner"></div></div>';
    Promise.all([SL.data.transcript(id), SL.data.pron(id), SL.data.analysis(id), SL.data.deck()]).then(function (r) {
      render(root, r[0], r[1], r[2], r[3], opts);
    }).catch(function () { root.innerHTML = '<div class="pad"><p>수업을 불러오지 못했어요.</p><a class="btn" href="#/lessons">← 수업 목록</a></div>'; });
  };

  function render(root, tr, pr, an, deck, opts) {
    var lines = tr.lines, flags = (pr && pr.flags) || [];
    var flagAt = {}; // "줄:단어" → 가장 강한 flag
    flags.forEach(function (f) { var k = f.l + ':' + f.wi, o = flagAt[k]; if (!o || (o.c !== 'high' && f.c === 'high')) flagAt[k] = f; });
    var st = tr.stats || {};
    var noAudio = !tr.audio;   // 대화 파일(글)로 만든 수업 · 음성을 못 불러옴 → 재생 없이 글 · 리포트 · 따라 말하기만
    var who = function (sp) { return sp === 'me' ? '나' : tr.kind === 'text' ? '상대' : '선생님'; };
    var audio = new Audio(); audio.preload = 'metadata'; audio.setAttribute('playsinline', ''); if (!noAudio) audio.src = tr.audio;
    var S = cur = { alive: true, audio: audio, raf: 0, lineIdx: -1, wordEl: null, loop: false, autopause: false, blind: false, filter: 'all', speed: 0, userScroll: 0, pauseAt: null, onKey: null };

    root.innerHTML =
      '<header class="lesson-head">' +
        '<a class="icon-btn" href="#/lessons" aria-label="수업 목록">←</a>' +
        '<div class="lh-txt"><h1>' + esc(SL.fmtDate(tr.date)) + ' 수업</h1><p>' + esc((an && an.title) || '') + '</p></div>' +
      '</header>' +
      '<div class="seg-tabs" role="tablist">' +
        '<button class="seg is-on" data-pane="script">스크립트</button>' +
        '<button class="seg" data-pane="report">리포트' + (an ? '' : ' <i class="dot-gray"></i>') + '</button>' +
        '<button class="seg" data-pane="pron">발음 ' + (flags.length ? '<span class="cnt">' + flags.filter(function (f) { return f.c === 'high'; }).length + '</span>' : '') + '</button>' +
      '</div>' +
      '<div class="pane" data-p="script">' +
        (tr.kind === 'text' ? '<div class="warn-box">💬 대화 파일(글)로 만든 수업이에요. 음성이 없어서 재생 · 발음 분석은 없고, 리포트와 따라 말하기 연습을 할 수 있어요. 말풍선을 누르면 그 문장을 따라 말해 봐요.</div>' :
         noAudio ? '<div class="warn-box">🔇 수업 음성을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요.</div>' :
         (tr.warn || []).indexOf('me_quiet') >= 0 ? '<div class="warn-box">🎧 이 수업은 내 마이크 소리가 거의 녹음되지 않았어요. 내 말 스크립트·발음 분석은 빠지거나 틀릴 수 있으니 <b>듣기 연습용</b>으로 쓰세요.</div>' :
         (tr.warn || []).indexOf('me_soft') >= 0 ? '<div class="warn-box">🎙 이 수업은 내 목소리가 작게 녹음돼서 내 말 스크립트 일부가 엉뚱하게 받아 적혔을 수 있어요. 발음 표시도 참고만 하세요.</div>' : '') +
        '<div class="lines" data-lines></div></div>' +
      '<div class="pane" data-p="report" hidden></div>' +
      '<div class="pane" data-p="pron" hidden></div>' +
      '<div class="player-bar" data-bar' + (noAudio ? ' hidden' : '') + '>' +
        '<div class="pb-seek"><span data-t>0:00</span><input type="range" min="0" max="' + Math.ceil(tr.duration) + '" step="0.1" value="0" data-seek aria-label="재생 위치"><span>' + SL.fmtTime(tr.duration) + '</span></div>' +
        '<div class="pb-ctl">' +
          '<button class="pb-b" data-prev aria-label="이전 문장">⏮</button>' +
          '<button class="pb-b pb-play" data-play aria-label="재생">▶</button>' +
          '<button class="pb-b" data-next aria-label="다음 문장">⏭</button>' +
          '<button class="pb-t" data-speed title="속도">1×</button>' +
          '<button class="pb-t" data-loop title="지금 문장 반복 (R)"><i class="ico">🔁</i> 반복</button>' +
          '<button class="pb-t" data-auto title="문장이 끝날 때마다 멈춤 (따라 말하기용)"><i class="ico">⏸</i> 멈춤</button>' +
          '<button class="pb-t" data-blind title="선생님 말 가리기 (먼저 듣고 확인)"><i class="ico">🙈</i> 가리기</button>' +
          '<button class="pb-t" data-filter title="보기">전체</button>' +
        '</div>' +
      '</div>';

    /* ----- 스크립트 ----- */
    var box = $('[data-lines]', root);
    box.innerHTML = lines.map(function (ln) {
      var words = ln.w.map(function (w, k) {
        var f = ln.sp === 'me' ? flagAt[ln.i + ':' + k] : null;
        return '<span class="w' + (f ? ' fl-' + f.c : '') + '" data-k="' + k + '">' + esc(w[0]) + '</span>';
      }).join(' ');
      return '<div class="ln ' + ln.sp + '" data-i="' + ln.i + '">' +
        '<div class="ln-meta"><span class="who">' + who(ln.sp) + '</span>' + (noAudio ? '' : '<span class="ts">' + SL.fmtTime(ln.s) + '</span>') + '</div>' +
        '<div class="bubble">' + words + '</div>' +
        '<div class="ln-acts">' + (noAudio ? '' : '<button data-act="dict" title="받아쓰기">✍️</button>') + '<button data-act="shadow" title="따라 말하기">🎙</button></div>' +
      '</div>';
    }).join('') + '<div class="lines-end muted sm center">— 수업 끝 —</div>';

    var lineEls = $$('.ln', box);
    var starts = lines.map(function (l) { return l.s; });
    function lineAt(t) { var lo = 0, hi = starts.length - 1, ans = -1; while (lo <= hi) { var m = (lo + hi) >> 1; if (starts[m] <= t + 0.05) { ans = m; lo = m + 1; } else hi = m - 1; } return ans; }

    function seek(t, play) {
      var go = function () { audio.currentTime = Math.max(0, t); if (play) audio.play().catch(function () { SL.toast('▶를 한 번 더 눌러 주세요'); }); };
      SL.Clip.stop(); SL.Voice.stop();
      if (audio.readyState >= 1) go(); else { audio.addEventListener('loadedmetadata', go, { once: true }); audio.load(); }
    }
    function playLine(i) {
      var ln = lines[i]; if (!ln) return;
      S.pauseAt = S.autopause ? ln.e + 0.12 : null;
      setActive(i, true);
      seek(Math.max(0, ln.s - 0.12), true);
    }
    function setActive(i, scroll) {
      if (S.lineIdx === i) return;
      if (S.lineIdx >= 0 && lineEls[S.lineIdx]) lineEls[S.lineIdx].classList.remove('is-on');
      if (S.wordEl) { S.wordEl.classList.remove('on'); S.wordEl = null; }
      S.lineIdx = i;
      var el = lineEls[i]; if (!el) return;
      el.classList.add('is-on');
      if (scroll && Date.now() - S.userScroll > 2500) {
        var r = el.getBoundingClientRect(), vh = window.innerHeight;
        if (r.top < 90 || r.bottom > vh - 170) window.scrollTo({ top: window.scrollY + r.top - vh * 0.33, behavior: 'smooth' });
      }
    }
    function tick() {
      if (!S.alive) return;
      var t = audio.currentTime, i = lineAt(t), ln = lines[i];
      if (S.loop && S.loopIdx != null) {
        var L = lines[S.loopIdx];
        if (t > L.e + 0.3 || t < L.s - 1) { audio.currentTime = Math.max(0, L.s - 0.12); t = audio.currentTime; i = S.loopIdx; ln = L; }
      }
      if (S.pauseAt != null && t >= S.pauseAt) { audio.pause(); S.pauseAt = null; }
      if (i >= 0) {
        setActive(i, true);
        if (ln && t <= ln.e + 0.3) {
          var k = -1; for (var j = 0; j < ln.w.length; j++) { if (ln.w[j][1] <= t + 0.03) k = j; else break; }
          var we = k >= 0 ? lineEls[i].querySelector('.w[data-k="' + k + '"]') : null;
          if (we !== S.wordEl) { if (S.wordEl) S.wordEl.classList.remove('on'); if (we) we.classList.add('on'); S.wordEl = we; }
        }
      }
      // 멈춤 모드: 문장이 끝나는 지점마다 멈춤
      if (S.autopause && !audio.paused && ln && S.pauseAt == null) S.pauseAt = ln.e + 0.12;
      if (!audio.paused) S.raf = requestAnimationFrame(tick);
    }

    var tEl = $('[data-t]', root), seekEl = $('[data-seek]', root), playBtn = $('[data-play]', root);
    audio.addEventListener('play', function () { playBtn.textContent = '❚❚'; cancelAnimationFrame(S.raf); S.raf = requestAnimationFrame(tick); });
    audio.addEventListener('pause', function () { playBtn.textContent = '▶'; });
    audio.addEventListener('timeupdate', function () { tEl.textContent = SL.fmtTime(audio.currentTime); if (!S.seeking) seekEl.value = audio.currentTime; });
    seekEl.addEventListener('input', function () { S.seeking = true; tEl.textContent = SL.fmtTime(+seekEl.value); });
    seekEl.addEventListener('change', function () { S.seeking = false; S.pauseAt = null; seek(+seekEl.value, !audio.paused); setActive(lineAt(+seekEl.value), true); });

    playBtn.onclick = function () {
      SL.Sfx.unlock();
      if (audio.paused) {
        S.pauseAt = null;
        if (S.autopause && S.lineIdx >= 0 && audio.currentTime >= lines[S.lineIdx].e) return playLine(Math.min(lines.length - 1, S.lineIdx + 1));
        if (audio.readyState < 1) { seek(audio.currentTime || 0, true); return; }
        SL.Clip.stop(); SL.Voice.stop();
        audio.play().catch(function () {});
      } else audio.pause();
    };
    function step(d) {
      var i = S.lineIdx < 0 ? lineAt(audio.currentTime) : S.lineIdx;
      if (d < 0 && i >= 0 && audio.currentTime - lines[i].s > 1.5) return playLine(i);
      var j = i + d;
      while (j >= 0 && j < lines.length && lineEls[j].hidden) j += d;
      if (j >= 0 && j < lines.length) { if (S.loop) S.loopIdx = j; playLine(j); }
    }
    $('[data-prev]', root).onclick = function () { step(-1); };
    $('[data-next]', root).onclick = function () { step(1); };
    var spBtn = $('[data-speed]', root);
    spBtn.onclick = function () { S.speed = (S.speed + 1) % SPEEDS.length; audio.playbackRate = SPEEDS[S.speed]; try { audio.preservesPitch = true; audio.webkitPreservesPitch = true; } catch (e) { /* 무시 */ } spBtn.textContent = SPEEDS[S.speed] + '×'; };
    var loopBtn = $('[data-loop]', root);
    function toggleLoop() {
      S.loop = !S.loop; loopBtn.classList.toggle('on', S.loop);
      S.loopIdx = S.loop ? Math.max(0, S.lineIdx >= 0 ? S.lineIdx : lineAt(audio.currentTime)) : null;
      if (S.loop) { S.autopause = false; autoBtn.classList.remove('on'); S.pauseAt = null; SL.toast('지금 문장을 반복해요. 다른 문장을 누르면 그 문장 반복'); }
    }
    loopBtn.onclick = toggleLoop;
    var autoBtn = $('[data-auto]', root);
    autoBtn.onclick = function () {
      S.autopause = !S.autopause; autoBtn.classList.toggle('on', S.autopause); S.pauseAt = null;
      if (S.autopause) { S.loop = false; loopBtn.classList.remove('on'); SL.toast('문장이 끝날 때마다 멈춰요. 따라 말한 뒤 ▶'); }
    };
    var blindBtn = $('[data-blind]', root);
    blindBtn.onclick = function () { S.blind = !S.blind; blindBtn.classList.toggle('on', S.blind); box.classList.toggle('blind', S.blind); $$('.ln.reveal', box).forEach(function (e) { e.classList.remove('reveal'); }); if (S.blind) SL.toast('선생님 말을 가렸어요. 먼저 듣고, 말풍선을 길게 누르거나 👁 로 확인'); };
    var FILTERS = [['all', '전체'], ['t', '선생님만'], ['me', '나만'], ['flag', '문제 단어']];
    var fBtn = $('[data-filter]', root), fi = 0;
    fBtn.onclick = function () {
      fi = (fi + 1) % FILTERS.length; S.filter = FILTERS[fi][0]; fBtn.textContent = FILTERS[fi][1];
      fBtn.classList.toggle('on', fi > 0);
      lineEls.forEach(function (el, i) {
        var ln = lines[i];
        el.hidden = S.filter === 'all' ? false : S.filter === 'flag' ? !el.querySelector('.fl-high,.fl-mid') : ln.sp !== S.filter;
      });
    };

    /* 말풍선·단어·버튼 클릭 */
    box.addEventListener('click', function (e) {
      var lnEl = e.target.closest('.ln'); if (!lnEl) return;
      var i = +lnEl.getAttribute('data-i'), ln = lines[i];
      var act = e.target.closest('[data-act]');
      if (act) { e.stopPropagation(); return act.getAttribute('data-act') === 'dict' ? dictation(tr, ln) : shadowLine(tr, ln); }
      if (noAudio) return shadowLine(tr, ln);
      var w = e.target.closest('.w');
      if (w && (w.classList.contains('fl-high') || w.classList.contains('fl-mid'))) {
        audio.pause();
        return openFlag(tr, flagAt[i + ':' + w.getAttribute('data-k')], deck);
      }
      if (S.blind && ln.sp === 't' && !lnEl.classList.contains('reveal') && S.lineIdx === i && !audio.paused) { lnEl.classList.add('reveal'); return; }
      if (S.lineIdx === i && !audio.paused && !S.loop) { audio.pause(); return; }
      if (S.loop) S.loopIdx = i;
      playLine(i);
    });
    box.addEventListener('contextmenu', function (e) { var lnEl = e.target.closest('.ln'); if (lnEl && S.blind) { e.preventDefault(); lnEl.classList.toggle('reveal'); } });
    box.addEventListener('dblclick', function (e) { var lnEl = e.target.closest('.ln'); if (lnEl && S.blind) lnEl.classList.toggle('reveal'); });
    S.onScroll = function () { S.userScroll = Date.now(); };
    ['wheel', 'touchmove'].forEach(function (ev) { window.addEventListener(ev, S.onScroll, { passive: true }); });
    S.id = tr.id; S.box = box;
    S.jump = function (i) {
      $$('.seg', root)[0].click();
      setActive(i, false);
      var el = lineEls[i]; if (el) el.scrollIntoView({ block: 'center' });
      if (!noAudio) seek(Math.max(0, lines[i].s - 0.12), false);
    };

    S.onKey = function (e) {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '') || !$('[data-bar]', root)) return;
      if (e.code === 'Space') { e.preventDefault(); playBtn.click(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === 'r' || e.key === 'R') toggleLoop();
    };
    document.addEventListener('keydown', S.onKey);

    /* ----- 탭 ----- */
    $$('.seg', root).forEach(function (b) {
      b.onclick = function () {
        $$('.seg', root).forEach(function (x) { x.classList.toggle('is-on', x === b); });
        var p = b.getAttribute('data-pane');
        $$('.pane', root).forEach(function (x) { x.hidden = x.getAttribute('data-p') !== p; });
        $('[data-bar]', root).hidden = noAudio || p !== 'script';
        if (p !== 'script') audio.pause();
        window.scrollTo(0, 0);
      };
    });
    renderReport($('[data-p="report"]', root), tr, an, st, deck);
    renderPron($('[data-p="pron"]', root), tr, pr, deck);
    if (SL.AccountUI) SL.AccountUI.lessonTools($('[data-p="report"]', root), tr);
    if (opts.pane) { var tb = $('.seg[data-pane="' + opts.pane + '"]', root); if (tb) tb.click(); }
    if (opts.line != null) setTimeout(function () { S.jump(+opts.line); }, 50);
  }

  /* ---------- 문제 단어 카드 ---------- */
  function openFlag(tr, f, deck) {
    var item = deck.filter(function (d) { return d.id === 'w:' + f.w; })[0];
    if (!item) item = { id: 'w:' + f.w, kind: 'word', word: f.w, ipa: '', pats: [f.p], mine: [], teacher: [], score: 0 };
    item = Object.assign({}, item);
    var here = { lid: tr.id, l: f.l, s: f.s, e: f.e, c: f.c, p: f.p, exp: f.exp, got: f.got };
    item.mine = [here].concat((item.mine || []).filter(function (m) { return !(m.lid === here.lid && Math.abs(m.s - here.s) < 0.01); })).slice(0, 4);
    if (!item.teacher || !item.teacher.length) {
      var t = [];
      tr.lines.forEach(function (ln) { if (ln.sp === 't') ln.w.forEach(function (w) { if (SL.cleanWord(w[0]) === f.w && t.length < 3) t.push({ lid: tr.id, s: w[1], e: w[2] }); }); });
      item.teacher = t;
    }
    var c = SL.UI.wordCard(item);
    var ctx = tr.lines[f.l];
    SL.openSheet('<div class="item-card">' + c.html + '</div>' +
      '<p class="muted sm">“' + esc(ctx ? ctx.text : '') + '” — 이 문장에서 <b>' + esc(f.exp) + '</b> 소리가 <b>' + esc(f.got) + '</b>에 더 가깝게 들렸어요 (' + (f.c === 'high' ? '확정' : '후보') + '). ' +
      '자동 판정이라 틀릴 수 있어요. 직접 들어 보고 판단하세요.</p>', c.bind);
  }

  /* ---------- 받아쓰기 ---------- */
  function dictation(tr, ln) {
    SL.openSheet(
      '<h3>✍️ 받아쓰기</h3><p class="muted sm">들리는 대로 입력하고 확인을 누르세요.</p>' +
      '<div class="clip-row"><button class="play-btn primary" data-p1>▶</button><button class="play-btn slow" data-p2>0.75×</button></div>' +
      '<textarea class="dict-in" rows="3" placeholder="여기에 입력" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>' +
      '<button class="btn primary" data-check>확인</button><div class="dict-out" data-out></div>',
      function (sh) {
        var play = function (r) { SL.Clip.play(tr.id, ln.s, ln.e, { pad: 0.1, rate: r }); };
        $('[data-p1]', sh).onclick = function () { play(1); };
        $('[data-p2]', sh).onclick = function () { play(0.75); };
        $('[data-check]', sh).onclick = function () {
          var d = SL.diffWords(ln.text, $('.dict-in', sh).value), ok = d.filter(function (x) { return x.ok; }).length;
          $('[data-out]', sh).innerHTML = '<div class="sr-score"><b>' + Math.round(ok / Math.max(1, d.length) * 100) + '%</b></div><div class="sr-diff">' +
            d.map(function (x) { return '<span class="' + (x.ok ? 'ok' : 'no') + '">' + esc(x.w) + '</span>'; }).join(' ') + '</div>';
        };
        play(1);
      });
  }

  /* ---------- 따라 말하기 (한 문장) ---------- */
  function shadowLine(tr, ln) {
    var noAudio = !tr.audio;   // 대화 파일: 들을 소리 없이 글만 보고 말하기
    SL.openSheet(
      '<h3>🎙 따라 말하기</h3><div class="shadow-text">' + esc(ln.text) + '</div>' +
      (noAudio ? '<p class="muted sm">글을 보고 소리 내어 말해 보세요. 녹음해서 내 발음을 들어 볼 수 있어요.</p>'
        : '<div class="clip-row"><button class="play-btn primary" data-p1>▶</button><button class="play-btn slow" data-p2>0.75×</button>' +
          '<span class="muted sm">' + (ln.sp === 'me' ? '수업 속 내 말' : '선생님') + '</span></div>') + '<div data-recorder></div>',
      function (sh) {
        var play = function (r) { return SL.Clip.play(tr.id, ln.s, ln.e, { pad: 0.1, rate: r }); };
        if (!noAudio) {
          $('[data-p1]', sh).onclick = function () { play(1); };
          $('[data-p2]', sh).onclick = function () { play(0.75); };
        }
        var dur = noAudio ? ln.w.length * 0.45 + 1 : ln.e - ln.s;
        SL.UI.recorder($('[data-recorder]', sh), { itemId: 'line:' + tr.id + ':' + ln.i, expected: ln.text, maxSec: Math.min(20, dur * 1.7 + 2), ref: noAudio ? null : function () { return play(1); } });
      });
  }

  /* ---------- 리포트 ---------- */
  function statTiles(st, tr) {
    var me = st.me || {}, t = st.t || {};
    if (tr && tr.kind === 'text') {
      return '<div class="tiles">' +
        '<div class="tile"><b>' + Math.round((st.me_ratio || 0) * 100) + '%</b><span>내가 말한 비율 (단어)</span></div>' +
        '<div class="tile"><b>' + (me.words || 0) + '</b><span>내가 쓴 단어<br><small>상대 ' + (t.words || 0) + '</small></span></div>' +
        '<div class="tile"><b>' + (me.lines || 0) + '</b><span>내 말 수<br><small>상대 ' + (t.lines || 0) + '</small></span></div>' +
      '</div>';
    }
    return '<div class="tiles">' +
      '<div class="tile"><b>' + Math.round((st.me_ratio || 0) * 100) + '%</b><span>내가 말한 비율</span></div>' +
      '<div class="tile"><b>' + (me.wpm || 0) + '</b><span>내 말 속도 (WPM)<br><small>선생님 ' + (t.wpm || 0) + '</small></span></div>' +
      '<div class="tile"><b>' + (me.fpm || 0) + '</b><span>um·uh / 분</span></div>' +
      '<div class="tile"><b>' + (me.pauses || 0) + '</b><span>1.5초 넘게 멈춤</span></div>' +
    '</div>';
  }
  function lineLink(tr, i, label) { return i == null ? '' : '<a class="t-link" href="#/lesson/' + tr.id + '/' + i + '">' + (label || SL.fmtTime(tr.lines[i] ? tr.lines[i].s : 0)) + '</a>'; }
  function renderReport(el, tr, an, st, deck) {
    var h = statTiles(st, tr);
    if (!an) {
      el.innerHTML = h;
      if (SL.mode === 'account' && SL.AccountUI && SL.AccountUI.noReport(el, tr)) return;   // 내 키로 '리포트 쓰기'
      el.innerHTML = h + '<div class="empty-card"><p>아직 이 수업의 교정 리포트가 없어요.</p><p class="muted sm">' +
        (SL.mode === 'account' ? '예시 수업에는 리포트를 새로 쓸 수 없어요.' :
         SL.mode === 'personal' ? '<a href="#/add">수업 추가</a> 화면에서 이 수업의 ‘다시 시도’를 누르거나 녹음을 다시 올리면 리포트를 써요.'
          : 'Mac의 스튜디오나 Claude Code의 <code>/analyze-lesson ' + esc(tr.id) + '</code> 로 리포트를 쓰면 선생님이 고쳐 준 것, 어색한 표현, 발음 문제, 유용한 표현이 정리돼요.') + '</p></div>';
      return;
    }
    var TYPE = { grammar: '문법', vocab: '어휘', pron: '발음', expression: '표현', fluency: '유창성' };
    h += '<div class="report-sum"><p>' + esc(an.summary || '') + '</p>' +
      (an.topics && an.topics.length ? '<div class="chips">' + an.topics.map(function (t) { return '<span class="pat-chip">' + esc(t) + '</span>'; }).join('') + '</div>' : '') + '</div>';
    if (an.corrections && an.corrections.length) {
      h += '<h3>✏️ 고칠 점 <span class="muted sm">' + an.corrections.length + '개</span></h3>' + an.corrections.map(function (c, k) {
        return '<div class="corr' + (c.by === 'teacher' ? ' by-t' : '') + '" data-corr="' + k + '">' +
          '<div class="corr-top"><span class="pat-chip">' + esc(TYPE[c.type] || c.type || '') + '</span>' + (c.by === 'teacher' ? '<span class="pat-chip teacher">선생님</span>' : '') + lineLink(tr, c.l) + '</div>' +
          '<div class="said">' + esc(c.said) + '</div><div class="better">→ ' + esc(c.better) + '</div>' +
          (c.why ? '<p class="why">' + esc(c.why) + '</p>' : '') + '</div>';
      }).join('');
    }
    if (an.pronunciation && an.pronunciation.length) {
      h += '<h3>🗣 발음</h3><ul class="plain">' + an.pronunciation.map(function (p) {
        return '<li><b>' + esc(p.word) + '</b> ' + (p.p ? '<a class="pat-chip" href="#/sound/' + p.p + '">' + esc(SL.patName(p.p)) + '</a> ' : '') + esc(p.note || '') + ' ' + lineLink(tr, p.l) + '</li>';
      }).join('') + '</ul>';
    }
    if (an.expressions && an.expressions.length) {
      h += '<h3>💡 선생님이 쓴 유용한 표현</h3><ul class="plain expr">' + an.expressions.map(function (x) {
        return '<li>' + (tr.audio && x.l != null ? '<button class="play-btn sm" data-expr-l="' + x.l + '">▶</button>' : '') + '<b>' + esc(x.en) + '</b><span class="muted"> ' + esc(x.ko || '') + '</span></li>';
      }).join('') + '</ul>';
    }
    if (an.strengths && an.strengths.length) h += '<h3>👍 잘한 점</h3><ul class="plain">' + an.strengths.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>';
    if (an.next_focus && an.next_focus.length) h += '<h3>🎯 다음 수업에서 집중할 것</h3><ul class="plain">' + an.next_focus.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>';
    if (an.ask_teacher && an.ask_teacher.length) h += '<h3>🙋 선생님께 확인할 것</h3><ul class="plain ask">' + an.ask_teacher.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>';
    if (an.model) h += '<p class="muted sm report-by">🤖 ' + esc(an.model) + '가 쓴 리포트예요. AI가 자동으로 써서 틀릴 수 있어요.</p>';   // 계정 수업: 올릴 때 고른 모델
    el.innerHTML = h;
    $$('[data-corr]', el).forEach(function (d) {
      d.onclick = function (e) {
        if (e.target.closest('a')) return;
        var item = deck.filter(function (x) { return x.id === 'c:' + tr.id + ':' + d.getAttribute('data-corr'); })[0];
        if (item) SL.UI.openItem(item);
      };
    });
    $$('[data-expr-l]', el).forEach(function (b) {
      b.onclick = function () { var l = tr.lines[+b.getAttribute('data-expr-l')]; if (l) SL.Clip.play(tr.id, l.s, l.e, { pad: 0.1 }); };
    });
  }

  /* ---------- 발음 탭 ---------- */
  function renderPron(el, tr, pr, deck) {
    if (!pr || !pr.flags) {
      el.innerHTML = '<div class="empty-card"><p>발음 분석이 없어요.</p>' + (tr.kind === 'text' ? '<p class="muted sm">대화 파일(글)로 만든 수업이라 소리가 없어요. 수업 녹음을 올리면 내 발음에서 한국어식으로 들린 소리를 찾아 드려요.</p>' : '') + '</div>';
      return;
    }
    var pats = Object.keys(pr.patterns).map(function (k) { return [k, pr.patterns[k]]; })
      .filter(function (x) { return x[1].high + x[1].mid > 0; })
      .sort(function (a, b) { return b[1].rate - a[1].rate; });
    var h = '<p class="muted sm">내 말에서 한국어식으로 들린 소리의 비율이에요 (검사한 위치 중). 원어민 낭독에서는 대부분 0~2%예요. 자동 판정이라 틀릴 수 있으니 직접 들어 보고 판단하세요.</p>' +
      '<div class="bars">' + pats.map(function (x) {
        var v = x[1], pct = Math.round(v.rate * 100);
        return '<a class="bar-row" href="#/sound/' + x[0] + '"><span class="bar-name">' + esc(SL.patName(x[0])) + '</span>' +
          '<span class="bar"><i style="width:' + Math.min(100, pct) + '%"></i></span><span class="bar-v">' + pct + '%<small> ' + (v.high + v.mid) + '/' + v.n + '</small></span></a>';
      }).join('') + '</div>';
    var byPat = {};
    pr.flags.forEach(function (f) { (byPat[f.p] = byPat[f.p] || []).push(f); });
    pats.forEach(function (x) {
      var fs = byPat[x[0]] || [];
      fs.sort(function (a, b) { return a.lpr - b.lpr; });
      h += '<h3>' + esc(SL.patName(x[0])) + '</h3><div class="flag-list">' + fs.slice(0, 24).map(function (f) {
        return '<button class="flag-chip ' + f.c + '" data-f="' + pr.flags.indexOf(f) + '">' + esc(f.w) + '<small>' + esc(f.exp) + '→' + esc(f.got) + '</small></button>';
      }).join('') + (fs.length > 24 ? '<span class="muted sm">외 ' + (fs.length - 24) + '개</span>' : '') + '</div>';
    });
    el.innerHTML = h;
    $$('[data-f]', el).forEach(function (b) { b.onclick = function () { openFlag(tr, pr.flags[+b.getAttribute('data-f')], deck); }; });
  }
})(window.SL);
