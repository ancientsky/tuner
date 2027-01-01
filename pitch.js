/* 單音音高偵測：MPM（McLeod）+ 拋物線內插。
 * 瀏覽器與 Node 共用（UMD）。無外部相依。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pitch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * @param {Float32Array} buf 時域取樣（建議 ≥ 8192 點）
   * @param {number} sr 取樣率
   * @param {object} [o] {fmin, fmax, k, clarityMin, rmsMin}
   * @returns {{freq:number, clarity:number, rms:number}|null} freq 為 0 代表沒有可靠音高
   */
  function detect(buf, sr, o) {
    o = o || {};
    var fmin = o.fmin || 50, fmax = o.fmax || 1200;
    var k = o.k || 0.9;
    var clarityMin = o.clarityMin == null ? 0.8 : o.clarityMin;
    var rmsMin = o.rmsMin == null ? 0.002 : o.rmsMin;
    var N = buf.length;
    var tauMin = Math.max(2, Math.floor(sr / fmax));
    // 另外檢查到 2000 Hz：超過 fmax 的音若有明確的較短週期，回報真實頻率。
    var highMax = Math.max(fmax, 2000);
    var scanMin = Math.max(2, Math.floor(sr / highMax));
    var tauMax = Math.min(Math.ceil(sr / fmin), (N >> 1) - 1);
    var W = N - tauMax; // 每個 lag 都用相同長度的視窗

    var e0 = 0, mean = 0, i, j;
    for (i = 0; i < N; i++) mean += buf[i];
    mean /= N;
    var x = new Float32Array(N); // 去直流
    for (i = 0; i < N; i++) { x[i] = buf[i] - mean; e0 += x[i] * x[i]; }
    var rms = Math.sqrt(e0 / N);
    if (rms < rmsMin) return { freq: 0, clarity: 0, rms: rms };

    // NSDF(τ) = 2 r(τ) / m(τ)
    var nsdf = new Float32Array(tauMax + 2);
    var mTau = 0; // Σ x[j]^2 + x[j+τ]^2，遞迴更新
    var a = 0, b = 0;
    for (j = 0; j < W; j++) { a += x[j] * x[j]; b += x[j] * x[j]; }
    for (var t = 0; t <= tauMax; t++) {
      if (t > 0) { // 視窗 [0,W) 的 x[j+t]^2 總和：滑動一格
        b += x[W - 1 + t] * x[W - 1 + t] - x[t - 1] * x[t - 1];
      }
      if (t < scanMin - 1) continue;
      var r = 0;
      for (j = 0; j < W; j++) r += x[j] * x[j + t];
      mTau = a + b;
      nsdf[t] = mTau > 0 ? 2 * r / mTau : 0;
    }

    // 挑峰：每段正值區間取一個最大值
    var peaks = [], maxVal = -1;
    var pos = scanMin;
    // 只有從 tau=0 延續過來的正值區才需要跳過。
    // 若開始位置已在某個週期峰內，保留該峰。
    var initial = nsdf[pos] > 0;
    if (initial) {
      for (var q = scanMin - 1; q >= 1; q--) {
        var corr = 0;
        if (q === scanMin - 1) corr = nsdf[q];
        else for (j = 0; j < W; j++) corr += x[j] * x[j + q];
        if (corr <= 0) { initial = false; break; }
      }
    }
    if (initial) {
      while (pos < tauMax && nsdf[pos] > 0) pos++;
    }
    while (pos < tauMax) {
      while (pos < tauMax && nsdf[pos] <= 0) pos++;
      var best = -1, bestV = -1;
      while (pos < tauMax && nsdf[pos] > 0) {
        if (nsdf[pos] > bestV && nsdf[pos] >= nsdf[pos - 1] && nsdf[pos] >= nsdf[pos + 1]) { bestV = nsdf[pos]; best = pos; }
        pos++;
      }
      if (best > 0) { peaks.push(best); if (bestV > maxVal) maxVal = bestV; }
    }
    if (!peaks.length) return { freq: 0, clarity: 0, rms: rms };

    // 範圍內維持原本的選峰方式，避免低音弦誤判為高八度。
    var inPeaks = [];
    maxVal = -1;
    for (i = 0; i < peaks.length; i++) {
      if (peaks[i] >= tauMin) { inPeaks.push(peaks[i]); if (nsdf[peaks[i]] > maxVal) maxVal = nsdf[peaks[i]]; }
    }
    var pk = -1, above = false;
    if (inPeaks.length) {
      var thr = k * maxVal;
      pk = inPeaks[0];
      for (i = 0; i < inPeaks.length; i++) if (nsdf[inPeaks[i]] >= thr) { pk = inPeaks[i]; break; }
    }
    // 超過預設上限的音：若所選週期是較短週期的整數倍，回報真實頻率。
    for (i = 0; i < peaks.length; i++) {
      var hp = peaks[i];
      if (hp >= tauMin) break;
      if (pk < 0) {
        if (nsdf[hp] >= clarityMin) { pk = hp; above = true; break; }
      } else if (nsdf[hp] >= k * maxVal && nsdf[hp] >= clarityMin) {
        var mult = Math.round(pk / hp);
        if (mult >= 2 && Math.abs(pk / hp - mult) <= 0.02 * mult) { pk = hp; above = true; break; }
      }
    }
    if (pk < 0) return { freq: 0, clarity: 0, rms: rms };

    // 拋物線內插
    var y0 = nsdf[pk - 1], y1 = nsdf[pk], y2 = nsdf[pk + 1];
    var den = y0 - 2 * y1 + y2, shift = den !== 0 ? 0.5 * (y0 - y2) / den : 0;
    var tau = pk + shift, clarity = y1 - 0.25 * (y0 - y2) * shift;
    var freq = sr / tau;
    if (clarity < clarityMin || freq < fmin || freq > (above ? highMax : fmax)) return { freq: 0, clarity: clarity, rms: rms };
    return { freq: freq, clarity: clarity, rms: rms };
  }

  return { detect: detect };
});
