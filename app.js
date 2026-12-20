(function () {
  'use strict';
  var T = window.Tuning, P = window.Pitch;
  var $ = function (id) { return document.getElementById(id); };
  var STORE = 'tuner.v1';
  var FRAME_MS = 50, FFT = 8192, MEDIAN_N = 5, IN_TUNE = 3, OUT_TUNE = 5;
  var SEMI_LABELS = ['C', 'C♯/D♭', 'D', 'D♯/E♭', 'E', 'F', 'F♯/G♭', 'G', 'G♯/A♭', 'A', 'A♯/B♭', 'B'];

  var clear = function (el) { while (el.firstChild) el.removeChild(el.firstChild); };

  // ---------- 狀態與儲存 ----------
  var state = { a4: 440, selected: 'gtr-std', custom: [] };
  try {
    var saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (saved && typeof saved === 'object') {
      if (isFinite(saved.a4) && saved.a4 >= 400 && saved.a4 <= 480) state.a4 = +saved.a4;
      if (Array.isArray(saved.custom)) state.custom = saved.custom.filter(function (c) {
        return c && typeof c.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(c.id) && typeof c.name === 'string' &&
          Array.isArray(c.strings) && c.strings.length && c.strings.length <= 12 &&
          c.strings.every(function (m) { return Number.isInteger(m) && m >= 12 && m <= 96; });
      }).slice(0, 100).map(function (c) { return { id: c.id, name: c.name.slice(0, 30), strings: c.strings.slice() }; });
      if (typeof saved.selected === 'string') state.selected = saved.selected;
    }
  } catch (e) { /* localStorage 不可用就用預設值 */ }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {} }

  var lockedIdx = null, auto = true;
  function allTunings() { return T.PRESETS.concat(state.custom.map(function (c) { return { id: c.id, group: '自訂', name: c.name, strings: c.strings, preset: false }; })); }
  function current() {
    var l = allTunings();
    for (var i = 0; i < l.length; i++) if (l[i].id === state.selected) return l[i];
    state.selected = l[0].id; return l[0];
  }

  // ---------- 畫面：調弦選單與琴弦 ----------
  var sel = $('tuningSelect'), stringRow = $('stringRow');
  function desc(t) { return t.strings.map(T.name).join(' '); }
  function renderSelect() {
    var l = allTunings(), groups = {}, order = [];
    l.forEach(function (t) { if (!groups[t.group]) { groups[t.group] = []; order.push(t.group); } groups[t.group].push(t); });
    clear(sel);
    order.forEach(function (g) {
      var og = document.createElement('optgroup'); og.label = g;
      groups[g].forEach(function (t) {
        var o = document.createElement('option'); o.value = t.id;
        o.textContent = t.preset ? t.name : t.name + '（' + desc(t) + '）';
        if (t.id === state.selected) o.selected = true; og.appendChild(o);
      });
      sel.appendChild(og);
    });
    var cur = current();
    $('btnEdit').disabled = cur.preset; $('btnDelete').disabled = cur.preset;
  }
  var doneSet = {};
  function renderStrings() {
    var t = current(); clear(stringRow);
    t.strings.forEach(function (m, i) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'sbtn'; b.dataset.i = i;
      var num = document.createElement('span'); num.className = 'snum'; num.textContent = String(t.strings.length - i);
      var note = document.createElement('span'); note.className = 'snote';
      var nm = document.createElement('span'); nm.textContent = T.name(m);
      var oc = document.createElement('small'); oc.textContent = String(T.octave(m));
      note.append(nm, oc);
      var hz = document.createElement('small'); hz.className = 'shz'; hz.textContent = T.freqOf(m, state.a4).toFixed(1);
      b.append(num, note, hz);
      b.addEventListener('click', function () {
        if (lockedIdx === i) { lockedIdx = null; setAuto(true); } else { lockedIdx = i; setAuto(false); }
        resetReading(); paintStrings();
      });
      stringRow.appendChild(b);
    });
    paintStrings();
  }
  function paintStrings(nearIdx) {
    var kids = stringRow.children;
    for (var i = 0; i < kids.length; i++) {
      kids[i].classList.toggle('locked', lockedIdx === i);
      kids[i].classList.toggle('near', lockedIdx == null && nearIdx === i);
      kids[i].classList.toggle('done', !!doneSet[i]);
    }
  }
  function setAuto(v) {
    auto = v; if (v) lockedIdx = null;
    $('btnAuto').classList.toggle('on', v); $('btnAuto').setAttribute('aria-pressed', v);
  }
  function stepA4(d) {
    var v = parseFloat(a4in.value); if (!(v >= 400 && v <= 480)) v = 440;
    a4in.value = Math.min(480, Math.max(400, Math.round(v) + d));
    a4in.dispatchEvent(new Event('change'));
  }
  $('a4Down').addEventListener('click', function () { stepA4(-1); });
  $('a4Up').addEventListener('click', function () { stepA4(1); });
  $('btnAuto').addEventListener('click', function () { setAuto(true); resetReading(); paintStrings(); });
  sel.addEventListener('change', function () {
    state.selected = sel.value; save(); lockedIdx = null; setAuto(true); doneSet = {};
    renderSelect(); renderStrings(); applyDetectorRange(); resetReading();
  });
  var a4in = $('a4'); a4in.value = state.a4;
  a4in.addEventListener('change', function () {
    var v = parseFloat(a4in.value);
    if (!(v >= 400 && v <= 480)) { v = 440; }
    state.a4 = v; a4in.value = v; save(); renderStrings(); resetReading();
  });

  // ---------- 自訂調弦編輯 ----------
  var dlg = $('editor'), edStrings = $('edStrings'), editingId = null;
  function addEdRow(midi) {
    var r = document.createElement('div'); r.className = 'edrow';
    var idx = document.createElement('span'); idx.className = 'idx';
    var n = document.createElement('select'); n.setAttribute('aria-label', '音名');
    SEMI_LABELS.forEach(function (s, i) { var o = document.createElement('option'); o.value = i; o.textContent = s; n.appendChild(o); });
    var oc = document.createElement('select'); oc.setAttribute('aria-label', '八度');
    for (var k = 0; k <= 6; k++) { var o2 = document.createElement('option'); o2.value = k; o2.textContent = '八度 ' + k; oc.appendChild(o2); }
    n.value = ((midi % 12) + 12) % 12; oc.value = Math.min(6, Math.max(0, Math.floor(midi / 12) - 1));
    var x = document.createElement('button'); x.type = 'button'; x.className = 'btn x'; x.textContent = '\u2715'; x.setAttribute('aria-label', '移除這條弦');
    x.addEventListener('click', function () { if (edStrings.children.length > 1) { r.remove(); renumber(); } });
    r.append(idx, n, oc, x); edStrings.appendChild(r); renumber();
  }
  function renumber() { Array.prototype.forEach.call(edStrings.children, function (r, i) { r.querySelector('.idx').textContent = i + 1; }); }
  function openEditor(t, isNew) {
    editingId = isNew ? null : t.id;
    $('editorTitle').textContent = isNew ? '新增調弦' : '編輯調弦';
    $('edName').value = isNew ? '' : t.name; $('edErr').textContent = '';
    clear(edStrings); t.strings.forEach(addEdRow);
    dlg.showModal();
  }
  $('btnNew').addEventListener('click', function () { openEditor(current(), true); });
  $('btnEdit').addEventListener('click', function () { var t = current(); if (!t.preset) openEditor(t, false); });
  $('btnDelete').addEventListener('click', function () {
    var t = current(); if (t.preset) return;
    askDelete(t.name).then(function (yes) { if (yes) doDelete(t); });
  });
  function askDelete(name) {
    var d = $('confirmDlg');
    $('confirmText').textContent = '確定要刪除「' + name + '」嗎？';
    if (!d.showModal) return Promise.resolve(window.confirm($('confirmText').textContent));
    d.returnValue = '';
    return new Promise(function (res) {
      d.addEventListener('close', function () { res(d.returnValue === 'ok'); }, { once: true });
      d.showModal();
    });
  }
  function doDelete(t) {
    state.custom = state.custom.filter(function (c) { return c.id !== t.id; });
    state.selected = 'gtr-std'; save(); lockedIdx = null; setAuto(true); doneSet = {};
    renderSelect(); renderStrings(); applyDetectorRange(); resetReading();
  }
  $('edAdd').addEventListener('click', function () {
    if (edStrings.children.length >= 12) { $('edErr').textContent = '最多 12 條弦'; return; }
    var last = edStrings.lastElementChild, m = 64;
    if (last) { var s = last.querySelectorAll('select'); m = (+s[1].value + 1) * 12 + +s[0].value + 5; }
    addEdRow(Math.min(m, 84));
  });
  $('edCancel').addEventListener('click', function () { dlg.close(); });
  $('editorForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('edName').value.trim();
    if (!name) { $('edErr').textContent = '請輸入名稱'; return; }
    var strings = Array.prototype.map.call(edStrings.children, function (r) {
      var s = r.querySelectorAll('select'); return (+s[1].value + 1) * 12 + +s[0].value;
    });
    if (editingId) {
      state.custom.forEach(function (c) { if (c.id === editingId) { c.name = name; c.strings = strings; } });
      state.selected = editingId;
    } else {
      var id = 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
      state.custom.push({ id: id, name: name, strings: strings }); state.selected = id;
    }
    save(); dlg.close(); lockedIdx = null; setAuto(true); doneSet = {};
    renderSelect(); renderStrings(); applyDetectorRange(); resetReading();
  });

  // ---------- 偵測與顯示 ----------
  var meter = document.querySelector('.meter'), needle = $('needle');
  var hist = [], lastGood = 0, inTune = false, tuneFrames = 0, det = { fmin: 40, fmax: 1500 };
  function applyDetectorRange() {
    var s = current().strings, lo = Math.min.apply(null, s), hi = Math.max.apply(null, s);
    det.fmin = Math.max(30, T.freqOf(lo, state.a4) * 0.75);
    det.fmax = Math.min(2000, T.freqOf(hi, state.a4) * 1.6);
  }
  function resetReading() {
    hist = []; inTune = false; tuneFrames = 0; showIdle();
  }
  function showIdle() {
    meter.className = 'meter';
    $('noteName').textContent = lockedIdx != null ? T.name(current().strings[lockedIdx]) : '';
    $('noteOct').textContent = lockedIdx != null ? T.octave(current().strings[lockedIdx]) : '';
    $('hz').textContent = '– –'; $('centsText').textContent = '0';
    setNeedle(0);
    var st = $('status'); st.className = 'status idle';
    st.textContent = listening ? (lockedIdx != null ? '請彈第 ' + (current().strings.length - lockedIdx) + ' 弦' : '請彈一條空弦') : '請開始調音';
    $('target').textContent = '—';
    paintStrings();
  }
  // 指針：目標角度 + rAF 阻尼追蹤，讀數跳動時仍平順
  var needleTarget = 0, needleCur = 0, needleRaf = 0, needleLast = 0;
  var reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function needleApply() { needle.style.transform = 'rotate(' + (needleCur * 1.3).toFixed(3) + 'deg)'; }
  function needleStep(ts) {
    var dt = needleLast ? Math.min(64, ts - needleLast) : 16; needleLast = ts;
    var k = 1 - Math.exp(-dt / 70);
    needleCur += (needleTarget - needleCur) * k;
    if (Math.abs(needleTarget - needleCur) < 0.02) { needleCur = needleTarget; needleApply(); needleRaf = 0; needleLast = 0; return; }
    needleApply(); needleRaf = requestAnimationFrame(needleStep);
  }
  function setNeedle(c) {
    needleTarget = c;
    if (reduceMotion) { needleCur = c; needleApply(); return; }
    if (!needleRaf) needleRaf = requestAnimationFrame(needleStep);
  }

  function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }); return b[b.length >> 1]; }

  function onFrame(buf, sr, now) {
    var r = P.detect(buf, sr, { fmin: det.fmin, fmax: det.fmax, clarityMin: 0.8, rmsMin: 0.002 });
    if (r.freq) { hist.push(Math.log2(r.freq)); if (hist.length > MEDIAN_N) hist.shift(); lastGood = now; }
    else if (now - lastGood > 700) { if (hist.length) resetReading(); return; }
    if (!hist.length) return;
    var stale = !r.freq;
    var freq = Math.pow(2, median(hist)), t = current(), idx, cents;
    if (lockedIdx != null) { idx = lockedIdx; cents = T.centsBetween(freq, T.freqOf(t.strings[idx], state.a4)); }
    else { var n = T.nearest(freq, t.strings, state.a4); idx = n.index; cents = n.cents; }
    var m = t.strings[idx];
    $('noteName').textContent = T.name(m); $('noteOct').textContent = T.octave(m);
    $('hz').textContent = freq.toFixed(1);
    $('centsText').textContent = (cents > 0 ? '+' : '') + cents.toFixed(1);
    setNeedle(Math.max(-50, Math.min(50, cents)));
    $('target').textContent = '目標 ' + T.label(m) + '・' + T.freqOf(m, state.a4).toFixed(2) + ' Hz';
    var a = Math.abs(cents);
    inTune = inTune ? a <= OUT_TUNE : a <= IN_TUNE;
    var cls, txt;
    if (inTune) { cls = 'ok'; txt = '準了 ✓'; tuneFrames = stale ? tuneFrames : tuneFrames + 1; if (tuneFrames >= 6) doneSet[idx] = true; }
    else if (cents < 0) { cls = 'up'; txt = '調高 ↑'; tuneFrames = 0; }
    else { cls = 'down'; txt = '調低 ↓'; tuneFrames = 0; }
    meter.className = 'meter ' + cls + (stale ? ' stale' : '');
    var st = $('status'); st.className = 'status ' + cls; st.textContent = txt;
    paintStrings(idx);
  }

  // ---------- 麥克風 ----------
  var ctx = null, stream = null, analyser = null, timer = null, listening = false, wake = null;
  var tbuf = new Float32Array(FFT);
  var btn = $('btnMic'), msg = $('msg');
  async function start() {
    msg.className = 'msg err';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg.textContent = '此瀏覽器無法使用麥克風。請用 Chrome，並透過 https 網址開啟。'; return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }, video: false });
    } catch (e) {
      msg.textContent = (e && e.name === 'NotAllowedError') ? '麥克風權限被拒絕。請在 Chrome 網站設定中允許麥克風後再試一次。' : '無法啟動麥克風：' + (e && e.message ? e.message : e);
      return;
    }
    var Ctx = window.AudioContext || window.webkitAudioContext;
    ctx = new Ctx({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') await ctx.resume();
    var src = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser(); analyser.fftSize = FFT; analyser.smoothingTimeConstant = 0;
    src.connect(analyser); // 不接到喇叭，避免回授
    listening = true; lastGood = 0; applyDetectorRange(); resetReading();
    $('btnMicLabel').textContent = '停止'; btn.classList.add('live');
    var s = stream.getAudioTracks()[0].getSettings ? stream.getAudioTracks()[0].getSettings() : {};
    msg.className = 'msg';
    msg.textContent = '取樣率 ' + ctx.sampleRate + ' Hz' + (s.echoCancellation === false && s.noiseSuppression === false && s.autoGainControl === false ? '，已關閉回音消除／降噪／自動增益。' : '（注意：瀏覽器可能仍有開啟音訊處理，會影響準度）');
    timer = setInterval(function () { analyser.getFloatTimeDomainData(tbuf); onFrame(tbuf, ctx.sampleRate, performance.now()); }, FRAME_MS);
    try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
  function stop(keepMsg) {
    listening = false; clearInterval(timer); timer = null;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null;
    if (ctx) ctx.close(); ctx = null; analyser = null;
    if (wake) { try { wake.release(); } catch (e) {} wake = null; }
    $('btnMicLabel').textContent = '開始調音'; btn.classList.remove('live');
    if (!keepMsg) { msg.className = 'msg'; msg.textContent = ''; }
    resetReading();
  }
  btn.addEventListener('click', function () { listening ? stop() : start(); });
  var resumeOnShow = false;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (listening) { resumeOnShow = true; stop(true); } }
    else if (resumeOnShow) { resumeOnShow = false; start(); }
  });

  ['editor', 'confirmDlg'].forEach(function (id) {
    var d = $(id);
    d.addEventListener('click', function (e) { if (e.target === d) { d.returnValue = 'cancel'; d.close(); } });
  });

  // ---------- 初始化 ----------
  renderSelect(); renderStrings(); applyDetectorRange(); showIdle();
  if (!window.isSecureContext) { msg.className = 'msg err'; msg.textContent = '需要 https 或 localhost 才能使用麥克風。'; }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () {}); });
  }
  window.__tuner = { onFrame: onFrame, state: state }; // 方便除錯
})();
