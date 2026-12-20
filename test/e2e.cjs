/* 無頭 Chrome（CDP，不操作桌面瀏覽器）端對端檢查：
 * 1) manifest / installability / service worker / 離線重載  2) 假麥克風（WAV）→ 介面讀數
 * 用法：node test/e2e.cjs http://localhost:8765/   */
'use strict';
const { spawn, execSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const URL_ = process.argv[2] || 'http://localhost:8765/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function wav(path_, f, sr = 48000, secs = 4) {
  const n = sr * secs, b = Buffer.alloc(44 + n * 2), amps = [0.1, 1, 0.8, 0.5, 0.3, 0.2];
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  // 為了讓檔案可無縫循環，取整數個週期
  const per = Math.round(sr / f), N = Math.floor(n / per) * per;
  const ff = sr / per;
  for (let i = 0; i < n; i++) {
    const j = i % N; let v = 0; amps.forEach((a, h) => { v += a * Math.sin(2 * Math.PI * ff * (h + 1) * j / sr); });
    b.writeInt16LE(Math.round(v / 2.9 * 0.5 * 32767), 44 + i * 2);
  }
  fs.writeFileSync(path_, b); return ff;
}

async function launch(port, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chr-'));
  const p = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, ...extra, 'about:blank'], { stdio: 'ignore' });
  let ws;
  for (let i = 0; i < 50; i++) {
    try { const j = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const pg = j.find((t) => t.type === 'page'); if (pg) { ws = pg.webSocketDebuggerUrl; break; } } catch (e) {}
    await sleep(200);
  }
  const sock = new WebSocket(ws); await new Promise((r) => (sock.onopen = r));
  let id = 0; const pend = new Map(), events = [];
  sock.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else events.push(d); };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, (d) => d.error ? rej(new Error(method + ': ' + d.error.message)) : res(d.result)); sock.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  return { p, send, ev, events, close: () => { try { sock.close(); } catch (e) {} p.kill(); } };
}

(async () => {
  let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
  // ---- A. PWA 檢查 ----
  let c = await launch(9333, []);
  await c.send('Page.enable'); await c.send('Network.enable');
  await c.send('Page.navigate', { url: URL_ }); await sleep(2500);
  const man = await c.send('Page.getAppManifest');
  const mj = JSON.parse(man.data || '{}');
  ok(!man.errors.length, `manifest 可解析，錯誤數 ${man.errors.length}`);
  console.log('  manifest url:', man.url, ' start_url:', mj.start_url, ' scope:', mj.scope, ' display:', mj.display, ' lang:', mj.lang);
  ok(mj.display === 'standalone', 'display = standalone');
  ok(mj.icons.some((i) => i.sizes === '192x192') && mj.icons.some((i) => i.sizes === '512x512') && mj.icons.some((i) => i.purpose === 'maskable'), '含 192/512/maskable 圖示');
  const inst = await c.send('Page.getInstallabilityErrors');
  ok(inst.installabilityErrors.length === 0, `Chrome 可安裝性錯誤數 ${inst.installabilityErrors.length} ${JSON.stringify(inst.installabilityErrors)}`);
  const sw = await c.ev(`navigator.serviceWorker.ready.then(r => ({scope: r.scope, state: (r.active||{}).state}))`);
  console.log('  service worker:', JSON.stringify(sw));
  ok(sw.state === 'activated', 'service worker 已啟用');
  ok(sw.scope === new URL('./', URL_).href, 'service worker scope = ' + sw.scope);
  const ctl = await c.ev(`navigator.serviceWorker.controller ? 'yes' : 'no'`);
  await c.send('Page.navigate', { url: URL_ }); await sleep(1500);
  await c.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await c.send('Page.navigate', { url: URL_ }); await sleep(2000);
  const title = await c.ev('document.title + "|" + document.querySelectorAll(".sbtn").length + "|" + (typeof window.Pitch)');
  ok(title.startsWith('調音器') && title.endsWith('object') && title.includes('|6|'), '離線重新載入成功：' + title);
  const cached = await c.ev(`caches.keys().then(async ks => { const c = await caches.open(ks[0]); return (await c.keys()).length })`);
  console.log('  快取檔案數:', cached);
  const ttxt = await c.ev('document.body.innerText');
  ok(!/[们这个设选择开始调频码]/.test(ttxt.replace(/[調選擇開始]/g, '')) , 'UI 文字未發現常見簡體字');
  c.close();

  // ---- B. 假麥克風端對端 ----
  for (const [note, f0, centsOff, expect] of [['E2', 82.4069, -15, 'up'], ['D2', 73.4162, +20, 'down'], ['A4', 440, 0, 'ok']]) {
    const f = f0 * Math.pow(2, centsOff / 1200), tmp = '/tmp/fake-' + note + '.wav';
    const real = wav(tmp, f);
    const idx = note === 'A4' ? 'uke-highg' : note === 'D2' ? 'gtr-dropd' : 'gtr-std';
    c = await launch(9334, ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${tmp}`, '--autoplay-policy=no-user-gesture-required']);
    await c.send('Page.enable');
    await c.send('Page.navigate', { url: URL_ }); await sleep(1500);
    await c.ev(`localStorage.setItem('tuner.v1', JSON.stringify({a4:440, selected:'${idx}', custom:[]}))`);
    await c.send('Page.navigate', { url: URL_ }); await sleep(1200);
    await c.ev(`document.getElementById('btnMic').click()`);
    await sleep(3500);
    const r = await c.ev(`JSON.stringify({note: document.getElementById('noteName').textContent + document.getElementById('noteOct').textContent, hz: document.getElementById('hz').textContent, cents: document.getElementById('centsText').textContent, status: document.getElementById('status').textContent, cls: document.querySelector('.meter').className, msg: document.getElementById('msg').textContent})`);
    const o = JSON.parse(r);
    const trueCents = 0; // 檔案內實際頻率相對 note 的 cents：見下
    const nominal = note === 'E2' ? 82.4069 : note === 'D2' ? 73.4162 : 440;
    const actual = 1200 * Math.log2(real / nominal);
    console.log(`  假麥克風 ${note} 實際 ${real.toFixed(3)} Hz (${actual.toFixed(2)} cents) → 介面：`, r);
    ok(o.note === note && Math.abs(parseFloat(o.cents) - actual) <= 1.0 && o.cls.includes(expect), `${note}：讀數 ${o.cents} cents，預期 ${actual.toFixed(2)}，狀態 ${o.status}`);
    c.close(); await sleep(500);
  }

  // ---- C. 自訂調弦：新增 / 編輯 / 刪除 / 持久化 ----
  c = await launch(9335, []);
  await c.send('Page.enable'); await c.send('Page.navigate', { url: URL_ }); await sleep(1500);
  await c.ev(`localStorage.clear()`); await c.send('Page.navigate', { url: URL_ }); await sleep(1200);
  const q = (e) => c.ev(e);
  await q(`document.getElementById('btnNew').click()`);
  await q(`(() => { document.getElementById('edName').value = 'Open D'; const rows = document.getElementById('edStrings').children; 
    // 把預設標準調弦改成 C2 開頭的低調弦：第 1 弦 = C 八度 2
    const s = rows[0].querySelectorAll('select'); s[0].value = 0; s[1].value = 2; document.getElementById('editorForm').requestSubmit(); })()`);
  let st = JSON.parse(await q(`localStorage.getItem('tuner.v1')`));
  ok(st.custom.length === 1 && st.custom[0].name === 'Open D' && st.custom[0].strings[0] === 36 && st.custom[0].strings.length === 6, '新增自訂調弦並存入 localStorage：' + JSON.stringify(st.custom[0].strings));
  await c.send('Page.navigate', { url: URL_ }); await sleep(1200);
  ok(await q(`document.getElementById('tuningSelect').value === ${JSON.stringify(st.custom[0].id)}`), '重新載入後仍選取自訂調弦');
  await q(`document.getElementById('btnEdit').click()`);
  await q(`(() => { document.getElementById('edName').value = '改名'; document.getElementById('edAdd').click(); document.getElementById('editorForm').requestSubmit(); })()`);
  st = JSON.parse(await q(`localStorage.getItem('tuner.v1')`));
  ok(st.custom[0].name === '改名' && st.custom[0].strings.length === 7, '編輯名稱並加一條弦');
  await q(`(async () => { document.getElementById('btnDelete').click(); await new Promise(r => setTimeout(r, 300)); document.getElementById('confirmYes').click(); await new Promise(r => setTimeout(r, 300)); })()`);
  st = JSON.parse(await q(`localStorage.getItem('tuner.v1')`));
  ok(st.custom.length === 0 && st.selected === 'gtr-std', '刪除自訂調弦');
  await q(`(() => { const a = document.getElementById('a4'); a.value = 432; a.dispatchEvent(new Event('change')); })()`);
  st = JSON.parse(await q(`localStorage.getItem('tuner.v1')`));
  ok(st.a4 === 432 && (await q(`document.querySelector('.sbtn .shz').textContent`)).includes('80.9'), 'A4 = 432 已儲存且 E2 顯示 80.9 Hz');
  c.close();
  console.log(fails ? `\n${fails} 項失敗` : '\n全部通過'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
