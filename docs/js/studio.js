/* =========================================================
   studio.js — 내 PC(Mac) 전용 기능
   - SL.Studio   : 스튜디오 서버(pipeline/studio.py) API
   - SL.StudioUI.addScreen : #/add 수업 추가 (끌어다 놓기 → 처리 → 리포트 → 사이트에 올리기)
   - SL.StudioUI.analyze   : 연습 녹음 발음 정밀 분석 (어느 소리가 틀렸는지 + 입 모양)
   - SL.StudioUI.lock      : 폰·공개 사이트에서 보여 주는 '내 PC에서만' 안내
   ========================================================= */
(function (SL) {
  'use strict';
  var $ = SL.$, $$ = SL.$$, esc = SL.esc;

  function api(path, opts) {
    return fetch('api/' + path, opts).then(function (r) {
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
        x.open('POST', 'api/upload?name=' + encodeURIComponent(file.name) + (date ? '&date=' + date : '') + (overwrite ? '&overwrite=1' : ''));
        x.upload.onprogress = function (e) { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
        x.onload = function () { var j = {}; try { j = JSON.parse(x.responseText); } catch (e) { /* 무시 */ } j._status = x.status; res(j); };
        x.onerror = function () { rej(new Error('network')); };
        x.send(file);
      });
    },
    jobs: function () { return api('jobs').then(function (j) { return j.jobs || []; }); },
    speaker: function (id, swap) { return api('jobs/' + id + '/speaker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ swap: !!swap }) }); },
    retry: function (id) { return api('jobs/' + id + '/retry', { method: 'POST' }); }
  };

  var UI = SL.StudioUI = {};

  /* ---------------- 잠금 안내 (폰·공개 사이트) ---------------- */
  UI.lock = function (title, desc) {
    return '<div class="pc-lock"><div class="pc-lock-h">' + title + ' <span class="pc-badge off">💻 내 PC에서만</span></div>' +
      '<p class="muted sm">' + desc + '</p></div>';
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
      .catch(function () { if (el.isConnected) UI.render(el, { ok: false, error: '스튜디오에 연결하지 못했어요. 스튜디오 창이 켜져 있는지 확인해 주세요.' }); });
  };

  /* ---------------- #/add 수업 추가 ---------------- */
  var STATUS = { queued: '기다리는 중', running: '진행 중', need_speaker: '확인 필요', done: '완료', error: '멈춤' };
  var poll = 0;

  UI.addScreen = function (view) {
    clearTimeout(poll);
    var head = '<header class="page-h"><a class="icon-btn" href="#/lessons">←</a><h1>＋ 수업 추가</h1>' +
      '<p class="muted">수업 녹음을 올리면 받아 적기(Whisper) · 발음 분석(wav2vec2) · 교정 리포트(Claude Opus 5.5)를 만들고 사이트에 올려요. ' +
      '<a href="#/about">사용한 모델 →</a></p></header>';
    if (!SL.local) {
      view.innerHTML = head + '<section class="card">' +
        '<div class="drop disabled"><div class="drop-ico">📂</div><b>녹음 파일을 여기에 끌어다 놓기</b></div>' +
        UI.lock('수업 녹음 올리기', 'Mac에서 <b>SpeakLoop 스튜디오</b>를 켜면 열리는 창(localhost:8765)에서 올릴 수 있어요. 녹음 처리는 Mac의 무료 모델로 해서 비용이 들지 않아요.') +
        '</section>';
      return;
    }
    view.innerHTML = head +
      '<section class="card">' +
        '<label class="drop" data-drop><input type="file" accept="audio/*,video/*,.mp3,.m4a,.wav,.aac,.ogg,.flac,.amr,.3gp" multiple hidden data-file>' +
          '<div class="drop-ico">📂</div><b>녹음 파일을 여기에 끌어다 놓기</b>' +
          '<span class="muted sm">또는 눌러서 고르기 · mp3, m4a, wav … 여러 개도 돼요</span></label>' +
        '<div data-pending></div>' +
        '<p class="muted sm">파일 이름에 날짜(예: 2026-12-04)가 있으면 그 날짜 수업이 돼요. 한 수업에 5~10분 걸리니 이 창과 Mac을 켜 두세요. 끝나면 GitHub에 자동으로 올라가 폰에서도 보여요.</p>' +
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
        b.onclick = function () { var a = b.getAttribute('data-clip').split('|'); SL.Clip.play(a[0], +a[1], +a[2], { pad: 0.1 }); };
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
        h += '<p class="red">' + esc(j.error || '멈췄어요') + '</p><button class="btn" data-retry="' + j.id + '">↻ 다시 시도</button>';
      }
      if (j.status === 'done') {
        var r = j.result || {};
        h += '<p class="good-txt">✓ 사이트에 추가했어요' + (r.me_ratio != null ? ' · 내 발화 ' + Math.round(r.me_ratio * 100) + '%' : '') +
          (r.corrections ? ' · 고칠 점 ' + r.corrections + '개' : '') + '</p><a class="btn primary" href="#/lesson/' + j.lid + '">수업 열기 →</a>';
      }
      if (j.log && j.log.length && j.status !== 'done') {
        h += '<details class="job-log"><summary>진행 기록</summary><pre>' + esc(j.log.join('\n')) + '</pre></details>';
      }
      return h + '</section>';
    }
    refresh();
  };
})(window.SL);
