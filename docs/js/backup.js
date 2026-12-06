/* =========================================================
   backup.js — 내보내기 · 가져오기 (zip 파일 하나)
   - 담는 것: 진도(localStorage) · 내 녹음(IndexedDB)
     + 개인 모드 스튜디오: 그 Mac에만 있는 수업(받아 적기 · 발음 분석 · 리포트 · 수업 음성)과 내 정보 설정
   - 공개 사이트 · 주인 Mac의 수업은 사이트에 있어서 어디서나 보이므로 담지 않는다.
   - 가져오기: 이 zip 또는 예전 진도 .json. 수업은 개인 모드 스튜디오에서만 푼다(api/restore).
   - zip은 압축 없이(stored) 직접 만든다. 읽을 때는 압축된 zip(deflate)도 읽는다.
   ========================================================= */
(function (SL) {
  'use strict';
  var FORMAT = 'speakloop-backup', MANIFEST = 'speakloop-backup.json';
  var LESSON_FILES = ['transcript.json', 'pron.json', 'analysis.json'];

  /* ---------------- zip 쓰기 ---------------- */
  var CRC_T = null;
  function crc32(u8) {
    if (!CRC_T) {
      CRC_T = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0; }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) crc = CRC_T[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  /* files: [{ name, data: Uint8Array }] → Blob(zip) */
  function makeZip(files) {
    var enc = new TextEncoder(), parts = [], central = [], off = 0, d = new Date();
    var tm = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = f.data, crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, tm, true); h.setUint16(12, dt, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(h.buffer, name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(12, tm, true); c.setUint16(14, dt, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
      c.setUint32(42, off, true);
      central.push(c.buffer, name);
      off += 30 + name.length + data.length;
    });
    var cdSize = central.reduce(function (s, p) { return s + p.byteLength; }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [e.buffer]), { type: 'application/zip' });
  }

  /* ---------------- zip 읽기 ---------------- */
  function readZip(file) {
    var tail = Math.min(file.size, 65557);
    return file.slice(file.size - tail).arrayBuffer().then(function (buf) {
      var v = new DataView(buf), at = -1;
      for (var i = buf.byteLength - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { at = i; break; }
      if (at < 0) throw new Error('zip');
      var n = v.getUint16(at + 10, true), size = v.getUint32(at + 12, true), start = v.getUint32(at + 16, true);
      return file.slice(start, start + size).arrayBuffer().then(function (cb) {
        var c = new DataView(cb), p = 0, dec = new TextDecoder(), out = {};
        for (var k = 0; k < n; k++) {
          if (c.getUint32(p, true) !== 0x02014b50) throw new Error('zip');
          var nl = c.getUint16(p + 28, true);
          out[dec.decode(new Uint8Array(cb, p + 46, nl))] = { method: c.getUint16(p + 10, true), size: c.getUint32(p + 20, true), at: c.getUint32(p + 42, true) };
          p += 46 + nl + c.getUint16(p + 30, true) + c.getUint16(p + 32, true);
        }
        return out;
      });
    }).then(function (entries) {
      function blob(name, type) {
        var en = entries[name]; if (!en) return Promise.resolve(null);
        return file.slice(en.at, en.at + 30).arrayBuffer().then(function (hb) {
          var h = new DataView(hb), from = en.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
          var raw = file.slice(from, from + en.size);
          if (en.method === 8 && window.DecompressionStream) raw = new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
          else if (en.method !== 0) throw new Error('zip');
          return Promise.resolve(raw).then(function (b) { return b.arrayBuffer(); }).then(function (ab) { return new Blob([ab], { type: type || '' }); });
        });
      }
      return { blob: blob, text: function (name) { return blob(name).then(function (b) { return b ? b.text() : null; }); } };
    });
  }

  /* ---------------- 내보내기 ---------------- */
  var EXT = { 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
  function extOf(type) { return EXT[String(type || '').split(';')[0]] || 'bin'; }
  function bytes(blob) { return blob.arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  function fetchBytes(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.arrayBuffer().then(function (b) { return new Uint8Array(b); }) : null; })
      .catch(function () { return null; });
  }
  /* 수업까지 담는 곳: 개인 모드 스튜디오(수업이 그 Mac에만 있음) */
  function withLessons() { return SL.local && SL.mode === 'personal'; }

  function build(step) {
    var files = [], man = { format: FORMAT, v: 1, app: SL.CONFIG.APP_VERSION, mode: SL.mode, created: new Date().toISOString(),
      progress: SL.state, takes: [], lessons: [] };
    step('내 녹음 모으는 중…');
    return SL.Takes.all().then(function (takes) {
      takes = takes.filter(function (t) { return t && t.blob; });
      return Promise.all(takes.map(function (t) { return bytes(t.blob); })).then(function (bins) {
        takes.forEach(function (t, i) {
          var name = 'takes/' + (i + 1) + '.' + extOf(t.blob.type), meta = Object.assign({}, t);
          delete meta.blob; delete meta.id; meta.file = name; meta.type = t.blob.type;
          man.takes.push(meta); files.push({ name: name, data: bins[i] });
        });
      });
    }).then(function () {
      if (!withLessons()) return;
      man.settings = SL.studio && SL.studio.settings;
      return SL.data.lessons().then(function (ls) {
        var i = 0;
        function next() {
          if (i >= ls.length) return Promise.resolve();
          var id = ls[i++].id;
          step('수업 모으는 중… (' + i + '/' + ls.length + ')');
          var urls = LESSON_FILES.map(function (f) { return 'data/lessons/' + id + '/' + f; }).concat(['media/' + id + '.m4a']);
          return Promise.all(urls.map(fetchBytes)).then(function (bs) {
            if (!bs[0]) return next();  // 받아 적기가 없으면 수업으로 치지 않음
            LESSON_FILES.forEach(function (f, k) { if (bs[k]) files.push({ name: 'lessons/' + id + '/' + f, data: bs[k] }); });
            if (bs[3]) files.push({ name: 'media/' + id + '.m4a', data: bs[3] });
            man.lessons.push(id);
            return next();
          });
        }
        return next();
      });
    }).then(function () {
      step('파일 만드는 중…');
      files.unshift({ name: MANIFEST, data: new TextEncoder().encode(JSON.stringify(man)) });
      return { blob: makeZip(files), man: man };
    });
  }
  function download(blob, name) {
    var a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  /* ---------------- 가져오기 ---------------- */
  function isZip(file) {
    return file.slice(0, 4).arrayBuffer().then(function (b) { var u = new Uint8Array(b); return u[0] === 0x50 && u[1] === 0x4b; });
  }
  /* 예전 형식: 진도만 담긴 .json */
  function importJson(file) {
    return file.text().then(function (t) {
      var o = JSON.parse(t); if (!o || !o.items) throw new Error('형식');
      if (!confirm('지금 기기의 진도를 파일 내용으로 바꿀까요?')) return null;
      SL.store.set(SL.CONFIG.STORAGE_KEY, o);
      return '진도를 가져왔어요.';
    });
  }
  function importZip(file, step) {
    var zip, man, canLessons = withLessons();
    return readZip(file).then(function (z) { zip = z; return z.text(MANIFEST); }).then(function (t) {
      man = t && JSON.parse(t);
      if (!man || man.format !== FORMAT) throw new Error('형식');
      var takes = man.takes || [], lessons = man.lessons || [];
      var lines = ['진도 — 지금 기기의 진도는 파일 내용으로 바뀌어요', '내 녹음 ' + takes.length + '개 — 이미 있는 건 건너뛰어요'];
      if (lessons.length) lines.push('수업 ' + lessons.length + '개 (받아 적기 · 발음 분석 · 리포트 · 음성)' + (canLessons ? ' — 이미 있는 수업은 그대로 둬요' : ' — 여기서는 가져오지 않아요'));
      if (!confirm('이 파일의 내용을 가져올까요?\n\n· ' + lines.join('\n· '))) return null;
      var done = [];
      /* 1) 수업 (실패하면 다른 것도 바꾸지 않음) */
      var p = Promise.resolve();
      if (lessons.length && canLessons) {
        step('수업 가져오는 중…');
        p = fetch('api/restore', { method: 'POST', body: file }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (!r.ok) throw new Error(j.error || '수업을 가져오지 못했어요');
            done.push('수업 ' + j.added.length + '개' + (j.skipped.length ? ' (이미 있던 ' + j.skipped.length + '개는 그대로)' : ''));
          });
        });
      }
      return p.then(function () {
        /* 2) 내 녹음 */
        step('내 녹음 가져오는 중…');
        return Promise.all(takes.map(function (m) {
          return zip.blob(m.file, m.type).then(function (b) {
            if (!b) return null;
            var r = Object.assign({}, m); delete r.file; delete r.type; r.blob = b; return r;
          });
        })).then(function (recs) { return SL.Takes.putMany(recs.filter(Boolean)); }).then(function (n) {
          done.push('내 녹음 ' + n + '개' + (takes.length > n ? ' (이미 있던 ' + (takes.length - n) + '개는 건너뜀)' : ''));
        });
      }).then(function () {
        /* 3) 내 정보 설정 (개인 모드 · 리포트 AI 는 이 Mac 설치 상태에 따라 고르므로 빼고) */
        var st = man.settings;
        if (!canLessons || !st) return;
        return SL.Studio.saveSettings({ goal_name: st.goal_name, goal_date: st.goal_date, lesson_desc: st.lesson_desc, level: st.level }).catch(function () {});
      }).then(function () {
        /* 4) 진도 */
        if (man.progress && man.progress.items) { SL.store.set(SL.CONFIG.STORAGE_KEY, man.progress); done.unshift('진도'); }
        var msg = '가져왔어요: ' + done.join(' · ');
        if (lessons.length && !canLessons) {
          msg += '\n\n수업은 ' + (SL.mode === 'owner' || SL.mode === 'public'
            ? '이 사이트에 따로 있어서 가져오지 않았어요. 이 파일의 수업은 SpeakLoop 스튜디오를 설치한 Mac에서 가져올 수 있어요.'
            : 'SpeakLoop 스튜디오를 설치한 Mac에서만 가져올 수 있어요.');
        }
        return msg;
      });
    });
  }

  SL.Backup = {
    withLessons: withLessons,
    /* zip 을 만들어 내려받게 한다. 반환: 담은 내용(manifest) */
    exportAll: function (step) {
      step = step || function () {};
      return build(step).then(function (r) { download(r.blob, 'speakloop-backup-' + SL.today() + '.zip'); return r.man; });
    },
    /* 반환: 결과 글(취소하면 null). 틀린 파일이면 Error('형식') */
    importFile: function (file, step) {
      step = step || function () {};
      return isZip(file).then(function (z) { return z ? importZip(file, step) : importJson(file); });
    }
  };
})(window.SL);
