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
    /* s~e 구간 재생. 끝나면 resolve */
    function play(lid, s, e, opts) {
      opts = opts || {};
      var pad = opts.pad == null ? 0.12 : opts.pad, my = ++token;
      if (SL.Voice) SL.Voice.stop();
      if (SL.Player && SL.Player.pause) SL.Player.pause();
      return ready('media/' + lid + '.m4a').then(function (x) {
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
