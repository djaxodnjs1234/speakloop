/* =========================================================
   recorder.js
   - SL.Clip : 수업 녹음(m4a)의 일부 구간만 재생 (내 발음·선생님 발음 클립)
   - SL.Rec  : 마이크 녹음 (MediaRecorder) + 음량 미터
   - SL.SR   : 브라우저 음성인식 ("기계가 알아들었나" 확인용, 없으면 조용히 생략)
   - SL.Takes: 내 녹음 보관 (IndexedDB) → "처음의 나 vs 지금의 나"
   ========================================================= */
(function (SL) {
  'use strict';

  /* ---------------- 수업 구간 재생 ---------------- */
  SL.Clip = (function () {
    var a = null, cur = null, token = 0, raf = 0;
    function el() { if (!a) { a = new Audio(); a.preload = 'auto'; a.setAttribute('playsinline', ''); } return a; }
    function stop() { token++; cancelAnimationFrame(raf); try { if (a) a.pause(); } catch (e) { /* 무시 */ } }
    function ready(src) {
      var x = el();
      if (cur === src && x.readyState >= 1) return Promise.resolve(x);
      cur = src; x.src = src; x.load();
      return new Promise(function (res, rej) {
        var ok = function () { x.removeEventListener('loadedmetadata', ok); res(x); };
        x.addEventListener('loadedmetadata', ok);
        x.addEventListener('error', function () { rej(new Error('audio')); }, { once: true });
      });
    }
    /* s~e 구간 재생. 끝나면 resolve. opts.src: 다른 곳의 음성(원격 Mac 의 막 처리한 수업 등) */
    function play(lid, s, e, opts) {
      opts = opts || {};
      var pad = opts.pad == null ? 0.12 : opts.pad, my = ++token;
      if (SL.Voice) SL.Voice.stop();
      if (SL.Player && SL.Player.pause) SL.Player.pause();
      return Promise.resolve(opts.src || SL.data.media(lid)).then(function (src) {
        if (!src) throw new Error('no audio');
        return ready(src);
      }).then(function (x) {
        if (my !== token) return false;
        x.playbackRate = opts.rate || 1;
        try { x.preservesPitch = true; x.webkitPreservesPitch = true; } catch (err) { /* 무시 */ }
        x.currentTime = Math.max(0, s - pad);
        return Promise.resolve(x.play()).then(function () {
          return new Promise(function (res) {
            var end = e + pad;
            (function tick() {
              if (my !== token) return res(false);
              if (x.currentTime >= end || x.ended) { x.pause(); return res(true); }
              raf = requestAnimationFrame(tick);
            })();
          });
        });
      }).catch(function () { SL.toast('수업 음성을 불러오지 못했어요'); return false; });
    }
    return { play: play, stop: stop };
  })();

  /* ---------------- 마이크 녹음 ---------------- */
  SL.Rec = (function () {
    var stream = null, actx = null;
    function supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
    function getStream() {
      if (stream && stream.active) return Promise.resolve(stream);
      return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (s) { stream = s; return s; });
    }
    function release() { if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; } }
    function pickMime() {
      var c = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
      for (var i = 0; i < c.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c[i])) return c[i];
      return '';
    }
    /* 녹음 시작. opts.max(초) 지나면 자동 정지, opts.onLevel(0~1) 음량 콜백
       반환: Promise<{ stop(): Promise<{blob, url, dur, mime}> }> */
    function start(opts) {
      opts = opts || {};
      if (!supported()) return Promise.reject(new Error('unsupported'));
      return getStream().then(function (s) {
        var mime = pickMime(), chunks = [], t0 = Date.now(), raf = 0, stopped = null;
        var mr = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
        mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        var done = new Promise(function (res) {
          mr.onstop = function () {
            cancelAnimationFrame(raf);
            var blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/mp4' });
            res({ blob: blob, url: URL.createObjectURL(blob), dur: (Date.now() - t0) / 1000, mime: blob.type });
          };
        });
        mr.start();
        if (opts.onLevel) {
          try {
            var AC = window.AudioContext || window.webkitAudioContext;
            actx = actx || new AC();
            var src = actx.createMediaStreamSource(s), an = actx.createAnalyser();
            an.fftSize = 512; src.connect(an);
            var buf = new Uint8Array(an.fftSize);
            (function loop() {
              an.getByteTimeDomainData(buf);
              var m = 0; for (var i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i] - 128));
              opts.onLevel(Math.min(1, m / 90));
              raf = requestAnimationFrame(loop);
            })();
          } catch (e) { /* 미터 없이 진행 */ }
        }
        var timer = opts.max ? setTimeout(function () { ctl.stop(); }, opts.max * 1000) : 0;
        var ctl = {
          stop: function () {
            if (!stopped) { clearTimeout(timer); stopped = done; try { mr.stop(); } catch (e) { /* 이미 정지 */ } }
            return stopped;
          },
          done: done,
          track: s.getAudioTracks()[0] || null
        };
        return ctl;
      });
    }
    return { supported: supported, start: start, release: release };
  })();

  /* ---------------- 마이크 권한 도우미 ----------------
     · 허용 창을 기다리는 동안 화면 위에 "여기서 [허용]" 안내를 띄운다 (크롬 허용 창은 주소창 옆에 작게 뜨거나 접혀서 잘 안 보임)
     · 실패하면 원인별로 푸는 방법을 시트로 보여 준다: 사이트에서 막힘 · 기기 설정에서 막힘 · 창을 닫음 · 마이크 없음 · 다른 앱이 씀 · 카카오톡 안 브라우저
     · SL.Mic.start(opts) = SL.Rec.start + 안내.  SL.Mic.check() = 기록 탭의 '마이크 확인' */
  SL.Mic = (function () {
    var ua = navigator.userAgent;
    var env = {
      android: /Android/i.test(ua), ios: /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1),
      kakao: /KAKAOTALK/i.test(ua), samsung: /SamsungBrowser/i.test(ua), edge: /Edg\//.test(ua), mac: /Macintosh/.test(ua)
    };
    env.mobile = env.android || env.ios;
    env.chrome = /Chrome\/|CriOS\//.test(ua) && !env.edge && !env.samsung;
    var browser = env.samsung ? '삼성 인터넷' : env.edge ? 'Microsoft Edge' : env.chrome ? (env.mobile ? 'Chrome' : 'Google Chrome') : env.ios || env.mac ? 'Safari' : '사용하는 브라우저';

    function permission() {
      try {
        return navigator.permissions.query({ name: 'microphone' }).then(function (p) { return p.state; }, function () { return 'unknown'; });
      } catch (e) { return Promise.resolve('unknown'); }
    }
    function kind(err, perm) {
      var n = (err && err.name) || '', m = String((err && err.message) || '');
      if (!window.isSecureContext) return 'insecure';
      if (env.kakao) return 'inapp';
      if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') return 'nodevice';
      if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'busy';
      if (/system/i.test(m)) return 'system';
      if (/dismiss/i.test(m)) return 'dismissed';
      if (perm === 'denied') return 'blocked';
      if (n === 'NotAllowedError' || n === 'PermissionDeniedError' || n === 'SecurityError') return perm === 'granted' ? 'system' : 'blocked';
      return 'unknown';
    }
    function siteSteps() {
      if (env.ios) return ['주소창 왼쪽의 <b>가가</b>(ᴀA) 버튼을 눌러요', '<b>웹 사이트 설정</b> → <b>마이크</b> → <b>허용</b>', '이 페이지를 새로고침해요'];
      if (env.samsung) return ['주소창의 🔒 자물쇠를 눌러요', '<b>권한</b>에서 <b>마이크</b>를 켜요', '이 페이지를 새로고침해요'];
      if (env.android) return ['주소창 왼쪽의 아이콘(⚙️ 또는 🔒)을 눌러요', '<b>권한</b> → <b>마이크</b>를 <b>허용</b>으로', '안 보이면: 오른쪽 위 <b>⋮</b> → <b>설정</b> → <b>사이트 설정</b> → <b>마이크</b>에서 이 사이트를 허용',
        '이 페이지를 새로고침해요 (홈 화면 앱이면 껐다 다시 열기)'];
      return ['주소창 왼쪽의 아이콘(🔒 또는 ⚙️ 모양)을 눌러요', '<b>마이크</b>를 <b>허용</b>으로 바꿔요 (안 보이면 <b>사이트 설정</b> → 마이크 → 허용)', '이 페이지를 새로고침해요'];
    }
    function systemSteps() {
      if (env.ios) return ['아이폰 <b>설정</b> 앱 → <b>' + browser + '</b>', '<b>마이크</b>를 켜요', '돌아와서 새로고침해요'];
      if (env.android) return ['휴대폰 <b>설정</b> → <b>애플리케이션</b> → <b>' + browser + '</b>', '<b>권한</b> → <b>마이크</b> → <b>앱 사용 중에만 허용</b>', '돌아와서 새로고침해요'];
      if (env.mac) return ['화면 왼쪽 위  → <b>시스템 설정</b> → <b>개인정보 보호 및 보안</b> → <b>마이크</b>', '목록에서 <b>' + browser + '</b>을 켜요', browser + '을 완전히 끄고(⌘Q) 다시 열어요'];
      return ['Windows <b>설정</b> → <b>개인 정보 및 보안</b> → <b>마이크</b>', '마이크 사용과 데스크톱 앱 사용을 켜요', '브라우저를 다시 열어요'];
    }
    function ol(list) { return '<ol class="mic-steps">' + list.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>'; }
    var where = env.mobile ? '화면에 뜬' : '주소창 왼쪽에 뜬';
    var GUIDE = {
      waiting: function () {
        return '<h3>🎤 마이크 허용 창이 안 보이나요?</h3>' +
          ol(env.mobile ? ['화면 아래나 가운데에 뜬 <b>"마이크 사용"</b> 창에서 <b>허용</b>을 눌러요', '창이 금방 사라졌다면 녹음 버튼을 다시 눌러요']
            : ['주소창 <b>왼쪽</b>을 보세요. 🎤 표시나 <b>"마이크 사용"</b> 작은 버튼이 있으면 눌러서 <b>허용</b>', 'Chrome 창이 다른 창 뒤에 있으면 한 번 클릭해 앞으로 가져와요']) +
          '<h4>그래도 없으면 직접 허용해요</h4>' + ol(siteSteps()) +
          '<h4>' + (env.mobile ? '휴대폰' : env.mac ? 'Mac' : '컴퓨터') + ' 설정에서 막혀 있을 수도 있어요</h4>' + ol(systemSteps());
      },
      blocked: function () {
        return '<h3>🎤 이 사이트의 마이크가 막혀 있어요</h3><p class="muted sm">전에 [차단]을 눌렀거나 허용 창을 여러 번 닫으면 브라우저가 더는 묻지 않아요. 직접 풀어 주세요.</p>' +
          ol(siteSteps()) + '<h4>그래도 안 되면 ' + (env.mobile ? '휴대폰' : env.mac ? 'Mac' : '컴퓨터') + ' 설정을 확인해요</h4>' + ol(systemSteps());
      },
      system: function () {
        return '<h3>🎤 ' + (env.mobile ? '휴대폰' : env.mac ? 'Mac' : '컴퓨터') + ' 설정에서 ' + browser + '의 마이크가 꺼져 있어요</h3>' + ol(systemSteps()) +
          '<h4>그다음 이 사이트도 허용돼 있는지 봐요</h4>' + ol(siteSteps());
      },
      dismissed: function () {
        return '<h3>🎤 허용 창을 닫았어요</h3><p>녹음 버튼을 다시 누르고 ' + where + ' 창에서 <b>허용</b>을 눌러 주세요.</p>' +
          '<p class="muted sm">여러 번 닫으면 브라우저가 자동으로 막아요. 그때는 이렇게 풀어요.</p>' + ol(siteSteps());
      },
      nodevice: function () {
        return '<h3>🎤 마이크를 찾지 못했어요</h3>' + ol(['이어폰 · 헤드셋 마이크를 쓴다면 제대로 꽂혀 있는지(블루투스면 연결됐는지) 확인해요',
          env.mac ? ' → 시스템 설정 → <b>사운드</b> → <b>입력</b>에서 쓸 마이크를 골라요' : '다른 마이크로 바꿔 보거나 기기를 다시 켜 봐요']);
      },
      busy: function () {
        return '<h3>🎤 마이크를 지금 쓸 수 없어요</h3>' + ol(['줌 · 카톡 통화 · 녹음 앱처럼 마이크를 쓰는 앱을 끄고 다시 해요', '브라우저를 껐다 켜 봐요']) +
          '<h4>기기 설정에서 막혀 있을 수도 있어요</h4>' + ol(systemSteps());
      },
      insecure: function () {
        return '<h3>🎤 이 주소에서는 녹음이 안 돼요</h3><p>브라우저는 <b>https://</b> 주소에서만 마이크를 열어 줘요. 공개 사이트 주소나 Mac의 SpeakLoop 창으로 열어 주세요.</p>';
      },
      inapp: function () {
        return '<h3>🎤 카카오톡 안에서 열었어요</h3><p>카카오톡 안의 브라우저는 마이크 · 연결 정보 저장이 잘 안 돼요. <b>' + (env.ios ? 'Safari' : 'Chrome') + '</b>으로 열어 주세요.</p>' +
          '<a class="btn primary" href="kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) + '">' + (env.ios ? 'Safari' : 'Chrome') + '로 열기</a>' +
          '<p class="muted sm">버튼이 안 되면: 오른쪽 아래(또는 위) <b>⋮</b> → <b>다른 브라우저로 열기</b></p>';
      },
      unknown: function () { return '<h3>🎤 마이크를 쓸 수 없어요</h3>' + ol(siteSteps()) + '<h4>기기 설정도 확인해요</h4>' + ol(systemSteps()); }
    };
    function guide(k, retry) {
      SL.openSheet('<div class="mic-guide">' + (GUIDE[k] || GUIDE.unknown)() +
        '<div class="set-btns">' + (retry ? '<button class="btn primary" data-mic-retry>🎤 다시 해 보기</button>' : '') +
        '<button class="btn" data-mic-reload>↻ 새로고침</button></div></div>', function (sh) {
        var r = sh.querySelector('[data-mic-retry]'); if (r) r.onclick = function () { SL.closeSheet(); retry(); };
        sh.querySelector('[data-mic-reload]').onclick = function () { location.reload(); };
      });
    }
    /* 허용 창을 기다리는 동안 화면 위 안내 */
    var ask = null;
    function showAsk() {
      hideAsk();
      ask = document.createElement('div');
      ask.className = 'mic-ask' + (env.mobile ? ' mobile' : '');
      ask.innerHTML = '<span class="mic-ask-arrow">' + (env.mobile ? '📱' : '⬆️') + '</span><div><b>' + where + ' "마이크 사용" 창에서 [허용]을 눌러 주세요</b>' +
        '<div class="sm">내 목소리를 녹음하려면 한 번만 허용하면 돼요</div></div><button class="btn sm" data-mic-help>창이 안 보여요</button>';
      document.body.appendChild(ask);
      ask.querySelector('[data-mic-help]').onclick = function () { guide('waiting'); };
    }
    function hideAsk() { if (ask) { ask.remove(); ask = null; } }

    function start(opts) {
      opts = opts || {};
      if (!window.isSecureContext) { guide('insecure'); return Promise.reject(new Error('insecure')); }
      if (env.kakao) { guide('inapp'); return Promise.reject(new Error('inapp')); }
      return permission().then(function (perm) {
        if (perm === 'denied') { guide('blocked', opts.retry); throw new Error('blocked'); }
        var t = perm === 'granted' ? 0 : setTimeout(showAsk, perm === 'prompt' ? 400 : 1200);
        return SL.Rec.start(opts).then(function (c) { clearTimeout(t); hideAsk(); return c; }, function (err) {
          clearTimeout(t); hideAsk();
          return permission().then(function (p2) { guide(kind(err, p2), opts.retry); throw err; });
        });
      });
    }
    /* 기록 탭 '마이크 확인' — 잠깐 열어 보고 바로 놓는다 */
    function check() {
      return start({ max: 0.3 }).then(function (c) { return c.stop(); }).then(function () {
        SL.Rec.release(); SL.toast('✓ 마이크를 쓸 수 있어요', 2500); return true;
      }, function () { return false; });
    }
    return { start: start, check: check, guide: guide, permission: permission, env: env };
  })();

  /* ---------------- 음성인식 ---------------- */
  /* 데스크톱 크롬은 녹음하면서 동시에 인식할 수 있다.
     안드로이드 등 폰은 녹음이 마이크를 잡고 있으면 인식기가 아무 소리도 못 듣는 경우가 많다.
     → 녹음 트랙을 인식기에 넘겨 보고(start(track) 지원 브라우저), 그래도 못 들으면
       이 기기를 'separate'로 기억해 두고 녹음이 끝난 뒤 마이크를 놓고 한 번 더 말하게 한다(listen). */
  SL.SR = (function () {
    var Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    var MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    var MODE_KEY = 'speakloop.srmode.v1';
    function supported() { return !!Ctor && SL.state.settings.sr; }
    function run(track) {
      var r, alts = [], err = null, resolveEnd;
      var done = new Promise(function (res) { resolveEnd = res; });
      try {
        r = new Ctor(); r.lang = 'en-US'; r.interimResults = false; r.maxAlternatives = 5; r.continuous = false;
        r.onresult = function (e) {
          for (var i = 0; i < e.results.length; i++) for (var j = 0; j < e.results[i].length; j++) alts.push(e.results[i][j].transcript.trim());
        };
        r.onerror = function (e) { err = e.error || 'error'; };
        r.onend = function () { resolveEnd(); };
        if (track) { try { r.start(track); } catch (e) { r.start(); } } else r.start();
      } catch (e) { return null; }
      return {
        stop: function () { try { r.stop(); } catch (e) { /* 이미 끝남 */ } },
        done: done,
        result: function () { return { alts: alts.filter(Boolean), error: err }; }
      };
    }
    /* 녹음과 동시에 듣기. 반환: { stop(): Promise<{alts, error}> } */
    function start(track) {
      if (!supported()) return null;
      var h = run(track);
      if (!h) return null;
      return {
        stop: function () {
          h.stop();
          return Promise.race([h.done, new Promise(function (res) { setTimeout(res, 2500); })]).then(h.result);
        }
      };
    }
    /* 혼자 듣기: 마이크를 놓아 주고, 말이 끝나거나 maxMs가 지나면 결과 */
    function listen(maxMs) {
      if (SL.Rec) SL.Rec.release();
      if (SL.playUrl && SL.playUrl.stop) SL.playUrl.stop();
      var h = Ctor ? run(null) : null;
      if (!h) return Promise.resolve({ alts: [], error: 'start' });
      var t = setTimeout(h.stop, maxMs || 8000);
      return h.done.then(function () { clearTimeout(t); return h.result(); });
    }
    return {
      supported: supported, start: start, listen: listen, mobile: MOBILE,
      available: function () { return !!Ctor; },
      separate: function () { return SL.store.get(MODE_KEY) === 'separate'; },
      setSeparate: function () { SL.store.set(MODE_KEY, 'separate'); }
    };
  })();

  /* 기대 문장 vs 인식 결과 단어 비교: [{w, ok}] (LCS) */
  SL.diffWords = function (expected, heard) {
    var A = String(expected).split(/\s+/).filter(Boolean), B = String(heard).split(/\s+/).map(SL.cleanWord).filter(Boolean);
    var a = A.map(SL.cleanWord), n = a.length, m = B.length, dp = [];
    for (var i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(0)); }
    for (i = n - 1; i >= 0; i--) for (var j = m - 1; j >= 0; j--) dp[i][j] = a[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var out = [], x = 0, y = 0;
    while (x < n) {
      if (y < m && a[x] === B[y]) { out.push({ w: A[x], ok: true }); x++; y++; }
      else if (y < m && dp[x][y + 1] >= dp[x + 1][y]) y++;
      else { out.push({ w: A[x], ok: !a[x] }); x++; }
    }
    return out;
  };

  /* ---------------- 녹음 보관 (IndexedDB) ---------------- */
  SL.Takes = (function () {
    var dbp = null;
    function db() {
      if (dbp) return dbp;
      dbp = new Promise(function (res, rej) {
        if (!window.indexedDB) return rej(new Error('no idb'));
        var r = indexedDB.open('speakloop', 1);
        r.onupgradeneeded = function () { var s = r.result.createObjectStore('takes', { keyPath: 'id', autoIncrement: true }); s.createIndex('item', 'item'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
      return dbp;
    }
    function add(item, blob, meta) {
      return db().then(function (d) {
        return new Promise(function (res) {
          var tx = d.transaction('takes', 'readwrite');
          tx.objectStore('takes').add(Object.assign({ item: item, blob: blob, t: Date.now(), day: SL.today() }, meta || {}));
          tx.oncomplete = function () { res(true); }; tx.onerror = function () { res(false); };
        });
      }).catch(function () { return false; });
    }
    function list(item) {
      return db().then(function (d) {
        return new Promise(function (res) {
          var out = [], q = d.transaction('takes').objectStore('takes').index('item').openCursor(IDBKeyRange.only(item));
          q.onsuccess = function () { var c = q.result; if (c) { out.push(c.value); c.continue(); } else res(out); };
          q.onerror = function () { res([]); };
        });
      }).catch(function () { return []; });
    }
    function count() {
      return db().then(function (d) { return new Promise(function (res) { var q = d.transaction('takes').objectStore('takes').count(); q.onsuccess = function () { res(q.result); }; q.onerror = function () { res(0); }; }); }).catch(function () { return 0; });
    }
    function clear() {
      return db().then(function (d) { return new Promise(function (res) { var tx = d.transaction('takes', 'readwrite'); tx.objectStore('takes').clear(); tx.oncomplete = function () { res(true); }; }); }).catch(function () { return false; });
    }
    /* 내보내기·가져오기용: 전부 읽기 / 백업 파일의 녹음 더하기 (같은 항목·같은 시각이면 건너뜀) */
    function all() {
      return db().then(function (d) {
        return new Promise(function (res) {
          var out = [], q = d.transaction('takes').objectStore('takes').openCursor();
          q.onsuccess = function () { var c = q.result; if (c) { out.push(c.value); c.continue(); } else res(out); };
          q.onerror = function () { res([]); };
        });
      }).catch(function () { return []; });
    }
    function putMany(recs) {
      return all().then(function (have) {
        var seen = {}; have.forEach(function (r) { seen[r.item + '|' + r.t] = 1; });
        var fresh = recs.filter(function (r) { return !seen[r.item + '|' + r.t]; });
        if (!fresh.length) return 0;
        return db().then(function (d) {
          return new Promise(function (res) {
            var tx = d.transaction('takes', 'readwrite'), st = tx.objectStore('takes');
            fresh.forEach(function (r) { var o = Object.assign({}, r); delete o.id; st.add(o); });
            tx.oncomplete = function () { res(fresh.length); }; tx.onerror = function () { res(0); };
          });
        });
      }).catch(function () { return 0; });
    }
    return { add: add, list: list, count: count, clear: clear, all: all, putMany: putMany };
  })();

  /* 오디오 Blob/URL 재생 (내 녹음) */
  SL.playUrl = (function () {
    var a = null;
    function play(url) {
      if (!a) { a = new Audio(); a.setAttribute('playsinline', ''); }
      if (SL.Clip) SL.Clip.stop(); if (SL.Voice) SL.Voice.stop();
      a.src = url;
      return Promise.resolve(a.play()).then(function () {
        return new Promise(function (res) { a.onended = function () { res(true); }; setTimeout(function () { res(true); }, 30000); });
      }).catch(function () { return false; });
    }
    play.stop = function () { try { if (a) a.pause(); } catch (e) { /* 무시 */ } };
    return play;
  })();
})(window.SL);
