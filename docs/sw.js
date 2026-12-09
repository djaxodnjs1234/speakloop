/* =========================================================
   서비스 워커 — 앱 화면·데이터를 저장해 두고 오프라인에서도 열리게 함
   새 수업을 올리면 /add-lesson 이 VERSION 을 자동으로 올림.
   수업 음성(media/*.m4a)은 건드리지 않음 (iOS 사파리 Range 요청 재생 문제 방지)
   카카오 계정 데이터(Supabase)는 다른 출처라 건드리지 않음 — 저장해 두지 않는다
   ========================================================= */
var VERSION = 'speakloop-v2.3.0-20261209';
var AUDIO_CACHE = 'speakloop-audio-v1';
var SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.json', 'data/patterns.js',
  'js/core.js', 'js/voice.js', 'js/recorder.js', 'js/practice.js', 'js/player.js', 'js/studio.js', 'js/backup.js', 'js/remote.js', 'js/legal.js', 'js/account.js', 'js/tour.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== AUDIO_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
/* 같은 출처: 네트워크 우선 → 실패하면 저장본 */
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/media/') >= 0 || req.headers.has('range')) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.open(VERSION).then(function (c) {
      return c.match(req, { ignoreSearch: true }).then(function (hit) { return hit || (req.mode === 'navigate' ? c.match('index.html') : new Response('오프라인', { status: 503 })); });
    });
  }));
});
