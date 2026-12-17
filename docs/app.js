/* =========================================================
   SpeakLoop — app.js : 화면 전환(해시 라우터)과 화면들
   #/home · #/welcome(처음 안내) · #/about(사용한 모델) · #/install(내 Mac에 설치하기)
   #/add(수업 추가: 카카오 계정 · 내 PC) · #/setup(시작하기·스튜디오 설정, 내 PC) · #/lessons · #/lesson/<id>[/<줄>|/report|/pron] · #/practice · #/sounds · #/sound/<패턴> · #/stats(기록) · #/settings(설정: 내 계정 · 연습 · 백업 · 정보)
   #/start(처음 동의, 계정) · #/login(로그인: 카카오 · Google) · #/guide(사용법) · #/privacy · #/terms · #/delete-account(계정 삭제 방법)
   로그인 전(공개 사이트): 주소 없이 열면 첫 화면 #/intro → '1분 둘러보기'(js/tour.js, #/tour) · 로그인 · 그냥 둘러보기(#/home)
   ========================================================= */
(function (SL) {
  'use strict';
  var $ = SL.$, $$ = SL.$$, esc = SL.esc;
  var view = $('#view');

  function tab(name) { $$('.tab').forEach(function (t) { t.classList.toggle('is-active', t.getAttribute('data-tab') === name); }); }
  function dday() {
    if (!SL.CONFIG.PROGRAM_START) return '';
    var n = SL.diffDays(SL.today(), SL.CONFIG.PROGRAM_START);
    return n > 0 ? 'D-' + n : n === 0 ? 'D-DAY' : SL.mode === 'owner' ? '연수 ' + (1 - n) + '일차' : 'D+' + (-n);
  }
  function ddayLine() {
    var d = dday();
    if (!d && !SL.local) return '';
    return '<div class="dday">' + (SL.local ? '<span class="pc-badge">💻 ' + (SL.remote ? 'Mac 연결됨' : '내 PC') + '</span> ' : '') + (d ? esc(SL.CONFIG.PROGRAM_NAME) + ' <b>' + d + '</b>' : '') + '</div>';
  }
  function pct(v) { return Math.round((v || 0) * 100) + '%'; }

  /* ---------------- 처음 온 사람을 위한 안내 ---------------- */
  // 이 브라우저에서 처음 열었을 때와 #/welcome 으로 열었을 때 홈 맨 위에 보여 준다.
  // 로그인 전: 예시 수업으로 둘러보기 → 사용법 → 로그인(카카오 · Google) · 로그인 뒤: 예시 수업 → 내 녹음 올리기
  var DEMO_LESSON = SL.DEMO_LESSON = '2026-11-20';   // 둘러보기에서 먼저 보여 줄 예시 수업 (리포트가 잘 나온 수업)
  function guest() { return SL.mode === 'public' && !SL.local; }   // 로그인 전 공개 사이트
  function welcomeCard(lessons) {
    var acct = SL.mode === 'account';
    var pick = lessons.filter(function (l) { return acct ? l.sample : l.id === DEMO_LESSON; })[0] || lessons[lessons.length - 1];
    var lid = pick ? pick.id : '';
    var step = function (href, title, desc) {
      return '<li><a href="' + href + '"><b>' + title + '</b><span>' + desc + '</span></a></li>';
    };
    return '<section class="card welcome" data-welcome>' +
      '<h2>' + (acct ? '👋 이렇게 써 보세요' : '👋 SpeakLoop 둘러보기') + '</h2>' +
      '<p>' + (acct ? '내 계정에 <b>예시 수업</b>을 하나 넣어 뒀어요. 둘러본 뒤 내 수업 녹음이나 대화 파일을 올려 보세요.'
        : '영어 수업 녹음이나 대화 파일을 올리면 <b>받아 적기 · 발음 분석 · 교정 리포트</b>를 만들어 주는 영어 말하기 연습 서비스예요. 지금 보이는 수업은 <b>예시</b>예요. 아래 순서로 눌러 보세요.') + '</p>' +
      '<ol class="wl-steps">' +
        (lid ? step('#/lesson/' + lid, '🎧 수업 듣기', '문장을 누르면 그 부분부터 재생돼요') +
               step('#/lesson/' + lid + '/report', '📝 리포트 보기', '선생님이 고쳐 준 것과 고칠 점을 AI가 정리했어요') : '') +
        step('#/practice/today', '🎙 단어 · 문장 카드 연습', '내 발음을 녹음하고 원어민 발음과 비교해요') +
        (acct ? step('#/add', '📂 내 녹음 올리기', '녹음(mp3 · m4a …)이나 대화 파일(txt · vtt · srt)을 올려요')
          : step('#/practice/mp', '👂 최소대립쌍 듣기', 'right/light처럼 헷갈리는 소리를 귀로 구분해요')) +
      '</ol>' +
      (acct ? '' : '<div class="wl-cta"><a class="btn big wl-guide" href="#/guide">📖 사용법 한눈에 보기</a>' +
        '<p class="muted sm">둘러봤다면 로그인하고 내 계정으로 시작하세요. 내 녹음으로 수업을 만들 수 있고, 예시 수업 1개를 넣어 드려요.</p>' +
        SL.AccountUI.loginButtons('big') + '</div>') +
      '<p class="muted sm">마이크 권한을 물으면 허용해 주세요. <a href="#/about">어떻게 만드나요 →</a></p>' +
      (SL.local ? '' : '<p class="muted sm"><a href="#/privacy">개인정보 처리방침</a> · <a href="#/terms">이용약관</a></p>') +
      '<button class="btn" data-welcome-close>닫기</button>' +
    '</section>';
  }

  /* ---------------- 다른 사람이 설치한 Mac(개인 모드)의 첫 화면 안내 ---------------- */
  function startCard(el) {
    SL.Studio.setup().then(function (st) {
      var r = st.ready;
      if (!el.isConnected || (r.models && r.ai && r.lesson)) return;
      var eng = st.engines[st.settings.engine] || {};
      var li = function (v, t) { return '<li class="' + (v ? 'ok' : 'no') + '">' + (v ? '✓ ' : '○ ') + t + '</li>'; };
      el.innerHTML = '<section class="card welcome start"><h2>🚀 SpeakLoop 시작하기</h2>' +
        '<p>내 수업 녹음으로 듣기·발음 교정을 하는 스튜디오예요. 수업과 녹음은 이 Mac에만 저장돼요.</p>' +
        '<ul class="start-chk">' + li(r.models, '프로그램 · 모델 준비') + li(r.ai, '리포트 AI 준비 (' + esc(eng.label || 'AI') + ')') + li(r.lesson, '첫 수업 올리기') + '</ul>' +
        (r.models && r.ai ? '<a class="btn primary" href="#/add">＋ 첫 수업 올리기</a>' : '<a class="btn primary" href="#/setup">시작하기 →</a>') +
      '</section>';
    }).catch(function () { /* 스튜디오가 꺼짐 */ });
  }

  /* ---------------- 첫 화면 (로그인 전, #/intro) ---------------- */
  // 설명 글 대신: 한 줄 소개 → '1분 둘러보기'(실제 화면을 옮겨 다니며) → 바로 로그인 · 그냥 둘러보기
  function intro() {
    tab('');
    view.innerHTML = '<section class="intro">' +
      '<div class="intro-logo"><img src="icons/icon-192.png" alt=""><b>SpeakLoop</b></div>' +
      '<h1>영어 수업,<br>올리기만 하면 복습이 돼요</h1>' +
      '<p class="intro-sub">수업 녹음이나 대화 파일 하나로 받아 적기 · 교정 리포트 · 발음 연습까지</p>' +
      '<ol class="intro-flow" aria-label="하는 일">' +
        '<li><span aria-hidden="true">🎙</span>수업 녹음</li>' +
        '<li><span aria-hidden="true">📝</span>받아 적기 · 교정</li>' +
        '<li><span aria-hidden="true">🔁</span>발음 연습</li>' +
      '</ol>' +
      '<button class="btn primary big intro-tour" data-tour>▶ 1분 둘러보기</button>' +
      '<p class="intro-hint">예시 수업의 실제 화면을 옮겨 다니며 보여 드려요</p>' +
      (SL.Account.configured() ? '<div class="intro-or"><span>바로 시작하기</span></div>' + SL.AccountUI.loginButtons('big') : '') +
      '<a class="intro-skip" href="#/home">그냥 둘러볼게요 →</a>' +
      '<p class="intro-foot"><a href="#/guide">사용법</a> · <a href="#/privacy">개인정보 처리방침</a> · <a href="#/terms">이용약관</a>' +
        (SL.CONFIG.KAKAO_CHANNEL ? ' · <a href="' + esc(SL.CONFIG.KAKAO_CHANNEL) + '" target="_blank" rel="noopener">문의</a>' : '') + '</p>' +
      (devs() ? '<p class="intro-foot intro-credit">만든 사람 · ' + devs() + '</p>' : '') +
    '</section>';
    SL.Account.providers();
  }

  /* ---------------- 홈 ---------------- */
  function home(showWelcome) {
    tab('home');
    Promise.all([SL.data.lessons(), SL.data.deck()]).then(function (r) {
      var lessons = r[0], deck = r[1], q = SL.Practice.queue(deck), latest = lessons[0];
      var personal = SL.mode === 'personal', acct = SL.mode === 'account';
      var welcome = !personal && !guest() && (showWelcome || (acct ? !SL.state.acctWelcomed : !SL.state.welcomed));
      var agg = SL.aggregatePatterns(lessons, 3);
      var weak = Object.keys(agg).filter(function (k) { return agg[k].n >= 8 && agg[k].err > 0; })
        .sort(function (a, b) { return agg[b].rate - agg[a].rate; }).slice(0, 3);
      var t = SL.today(), d = SL.state.days[t] || { a: 0, rec: 0, mp: 0 };
      view.innerHTML =
        '<header class="hero">' +
          '<div class="brand"><img class="logo-img" src="icons/icon-192.png" alt=""> SpeakLoop</div>' +
          ddayLine() +
        '</header>' +
        (welcome ? welcomeCard(lessons) : SL.AccountUI.guestBar()) + (personal ? '<div data-start-card></div>' : '') +
        '<section class="card today">' +
          '<div class="today-l"><h2>오늘의 연습</h2><p><b>' + q.due.length + '</b> 복습 · <b>' + q.fresh.length + '</b> 새 항목</p>' +
          '<p class="muted sm">🔥 ' + SL.currentStreak() + '일 연속 · 오늘 ' + d.a + '개 · 녹음 ' + (d.rec || 0) + '번</p></div>' +
          '<button class="btn primary big" data-start' + (q.all.length ? '' : ' disabled') + '>' + (q.all.length ? '시작 ▶' : '오늘 완료 ✓') + '</button>' +
        '</section>' +
        (weak.length ? '<section class="card"><h3>내 발음 약점 Top ' + weak.length + ' <span class="muted sm">최근 3개 수업</span></h3>' +
          weak.map(function (k, i) {
            return '<a class="weak-row" href="#/sound/' + k + '"><span class="rank">' + (i + 1) + '</span><span class="wk-name">' + esc(SL.patName(k)) +
              '<small>' + esc((SL.PAT[k] || {}).sym || '') + '</small></span>' + spark(agg[k].perLesson) + '<b class="wk-v">' + pct(agg[k].rate) + '</b></a>';
          }).join('') + '<a class="more" href="#/sounds">발음 사전 전체 →</a></section>' : '') +
        (latest ? '<section class="card"><h3>최근 수업</h3>' + lessonRow(latest) + '<a class="more" href="#/lessons">전체 ' + lessons.length + '개 →</a></section>' : emptyLessons()) +
        '<section class="card quick">' +
          '<a class="qk" href="#/practice/mp"><span>👂</span>최소대립쌍<br>듣기</a>' +
          '<a class="qk" href="#/practice/shadow"><span>🗣</span>문장<br>섀도잉</a>' +
          '<a class="qk" href="#/practice/list"><span>📋</span>연습 항목<br>전체</a>' +
        '</section>' +
        '<div data-ask></div>';
      if (personal) startCard($('[data-start-card]', view));
      var b = $('[data-start]', view);
      if (b) b.onclick = function () { SL.Sfx.unlock(); location.hash = '#/practice/today'; };
      var wc = $('[data-welcome-close]', view);
      if (wc) wc.onclick = function () {
        if (acct) SL.state.acctWelcomed = true; else SL.state.welcomed = true;
        SL.save();
        var card = $('[data-welcome]', view);
        if (card) { card.insertAdjacentHTML('afterend', SL.AccountUI.guestBar()); card.remove(); }
        // #/welcome 으로 들어왔으면 새로고침해도 다시 뜨지 않게 주소를 홈으로 바꿔 둔다
        if (/^#\/?welcome/.test(location.hash)) history.replaceState(null, '', '#/home');
      };
      var askBox = $('[data-ask]', view);
      if (latest && latest.analyzed) SL.data.analysis(latest.id).then(function (an) {
        // 그사이 다른 화면으로 넘어갔으면 칸이 없어졌다 (#view 는 그대로라 view.isConnected 로는 모름)
        if (an && an.ask_teacher && an.ask_teacher.length && askBox && askBox.isConnected)
          askBox.innerHTML = '<section class="card"><h3>🙋 다음 수업에서 선생님께</h3><ul class="plain ask">' + an.ask_teacher.slice(0, 4).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></section>';
      });
    });
  }
  function emptyLessons() {
    return SL.local || SL.mode === 'account' ? '<section class="card"><p>아직 수업이 없어요. 수업 녹음이나 대화 파일을 올려 보세요.</p><a class="btn primary" href="#/add">＋ 수업 올리기</a></section>'
      : '<section class="card"><p>아직 처리된 수업이 없어요.</p></section>';
  }
  function spark(pts) {
    if (!pts || pts.length < 2) return '<span class="spark"></span>';
    var w = 64, h = 22, max = Math.max.apply(null, pts.map(function (p) { return p[1]; }).concat([0.05]));
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + (i / (pts.length - 1) * w).toFixed(1) + ',' + (h - 2 - p[1] / max * (h - 4)).toFixed(1); }).join('');
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  function lessonRow(l) {
    var text = l.kind === 'text';
    return '<a class="lesson-row" href="#/lesson/' + esc(l.id) + '">' +
      '<div class="lr-date"><b>' + l.date.slice(5).replace('-', '/') + '</b><small>' + (text ? '대화' : Math.round(l.duration / 60) + '분') + '</small></div>' +
      '<div class="lr-main"><div class="lr-title">' + (l.sample ? '<span class="sample-tag">예시</span> ' : '') + esc(l.title || SL.fmtDate(l.date) + ' 수업') + '</div>' +
        (text ? '<div class="lr-meta">💬 대화 파일 · 내 발화 ' + pct(l.me_ratio) + (l.analyzed ? ' · 교정 ' + l.corrections : ' · <span class="muted">리포트 없음</span>') + '</div>'
        : (l.warn || []).indexOf('me_quiet') >= 0
          ? '<div class="lr-meta"><span class="warn-tag">🎧 듣기용</span> 내 목소리가 거의 녹음되지 않은 수업' + (l.analyzed ? ' · 교정 ' + l.corrections : '') + '</div>'
          : '<div class="lr-meta">' + ((l.warn || []).indexOf('me_soft') >= 0 ? '<span class="warn-tag">🎙 작게 녹음</span> ' : '') + '내 발화 ' + pct(l.me_ratio) + ' · ' + l.me_wpm + ' WPM · 발음 표시 <b class="red">' + l.flags_high + '</b>+' + l.flags_mid +
            (l.analyzed ? ' · 교정 ' + l.corrections : ' · <span class="muted">리포트 없음</span>') + '</div>') + '</div><span class="chev">›</span></a>';
  }

  /* ---------------- 수업 목록 ---------------- */
  function lessons() {
    tab('lessons');
    SL.data.lessons().then(function (ls) {
      view.innerHTML = '<header class="page-h"><h1>수업</h1><a class="btn sm' + (SL.local || SL.mode === 'account' ? ' primary' : '') + '" href="#/add">＋ 수업 추가</a>' +
        '<p class="muted">' + esc(SL.CONFIG.LESSON_DESC) + ' ' + ls.length + '개</p></header>' + SL.AccountUI.guestBar() +
        (ls.length ? '<section class="card list">' + ls.map(lessonRow).join('') + '</section>' : emptyLessons());
    });
  }

  /* ---------------- 연습 ---------------- */
  function practice(sub) {
    tab('practice');
    SL.data.deck().then(function (deck) {
      if (sub === 'today') {
        var q = SL.Practice.queue(deck);
        if (!q.all.length) { location.hash = '#/practice'; return; }
        return SL.Practice.session(view, q.all, '오늘의 연습', function () { location.hash = '#/home'; });
      }
      if (sub && sub.indexOf('mp') === 0) {
        var pid = sub.split('/')[1];
        if (pid) return SL.Practice.minimalPairs(view, pid, function () { location.hash = '#/practice/mp'; });
        return mpPicker();
      }
      if (sub === 'shadow') return shadowStart();
      if (sub === 'list') return itemList(deck);
      var q2 = SL.Practice.queue(deck);
      view.innerHTML = '<header class="page-h"><h1>연습</h1><p class="muted">들어 보고 → 따라 말하고 → 비교하고 → 반복</p></header>' +
        '<a class="card pr-card" href="#/practice/today"><span class="pr-ico">🔁</span><div><h3>오늘의 연습</h3><p class="muted">복습 ' + q2.due.length + ' · 새 항목 ' + q2.fresh.length + ' — 내 수업에서 나온 발음 단어와 교정 문장</p></div><span class="chev">›</span></a>' +
        '<a class="card pr-card" href="#/practice/mp"><span class="pr-ico">👂</span><div><h3>최소대립쌍 듣기</h3><p class="muted">right/light, think/sink… 여러 원어민 목소리로 귀 훈련 (HVPT)</p></div><span class="chev">›</span></a>' +
        '<a class="card pr-card" href="#/practice/shadow"><span class="pr-ico">🗣</span><div><h3>문장 섀도잉</h3><p class="muted">최근 수업의 선생님 문장을 듣고 리듬·억양까지 따라 하기</p></div><span class="chev">›</span></a>' +
        '<a class="card pr-card" href="#/practice/list"><span class="pr-ico">📋</span><div><h3>연습 항목 전체</h3><p class="muted">단어 ' + deck.filter(function (i) { return i.kind === 'word'; }).length + ' · 문장 ' + deck.filter(function (i) { return i.kind !== 'word'; }).length + '</p></div><span class="chev">›</span></a>';
    });
  }
  function mpPicker() {
    SL.data.lessons().then(function (ls) {
      var agg = SL.aggregatePatterns(ls, 3);
      var ps = SL.PATTERNS.filter(function (p) { return p.pairs && p.pairs.length; })
        .sort(function (a, b) { return ((agg[b.id] || {}).rate || 0) - ((agg[a.id] || {}).rate || 0); });
      view.innerHTML = '<header class="page-h"><a class="icon-btn" href="#/practice">←</a><h1>👂 최소대립쌍 듣기</h1><p class="muted">내 약점 순서예요. 귀로 구분할 수 있어야 입으로도 고쳐져요.</p></header>' +
        '<section class="card list">' + ps.map(function (p) {
          var m = SL.state.mp[p.id], a = agg[p.id];
          return '<a class="lesson-row" href="#/practice/mp/' + p.id + '"><div class="lr-main"><div class="lr-title">' + esc(p.name) + ' <small class="muted">' + esc(p.sym) + '</small></div>' +
            '<div class="lr-meta">' + esc(p.pairs.slice(0, 3).map(function (x) { return x.join('/'); }).join(' · ')) + '</div>' +
            '<div class="lr-meta">' + (a ? '내 오류율 ' + pct(a.rate) + ' · ' : '') + (m ? '듣기 정답률 ' + pct(m.c / m.a) + ' (' + m.a + '문제)' : '아직 안 해 봄') + '</div></div><span class="chev">›</span></a>';
        }).join('') + '</section>';
    });
  }
  function shadowStart() {
    SL.data.lessons().then(function (ls) {
      var ids = ls.filter(function (l) { return l.kind !== 'text'; }).slice(0, 3).map(function (l) { return l.id; });
      return Promise.all(ids.map(SL.data.transcript)).then(function (trs) {
        var pool = [];
        trs.forEach(function (tr) { tr.lines.forEach(function (ln) { var n = ln.w.length, d = ln.e - ln.s; if (ln.sp === 't' && n >= 5 && n <= 18 && d >= 1.5 && d <= 7) pool.push(Object.assign({ lid: tr.id }, ln)); }); });
        if (!pool.length) {
          view.innerHTML = '<header class="page-h"><a class="icon-btn" href="#/practice">←</a><h1>🗣 문장 섀도잉</h1></header>' +
            '<section class="card"><p>따라 할 수업 음성이 아직 없어요. 수업 녹음을 올리면 선생님 문장으로 섀도잉할 수 있어요.</p></section>';
          return;
        }
        SL.Practice.shadow(view, SL.shuffle(pool).slice(0, 8), function () { location.hash = '#/practice'; });
      });
    });
  }
  function itemList(deck) {
    var f = 'all';
    function draw() {
      var items = deck.filter(function (i) {
        var s = SL.statusOf(i.id);
        return f === 'all' || (f === 'word' && i.kind === 'word') || (f === 'sentence' && i.kind !== 'word') || f === s;
      });
      view.innerHTML = '<header class="page-h"><a class="icon-btn" href="#/practice">←</a><h1>📋 연습 항목</h1></header>' +
        '<div class="filters">' + [['all', '전체'], ['word', '단어'], ['sentence', '문장'], ['new', '새 항목'], ['learning', '연습 중'], ['mastered', '익힘']].map(function (x) {
          return '<button class="chip-btn' + (f === x[0] ? ' on' : '') + '" data-f="' + x[0] + '">' + x[1] + '</button>';
        }).join('') + '</div>' +
        '<section class="card list">' + (items.length ? items.map(function (i, k) {
          var s = SL.statusOf(i.id), badge = s === 'mastered' ? '<span class="st m">익힘</span>' : s === 'learning' ? '<span class="st l">상자 ' + SL.state.items[i.id].b + '</span>' : '<span class="st n">새</span>';
          return '<button class="item-row" data-k="' + deck.indexOf(i) + '">' + badge +
            (i.kind === 'word' ? '<b>' + esc(i.word) + '</b><span class="muted sm">' + esc((i.pats || []).map(SL.patName).join(', ')) + '</span>'
              : '<span class="ir-s">' + esc(i.better) + '</span>') + '</button>';
        }).join('') : '<p class="muted pad">항목이 없어요</p>') + '</section>';
      $$('[data-f]', view).forEach(function (b) { b.onclick = function () { f = b.getAttribute('data-f'); draw(); }; });
      $$('[data-k]', view).forEach(function (b) { b.onclick = function () { SL.UI.openItem(deck[+b.getAttribute('data-k')]); }; });
    }
    draw();
  }

  /* ---------------- 발음 사전 ---------------- */
  function sounds() {
    tab('sounds');
    SL.data.lessons().then(function (ls) {
      var agg = SL.aggregatePatterns(ls, 3);
      var ps = SL.PATTERNS.slice().sort(function (a, b) { return ((agg[b.id] || {}).rate || 0) - ((agg[a.id] || {}).rate || 0); });
      view.innerHTML = '<header class="page-h"><h1>발음 사전</h1><p class="muted">한국어 화자에게 흔한 영어 발음 패턴 · 내 오류율 높은 순 (최근 3개 수업)</p></header>' +
        '<section class="card list">' + ps.map(function (p) {
          var a = agg[p.id];
          return '<a class="weak-row" href="#/sound/' + p.id + '"><span class="wk-name">' + esc(p.name) + '<small>' + esc(p.sym) + '</small></span>' +
            (a ? spark(a.perLesson) + '<b class="wk-v">' + pct(a.rate) + '</b>' : '<span class="muted sm">검사 없음</span>') + '</a>';
        }).join('') + '</section>' +
        '<p class="muted sm pad">오류율 = 내 말에서 그 소리가 나와야 할 자리 중 한국어식으로 들린 비율. 원어민 낭독으로 검증했을 때 대부분 0~2%예요.</p>';
    });
  }
  function sound(id) {
    tab('sounds');
    var p = SL.PAT[id]; if (!p) { location.hash = '#/sounds'; return; }
    Promise.all([SL.data.lessons(), SL.data.deck()]).then(function (r) {
      var ls = r[0], deck = r[1], a = SL.aggregatePatterns(ls)[id];
      var mine = deck.filter(function (i) { return i.kind === 'word' && (i.pats || []).indexOf(id) >= 0; });
      view.innerHTML = '<header class="page-h"><a class="icon-btn" href="#/sounds">←</a><h1>' + esc(p.name) + '</h1><p class="sym">' + esc(p.sym) + '</p></header>' +
        '<section class="card"><p>' + esc(p.problem) + '</p><h3>👄 이렇게 내요</h3><ul class="how">' + p.how.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('') + '</ul></section>' +
        (a ? '<section class="card"><h3>내 오류율 추이</h3>' + lineChart(a.perLesson.map(function (x) { return { x: x[0].slice(5).replace('-', '/'), y: x[1] }; }), { pct: true }) + '</section>' : '') +
        (p.pairs.length ? '<section class="card"><h3>최소대립쌍 <span class="muted sm">눌러서 비교</span></h3><div class="pairs">' + p.pairs.map(function (x) {
          return '<div class="pair"><button class="chip-btn" data-w="' + esc(x[0]) + '">▶ ' + esc(x[0]) + '</button><span>vs</span><button class="chip-btn" data-w="' + esc(x[1]) + '">▶ ' + esc(x[1]) + '</button></div>';
        }).join('') + '</div><a class="btn primary" href="#/practice/mp/' + id + '">👂 듣기 퀴즈 시작</a></section>' : '') +
        '<section class="card"><h3>내 수업에서 걸린 단어 <span class="muted sm">' + mine.length + '</span></h3>' +
          (mine.length ? '<div class="flag-list">' + mine.map(function (i) { return '<button class="flag-chip ' + (i.high ? 'high' : 'mid') + '" data-item="' + deck.indexOf(i) + '">' + esc(i.word) + '</button>'; }).join('') + '</div>' : '<p class="muted">아직 없어요 👍</p>') +
        '</section>' +
        '<section class="card"><h3>연습 단어</h3><div class="flag-list">' + p.words.map(function (w) { return '<button class="flag-chip" data-pw="' + esc(w) + '">' + esc(w) + '</button>'; }).join('') + '</div></section>';
      $$('[data-w]', view).forEach(function (b) { b.onclick = function () { SL.Voice.play(b.getAttribute('data-w'), { rotate: true }).then(function (r) { if (r.reason === 'none') SL.toast('원어민 녹음이 없어요'); }); }; });
      $$('[data-item]', view).forEach(function (b) { b.onclick = function () { SL.UI.openItem(deck[+b.getAttribute('data-item')]); }; });
      $$('[data-pw]', view).forEach(function (b) {
        b.onclick = function () { var w = b.getAttribute('data-pw'); SL.UI.openItem({ id: 'p:' + id + ':' + w.toLowerCase(), kind: 'word', word: w, pats: [id], mine: [], teacher: [] }); };
      });
    });
  }

  /* ---------------- 기록·설정 ---------------- */
  function lineChart(pts, o) {
    o = o || {};
    if (!pts.length) return '<p class="muted">데이터 없음</p>';
    var W = 320, H = 120, L = 34, B = 20, T = 8, R = 8;
    var ys = pts.map(function (p) { return p.y; }), max = Math.max.apply(null, ys.concat([o.pct ? 0.05 : 1])) * 1.15, min = 0;
    var x = function (i) { return L + (pts.length === 1 ? (W - L - R) / 2 : i / (pts.length - 1) * (W - L - R)); };
    var y = function (v) { return T + (1 - (v - min) / (max - min)) * (H - T - B); };
    var fmt = function (v) { return o.pct ? Math.round(v * 100) + '%' : (Math.round(v * 10) / 10); };
    var grid = [0, 0.5, 1].map(function (f) { var v = min + (max - min) * f; return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 4) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + fmt(v) + '</text>'; }).join('');
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.y).toFixed(1); }).join('');
    var dots = pts.map(function (p, i) { return '<circle cx="' + x(i) + '" cy="' + y(p.y) + '" r="3"><title>' + p.x + ': ' + fmt(p.y) + '</title></circle>'; }).join('');
    var labels = pts.map(function (p, i) { return (pts.length <= 8 || i % Math.ceil(pts.length / 8) === 0) ? '<text x="' + x(i) + '" y="' + (H - 5) + '" text-anchor="middle">' + p.x + '</text>' : ''; }).join('');
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img"><g class="grid">' + grid + '</g><path class="ln" d="' + d + '"/><g class="dots">' + dots + '</g><g class="xl">' + labels + '</g></svg>';
  }
  function stats() {
    tab('stats');
    Promise.all([SL.data.lessons(), SL.data.deck(), SL.Takes.count()]).then(function (r) {
      var all = r[0].slice().reverse(), deck = r[1], takes = r[2], s = SL.state;
      var ls = all.filter(function (l) { return l.kind !== 'text'; });   // 속도 · 발음 그래프는 녹음 수업만
      var P = function (f, src) { return (src || ls).map(function (l) { return { x: l.date.slice(5).replace('-', '/'), y: f(l) }; }); };
      var mastered = deck.filter(function (i) { return SL.statusOf(i.id) === 'mastered'; }).length;
      var learning = deck.filter(function (i) { return SL.statusOf(i.id) === 'learning'; }).length;
      var days = Object.keys(s.days).length;
      var flagRate = function (l) { return l.me_words ? (l.flags_high + l.flags_mid) / l.me_words * 100 : 0; };
      view.innerHTML = '<header class="page-h"><h1>기록</h1></header>' +
        '<section class="card"><div class="tiles">' +
          '<div class="tile"><b>' + days + '</b><span>연습한 날</span></div><div class="tile"><b>🔥 ' + SL.currentStreak() + '</b><span>연속 (최고 ' + s.streak.best + ')</span></div>' +
          '<div class="tile"><b>' + mastered + '</b><span>익힌 항목</span></div><div class="tile"><b>' + learning + '</b><span>연습 중</span></div>' +
          '<div class="tile"><b>' + takes + '</b><span>내 녹음</span></div>' +
        '</div></section>' +
        '<section class="card"><h3>발음 표시 / 내 말 100단어</h3>' + lineChart(P(flagRate)) + '<p class="muted sm">낮아질수록 좋아요.</p></section>' +
        '<section class="card"><h3>내 말 속도 (WPM)</h3>' + lineChart(P(function (l) { return l.me_wpm; })) + '</section>' +
        '<section class="card"><h3>내가 말한 비율</h3>' + lineChart(P(function (l) { return l.me_ratio; }, all), { pct: true }) + '</section>' +
        '<section class="card"><h3>um·uh / 분</h3>' + lineChart(P(function (l) { return l.me_fpm; })) + '</section>';
    });
  }

  /* ---------------- #/settings 설정 탭: 내 계정 · 연습 · 백업 · 정보 ---------------- */
  function settings() {
    tab('settings');
    var s = SL.state;
    var opt = function (v, label, cur) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + label + '</option>'; };
    view.innerHTML = '<header class="page-h"><h1>설정</h1></header>' +
      SL.AccountUI.accountCard() +
      '<section class="card"><h3>🔁 연습</h3>' +
        '<label class="set-row">하루 새 항목 <select data-set="dailyNew">' + [5, 10, 15, 20].map(function (n) { return opt(n, n, s.settings.dailyNew); }).join('') + '</select></label>' +
        '<label class="set-row">원어민 발음 우선 지역 <select data-set="region">' + opt('ca', '캐나다 → 미국', s.settings.region) + opt('us', '미국 → 캐나다', s.settings.region) + '</select></label>' +
        '<label class="set-row">효과음 <input type="checkbox" data-set="sfx"' + (s.settings.sfx ? ' checked' : '') + '></label>' +
        '<label class="set-row">음성인식 채점' + (SL.SR.available() ? '' : ' <small class="muted">(이 브라우저 미지원)</small>') + ' <input type="checkbox" data-set="sr"' + (s.settings.sr ? ' checked' : '') + '></label>' +
        '<div class="set-btns"><button class="btn" data-mic>🎤 마이크 확인</button></div>' +
      '</section>' +
      '<section class="card"><h3>💾 백업</h3>' +
        '<p class="muted sm">' + (SL.Backup.withLessons()
          ? '진도 · 내 녹음 · 이 Mac의 수업(받아 적기 · 발음 분석 · 리포트 · 음성)을 파일 하나로 내보내요. 다른 Mac의 SpeakLoop 스튜디오에서 가져오면 그대로 옮겨져요.'
          : SL.mode === 'account' ? '진도는 내 계정에 저장돼 어느 기기에서 로그인해도 이어져요. 연습 녹음(내 목소리)은 이 기기에만 있어요 — 다른 기기로 옮기려면 내보내기 → 가져오기.'
          : '진도와 연습 녹음은 이 기기(브라우저)에만 저장돼요. 다른 기기로 옮기려면 내보내기 → 가져오기. 로그인하면 진도가 계정에 저장돼요.') + '</p>' +
        '<div class="set-btns"><button class="btn" data-export>⬇️ 내보내기</button><button class="btn" data-import>⬆️ 가져오기</button><input type="file" accept=".zip,.json,application/zip,application/json" data-file hidden></div>' +
      '</section>' +
      (SL.local || SL.Remote.cfg() ? '<section class="card"><h3>💻 내 Mac</h3>' +
        '<a class="more left" href="#/connect">📱 ' + (SL.remote ? '내 Mac과 연결됨' : SL.local ? '폰 연결 (바깥에서도 쓰기)' : '내 Mac과 연결하기 (올리기 · 정밀 분석)') + '</a>' +
        (SL.local && !SL.remote ? '<a class="more left" href="#/setup">⚙️ ' + (SL.mode === 'personal' ? '시작하기 · 스튜디오 설정' : '스튜디오 설정 (리포트 AI · D-day)') + '</a>' : '') +
      '</section>' : '') +
      '<section class="card"><h3>ℹ️ 정보</h3>' +
        (SL.mode === 'personal' ? '' : '<a class="more left" href="#/welcome">👋 처음 안내 다시 보기</a>') +
        (SL.local ? '' : '<a class="more left" href="#/guide">📖 사용법</a>') +
        '<a class="more left" href="#/about">🛠 어떻게 만드나요 (사용한 모델)</a>' +
        (SL.local ? '' : '<a class="more left" href="#/privacy">🔒 개인정보 처리방침</a><a class="more left" href="#/terms">📄 이용약관</a>') +
        (devs() ? '<p class="muted sm credit">만든 사람 · ' + devs() + '</p>' : '') +
        '<p class="muted sm">SpeakLoop v' + SL.CONFIG.APP_VERSION + ' · 원어민 녹음: Wikimedia Commons(Wiktionary, Lingua Libre, CC BY-SA)' +
          (SL.CONFIG.CONTACT && !SL.local ? ' · 문의: ' + esc(SL.CONFIG.CONTACT) : '') +
          (SL.CONFIG.KAKAO_CHANNEL && !SL.local ? ' · <a href="' + esc(SL.CONFIG.KAKAO_CHANNEL) + '" target="_blank" rel="noopener">카카오톡 채널</a>' : '') + '</p>' +
      '</section>';
    SL.AccountUI.bindAccountCard(view);
    if (SL.AccountUI.focusKey) SL.AccountUI.focusKey(view);
    $$('[data-set]', view).forEach(function (el) {
      el.onchange = function () {
        var k = el.getAttribute('data-set');
        s.settings[k] = el.type === 'checkbox' ? el.checked : (k === 'dailyNew' ? +el.value : el.value);
        if (k === 'region') SL.Voice.clear();
        SL.save(); SL.toast('저장했어요');
      };
    });
    var file = $('[data-file]', view), btns = $$('[data-export], [data-import]', view);
    var busy = function (on) { btns.forEach(function (b) { b.disabled = on; }); };
    var step = function (msg) { SL.toast(msg, 60000); };
    $('[data-mic]', view).onclick = function () { SL.Mic.check(); };
    $('[data-export]', view).onclick = function () {
      busy(true);
      SL.Backup.exportAll(step).then(function (m) {
        SL.toast('내보냈어요: 진도 · 내 녹음 ' + m.takes.length + '개' + (m.lessons.length ? ' · 수업 ' + m.lessons.length + '개' : ''), 3500);
      }).catch(function () { SL.toast('내보내지 못했어요', 3000); }).then(function () { busy(false); });
    };
    $('[data-import]', view).onclick = function () { file.click(); };
    file.onchange = function () {
      var f = file.files[0]; file.value = ''; if (!f) return;
      busy(true);
      SL.Backup.importFile(f, step).then(function (msg) {
        busy(false); SL.toast('', 1);
        if (!msg) return;
        alert(msg); location.reload();
      }).catch(function (e) {
        busy(false);
        var m = e && e.message;
        SL.toast(m && m !== '형식' && m !== 'zip' && !/JSON/.test(m) ? m : 'SpeakLoop 내보내기 파일이 아니에요', 3500);
      });
    };
  }

  /* ---------------- 사용한 모델 · 만든 방법 ---------------- */
  // 모델을 바꾸면 여기와 README '사용한 모델', pipeline/report.py 의 API · ENGINES 를 같이 고친다.
  /* ---------------- #/guide 사용법: 미리 보기 → 로그인 → 내 수업 ---------------- */
  function guide() {
    var acct = SL.mode === 'account', lid = DEMO_LESSON;
    var go = function (href, label) { return acct ? '' : '<a class="btn sm" href="' + href + '">' + label + '</a>'; };
    var step = function (title, body, ex) { return '<li><h3>' + title + '</h3><p>' + body + '</p>' + (ex || '') + '</li>'; };
    view.innerHTML = '<header class="page-h"><a class="icon-btn" href="#/home">←</a><h1>📖 사용법</h1>' +
      '<p class="muted">영어 수업을 녹음해서 올리면, 다시 듣고 · 고칠 점을 보고 · 따라 말하며 연습할 수 있게 만들어 줘요.</p></header>' +
      (acct ? '' : '<button class="btn primary big guide-tour" data-tour>▶ 1분 둘러보기 <small>실제 화면으로</small></button>') +
      SL.AccountUI.guestBar() +
      '<section class="card"><ol class="guide-steps">' +
        step('수업을 녹음해요', '화상영어 · 전화영어 · 회화 수업을 녹음해요. 줌 · 팀즈의 녹화나 폰 녹음기면 충분해요. ' +
          '녹음이 없으면 줌 · 팀즈 · 구글 미트 자막(vtt · srt)이나 클로바노트 · 카카오톡 대화 내보내기(txt)도 돼요.') +
        step('로그인하고 올려요', (acct ? '' : '카카오나 Google로 로그인하면 내 계정이 생겨요 (둘 다 쓰려면 설정 탭에서 연결해요). ') +
          '<b>＋ 수업 추가</b>에 파일을 끌어다 놓아요. 한 수업에 보통 5~15분 걸리고, 창을 닫아도 계속 처리돼요. ' +
          '교정 리포트까지 받으려면 <b>내 Claude API 키</b>를 넣고 리포트 AI(빠르게 · 균형 · 꼼꼼하게)를 골라요.',
          acct ? '<a class="btn sm primary" href="#/add">＋ 수업 올리기</a>' : '') +
        step('‘나’를 한 번 알려 줘요', '중간에 두 목소리를 짧게 들려주고 어느 쪽이 나인지 물어봐요. 대화 파일이면 내 이름을 골라요.') +
        step('스크립트로 다시 들어요', '받아 적은 문장을 누르면 그 부분부터 재생돼요. 내 발음이 걸린 단어에 표시가 붙어요.',
          go('#/lesson/' + lid, '🎧 예시 스크립트 보기')) +
        step('교정 리포트를 읽어요', '선생님이 고쳐 준 것, 어색한 표현, 발음 우선순위, 쓸 만한 표현, 다음 수업에서 물어볼 것을 정리해 줘요. ' +
          '리포트는 내 Claude API 키로 써요 — 키가 없으면 이 단계 없이 스크립트 · 발음 분석 · 연습을 만들어요.',
          go('#/lesson/' + lid + '/report', '📝 예시 리포트 보기')) +
        step('따라 말하며 연습해요', '리포트의 문장 · 단어가 <b>오늘의 연습</b> 카드가 돼요. 내 발음을 녹음해 원어민 발음과 비교하고, 헷갈리는 소리(r/l 등)는 귀로 구분하는 연습을 해요.',
          go('#/practice/today', '🎙 연습 해 보기')) +
      '</ol></section>' +
      (acct ? '' : '<section class="card cta-card"><h3>둘러봤다면, 내 수업으로 시작해요</h3>' +
        '<p class="muted sm">로그인하면 내 계정에 예시 수업 1개가 들어가고, 내 녹음을 올릴 수 있어요.</p>' + SL.AccountUI.loginButtons('big') + '</section>') +
      '<section class="card"><h3>자주 묻는 것</h3><dl class="guide-faq">' +
        '<dt>돈이 드나요?</dt><dd>받아 적기 · 발음 분석 · 연습은 무료예요 (한 사람이 한 달에 올릴 수 있는 수는 정해져 있어요). ' +
          '<b>교정 리포트</b>는 AI(Claude) 요금이 들어서 <b>내 Claude API 키</b>로 써요 — 요금은 내 Anthropic 계정에 청구되고, 리포트 1개에 빠르게 약 15원 · 균형 약 300원 · 꼼꼼하게 약 600원이에요.</dd>' +
        '<dt>Claude API 키는 어떻게 받나요?</dt><dd><a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a>에 가입 → 결제(Billing)에서 크레딧을 조금 넣고 → API Keys에서 키를 만들어요. ' +
          '로그인한 뒤 <b>설정 탭 → 내 Claude API 키</b>에 붙여 넣으면 돼요. 월 사용 한도를 걸어 두면 안심이에요. Claude 앱 구독(Pro · Max)과는 따로예요.</dd>' +
        '<dt>녹음은 어디로 가나요?</dt><dd>녹음 소리는 SpeakLoop 처리 컴퓨터에서만 받아 적고, 원본은 처리가 끝나면 바로 지워요. 리포트를 쓸 때는 받아 적은 글만 내 키로 AI(Claude)에 보내요. ' +
          '<a href="#/privacy">개인정보 처리방침</a></dd>' +
        '<dt>선생님 목소리가 들어가도 되나요?</dt><dd>선생님께 이 서비스로 분석한다는 걸 알리고 올려 주세요. 수업 화면에서 언제든 지울 수 있어요.</dd>' +
        '<dt>리포트 AI는 뭘 골라야 하나요?</dt><dd>처음이면 <b>균형</b>을 추천해요. 더 자세한 리포트가 필요하면 <b>꼼꼼하게</b>를 골라요. <a href="#/about">어떻게 만드나요 →</a></dd>' +
        (SL.CONFIG.KAKAO_CHANNEL || SL.CONFIG.CONTACT ? '<dt>궁금한 게 있거나 잘 안 되면?</dt><dd>' +
          (SL.CONFIG.KAKAO_CHANNEL ? '<a href="' + esc(SL.CONFIG.KAKAO_CHANNEL) + '" target="_blank" rel="noopener">카카오톡 채널 \'매실\'</a>로 물어보세요. ' : '') +
          (SL.CONFIG.CONTACT ? '이메일(' + esc(SL.CONFIG.CONTACT) + ')로 보내도 돼요.' : '') + '</dd>' : '') +
      '</dl></section>';
    if (!acct) SL.Account.providers();
  }

  // 만든 사람 (core.js DEVELOPERS) — 첫 화면 · 설정 · 어떻게 만드나요
  function devs() { return (SL.CONFIG.DEVELOPERS || []).map(esc).join(' · '); }

  function about() {
    tab('settings');
    var row = function (what, model, id, desc) {
      return '<div class="mdl-row"><div class="mdl-what">' + what + '</div><div class="mdl-body"><b class="mdl-name">' + model + '</b>' +
        (id ? '<code>' + id + '</code>' : '') + '<p>' + desc + '</p></div></div>';
    };
    var mac = SL.local && !SL.remote;   // 이 Mac 의 스튜디오 창: 리포트는 각자 구독 계정으로
    view.innerHTML = '<header class="page-h"><a class="icon-btn" href="#/settings">←</a><h1>어떻게 만드나요</h1>' +
      '<p class="muted">녹음 한 개가 수업이 되기까지 어떤 모델이 무엇을 하는지 정리했어요.</p></header>' +
      '<section class="card mdl-card"><h3>🎧 녹음 처리 — 공개 AI 모델</h3>' +
        '<p class="muted sm">' + (mac ? '이 Mac 안에서만 계산해요. 녹음 소리를 인터넷으로 보내지 않아요.'
          : '올린 녹음은 SpeakLoop 처리 컴퓨터(Apple 칩 Mac)에서 이 모델들로 처리해요. 녹음 소리를 외부 AI 회사로 보내지 않고, 원본 파일은 처리가 끝나면 바로 지워요.') + '</p>' +
        row('📝 받아 적기', 'Whisper large-v3-turbo', 'mlx-community/whisper-large-v3-turbo',
          'OpenAI가 공개한 음성 인식 모델을 Apple 칩에서 빠르게 돌리는 MLX 버전이에요. 문장과 단어마다 말한 시간까지 적어요.') +
        row('👥 누가 말했나', 'pyannote 3.0 + WeSpeaker ResNet34', 'sherpa-onnx',
          '목소리를 구간으로 나눠 줄마다 나/상대를 정해요. 처음에 ‘나’가 맞는지 한 번 물어봐요 (목소리 정보는 저장하지 않아요).') +
        row('👄 발음 판정', 'wav2vec2 XLSR-53 (음소 인식)', 'facebook/wav2vec2-xlsr-53-espeak-cv-ft',
          'Meta가 공개한 모델로, 녹음을 글자가 아니라 <b>소리(음소)</b> 단위로 들어요. 정답 소리는 <b>eSpeak NG</b>(미국 영어 발음 사전)로 만들고, ' +
          '한국인이 자주 바꾸는 소리(θ→s, r→l 등)와 비교해 어느 쪽에 더 가까운지 봐요.') +
      '</section>' +
      '<section class="card mdl-card"><h3>🤖 교정 리포트 — Claude</h3>' +
        (mac ? '<p class="muted sm">이 Mac은 지금 <b>' + esc(engineName()) + '</b>로 리포트를 써요 (내 구독 계정, 추가 요금 없음). <a href="#/setup">바꾸기 →</a></p>' +
          row('📋 교정 리포트', 'Claude Opus 5.5', 'claude-opus-5-5 · Claude Code', '내 Claude 구독으로 Claude Code가 리포트를 써요.') +
          row('📋 교정 리포트 (선택)', 'ChatGPT · Codex', 'codex exec · 그 계정의 기본 모델', 'ChatGPT 계정을 고르면 같은 규칙으로 OpenAI 모델이 리포트를 써요.')
        : '<p class="muted sm">받아 적은 글과 발음 판정 결과만 Anthropic의 Claude API로 보내 리포트를 써요. API로 보낸 내용은 AI 학습에 쓰이지 않아요. ' +
            '스크립트와 발음 판정 결과를 읽고, 선생님이 고쳐 준 것 · 어색한 표현 · 발음 우선순위 · 쓸 만한 표현 · 다음 수업에서 물어볼 것을 한국어로 정리해요. ' +
            '리포트는 <b>내 Claude API 키</b>(설정 탭)로 쓰고, 요금은 내 Anthropic 계정에 청구돼요. 키가 없으면 리포트 없이 만들고, 나중에 수업 화면에서 ‘리포트 쓰기’를 누를 수 있어요. ' +
            '<b>셋 중 하나를 골라요</b> (리포트 1개 기준 요금 어림).</p>' +
          row('⚡ 빠르게', 'Claude Haiku 5.5', 'claude-haiku-5-5 · Claude API · 약 15원', '가장 빠르고 가벼운 모델이에요. 핵심 교정 위주로 짚어요.') +
          row('⚖️ 균형 (추천)', 'Claude Sonnet 5.5', 'claude-sonnet-5-5 · Claude API · 약 300원', '속도와 꼼꼼함이 알맞은 모델이에요. 처음이면 이걸로 해 보세요.') +
          row('🔍 꼼꼼하게', 'Claude Opus 5.5', 'claude-opus-5-5 · Claude API · 약 600원', '가장 자세하고 정확하게 써요. 시간이 조금 더 걸려요. 예시 수업의 리포트도 이 모델로 썼어요.')) +
        '<p class="muted sm">정해진 형식 검사(validate.py)를 통과한 리포트만 저장해요. AI는 <b>글만 읽고 녹음 소리는 직접 듣지 않아요.</b> ' +
          '대화 파일(글)로 올린 수업은 음성이 없어서 발음 분석 없이 리포트만 만들어요.</p>' +
      '</section>' +
      '<section class="card mdl-card"><h3>📱 폰 · 브라우저</h3>' +
        row('🤖 기계가 알아들었나', '브라우저 내장 음성인식', 'Web Speech API',
          '따라 말하기에서 내 말을 기계가 어떤 단어로 알아들었는지 보여 줘요. 크롬에서는 Google 음성인식이 처리해요.') +
        row('🔊 원어민 발음', 'AI가 아닌 사람 녹음', 'Wikimedia Commons',
          '위키낱말사전 · Lingua Libre에 올라온 원어민 <b>사람 녹음</b>이에요. AI 음성(TTS)은 쓰지 않아요.') +
      '</section>' +
      (devs() ? '<section class="card mdl-card credit-card"><h3>🧑‍💻 만든 사람</h3>' +
        '<p>SpeakLoop은 <b>' + devs() + '</b>이 함께 기획하고 개발했어요.</p>' +
        '<p class="muted sm">소스 코드와 작업 기록: <a href="https://github.com/djaxodnjs1234/speakloop" target="_blank" rel="noopener">github.com/djaxodnjs1234/speakloop</a></p>' +
      '</section>' : '') +
      '<p class="muted sm">자동 판정이라 틀릴 수 있어요. 한 번의 결과보다 여러 번 반복되는 패턴과 추이를 보세요.</p>' +
      (SL.local ? '' : '<a class="more left" href="#/install">💻 (고급) 내 Mac에 직접 설치해서 쓰기 →</a>');
  }
  function engineName() { var e = SL.studio && SL.studio.engine; return e ? e.label + ' · ' + e.model : 'AI'; }

  /* ---------------- 내 Mac에 설치하기 (다른 사람용 안내) ---------------- */
  // install.sh 와 내용을 맞춘다. 리포트 AI 목록은 pipeline/report.py 의 ENGINES 와 같게.
  var INSTALL_CMD = 'bash -c "$(curl -fsSL https://raw.githubusercontent.com/djaxodnjs1234/speakloop/main/install.sh)"';
  function install() {
    tab('stats');
    var li = function (t) { return '<li>' + t + '</li>'; };
    view.innerHTML = '<header class="page-h"><a class="icon-btn" href="#/about">←</a><h1>💻 내 Mac에 설치하기</h1>' +
      '<p class="muted">SpeakLoop 스튜디오를 내 Mac에 설치하면 <b>내 수업 녹음</b>으로 받아 적기 · 발음 분석 · 교정 리포트를 만들고, 녹음할 때 발음 정밀 분석까지 쓸 수 있어요. 무료 공개 프로그램이에요.</p>' +
      (SL.local ? '' : '<p class="muted sm">설치 없이 쓰려면 <a href="#/login">로그인해서 올리기</a>가 더 간단해요. 설치판은 녹음과 기록을 모두 내 Mac에만 두고 싶은 분께 맞아요.</p>') + '</header>' +
      (SL.local ? '<section class="card"><p class="good-txt">✓ 이 Mac에는 이미 설치되어 있어요. <a href="#/setup">시작하기 →</a></p></section>' : '') +
      '<section class="card"><h3>이런 분께 맞아요</h3><ul class="plain inst">' +
        li('🍎 <b>Apple 칩(M1 이상) Mac</b> — 인텔 Mac, Windows, 폰에서는 설치할 수 없어요') +
        li('🇰🇷 <b>한국어가 모국어</b>인 영어 학습자 — 발음 판정이 한국인이 자주 바꾸는 소리(r/l, f/p, th …) 기준이에요') +
        li('🤖 리포트용 AI 계정 하나 — <b>Claude 유료 구독(Pro 이상)</b> 또는 <b>ChatGPT 유료 요금제(Plus 이상)</b>') +
        li('💾 빈 공간 약 6GB · ⏱ 설치 15~30분 (인터넷 속도에 따라)') +
      '</ul></section>' +
      '<section class="card"><h3>설치 (3단계)</h3><ol class="inst-steps">' +
        li('Mac에서 <b>터미널</b> 앱을 열어요. (⌘ + 스페이스 → “터미널” 입력 → Enter)') +
        li('아래 명령을 복사해 터미널에 붙여 넣고 Enter를 눌러요.' +
          '<div class="cmd"><code data-cmd>' + esc(INSTALL_CMD) + '</code><button class="btn sm primary" data-copy>복사</button></div>' +
          '<span class="muted sm">Mac 비밀번호를 물으면 입력해요(입력해도 글자가 보이지 않는 게 정상이에요). 처음 설치할 때 한 번 물어요.</span>') +
        li('끝나면 <b>SpeakLoop 스튜디오</b> 창이 열려요. <b>시작하기</b>에서 리포트 AI를 고르고 로그인한 뒤, 수업 녹음 파일을 끌어다 놓으면 돼요. ' +
          '화면 오른쪽 위 <b>메뉴 막대</b>에 SpeakLoop 아이콘이 생기고, Mac에 로그인할 때 자동으로 켜져요. 터미널 창은 필요 없어요.') +
      '</ol></section>' +
      '<section class="card"><h3>🔒 내 녹음은 어디로 가나요?</h3><ul class="plain inst">' +
        li('녹음 파일과 수업 기록은 <b>내 Mac에만</b> 저장돼요. 이 사이트에는 올라오지 않아요.') +
        li('교정 리포트를 쓸 때만 <b>받아 적은 글</b>을 내가 고른 AI 회사(Anthropic 또는 OpenAI)에 <b>내 계정으로</b> 보내요. 녹음 소리는 보내지 않아요.') +
        li('스튜디오 창은 그 Mac 안에서만 열려요. 그래서 폰에서는 내 수업을 볼 수 없어요.') +
      '</ul></section>' +
      '<section class="card"><h3>설치하면 생기는 것 · 업데이트 · 지우기</h3><ul class="plain inst">' +
        li('<code>~/SpeakLoop</code> 폴더(프로그램 + 내 수업 데이터 <code>mydata</code>), 메뉴 막대 앱 <code>~/Applications/SpeakLoop</code>(바탕화면에도)') +
        li('없을 때만: Homebrew, ffmpeg, eSpeak NG, uv, 그리고 무료 모델 3개(Whisper · wav2vec2 · 화자 구분)') +
        li('<b>업데이트</b>: 같은 명령을 다시 실행해요. 내 수업은 그대로 남아요.') +
        li('<b>지우기</b>: 메뉴 막대 SpeakLoop → 끄기, 그다음 <code>~/SpeakLoop</code> 폴더 · <code>~/Applications/SpeakLoop</code> · 바탕화면 바로가기를 휴지통에 버려요. 모델 캐시(<code>~/.cache/huggingface</code>)도 지우면 공간이 더 생겨요.') +
      '</ul></section>' +
      '<a class="more left" href="#/about">🛠 사용한 모델 보기</a>';
    $('[data-copy]', view).onclick = function () {
      var done = function () { SL.toast('복사했어요. 터미널에 붙여 넣으세요 (⌘V)'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(INSTALL_CMD).then(done, sel);
      else sel();
      function sel() { var r = document.createRange(); r.selectNodeContents($('[data-cmd]', view)); var s2 = getSelection(); s2.removeAllRanges(); s2.addRange(r); SL.toast('선택했어요. ⌘C로 복사하세요'); }
    };
  }

  /* ---------------- 라우터 ---------------- */
  function route() {
    var h = location.hash.replace(/^#\/?/, '') || (guest() ? 'intro' : 'home'), qi = h.indexOf('?'), query = qi >= 0 ? h.slice(qi + 1) : '';
    if (qi >= 0) h = h.slice(0, qi);
    var parts = h.split('/');
    SL.closeSheet();
    if (parts[0] !== 'lesson') SL.Player.destroy();
    SL.Clip.stop(); SL.Voice.stop();
    document.body.classList.toggle('in-lesson', parts[0] === 'lesson');
    document.body.classList.toggle('on-intro', parts[0] === 'intro' && guest());
    window.scrollTo(0, 0);
    // 카카오 계정: 동의 전에는 동의 화면만 (약관 · 처리방침은 읽을 수 있게)
    if (SL.Account.needAgree() && ['start', 'privacy', 'terms', 'delete-account'].indexOf(parts[0]) < 0) { tab(''); return SL.AccountUI.startScreen(view); }
    switch (parts[0]) {
      case 'lessons': return lessons();
      case 'lesson':
        tab('lessons');
        if (parts[2] === 'report' || parts[2] === 'pron') return SL.Player.open(view, parts[1], { line: null, pane: parts[2] });
        return SL.Player.open(view, parts[1], { line: parts[2] != null ? +parts[2] : null, pane: parts[2] != null ? 'script' : null });
      case 'welcome': return guest() ? intro() : home(true);
      case 'intro': if (guest()) return intro(); location.replace('#/home'); return;
      case 'tour': if (guest()) return SL.Tour.start(); location.replace('#/home'); return;
      case 'add':
        tab('lessons');
        // 이 Mac(스튜디오) · 연결한 Mac 이 있으면 Mac 으로 올리기, 아니면 카카오 계정으로 올리기
        if (SL.local || (SL.Remote.cfg() && SL.mode !== 'account')) return SL.StudioUI.addScreen(view);
        return SL.AccountUI.addScreen(view);
      case 'start': tab(''); if (SL.Account.needAgree()) return SL.AccountUI.startScreen(view); location.replace('#/home'); return;
      case 'login': tab(''); if (SL.mode === 'account' || SL.local) { location.replace('#/home'); return; } return SL.AccountUI.loginScreen(view);
      case 'guide': tab('home'); return guide();
      case 'privacy': case 'terms': tab('settings'); return SL.Legal.page(view, parts[0]);
      case 'delete-account': tab('settings'); return SL.Legal.deletePage(view);
      case 'practice': return practice(parts.slice(1).join('/'));
      case 'sounds': return sounds();
      case 'sound': return sound(parts[1]);
      case 'stats': return stats();
      case 'settings': return settings();
      case 'about': return about();
      case 'install': return install();
      case 'setup': tab('settings'); return SL.StudioUI.setupScreen(view);
      case 'connect': tab('settings'); return SL.RemoteUI.connectScreen(view);
      case 'pair': tab('settings'); return SL.RemoteUI.pairScreen(view, query);
      default: return home();
    }
  }
  SL.route = route;
  window.addEventListener('hashchange', route);
  // 다른 기기에서 한 연습이 맞춰지면 홈 · 기록 숫자를 다시 그림
  window.addEventListener('sl-synced', function () { if (/^(#\/?)?(home|stats)?$/.test(location.hash)) route(); });
  $('#sheet-backdrop').addEventListener('click', SL.closeSheet);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') SL.closeSheet(); });
  document.addEventListener('pointerdown', function () { SL.Sfx.unlock(); }, { once: true });
  SL.Account.ready.then(route);  // 내 PC 모드 · 카카오 계정인지 확인한 뒤 첫 화면

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
})(window.SL);
