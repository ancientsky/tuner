/* 調弦資料與音高換算（瀏覽器與 Node 共用）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tuning = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  var PARSE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  function parse(s) { // 'D2' / 'F#3' / 'Bb2' / 'E♭4' → MIDI
    var m = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(s.trim());
    if (!m) return null;
    var n = PARSE[m[1].toUpperCase()];
    if (m[2] === '#' || m[2] === '♯') n++;
    else if (m[2] === 'b' || m[2] === '♭') n--;
    return (parseInt(m[3], 10) + 1) * 12 + n;
  }
  function name(midi) { return NAMES[((midi % 12) + 12) % 12]; }
  function octave(midi) { return Math.floor(midi / 12) - 1; }
  function label(midi) { return name(midi) + octave(midi); }
  function freqOf(midi, a4) { return (a4 || 440) * Math.pow(2, (midi - 69) / 12); }
  function midiFloat(freq, a4) { return 69 + 12 * Math.log2(freq / (a4 || 440)); }
  function centsBetween(freq, targetFreq) { return 1200 * Math.log2(freq / targetFreq); }

  function mk(id, group, nameZh, notes) {
    return { id: id, group: group, name: nameZh, strings: notes.split(' ').map(parse), preset: true };
  }
  var PRESETS = [
    mk('gtr-std', '吉他', '標準調弦 EADGBE', 'E2 A2 D3 G3 B3 E4'),
    mk('gtr-dropd', '吉他', 'Drop D DADGBE', 'D2 A2 D3 G3 B3 E4'),
    mk('gtr-openg', '吉他', 'Open G DGDGBD', 'D2 G2 D3 G3 B3 D4'),
    mk('gtr-dgdgbe', '吉他', 'DGDGBE', 'D2 G2 D3 G3 B3 E4'),
    mk('gtr-egdgbe', '吉他', 'EGDGBE', 'E2 G2 D3 G3 B3 E4'),
    mk('uke-highg', '烏克麗麗', 'High G GCEA（標準）', 'G4 C4 E4 A4'),
    mk('uke-lowg', '烏克麗麗', 'Low G GCEA', 'G3 C4 E4 A4')
  ];

  /** 在調弦中找最近的弦（以半音距離），回傳 {index, cents} */
  function nearest(freq, strings, a4) {
    var best = 0, bestAbs = Infinity, bestCents = 0;
    for (var i = 0; i < strings.length; i++) {
      var c = centsBetween(freq, freqOf(strings[i], a4));
      if (Math.abs(c) < bestAbs) { bestAbs = Math.abs(c); best = i; bestCents = c; }
    }
    return { index: best, cents: bestCents };
  }
  return { NAMES: NAMES, PRESETS: PRESETS, parse: parse, name: name, octave: octave, label: label,
           freqOf: freqOf, midiFloat: midiFloat, centsBetween: centsBetween, nearest: nearest };
});
