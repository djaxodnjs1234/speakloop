/* =========================================================
   studio.js — 내 PC(Mac) 전용 기능
   - SL.Studio   : 스튜디오 서버(pipeline/studio.py) API
   - SL.StudioUI.addScreen : #/add 수업 추가 (끌어다 놓기 → 처리 → 리포트 → (주인만) 사이트에 올리기)
   - SL.StudioUI.setupScreen : #/setup 시작하기 (모델 준비 · 리포트 AI 설치·로그인 · 내 정보)
   - SL.StudioUI.analyze   : 연습 녹음 발음 정밀 분석 (어느 소리가 틀렸는지 + 입 모양)
   - SL.StudioUI.lock      : 폰·공개 사이트에서 보여 주는 '내 PC에서만' 안내
   ========================================================= */
(function (SL) {
  'use strict';
  var $ = SL.$, $$ = SL.$$, esc = SL.esc;

  /* 이 Mac 창이면 같은 주소, 폰 · 공개 사이트면 연결한 Mac 주소(+ 연결 열쇠)로 부른다 (core.js SL.Remote) */
  function api(path, opts) {
    opts = opts || {};
    opts.headers = SL.Remote.headers(opts.headers);
    return fetch(SL.Remote.url('api/' + path), opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; });
    });
  }
  SL.Studio = {
    score: function (blob, text, mime) {
      return api('score?text=' + encodeURIComponent(text) + '&type=' + encodeURIComponent(mime || blob.type || ''), { method: 'POST', body: blob });
    },
    check: function (name, date, overwrite) {
      return api('check?name=' + encodeURIComponent(name) + (date ? '&date=' + date : '') + (overwrite ? '&overwrite=1' : ''));
    },
    /* XHR 로 올려야 진행률을 볼 수 있음 */
    upload: function (file, date, overwrite, onProgress) {
      return new Promise(function (res, rej) {
        var x = new XMLHttpRequest();
        x.open('POST', SL.Remote.url('api/upload?name=' + encodeURIComponent(file.name) + (date ? '&date=' + date : '') + (overwrite ? '&overwrite=1' : '')));
        if (SL.Remote.key) x.setRequestHeader('Authorization', 'Bearer ' + SL.Remote.key);
        x.upload.onprogress = function (e) { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
        x.onload = function () { var j = {}; try { j = JSON.parse(x.responseText); } catch (e) { /* 무시 */ } j._status = x.status; res(j); };
        x.onerror = function () { rej(new Error('network')); };
        x.send(file);
      });
    },
    jobs: function () { return api('jobs').then(function (j) { return j.jobs || []; }); },
    speaker: function (id, swap) { return api('jobs/' + id + '/speaker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ swap: !!swap }) }); },
    retry: function (id) { return api('jobs/' + id + '/retry', { method: 'POST' }); },
    setup: function () { return api('setup'); },
    saveSettings: function (o) { return api('settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); },
    engine: function (id, act) { return api('engines/' + id + '/' + act, { method: 'POST' }); },
    models: function () { return api('setup/models', { method: 'POST' }); }
  };
  function engineLabel() { var e = SL.studio && SL.studio.engine; return e ? e.label + (e.id === 'claude' ? ' Opus 5.5' : '') : 'AI'; }

  var UI = SL.StudioUI = {};

  /* ---------------- 잠금 안내 (내 Mac 과 연결 안 됨) ----------------
     연결한 적 있는데 Mac 이 응답 없으면 '꺼져 있음' + 다시 연결, 아니면 연결 · 설치 안내 */
  UI.lock = function (title, desc) {
    if (SL.remoteDown) {
      return '<div class="pc-lock"><div class="pc-lock-h">' + title + ' <span class="pc-badge off">💻 Mac 꺼져 있음</span></div>' +
        '<p class="muted sm">연결한 Mac이 꺼져 있거나 잠들어 있어요. Mac에서 메뉴 막대의 <b>SpeakLoop</b>를 켜 두면 여기서 바로 돼요.</p>' +
        '<button class="btn sm" data-reconnect>↻ 다시 연결</button></div>';
    }
    return '<div class="pc-lock"><div class="pc-lock-h">' + title + ' <span class="pc-badge off">💻 내 Mac 필요</span></div>' +
      '<p class="muted sm">' + desc + '</p><a class="more left" href="#/connect">📱 내 Mac과 연결하기 →</a></div>';
  };

  /* ---------------- 연습 녹음 발음 정밀 분석 ---------------- */
  var REASON = {
    short: '녹음이 너무 짧아요. 단어를 끝까지 말한 뒤 멈춰 주세요.',
    quiet: '소리가 너무 작아요. 마이크에 조금 더 가까이 대고 다시 해 보세요.',
    text: '분석할 영어 단어가 없어요.',
    model: '발음 모델을 불러오지 못했어요. 스튜디오 창(터미널)의 기록을 확인해 주세요.'
  };
  function phrase(c) {
    if (c.p === 'EPEN') return '끝소리 <span class="ph">' + esc(c.exp) + '</span> 뒤에 ‘으’가 붙어 들려요';
    if (c.p === 'W_DROP') return '<span class="ph">w</span> 소리가 빠져 들려요';
    return '<span class="ph">' + esc(c.exp) + '</span> 대신 <span class="ph bad">' + esc(c.got) + '</span>처럼 들려요';
  }
  function tips(pid, open) {
    var P = SL.PAT[pid];
    if (!P) return '';
    return '<details class="pa-tip"' + (open ? ' open' : '') + '><summary>👄 ' + esc(P.name) + ' — 이렇게 내요</summary>' +
      (P.problem ? '<p class="muted sm">' + esc(P.problem) + '</p>' : '') +
      '<ol>' + (P.how || []).map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('') + '</ol>' +
      '<a class="more left" href="#/sound/' + pid + '">발음 사전에서 더 보기 →</a></details>';
  }
  UI.render = function (el, r, pats) {
    var h = '<div class="pa-h">🔬 내 발음 분석 <span class="pc-badge">💻 내 PC</span></div>';
    if (!r || r.ok === false || r.error) {
      el.innerHTML = h + '<p class="muted">' + esc((r && (REASON[r.reason] || r.error)) || '분석하지 못했어요.') + '</p>';
      return;
    }
    var issues = (r.checks || []).filter(function (c) { return c.c !== 'ok'; })
      .sort(function (a, b) { return (a.c === 'high' ? 0 : 1) - (b.c === 'high' ? 0 : 1) || a.lpr - b.lpr; });
    var checked = (r.checks || []).length;
    if (!issues.length && r.sim < 0.3) h += '<p class="pa-v warn">❓ 정답과 꽤 다르게 들려요. 단어를 또박또박 다시 말해 보세요.</p>';
    else if (!issues.length) h += '<p class="pa-v good">✓ 좋아요! 검사한 소리 ' + checked + '개 모두 정답에 가까워요.</p>';
    else h += '<p class="pa-v bad">⚠️ ' + issues.length + '곳을 고쳐 보세요</p>';
    h += '<div class="pa-ipa"><span>정답 소리 <b>/' + esc(r.expected) + '/</b></span><span class="muted">기계가 들은 소리 /' + esc(r.heard || '…') + '/ (참고)</span></div>';
    var shown = {};
    issues.forEach(function (c, i) {
      h += '<div class="pa-issue ' + c.c + '"><div><b>' + esc(c.w) + '</b> — ' + phrase(c) +
        ' <span class="pa-conf">' + (c.c === 'high' ? '확실' : '조금 의심') + '</span></div>' +
        (shown[c.p] ? '' : tips(c.p, true)) + '</div>';
      shown[c.p] = 1;
    });
    if (!issues.length) {
      var okPats = {};
      (r.checks || []).forEach(function (c) { okPats[c.p] = 1; });
      (pats || []).filter(function (p) { return okPats[p]; }).forEach(function (p) {
        h += '<div class="pa-issue ok"><div>✓ <b>' + esc(SL.patName(p)) + '</b> 소리 잘 났어요</div>' + tips(p, false) + '</div>';
      });
    }
    h += '<p class="muted sm">Mac의 wav2vec2 음소 모델이 판정했어요(<a href="#/about">사용한 모델</a>). 자동 판정이라 틀릴 수 있으니, 같은 결과가 여러 번 나오면 믿으세요.</p>';
    el.innerHTML = h;
  };
  UI.analyze = function (el, blob, mime, text, pats) {
    el.hidden = false;
    el.innerHTML = '<div class="pa-h">🔬 내 발음 분석 <span class="pc-badge">💻 내 PC</span></div><p class="sr-listen">소리 하나하나 분석하는 중…</p>';
    return SL.Studio.score(blob, text, mime).then(function (r) { if (el.isConnected) UI.render(el, r, pats); })
      .catch(function () { if (el.isConnected) UI.render(el, { ok: false, error: 'Mac에 연결하지 못했어요. Mac의 SpeakLoop가 켜져 있는지 확인해 주세요.' }); });
  };

  /* ---------------- #/add 수업 추가 ---------------- */
  var STATUS = { queued: '기다리는 중', running: '진행 중', need_speaker: '확인 필요', done: '완료', error: '멈춤' };
  var poll = 0;

  UI.addScreen = function (view) {
    clearTimeout(poll);
    var personal = SL.mode === 'personal';
    var head = '<header class="page-h"><a class="icon-btn" href="#/lessons">←</a><h1>＋ 수업 추가</h1>' +
      '<p class="muted">수업 녹음을 올리면 받아 적기(Whisper) · 발음 분석(wav2vec2) · 교정 리포트(' + esc(SL.local ? engineLabel() : 'AI') + ')를 만들어 ' +
      (personal ? '이 Mac에 저장해요. ' : '사이트에 올려요. ') + '<a href="#/about">사용한 모델 →</a></p></header>';
    if (!SL.local) {
      view.innerHTML = head + '<section class="card">' +
        '<div class="drop disabled"><div class="drop-ico">📂</div><b>녹음 파일을 여기에 끌어다 놓기</b></div>' +
        UI.lock('수업 녹음 올리기', '녹음 처리는 내 Mac이 무료 모델로 해요. Mac에서 <b>SpeakLoop</b>를 켜 두고 이 기기를 연결하면 여기(웹)서 바로 올릴 수 있어요.') +
        '</section>';
      return;
    }
    view.innerHTML = head +
      '<section class="card">' +
        '<label class="drop" data-drop><input type="file" accept="audio/*,video/*,.mp3,.m4a,.wav,.aac,.ogg,.flac,.amr,.3gp" multiple hidden data-file>' +
          '<div class="drop-ico">📂</div><b>녹음 파일을 여기에 끌어다 놓기</b>' +
          '<span class="muted sm">또는 눌러서 고르기 · mp3, m4a, wav … 여러 개도 돼요</span></label>' +
        '<div data-pending></div>' +
        '<p class="muted sm">파일 이름에 날짜(예: 2026-12-04)가 있으면 그 날짜 수업이 돼요. 한 수업에 5~10분 걸려요. ' +
          (SL.remote ? '올린 뒤에는 이 화면을 닫아도 Mac이 계속 처리해요(Mac은 켜 두세요). ' : '이 창과 Mac을 켜 두세요. ') +
          (personal ? '수업과 녹음은 이 Mac에만 저장되고, 이 창에서 듣고 연습해요. <a href="#/setup">⚙️ 시작하기 · 설정</a>' : '끝나면 GitHub에 자동으로 올라가 폰에서도 보여요.') + '</p>' +
      '</section>' +
      '<div data-jobs></div>';
    var drop = $('[data-drop]', view), input = $('[data-file]', view);
    input.onchange = function () { take(input.files); input.value = ''; };
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { take(e.dataTransfer.files); });
    // 창 아무 데나 떨어뜨려도 브라우저가 파일을 열어 버리지 않게
    view.addEventListener('dragover', function (e) { e.preventDefault(); });
    view.addEventListener('drop', function (e) { e.preventDefault(); if (!drop.contains(e.target)) take(e.dataTransfer.files); });

    function take(files) { Array.prototype.forEach.call(files || [], function (f) { prepare(f, null, false); }); }

    function prepare(file, date, overwrite) {
      SL.Studio.check(file.name, date, overwrite).then(function (c) {
        if (c.error === 'not_audio') return SL.toast(file.name + ': 녹음 파일이 아니에요', 3000);
        if (c.error === 'busy') return SL.toast(c.lid + ' 수업은 이미 처리 중이에요', 3000);
        if (c.error === 'need_date') return askDate(file);
        if (c.error === 'need_setup') return needSetup();
        if (c.error === 'exists') {
          if (confirm(SL.fmtDate(c.lid) + ' 수업이 이미 있어요. 새 녹음으로 바꿔서 다시 만들까요?')) prepare(file, c.lid, true);
          return;
        }
        send(file, c.lid, overwrite);
      }).catch(function () { SL.toast('스튜디오에 연결하지 못했어요', 3000); });
    }

    function askDate(file) {
      var box = document.createElement('div');
      box.className = 'pending';
      box.innerHTML = '<div><b>' + esc(file.name) + '</b><div class="muted sm">파일 이름에 날짜가 없어요. 수업한 날을 골라 주세요.</div></div>' +
        '<input type="date" value="' + SL.today() + '" data-d><button class="btn primary" data-go>올리기</button><button class="btn" data-x>취소</button>';
      $('[data-pending]', view).appendChild(box);
      $('[data-go]', box).onclick = function () { var d = $('[data-d]', box).value; if (!d) return; box.remove(); prepare(file, d, false); };
      $('[data-x]', box).onclick = function () { box.remove(); };
    }

    function needSetup() {
      var el = $('[data-pending]', view);
      if ($('[data-needsetup]', el)) return;
      var box = document.createElement('div');
      box.className = 'pending'; box.setAttribute('data-needsetup', '');
      box.innerHTML = '<div><b>리포트를 쓸 AI가 아직 준비되지 않았어요</b><div class="muted sm">시작하기에서 Claude나 ChatGPT를 설치하고 로그인해 주세요.</div></div>' +
        '<a class="btn primary" href="#/setup">시작하기 →</a>';
      el.appendChild(box);
    }

    function send(file, lid, overwrite) {
      var box = document.createElement('div');
      box.className = 'pending';
      box.innerHTML = '<div><b>' + esc(SL.fmtDate(lid)) + ' 수업</b><div class="muted sm">' + esc(file.name) + ' · 올리는 중 <span data-p>0</span>%</div></div><div class="meter"><i data-m></i></div>';
      $('[data-pending]', view).appendChild(box);
      SL.Studio.upload(file, lid, overwrite, function (p) {
        $('[data-p]', box).textContent = Math.round(p * 100); $('[data-m]', box).style.width = Math.round(p * 100) + '%';
      }).then(function (j) {
        box.remove();
        if (j.error) { SL.toast('올리지 못했어요: ' + j.error, 3500); return; }
        refresh();
      }).catch(function () { box.remove(); SL.toast('올리지 못했어요 (스튜디오 연결 확인)', 3500); });
    }

    var seenDone = {};
    function refresh() {
      clearTimeout(poll);
      if (!view.isConnected || !/^#\/add/.test(location.hash)) return;
      SL.Studio.jobs().then(function (jobs) {
        if (!view.isConnected || !/^#\/add/.test(location.hash)) return;
        drawJobs(jobs);
        jobs.forEach(function (j) { if (j.status === 'done' && !seenDone[j.id]) { seenDone[j.id] = 1; SL.data.reset(); } });
        var active = jobs.some(function (j) { return j.status === 'queued' || j.status === 'running' || j.status === 'need_speaker'; });
        poll = setTimeout(refresh, active ? 2000 : 8000);
      }).catch(function () { poll = setTimeout(refresh, 5000); });
    }

    function drawJobs(jobs) {
      var el = $('[data-jobs]', view);
      // 화자 확인 화면이 이미 떠 있으면 다시 그리지 않음 (듣는 중 끊기지 않게)
      if (jobs.some(function (j) { return j.status === 'need_speaker' && $('.spk[data-job="' + j.id + '"]', el); })) return;
      el.innerHTML = jobs.length ? '<h3 class="sec-h">처리 기록</h3>' + jobs.map(jobCard).join('') : '';
      $$('[data-keep]', el).forEach(function (b) { b.onclick = function () { answer(b.getAttribute('data-keep'), false); }; });
      $$('[data-swap]', el).forEach(function (b) { b.onclick = function () { answer(b.getAttribute('data-swap'), true); }; });
      $$('[data-retry]', el).forEach(function (b) { b.onclick = function () { SL.Studio.retry(b.getAttribute('data-retry')).then(refresh); }; });
      $$('[data-clip]', el).forEach(function (b) {
        b.onclick = function () { var a = b.getAttribute('data-clip').split('|'); SL.Clip.play(a[0], +a[1], +a[2], { pad: 0.1, src: SL.Remote.media(a[0]) }); };
      });
    }
    function answer(id, swap) {
      SL.Clip.stop();
      var spk = $('.spk[data-job="' + id + '"]', view); if (spk) spk.removeAttribute('data-job');
      SL.Studio.speaker(id, swap).then(refresh);
    }

    function jobCard(j) {
      var title = SL.fmtDate(j.lid) + ' 수업';
      var steps = j.steps.map(function (s) {
        var st = j.done.indexOf(s.id) >= 0 ? 'done' : (j.step === s.id ? (j.status === 'error' ? 'err' : 'now') : '');
        return '<li class="' + st + '">' + esc(s.label) + '</li>';
      }).join('');
      var h = '<section class="card job st-' + j.status + '"><div class="job-h"><b>' + esc(title) + '</b>' +
        '<span class="job-st">' + (STATUS[j.status] || j.status) + '</span></div>' +
        '<div class="muted sm">' + esc(j.name || '') + '</div><ol class="job-steps">' + steps + '</ol>';
      if (j.status === 'need_speaker' && j.speaker) {
        var row = function (l) {
          return '<div class="spk-row"><button class="chip-btn sm" data-clip="' + j.lid + '|' + l.s + '|' + l.e + '">▶</button><span>' + esc(l.text) + '</span></div>';
        };
        h += '<div class="spk" data-job="' + j.id + '"><p><b>누가 나인지 확실하지 않아요.</b> ‘나’로 고른 문장이 내 목소리가 맞나요? ▶로 들어 보세요.</p>' +
          '<h4>🙋 나로 고른 목소리</h4>' + j.speaker.me.map(row).join('') +
          '<h4>👩‍🏫 선생님으로 고른 목소리</h4>' + j.speaker.t.map(row).join('') +
          '<div class="spk-btns"><button class="btn primary" data-keep="' + j.id + '">맞아요</button><button class="btn" data-swap="' + j.id + '">반대예요 (바꾸기)</button></div></div>';
      }
      if (j.status === 'error') {
        h += '<p class="red">' + esc(j.error || '멈췄어요') + '</p><button class="btn" data-retry="' + j.id + '">↻ 다시 시도</button>' +
          (/시작하기/.test(j.error || '') ? ' <a class="btn" href="#/setup">⚙️ 시작하기 열기</a>' : '');
      }
      if (j.status === 'done') {
        var r = j.result || {};
        h += '<p class="good-txt">✓ ' + (personal ? '수업을 추가했어요' : '사이트에 추가했어요') + (r.me_ratio != null ? ' · 내 발화 ' + Math.round(r.me_ratio * 100) + '%' : '') +
          (r.corrections ? ' · 고칠 점 ' + r.corrections + '개' : '') + '</p>' +
          (SL.remote ? '<p class="muted sm">사이트에 반영되기까지 1~2분 걸려요. 안 열리면 잠시 뒤 다시 눌러 주세요.</p>' : '') +
          '<a class="btn primary" href="#/lesson/' + j.lid + '">수업 열기 →</a>';
      }
      if (j.log && j.log.length && j.status !== 'done') {
        h += '<details class="job-log"><summary>진행 기록</summary><pre>' + esc(j.log.join('\n')) + '</pre></details>';
      }
      return h + '</section>';
    }
    refresh();
  };

  /* ---------------- #/setup 시작하기 (모델 · 리포트 AI · 내 정보) ---------------- */
  var LEVELS = ['초급', '초중급', '중급', '중상급', '고급'];
  UI.setupScreen = function (view) {
    var personal = SL.mode === 'personal';
    var head = '<header class="page-h"><a class="icon-btn" href="#/home">←</a><h1>' + (personal ? '🚀 시작하기' : '⚙️ 스튜디오 설정') + '</h1>' +
      '<p class="muted">' + (personal ? '이 Mac에서 수업을 올리려면 아래를 차례로 준비해요. 한 번만 하면 돼요.' : '리포트 AI와 목표(D-day) 같은 스튜디오 설정이에요.') + '</p></header>';
    if (!SL.local) {
      view.innerHTML = head + '<section class="card">' + UI.lock('시작하기 · 설정', 'Mac에 SpeakLoop 스튜디오를 설치하면 이 화면에서 준비 상태와 리포트 AI를 고를 수 있어요.') + '</section>';
      return;
    }
    if (SL.remote) {  // 설치 · 로그인은 Mac 에 터미널 창을 여는 일이라 Mac 앞에서 한다
      view.innerHTML = head + '<section class="card"><p>✓ 내 Mac과 연결되어 있어요.</p>' +
        '<p class="muted sm">리포트 AI · 목표 같은 설정은 Mac에서 해요. Mac 메뉴 막대의 <b>SpeakLoop</b> → <b>설정 · 리포트 AI</b>를 눌러 주세요.</p></section>';
      return;
    }
    view.innerHTML = head + '<p class="muted">확인하는 중…</p>';
    load();

    function load() {
      SL.Studio.setup().then(draw).catch(function () { view.innerHTML = head + '<p class="red">스튜디오에 연결하지 못했어요.</p>'; });
    }
    function ok(v, yes, no) { return v ? '<span class="chk ok">✓ ' + (yes || '준비됨') + '</span>' : '<span class="chk no">✗ ' + (no || '없음') + '</span>'; }

    function draw(st) {
      if (!view.isConnected || !/^#\/setup/.test(location.hash)) return;
      var m = st.models, s = st.settings, r = st.ready;
      var mRow = function (label, v, note) { return '<div class="set-chk"><span>' + label + (note ? ' <small class="muted">' + note + '</small>' : '') + '</span>' + ok(v) + '</div>'; };
      var engines = Object.keys(st.engines).map(function (id) {
        var e = st.engines[id], sel = s.engine === id;
        var login = e.logged_in === true ? ok(true, '로그인됨' + (e.expires ? ' · ' + e.expires + '까지' : ''))
          : e.logged_in === false ? ok(false, '로그인 필요', '로그인 필요') : (e.installed ? '<span class="chk">? 로그인 확인 전</span>' : '');
        return '<label class="eng' + (sel ? ' sel' : '') + '"><input type="radio" name="eng" value="' + id + '"' + (sel ? ' checked' : '') + '>' +
          '<div class="eng-main"><b>' + esc(e.label) + '</b> <small class="muted">' + esc(e.model) + '</small>' +
          '<div class="muted sm">필요한 계정: ' + esc(e.account) + '</div>' +
          '<div class="eng-st">' + ok(e.installed, '설치됨', '설치 안 됨') + ' ' + login + '</div>' +
          '<div class="eng-btns">' + (e.installed ? '' : '<button class="btn sm primary" data-eng="' + id + '|install">설치</button>') +
            (e.installed ? '<button class="btn sm" data-eng="' + id + '|login">로그인</button><button class="btn sm" data-eng="' + id + '|test">연결 확인</button>' : '') +
          '</div><div class="muted sm" data-eng-msg="' + id + '"></div></div></label>';
      }).join('');
      view.innerHTML = head +
        '<section class="card"><h3>① 프로그램 · 모델 ' + ok(r.models) + '</h3>' +
          mRow('소리 변환 (ffmpeg)', m.ffmpeg) + mRow('발음 사전 (eSpeak NG)', m.espeak) +
          mRow('화자 구분 모델', m.diar, '약 30MB') + mRow('받아 적기 모델 (Whisper)', m.whisper, '약 1.6GB') + mRow('발음 판정 모델 (wav2vec2)', m.phoneme, '약 1.3GB') +
          (r.models ? '<p class="muted sm">모두 이 Mac 안에서 무료로 돌아가요.</p>'
            : (!m.ffmpeg || !m.espeak ? '<p class="muted sm">ffmpeg·eSpeak NG가 없으면 <a href="#/install">설치 명령</a>을 터미널에서 다시 실행해 주세요.</p>' : '') +
              '<button class="btn primary" data-models>모델 받기 (터미널 창이 열려요)</button>') +
        '</section>' +
        '<section class="card"><h3>② 리포트를 쓸 AI ' + ok(r.ai, '준비됨', '준비 필요') + '</h3>' +
          '<p class="muted sm">교정 리포트는 내가 가진 AI 계정으로 써요. 하나만 고르면 돼요. AI에게는 <b>받아 적은 글만</b> 보내고 녹음 소리는 보내지 않아요. ' +
          '[설치]·[로그인]을 누르면 터미널 창이 열려요. 거기서 끝낸 뒤 [연결 확인]을 눌러 주세요.</p>' +
          '<div class="engs">' + engines + '</div>' +
        '</section>' +
        '<section class="card"><h3>③ 내 정보</h3>' +
          '<label class="set-row">목표 <input type="text" maxlength="30" placeholder="예: 어학연수 시작" value="' + esc(s.goal_name) + '" data-s="goal_name"></label>' +
          '<label class="set-row">목표 날짜 <input type="date" value="' + esc(s.goal_date) + '" data-s="goal_date"></label>' +
          '<label class="set-row">수업 설명 <input type="text" maxlength="40" placeholder="예: 원어민 선생님과의 화상 수업" value="' + esc(s.lesson_desc) + '" data-s="lesson_desc"></label>' +
          '<label class="set-row">영어 수준 <select data-s="level">' + LEVELS.map(function (l) { return '<option' + (l === s.level ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></label>' +
          '<p class="muted sm">목표 날짜를 넣으면 홈에 D-day가 보여요. 리포트를 쓸 때 AI에게 수준과 수업 설명을 알려 줘요.</p>' +
          '<button class="btn" data-save>저장</button>' +
        '</section>' +
        '<section class="card"><h3>④ 수업 올리기 ' + ok(r.lesson, '수업 ' + st.lessons + '개', '아직 없음') + '</h3>' +
          '<p class="muted sm">수업 녹음 파일(mp3, m4a …)을 끌어다 놓으면 받아 적기부터 리포트까지 자동으로 해요.</p>' +
          '<a class="btn' + (r.models && r.ai ? ' primary' : '') + '" href="#/add">＋ 수업 올리기</a>' +
        '</section>' +
        '<button class="btn" data-reload>↻ 상태 다시 확인</button>';

      $('[data-reload]', view).onclick = load;
      var mb = $('[data-models]', view);
      if (mb) mb.onclick = function () { SL.Studio.models().then(function () { SL.toast('터미널 창에서 모델을 받고 있어요. 끝나면 ↻를 눌러 주세요.', 4000); }); };
      $$('input[name=eng]', view).forEach(function (r) {
        r.onchange = function () { save({ engine: r.value }).then(load); };
      });
      $$('[data-eng]', view).forEach(function (b) {
        b.onclick = function (e) {
          e.preventDefault();
          var a = b.getAttribute('data-eng').split('|'), msg = $('[data-eng-msg="' + a[0] + '"]', view);
          if (a[1] === 'test') {
            b.disabled = true; msg.textContent = '확인하는 중… (최대 2분)';
            SL.Studio.engine(a[0], 'test').then(function (j) {
              b.disabled = false;
              msg.innerHTML = j.ok ? '<span class="good-txt">✓ ' + esc(j.message) + '</span>' : '<span class="red">' + esc(j.message || '연결하지 못했어요') + '</span>';
            });
            return;
          }
          SL.Studio.engine(a[0], a[1]).then(function () {
            msg.textContent = '터미널 창이 열렸어요. 거기서 안내를 따라 끝낸 뒤 [' + (a[1] === 'install' ? '↻ 상태 다시 확인' : '연결 확인') + ']을 눌러 주세요.';
          });
        };
      });
      $('[data-save]', view).onclick = function () {
        var o = {};
        $$('[data-s]', view).forEach(function (el) { o[el.getAttribute('data-s')] = el.value; });
        save(o).then(function (j) { if (j.ok) SL.toast('저장했어요'); });
      };
    }
    function save(o) {
      return SL.Studio.saveSettings(o).then(function (j) {
        if (!j.ok) { SL.toast(j.error || '저장하지 못했어요', 3000); return j; }
        SL.applySettings(j.settings);
        // 단계 이름에 쓰는 AI 이름 등을 새로 받아 둔다
        return SL.pingStudio(SL.Remote.base, SL.Remote.key).then(function (p) { if (p) SL.studio = p; return j; });
      });
    }
  };
})(window.SL);
