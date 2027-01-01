/* 頻率上限附近的回歸測試：node test/pitch-range.test.js
 * 使用與 app.js 相同的偵測範圍，涵蓋所有預設調弦。 */
'use strict';
const Pitch = require('../pitch.js');
const T = require('../tuning.js');

const BUF = 8192, RATES = [44100, 48000];
let fails = 0, count = 0;

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function sine(f, sr) {
  const o = new Float32Array(BUF);
  for (let i = 0; i < BUF; i++) o[i] = 0.5 * Math.sin(2 * Math.PI * f * i / sr);
  return o;
}
function plucked(f, sr, noise) {
  const o = new Float32Array(BUF), amps = [0.12, 1, 0.8, 0.5, 0.35, 0.2, 0.12, 0.08];
  for (let h = 1; h <= amps.length; h++) for (let i = 0; i < BUF; i++) o[i] += amps[h - 1] * Math.exp(-(1.5 + 0.8 * h) * i / sr) * Math.sin(2 * Math.PI * h * f * i / sr + h);
  let m = 0; for (let i = 0; i < BUF; i++) m = Math.max(m, Math.abs(o[i]));
  const r = rng(5);
  for (let i = 0; i < BUF; i++) o[i] = o[i] * 0.6 / m + (noise ? (r() * 2 - 1) * 0.05 : 0);
  return o;
}
function opts(p) {
  const lo = Math.min(...p.strings), hi = Math.max(...p.strings);
  return { fmin: Math.max(30, T.freqOf(lo, 440) * 0.75), fmax: Math.min(2000, T.freqOf(hi, 440) * 1.6), clarityMin: 0.8, rmsMin: 0.002 };
}
function check(name, buf, sr, o, expected, limit) {
  const r = Pitch.detect(buf, sr, o);
  count++;
  if (!expected) {
    if (r.freq) { fails++; console.log('FAIL 不應偵測到音高', name, sr, r); }
    return;
  }
  const err = r.freq ? 1200 * Math.log2(r.freq / expected) : Infinity;
  if (!(Math.abs(err) <= limit)) { fails++; console.log('FAIL', name, sr, 'expected', expected.toFixed(2), 'got', JSON.stringify(r)); }
}

for (const sr of RATES) {
  for (const p of T.PRESETS) {
    const o = opts(p);
    // 所有預設弦：純音、撥弦、加雜訊，含偏高與偏低
    for (const midi of [...new Set(p.strings)]) for (const dc of [-25, -10, 0, 10, 25]) {
      const f = T.freqOf(midi) * Math.pow(2, dc / 1200);
      const name = p.id + ' ' + T.label(midi) + ' ' + dc + 'c';
      check(name + ' sine', sine(f, sr), sr, o, f, 1);
      check(name + ' plucked', plucked(f, sr, false), sr, o, f, 3);
      check(name + ' noisy', plucked(f, sr, true), sr, o, f, 5);
    }
    // 範圍上緣到上限：純音不可被判成低八度
    for (const ratio of [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.98, 0.995]) {
      const f = o.fmax * ratio;
      check(p.id + ' upper sine ' + ratio, sine(f, sr), sr, o, f, 1);
    }
  }
  // 標準吉他偵測範圍內的 A4
  const std = opts(T.PRESETS[0]);
  for (const dc of [-25, 0, 25]) {
    const f = 440 * Math.pow(2, dc / 1200);
    check('標準吉他 A4 ' + dc + 'c', sine(f, sr), sr, std, f, 1);
  }
  // 超過預設上限的音：回報真實頻率，而不是低一個八度
  for (const f of [550, 600, 660, 880, 1200]) {
    check('標準吉他 超過上限 sine', sine(f, sr), sr, std, f, 1);
    check('標準吉他 超過上限 plucked', plucked(f, sr, false), sr, std, f, 3);
  }

  check('靜音', new Float32Array(BUF), sr, std, 0, 0);
  for (const amp of [0.05, 0.3]) {
    const r = rng(3), n = new Float32Array(BUF);
    for (let i = 0; i < BUF; i++) n[i] = (r() * 2 - 1) * amp;
    check('白雜訊 ' + amp, n, sr, std, 0, 0);
  }
}

console.log('頻率範圍回歸測試：' + count + ' 項，' + fails + ' 項失敗');
process.exit(fails ? 1 : 0);
