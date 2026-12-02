/* =========================================================
   원어민 단어 음성 (사람 녹음만, TTS 없음) — sticktalk Voice 를 여러 화자용으로 바꿈
   ① Wikimedia Commons  File:En-{ca,us,uk,au}-{단어}.ogg  (위키낱말사전 녹음, 지역별 다른 사람)
   ② Lingua Libre (Commons 의 사람 녹음, 여러 화자)
   찾은 목록은 localStorage, 들은 파일은 Cache Storage 에 저장 → 다음엔 바로·오프라인 재생
   ========================================================= */
(function (SL) {
  'use strict';
  var CONFIG = SL.CONFIG, store = SL.store;
  var audio = null, objUrl = null, token = 0;
  var cache = store.get(CONFIG.AUDIO_KEY) || {};
  var inflight = {}, rot = {};

  function el() { if (!audio) { audio = new Audio(); audio.preload = 'auto'; audio.setAttribute('playsinline', ''); } return audio; }
  function saveCache() { store.set(CONFIG.AUDIO_KEY, cache); }
  function regionRank() {
    return SL.state.settings.region === 'us' ? { US: 0, CA: 1, UK: 2, AU: 3, '': 4 } : { CA: 0, US: 1, UK: 2, AU: 3, '': 4 };
  }
  function regionOf(title) {
    var u = String(title).toLowerCase();
    if (/en-us-/.test(u)) return 'US'; if (/en-ca-/.test(u)) return 'CA';
    if (/en-(uk|gb)-/.test(u)) return 'UK'; if (/en-au-/.test(u)) return 'AU'; return '';
  }
  function timeoutFetch(url, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 9000);
    return fetch(url, Object.assign({ mode: 'cors' }, ctrl ? { signal: ctrl.signal } : {})).finally(function () { clearTimeout(timer); });
  }
  function fetchJSON(url) { return timeoutFetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function getAudioBlob(url) {
    var has = typeof caches !== 'undefined';
    var hit = has ? caches.open(CONFIG.AUDIO_CACHE).then(function (c) { return c.match(url); }).catch(function () { return null; }) : Promise.resolve(null);
    return hit.then(function (h) {
      if (h) return h.blob();
      return timeoutFetch(url, 12000).then(function (res) {
        if (!res.ok) throw new Error(res.status);
        var copy = res.clone();
        if (has) caches.open(CONFIG.AUDIO_CACHE).then(function (c) { return c.put(url, copy); }).catch(function () {});
        return res.blob();
      });
    });
  }
  function canOgg() { try { return !!el().canPlayType('audio/ogg; codecs="vorbis"'); } catch (e) { return false; } }

  function commonsQuery(titles, src) {
    var url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=videoinfo&viprop=url%7Cderivatives&titles=' + encodeURIComponent(titles.join('|'));
    return fetchJSON(url).then(function (data) {
      var pages = data && data.query && data.query.pages ? Object.keys(data.query.pages).map(function (k) { return data.query.pages[k]; }) : [];
      var out = [];
      pages.forEach(function (p) {
        var vi = p.videoinfo && p.videoinfo[0]; if (!vi || !vi.url) return;
        var mp3 = (vi.derivatives || []).filter(function (d) { return /mpeg|mp3/.test(d.type || '') || /\.mp3$/.test(d.src || ''); })[0];
        var orig = vi.url.split('?')[0], region = regionOf(p.title);
        var url = mp3 ? mp3.src : ((canOgg() || /\.(mp3|wav)$/i.test(orig)) ? orig : null);
        if (url) out.push({ url: url, src: src, region: region, page: vi.descriptionurl });
      });
      return out;
    });
  }

  function resolveWord(word) {
    var titles = ['ca', 'us', 'uk', 'au'].map(function (r) { return 'File:En-' + r + '-' + word + '.ogg'; });
    var a = commonsQuery(titles, 'Wiktionary').catch(function () { return null; });
    var q = 'intitle:"LL-Q1860" intitle:"-' + word + '.wav"';
    var b = fetchJSON('https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&list=search&srnamespace=6&srlimit=20&srsearch=' + encodeURIComponent(q))
      .then(function (data) {
        var ts = ((data.query && data.query.search) || []).map(function (r) { return r.title; })
          .filter(function (t) { return t.toLowerCase().slice(-(word.length + 5)) === '-' + word + '.wav'; }).slice(0, 4);
        return ts.length ? commonsQuery(ts, 'Lingua Libre') : [];
      }).catch(function () { return null; });
    return Promise.all([a, b]).then(function (r) {
      if (r[0] === null && r[1] === null) return undefined; // 네트워크 실패 → 캐시하지 않음
      var rank = regionRank();
      return (r[0] || []).sort(function (x, y) { return rank[x.region] - rank[y.region]; }).concat(r[1] || []);
    });
  }

  /* 단어의 원어민 녹음 목록 (캐시 우선) */
  function list(word) {
    word = SL.cleanWord(word);
    var c = cache[word];
    if (c && c.l) return Promise.resolve(c.l);
    if (c && c.none && SL.diffDays(c.t, SL.today()) < 14) return Promise.resolve([]);
    if (navigator.onLine === false) return Promise.resolve([]);
    if (inflight[word]) return inflight[word];
    var p = resolveWord(word).then(function (l) {
      delete inflight[word];
      if (l === undefined) return [];
      cache[word] = l.length ? { l: l } : { none: true, t: SL.today() };
      saveCache();
      return l;
    }, function () { delete inflight[word]; return []; });
    inflight[word] = p;
    return p;
  }

  function stop() { token++; try { if (audio) audio.pause(); } catch (e) { /* 무시 */ } }

  /* 재생. opts.idx 가 없으면 화자를 번갈아(HVPT). 반환: {ok, info, n} */
  function play(word, opts) {
    opts = opts || {};
    var my = ++token;
    word = SL.cleanWord(word);
    if (SL.Clip) SL.Clip.stop();
    try { if (audio) audio.pause(); } catch (e) { /* 무시 */ }
    return list(word).then(function (l) {
      if (!l.length) return { ok: false, reason: 'none', n: 0 };
      var idx = opts.idx != null ? opts.idx % l.length : (opts.rotate ? (rot[word] = ((rot[word] == null ? -1 : rot[word]) + 1) % l.length) : 0);
      if (opts.random) idx = Math.floor(Math.random() * l.length);
      var r = l[idx];
      return getAudioBlob(r.url).then(function (b) {
        if (objUrl) try { URL.revokeObjectURL(objUrl); } catch (e) { /* 무시 */ }
        objUrl = URL.createObjectURL(b); return objUrl;
      }, function () { return r.url; }).then(function (src) {
        if (my !== token) return { ok: false, reason: 'stale' };
        var a = el(); a.src = src; a.playbackRate = opts.rate || 1;
        try { a.preservesPitch = true; a.webkitPreservesPitch = true; } catch (e) { /* 무시 */ }
        return Promise.resolve(a.play()).then(function () {
          return new Promise(function (res) {
            var done = function () { a.removeEventListener('ended', done); res({ ok: true, info: r, idx: idx, n: l.length }); };
            a.addEventListener('ended', done);
            setTimeout(done, 6000);
          });
        }, function (e) { return { ok: false, reason: e && e.name === 'NotAllowedError' ? 'blocked' : 'error', info: r, n: l.length }; });
      });
    }).catch(function () { return { ok: false, reason: 'error', n: 0 }; });
  }

  function badge(r) {
    if (!r) return '원어민 음성 없음';
    if (r.src === 'Lingua Libre') return '🎙 원어민 · Lingua Libre';
    return '🎙 원어민' + (r.region ? ' · ' + r.region : '') + ' · Wiktionary';
  }
  function youglish(word) {
    return 'https://youglish.com/pronounce/' + encodeURIComponent(String(word).trim()) + '/english/' + (SL.state.settings.region === 'us' ? 'us' : 'ca');
  }
  function clear() { cache = {}; store.remove(CONFIG.AUDIO_KEY); return typeof caches !== 'undefined' ? caches.delete(CONFIG.AUDIO_CACHE).catch(function () {}) : Promise.resolve(); }

  SL.Voice = { list: list, play: play, stop: stop, badge: badge, youglish: youglish, clear: clear, el: el };
})(window.SL);
