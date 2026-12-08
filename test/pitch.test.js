/* 音高偵測單元測試：node test/pitch.test.js
 * 以合成訊號驗證：純正弦、弱基頻撥弦（加法合成）、Karplus-Strong，±10 / ±25 cents。 */
'use strict';
const Pitch = require('../pitch.js');
const T = require('../tuning.js');

const NOTES = ['D2', 'E2', 'G2', 'A2', 'D3', 'G3', 'B3', 'E4', 'G4', 'A4', 'C4', 'C2'];
const DETUNES = [0, -25, -10, 10, 25];
const RATES = [44100, 48000];
const BUF = 8192;

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function sine(f, sr, n) {
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = 0.5 * Math.sin(2 * Math.PI * f * i / sr);
  return o;
}
/* 撥弦樣：基頻很弱（0.12），第 2、3 倍音強；高次倍音輕微不諧和且衰減較快 */
function plucked(f, sr, n) {
  const o = new Float32Array(n), amps = [0.12, 1, 0.8, 0.5, 0.35, 0.2, 0.12, 0.08];
  const B = 0.00008, rand = rng(7), ph = amps.map(() => rand() * 2 * Math.PI);
  for (let h = 1; h <= amps.length; h++) {
    const fh = h * f * Math.sqrt(1 + B * h * h);
    if (fh > sr * 0.45) continue;
    const decay = 1.5 + 0.8 * h;
    for (let i = 0; i < n; i++) o[i] += amps[h - 1] * Math.exp(-decay * i / sr) * Math.sin(2 * Math.PI * fh * i / sr + ph[h - 1]);
  }
  let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(o[i]));
  for (let i = 0; i < n; i++) o[i] *= 0.6 / m;
  return o;
}
/* Karplus-Strong：延遲線 + 全通分數延遲 + 平均濾波（0.5 取樣延遲），總延遲 = sr/f */
function ksFix(f, sr, n) {
  const rand = rng(11), L = sr / f - 0.5, D = Math.floor(L), frac = L - D;
  const eta = (1 - frac) / (1 + frac);
  // 延遲線 D 取樣 + 全通 frac（約 0~1）+ 平均濾波 0.5 = sr/f
  const line = new Float32Array(D); for (let i = 0; i < D; i++) line[i] = rand() * 2 - 1;
  const o = new Float32Array(n);
  let idx = 0, apY = 0, apX = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const y = line[idx];
    const a = eta * y + apX - eta * apY; apX = y; apY = a;
    const lp = 0.5 * (a + prev) * 0.9996; prev = a;
    line[idx] = lp; idx = (idx + 1) % D;
    o[i] = y;
  }
  let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(o[i]));
  for (let i = 0; i < n; i++) o[i] *= 0.6 / m;
  return o;
}

const kinds = {
  sine: { gen: sine, limit: 1.0, offsets: [0] },
  plucked: { gen: plucked, limit: 3.0, offsets: [0, 0.1, 0.25, 0.5] },
  ks: { gen: ksFix, limit: 3.0, offsets: [0.02, 0.1, 0.25] },
  'plucked+noise(白雜訊±0.05)': { gen: (f, sr, n) => { const p = plucked(f, sr, n), r = rng(5); for (let i = 0; i < n; i++) p[i] += (r() * 2 - 1) * 0.05; return p; }, limit: 5.0, offsets: [0, 0.2] }
};

let fails = 0;
const summary = {};
const rows = [];
for (const kind of Object.keys(kinds)) {
  const cfg = kinds[kind];
  let maxErr = 0, sumErr = 0, cnt = 0, octave = 0, nodet = 0, worst = null;
  for (const sr of RATES) for (const nm of NOTES) for (const dc of DETUNES) {
    const f = T.freqOf(T.parse(nm)) * Math.pow(2, dc / 1200);
    const maxOff = Math.max(...cfg.offsets);
    const sig = cfg.gen(f, sr, Math.ceil(sr * maxOff) + BUF + 10);
    for (const off of cfg.offsets) {
      const s = Math.round(off * sr);
      const r = Pitch.detect(sig.subarray(s, s + BUF), sr);
      cnt++;
      if (!r.freq) { nodet++; fails++; console.log('FAIL 無偵測', kind, nm, dc, sr, off, r); continue; }
      const err = 1200 * Math.log2(r.freq / f);
      if (Math.abs(Math.abs(err) - 1200) < 100 || Math.abs(Math.abs(err) - 600) < 100) octave++;
      const ae = Math.abs(err);
      sumErr += ae; if (ae > maxErr) { maxErr = ae; worst = [nm, dc, sr, off, err.toFixed(2)]; }
      if (ae > cfg.limit) { fails++; console.log('FAIL', kind, nm, dc, sr, off, err.toFixed(2), 'c'); }
      if (off === cfg.offsets[0] && sr === 48000) rows.push([kind, nm, dc, err.toFixed(2), r.clarity.toFixed(3)]);
    }
  }
  summary[kind] = { cases: cnt, maxAbsCents: +maxErr.toFixed(3), meanAbsCents: +(sumErr / cnt).toFixed(3), octaveErrors: octave, noDetect: nodet, limit: cfg.limit, worst };
}
// 靜音與雜訊不應回報音高
const rand = rng(3), noise = new Float32Array(BUF).map(() => (rand() * 2 - 1) * 0.05);
const quiet = Pitch.detect(new Float32Array(BUF), 48000);
const nz = Pitch.detect(noise, 48000);
const okSilence = !quiet.freq, okNoise = !nz.freq;
if (!okSilence) { fails++; console.log('FAIL 靜音有輸出'); }
if (!okNoise) { fails++; console.log('FAIL 白雜訊有輸出', nz); }

// 自訂 A4（432）換算
const a432 = T.freqOf(69, 432), okA4 = Math.abs(a432 - 432) < 1e-9;
if (!okA4) fails++;
// 調弦辨識
const near = T.nearest(T.freqOf(T.parse('A2')) * Math.pow(2, -12 / 1200), T.PRESETS[0].strings);
const okNear = near.index === 1 && Math.abs(near.cents + 12) < 1e-6;
if (!okNear) fails++;
// 音名解析
const okParse = T.parse('C2') === 36 && T.parse('A4') === 69 && T.parse('Bb2') === 46 && T.label(46) === 'B♭2';
if (!okParse) fails++;

console.log(JSON.stringify(summary, null, 1));
console.log('silence ok:', okSilence, ' noise ok:', okNoise, ' A4=432 ok:', okA4, ' nearest ok:', okNear, ' parse ok:', okParse);
if (process.argv.includes('--rows')) for (const r of rows) console.log(r.join('\t'));
console.log(fails ? `\n${fails} 項失敗` : '\n全部通過');
process.exit(fails ? 1 : 0);
