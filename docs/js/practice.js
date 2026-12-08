/* =========================================================
   practice.js — 연습 화면과 공용 카드
   - SL.UI.recorder : 🎙 녹음 → 내 녹음 / 번갈아 듣기 / 음성인식 비교 / 녹음 보관
   - SL.UI.wordCard : 단어 교정 카드 (수업 속 내 발음 · 원어민 · 선생님 · 입모양 팁 · 녹음)
   - SL.UI.sentenceCard : 교정 문장 카드
   - SL.Practice : 오늘의 연습(SRS) · 최소대립쌍 듣기(HVPT) · 문장 섀도잉
   ========================================================= */
(function (SL) {
  'use strict';
  var $ = SL.$, $$ = SL.$$, esc = SL.esc;
  SL.UI = SL.UI || {};

  function fmtLesson(lid) { return SL.fmtDate(lid).replace(/ \(.\)$/, ''); }

  /* ---------------- 녹음 블록 ---------------- */
  /* opts: { itemId, expected(문장/단어), ref: function()→Promise (참고 음성 재생), maxSec } */
  SL.UI.recorder = function (box, opts) {
    var last = null;
    box.classList.add('rec-block');
    box.innerHTML =
      '<div class="rec-row">' +
        '<button class="btn rec-btn" data-rec><span class="dot"></span><span data-lbl>따라 말하고 녹음</span></button>' +
        '<div class="meter"><i data-meter></i></div>' +
      '</div>' +
      '<div class="rec-after" data-after hidden>' +
        '<button class="chip-btn" data-mine>▶ 내 녹음</button>' +
        (opts.ref ? '<button class="chip-btn" data-ab>⇄ 정답 → 나</button>' : '') +
      '</div>' +
      '<div class="sr-out" data-sr hidden></div>' +
      '<div class="takes" data-takes></div>' +
      '<div class="pa-out" data-pa></div>';
    var btn = $('[data-rec]', box), meter = $('[data-meter]', box), ctl = null, sr = null;
    // 발음 정밀 분석(소리 하나하나 + 입 모양)은 내 Mac(스튜디오)이 한다 — 이 Mac 창이나 연결한 기기에서
    // 연결해 둔 Mac 이 없는 사람(공개 사이트 · 카카오 계정)에게는 잠금 안내를 보이지 않는다
    if (!SL.local && SL.Remote.cfg() && SL.mode !== 'account') $('[data-pa]', box).innerHTML = SL.StudioUI.lock('🔬 발음 정밀 분석 · 입 모양 안내',
      '내 Mac의 음소 인식 모델(wav2vec2)이 어느 소리가 틀렸는지 찾고, 고치는 입 모양을 자세히 알려 줘요. Mac에서 SpeakLoop를 켜 두고 이 기기를 연결하면 여기서 바로 돼요.');
    if (!SL.Rec.supported()) { btn.disabled = true; $('[data-lbl]', box).textContent = '이 브라우저는 녹음을 지원하지 않아요'; return; }

    function showTakes() {
      if (!opts.itemId) return;
      SL.Takes.list(opts.itemId).then(function (ts) {
        if (!box.isConnected || ts.length < 2) { $('[data-takes]', box).innerHTML = ''; return; }
        var first = ts[0], recent = ts.slice(-3).reverse();
        var pick = [first].concat(recent.filter(function (t) { return t !== first; }));
        $('[data-takes]', box).innerHTML = '<div class="takes-h">내 녹음 기록 · ' + ts.length + '번</div>' +
          pick.map(function (t, i) { return '<button class="chip-btn sm" data-take="' + i + '">▶ ' + (t === first ? '처음 ' : '') + t.day.slice(5).replace('-', '/') + '</button>'; }).join('');
        $$('[data-take]', box).forEach(function (b) {
          b.onclick = function () { var t = pick[+b.getAttribute('data-take')]; SL.playUrl(URL.createObjectURL(t.blob)); };
        });
      });
    }
    showTakes();

    btn.onclick = function () {
      SL.Sfx.unlock();
      if (ctl) { finish(); return; }
      SL.Clip.stop(); SL.Voice.stop();
      btn.disabled = true;
      // SL.Mic: 허용 창을 기다리는 동안 안내, 막혀 있으면 푸는 방법을 보여 줌 (recorder.js)
      SL.Mic.start({ max: opts.maxSec || 6, onLevel: function (v) { meter.style.width = Math.round(v * 100) + '%'; },
        retry: function () { btn.click(); } }).then(function (c) {
        ctl = c; btn.disabled = false; btn.classList.add('on');
        $('[data-lbl]', box).textContent = '녹음 중… 끝나면 누르기';
        sr = SL.SR.separate() ? null : SL.SR.start(c.track);
        c.done.then(function () { if (ctl === c) finish(); });
      }).catch(function () { btn.disabled = false; });
    };
    function finish() {
      var c = ctl; ctl = null;
      btn.classList.remove('on'); meter.style.width = '0';
      $('[data-lbl]', box).textContent = '다시 녹음';
      c.stop().then(function (r) {
        last = r; meter.style.width = '0';
        $('[data-after]', box).hidden = false;
        SL.dayRec(SL.today()).rec++; SL.save();
        if (opts.itemId) SL.Takes.add(opts.itemId, r.blob, { dur: r.dur }).then(showTakes);
        if (SL.local && opts.expected) SL.StudioUI.analyze($('[data-pa]', box), r.blob, r.mime, opts.expected, opts.pats);
        SL.playUrl(r.url);
        var s0 = sr; sr = null;
        if (s0) s0.stop().then(function (res) {
          // 폰에서 녹음과 동시에 들은 게 없으면: 이 기기는 따로 듣기로 바꾸고 한 번 더 말하게 한다
          if (!res.alts.length && SL.SR.mobile && ['not-allowed', 'network', 'service-not-allowed'].indexOf(res.error) < 0) {
            SL.SR.setSeparate();
            srAsk('이 폰은 녹음하는 동안 기계가 같이 들을 수 없어요. 아래 버튼을 누르고 한 번 더 말해 주세요.');
          } else showSR(res);
        });
        else if (SL.SR.supported()) srAsk();
        else showSR(null);
      });
    }
    var SR_ERR = { 'no-speech': '소리가 안 들렸어요', 'audio-capture': '마이크를 다른 곳에서 쓰고 있어요', 'not-allowed': '마이크 권한이 꺼져 있어요',
      'network': '인터넷 연결이 필요해요', 'service-not-allowed': '이 브라우저에서는 음성인식을 쓸 수 없어요', 'language-not-supported': '영어 인식을 지원하지 않아요' };
    /* 녹음과 따로, 기계에게 한 번 더 말하기 (폰용) */
    function srGo() {
      var out = $('[data-sr]', box);
      SL.Sfx.unlock();
      btn.disabled = true; out.hidden = false;
      out.innerHTML = '<span class="sr-listen">🤖 듣고 있어요… 지금 말해 보세요</span>';
      SL.SR.listen(8000).then(function (res) { btn.disabled = false; if (box.isConnected) showSR(res, true); });
    }
    function srButton(parent, label) {
      var b = document.createElement('button');
      b.className = 'chip-btn sr-go'; b.textContent = label; b.onclick = srGo;
      parent.appendChild(b);
    }
    function srAsk(msg) {
      var out = $('[data-sr]', box);
      out.hidden = false;
      out.innerHTML = msg ? '<p class="muted sm">' + esc(msg) + '</p>' : '';
      srButton(out, '🤖 기계에게 말해 보기');
    }
    function showSR(res, retry) {
      var out = $('[data-sr]', box);
      if (!res) { out.hidden = !SL.SR.available() ? false : true; if (!SL.SR.available()) out.innerHTML = '<span class="muted">이 브라우저는 음성인식이 없어서 직접 비교해 들어 보세요.</span>'; return; }
      out.hidden = false;
      if (!res.alts.length) {
        var why = res.error ? (SR_ERR[res.error] || res.error) : '';
        var blocked = res.error === 'not-allowed' || res.error === 'audio-capture';
        out.innerHTML = '<span class="muted">기계가 알아듣지 못했어요' + (why ? ' — ' + esc(why) : '') + (blocked ? '.' : '. 조금 더 크게, 또박또박 해 보세요.') + '</span> ' +
          (blocked ? '<button class="chip-btn sm" data-mic-how>🎤 푸는 방법</button>' : '');
        if (blocked) $('[data-mic-how]', out).onclick = function () { SL.Mic.guide(res.error === 'audio-capture' ? 'busy' : 'blocked'); };
        if (retry && SL.SR.supported()) srButton(out, '🤖 다시 말해 보기');
        return;
      }
      var exp = opts.expected || '', top = res.alts[0];
      var target = SL.cleanWord(exp);
      if (exp.split(/\s+/).length <= 2) {
        var hit = res.alts.some(function (a) { return a.split(/\s+/).map(SL.cleanWord).indexOf(target) >= 0; });
        out.innerHTML = (hit ? '<b class="ok">✓ 알아들었어요</b>' : '<b class="no">✗ 다르게 들렸어요</b>') +
          ' <span class="muted">기계가 들은 말:</span> “' + esc(top) + '”';
        if (hit) SL.Sfx.good(); else SL.Sfx.bad();
      } else {
        var d = SL.diffWords(exp, res.alts.join(' '));
        var okN = d.filter(function (x) { return x.ok; }).length;
        out.innerHTML = '<div class="sr-score"><b>' + Math.round(okN / Math.max(1, d.length) * 100) + '%</b> 알아들음</div>' +
          '<div class="sr-diff">' + d.map(function (x) { return '<span class="' + (x.ok ? 'ok' : 'no') + '">' + esc(x.w) + '</span>'; }).join(' ') + '</div>' +
          '<div class="muted sm">기계가 들은 말: “' + esc(top) + '”</div>';
      }
      if (retry && SL.SR.supported()) { out.appendChild(document.createElement('br')); srButton(out, '🤖 다시 말해 보기'); }
    }
    $('[data-mine]', box).onclick = function () { if (last) SL.playUrl(last.url); };
    var ab = $('[data-ab]', box);
    if (ab) ab.onclick = function () { if (!last) return; Promise.resolve(opts.ref()).then(function () { return new Promise(function (r) { setTimeout(r, 350); }); }).then(function () { SL.playUrl(last.url); }); };
  };

  /* ---------------- 단어 교정 카드 ---------------- */
  function patChips(pats) {
    return (pats || []).map(function (p) { return '<a class="pat-chip" href="#/sound/' + p + '">' + esc(SL.patName(p)) + '</a>'; }).join('');
  }
  SL.UI.wordCard = function (item) {
    var mine = item.mine || [], teacher = item.teacher || [];
    var p0 = SL.PAT[(item.pats || [])[0]];
    var html =
      '<div class="card-head"><div class="big-word">' + esc(item.word) + '</div>' +
        (item.ipa ? '<div class="ipa">/' + esc(item.ipa) + '/</div>' : '') +
        '<div class="chips">' + patChips(item.pats) + '</div></div>' +
      (item.notes && item.notes.length ? '<div class="note">💬 ' + esc(item.notes[0]) + '</div>' : '') +
      '<section class="blk"><h4>① 수업 속 내 발음</h4>' +
        (mine.length ? mine.map(function (m, i) {
          return '<div class="clip-row"><button class="play-btn" data-mine="' + i + '">▶</button>' +
            '<button class="play-btn slow" data-mine-slow="' + i + '">0.75×</button>' +
            '<span class="clip-meta">' + fmtLesson(m.lid) + (m.exp ? ' · <b class="' + (m.c === 'high' ? 'red' : 'amber') + '">' + esc(m.exp) + ' → ' + esc(m.got) + '</b>로 들림' : '') + '</span></div>';
        }).join('') : '<p class="muted">수업 속 녹음 없음</p>') +
      '</section>' +
      '<section class="blk"><h4>② 원어민 발음 <span class="muted sm">(누를 때마다 다른 사람)</span></h4>' +
        '<div class="clip-row"><button class="play-btn primary" data-native>▶</button><button class="play-btn slow" data-native-slow>0.75×</button>' +
        '<span class="clip-meta" data-badge>음성 찾는 중…</span></div>' +
        '<a class="link-sm" target="_blank" rel="noopener" href="' + SL.Voice.youglish(item.word) + '">▶ 영상 속 원어민 발음 (YouGlish)</a>' +
      '</section>' +
      (teacher.length ? '<section class="blk"><h4>③ 선생님이 말한 순간 <span class="muted sm">(듣기·맥락용)</span></h4>' +
        teacher.map(function (t, i) { return '<button class="chip-btn" data-teacher="' + i + '">▶ ' + fmtLesson(t.lid) + '</button>'; }).join('') + '</section>' : '') +
      (p0 ? '<details class="blk tips"><summary>👄 ' + esc(p0.name) + ' — 이렇게 내요</summary><p>' + esc(p0.problem) + '</p><ul>' +
        p0.how.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('') + '</ul></details>' : '') +
      '<section class="blk"><h4>④ 따라 말하기</h4><div data-recorder></div></section>';
    return {
      html: html,
      bind: function (root) {
        $$('[data-mine]', root).forEach(function (b) { b.onclick = function () { var m = mine[+b.getAttribute('data-mine')]; SL.Clip.play(m.lid, m.s, m.e, { pad: 0.18 }); }; });
        $$('[data-mine-slow]', root).forEach(function (b) { b.onclick = function () { var m = mine[+b.getAttribute('data-mine-slow')]; SL.Clip.play(m.lid, m.s, m.e, { pad: 0.18, rate: 0.75 }); }; });
        $$('[data-teacher]', root).forEach(function (b) { b.onclick = function () { var t = teacher[+b.getAttribute('data-teacher')]; SL.Clip.play(t.lid, t.s, t.e, { pad: 0.15 }); }; });
        var badge = $('[data-badge]', root);
        function nat(rate) {
          return SL.Voice.play(item.word, { rotate: rate === 1, rate: rate }).then(function (r) {
            if (!root.isConnected) return;
            if (r.ok) badge.textContent = SL.Voice.badge(r.info) + (r.n > 1 ? ' · ' + (r.idx + 1) + '/' + r.n : '');
            else if (r.reason === 'none') { badge.textContent = '원어민 녹음 없음 → YouGlish로 들어 보세요'; }
            else if (r.reason === 'blocked') SL.toast('화면을 한 번 터치한 뒤 ▶를 눌러 주세요');
          });
        }
        $('[data-native]', root).onclick = function () { nat(1); };
        $('[data-native-slow]', root).onclick = function () { nat(0.75); };
        SL.Voice.list(item.word).then(function (l) { if (root.isConnected) badge.textContent = l.length ? '원어민 ' + l.length + '명 녹음 있음' : '원어민 녹음 없음 → YouGlish'; });
        SL.UI.recorder($('[data-recorder]', root), { itemId: item.id, expected: item.word, pats: item.pats, maxSec: 4, ref: function () { return SL.Voice.play(item.word, {}); } });
      }
    };
  };

  /* ---------------- 교정 문장 카드 ---------------- */
  var TYPE_KO = { grammar: '문법', vocab: '어휘', pron: '발음', expression: '자연스러운 표현', fluency: '유창성' };
  SL.UI.sentenceCard = function (item) {
    var html =
      '<div class="card-head"><div class="chips"><span class="pat-chip">' + esc(TYPE_KO[item.type] || '교정') + '</span>' +
        (item.by === 'teacher' ? '<span class="pat-chip teacher">선생님이 고쳐 줌</span>' : '') +
        '<span class="muted sm">' + fmtLesson(item.lid) + '</span></div></div>' +
      '<div class="said"><span class="lbl">내가 한 말</span>' + esc(item.said) + '</div>' +
      '<div class="better"><span class="lbl">이렇게</span>' + esc(item.better) + '</div>' +
      (item.why ? '<p class="why">' + esc(item.why) + '</p>' : '') +
      '<div class="clip-row">' +
        (item.mine ? '<button class="chip-btn" data-clip="mine">▶ 수업 속 내 말</button>' : '') +
        (item.ref ? '<button class="chip-btn" data-clip="ref">▶ 선생님이 고쳐 말한 부분</button>' : '') +
      '</div>' +
      '<section class="blk"><h4>고친 문장으로 말하기</h4><div data-recorder></div></section>';
    return {
      html: html,
      bind: function (root) {
        $$('[data-clip]', root).forEach(function (b) {
          b.onclick = function () { var c = item[b.getAttribute('data-clip')]; SL.Clip.play(item.lid, c.s, c.e, { pad: 0.2 }); };
        });
        SL.UI.recorder($('[data-recorder]', root), {
          itemId: item.id, expected: item.better, maxSec: Math.min(15, 3 + item.better.split(' ').length * 0.6),
          ref: item.ref ? function () { return SL.Clip.play(item.lid, item.ref.s, item.ref.e, { pad: 0.2 }); } : null
        });
      }
    };
  };
  SL.UI.itemCard = function (item) { return item.kind === 'word' ? SL.UI.wordCard(item) : SL.UI.sentenceCard(item); };
  SL.UI.openItem = function (item) {
    var c = SL.UI.itemCard(item);
    SL.openSheet('<div class="item-card">' + c.html + '</div>', c.bind);
  };

  /* ---------------- 오늘의 연습 대기열 ---------------- */
  SL.Practice = {};
  SL.Practice.queue = function (deck) {
    var t = SL.today(), st = SL.state;
    var hidden = st.hidden || {};
    var due = deck.filter(function (i) { var r = st.items[i.id]; return r && r.d <= t && !hidden[i.id]; })
      .sort(function (a, b) { return st.items[a.id].d < st.items[b.id].d ? -1 : 1; });
    var introduced = (st.days[t] && st.days[t].n) || 0;
    var room = Math.max(0, st.settings.dailyNew - introduced);
    var fresh = deck.filter(function (i) { return !st.items[i.id] && !hidden[i.id]; })
      .sort(function (a, b) { return b.score - a.score || (b.lid || '').localeCompare(a.lid || ''); });
    // 단어와 문장을 섞어서
    var w = fresh.filter(function (i) { return i.kind === 'word'; }), s = fresh.filter(function (i) { return i.kind !== 'word'; }), mix = [];
    while ((w.length || s.length) && mix.length < room) { if (w.length) mix.push(w.shift()); if (s.length && mix.length < room) mix.push(s.shift()); }
    return { due: due, fresh: mix, all: due.concat(mix) };
  };

  /* 세션: 카드 하나씩 → 다시/애매/좋음 */
  SL.Practice.session = function (root, items, title, onExit) {
    var i = 0, graded = { 0: 0, 1: 0, 2: 0 };
    function show() {
      SL.Clip.stop(); SL.Voice.stop();
      if (i >= items.length) return end();
      var it = items[i], c = SL.UI.itemCard(it), status = SL.statusOf(it.id);
      root.innerHTML =
        '<div class="sess-top"><button class="icon-btn" data-exit aria-label="그만하기">✕</button>' +
          '<div class="prog"><i style="width:' + Math.round(i / items.length * 100) + '%"></i></div><span class="muted sm">' + (i + 1) + '/' + items.length + '</span></div>' +
        '<div class="sess-label">' + esc(title) + (status === 'new' ? ' · <b class="new-tag">새 항목</b>' : ' · 복습') + '</div>' +
        '<div class="item-card">' + c.html + '</div>' +
        '<div class="grade-bar">' +
          '<button class="g g0" data-g="0">😣 다시</button><button class="g g1" data-g="1">🤔 애매</button><button class="g g2" data-g="2">😀 좋아요</button>' +
        '</div>' +
        '<p class="muted sm center">원어민과 내 녹음을 비교해 듣고 스스로 평가하세요. ‘좋아요’가 쌓이면 복습 간격이 1→3→7→14→30일로 늘어나요.</p>';
      c.bind(root);
      $('[data-exit]', root).onclick = function () { SL.Clip.stop(); SL.Voice.stop(); onExit(); };
      $$('[data-g]', root).forEach(function (b) {
        b.onclick = function () {
          var g = +b.getAttribute('data-g'); graded[g]++;
          var ev = SL.grade(it.id, g);
          if (g === 2) SL.Sfx.good(); else if (g === 0) SL.Sfx.bad();
          if (ev.mastered) SL.toast('🎉 “' + (it.word || it.better) + '” 익힘!');
          if (g === 0) items.push(it); // 세션 뒤쪽에서 한 번 더
          i++; show(); window.scrollTo(0, 0);
        };
      });
    }
    function end() {
      SL.Sfx.done();
      root.innerHTML = '<div class="done-card"><div class="big-emoji">🎉</div><h2>오늘 연습 끝!</h2>' +
        '<p>😀 ' + graded[2] + ' · 🤔 ' + graded[1] + ' · 😣 ' + graded[0] + '</p>' +
        '<p class="muted">연속 ' + SL.currentStreak() + '일째 연습 중</p>' +
        '<button class="btn primary" data-exit>확인</button></div>';
      $('[data-exit]', root).onclick = onExit;
    }
    show();
  };

  /* ---------------- 최소대립쌍 듣기 퀴즈 (HVPT) ---------------- */
  SL.Practice.minimalPairs = function (root, patId, onExit) {
    var p = SL.PAT[patId], N = 10, q = 0, correct = 0, pairs = [];
    root.innerHTML = '<div class="center pad"><div class="spinner"></div><p class="muted">원어민 녹음을 찾는 중…</p></div>';
    var cand = (p.pairs || []).slice();
    Promise.all(cand.map(function (pr) { return Promise.all([SL.Voice.list(pr[0]), SL.Voice.list(pr[1])]); })).then(function (res) {
      pairs = cand.filter(function (_, k) { return res[k][0].length && res[k][1].length; });
      if (!pairs.length) { root.innerHTML = '<div class="pad"><p>이 패턴은 들을 수 있는 원어민 녹음이 부족해요 (또는 오프라인).</p><button class="btn" data-exit>돌아가기</button></div>'; $('[data-exit]', root).onclick = onExit; return; }
      next();
    });
    function next() {
      if (q >= N) return end();
      var pr = pairs[Math.floor(Math.random() * pairs.length)], side = Math.random() < 0.5 ? 0 : 1, ans = pr[side];
      var order = SL.shuffle([0, 1]);
      root.innerHTML =
        '<div class="sess-top"><button class="icon-btn" data-exit>✕</button><div class="prog"><i style="width:' + (q / N * 100) + '%"></i></div><span class="muted sm">' + (q + 1) + '/' + N + '</span></div>' +
        '<div class="sess-label">👂 ' + esc(p.name) + ' · 어떤 단어를 들었나요?</div>' +
        '<div class="mp-play"><button class="play-btn huge" data-replay>▶</button><p class="muted sm" data-who>여러 원어민 목소리로 들려줘요</p></div>' +
        '<div class="mp-choices">' + order.map(function (k) { return '<button class="mp-opt" data-k="' + k + '">' + esc(pr[k]) + '</button>'; }).join('') + '</div>' +
        '<div class="mp-fb" data-fb></div>';
      $('[data-exit]', root).onclick = onExit;
      var play = function () { SL.Voice.play(ans, { random: true }).then(function (r) { if (r.ok && root.isConnected) $('[data-who]', root).textContent = SL.Voice.badge(r.info); }); };
      $('[data-replay]', root).onclick = play;
      play();
      $$('[data-k]', root).forEach(function (b) {
        b.onclick = function () {
          var ok = +b.getAttribute('data-k') === side;
          var m = SL.state.mp[patId] || (SL.state.mp[patId] = { a: 0, c: 0 });
          m.a++; if (ok) { m.c++; correct++; }
          SL.dayRec(SL.today()).mp++; SL.save();
          $$('[data-k]', root).forEach(function (x) { x.disabled = true; x.classList.add(+x.getAttribute('data-k') === side ? 'right' : 'wrong'); });
          if (ok) SL.Sfx.good(); else SL.Sfx.bad();
          $('[data-fb]', root).innerHTML = '<p>' + (ok ? '✓ 맞았어요' : '✗ 정답은 <b>' + esc(ans) + '</b>') + '</p>' +
            '<div class="clip-row center"><button class="chip-btn" data-cmp="0">▶ ' + esc(pr[0]) + '</button><button class="chip-btn" data-cmp="1">▶ ' + esc(pr[1]) + '</button></div>' +
            '<button class="btn primary" data-next>다음 →</button>';
          $$('[data-cmp]', root).forEach(function (c) { c.onclick = function () { SL.Voice.play(pr[+c.getAttribute('data-cmp')], { rotate: true }); }; });
          $('[data-next]', root).onclick = function () { q++; next(); };
        };
      });
    }
    function end() {
      SL.Sfx.done();
      var m = SL.state.mp[patId];
      root.innerHTML = '<div class="done-card"><div class="big-emoji">👂</div><h2>' + correct + ' / ' + N + '</h2>' +
        '<p class="muted">' + esc(p.name) + ' 누적 정답률 ' + Math.round(m.c / m.a * 100) + '% (' + m.a + '문제)</p>' +
        '<p class="muted sm">귀가 구분하게 되면 입도 따라 고쳐져요. 정답률 90%가 넘을 때까지 매일 한 번씩!</p>' +
        '<button class="btn" data-again>한 번 더</button> <button class="btn primary" data-exit>확인</button></div>';
      $('[data-exit]', root).onclick = onExit;
      $('[data-again]', root).onclick = function () { SL.Practice.minimalPairs(root, patId, onExit); };
    }
  };

  /* ---------------- 문장 섀도잉 (선생님 문장) ---------------- */
  SL.Practice.shadow = function (root, lines, onExit) {
    var i = 0;
    function show() {
      if (i >= lines.length) { SL.Sfx.done(); root.innerHTML = '<div class="done-card"><div class="big-emoji">🗣</div><h2>섀도잉 ' + lines.length + '문장 끝!</h2><button class="btn primary" data-exit>확인</button></div>'; $('[data-exit]', root).onclick = onExit; return; }
      var ln = lines[i];
      root.innerHTML =
        '<div class="sess-top"><button class="icon-btn" data-exit>✕</button><div class="prog"><i style="width:' + (i / lines.length * 100) + '%"></i></div><span class="muted sm">' + (i + 1) + '/' + lines.length + '</span></div>' +
        '<div class="sess-label">🗣 문장 섀도잉 · ' + fmtLesson(ln.lid) + ' 수업</div>' +
        '<div class="item-card"><div class="shadow-text" data-text>' + esc(ln.text) + '</div>' +
        '<div class="clip-row"><button class="play-btn primary" data-orig>▶</button><button class="play-btn slow" data-orig-slow>0.75×</button>' +
        '<button class="chip-btn" data-hide>🙈 글자 가리기</button></div>' +
        '<p class="muted sm">들리는 대로 리듬·억양까지 똑같이 따라 하세요.</p>' +
        '<div data-recorder></div></div>' +
        '<div class="grade-bar"><button class="btn" data-skip>건너뛰기</button><button class="btn primary" data-next>다음 →</button></div>';
      $('[data-exit]', root).onclick = function () { SL.Clip.stop(); onExit(); };
      var play = function (r) { return SL.Clip.play(ln.lid, ln.s, ln.e, { pad: 0.1, rate: r }); };
      $('[data-orig]', root).onclick = function () { play(1); };
      $('[data-orig-slow]', root).onclick = function () { play(0.75); };
      $('[data-hide]', root).onclick = function () { $('[data-text]', root).classList.toggle('hidden-text'); };
      SL.UI.recorder($('[data-recorder]', root), { itemId: 'line:' + ln.lid + ':' + ln.i, expected: ln.text, maxSec: Math.min(15, (ln.e - ln.s) * 1.7 + 2), ref: function () { return play(1); } });
      $('[data-next]', root).onclick = $('[data-skip]', root).onclick = function () { i++; show(); };
      play(1);
    }
    show();
  };
})(window.SL);
