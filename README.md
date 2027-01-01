# 調音器（吉他・烏克麗麗）

純前端 PWA 調音器，專為特殊調弦設計。可在 Pixel 上用 Chrome 開啟並「加到主畫面」，離線也能用。沒有外部網路相依，也沒有任何追蹤或分析程式。

線上版：https://ancientsky.github.io/tuner/

## 功能

- 內建調弦（由低到高）
  - 吉他：標準 EADGBE、Drop D（DADGBE）、Open G（DGDGBD）、DGDGBE、EGDGBE
  - 烏克麗麗：High G（GCEA）、Low G（GCEA，G 為 G3）
- 自訂調弦：可新增、命名、編輯、刪除，每條弦用音名＋八度選單設定，存在瀏覽器 localStorage
- A4 參考音高可調（預設 440 Hz）
- 麥克風即時偵測：顯示最接近的琴弦、音名、偏差 cents（±50 指針）、頻率 Hz
- 「調高 ↑／調低 ↓／準了 ✓」：偏差在 ±3 cents 內判為準了
- 自動偵測最近的弦，也可以點某一條弦鎖定

## 使用方式

1. 用 Chrome 開啟網址，選單裡選好調弦。
2. 按「開始調音」，允許麥克風。
3. 彈單一條空弦：偏低就調高，偏高就調低，到綠色「準了」為止。
4. 想安裝：Chrome 右上角選單 → 「加到主畫面」。

## 資安與隱私

- 沒有使用任何外部 library、CDN、字型或分析工具，也不需要安裝套件（沒有 package.json）。
- 設有 Content-Security-Policy：只允許載入同源的程式、樣式、圖片，禁止 inline script 與任何對外連線。
- 畫面內容一律用 DOM API 與 `textContent` 產生，不使用 `innerHTML`；自訂調弦名稱只會以純文字顯示。讀取 localStorage 時會檢查格式。
- 麥克風聲音只在瀏覽器本機分析，不錄音、不上傳。
- Service worker 只快取同源、且位於本應用範圍內的靜態檔。

## 偵測方法

- McLeod 音高法（MPM，NSDF）加拋物線內插，視窗 8192 點（48 kHz 約 170 ms），最低可偵測到約 40–50 Hz，C2 等極低調弦也可以。
- 麥克風關閉 echoCancellation、noiseSuppression、autoGainControl。
- 取最近 5 個讀數的中位數來平滑，音量太小或不夠像週期波形（clarity 低於 0.8）時不顯示。
- 偵測的頻率範圍依所選調弦設定，以避免高八度誤判；超過範圍上限、但有明確週期的音（最高 2000 Hz）會顯示真實頻率。

## 檔案

```
index.html  style.css  app.js         介面與流程
pitch.js                              音高偵測（瀏覽器與 Node 共用）
tuning.js                             調弦、音名與 cents 換算
manifest.webmanifest  sw.js           PWA
icons/                                圖示（tools/make_icons.py 產生）
test/pitch.test.js                    偵測器單元測試：node test/pitch.test.js
test/pitch-range.test.js              各預設調弦與頻率上限附近的回歸測試：node test/pitch-range.test.js
test/e2e.cjs                          無頭 Chrome 檢查（manifest、離線、假麥克風）
screenshots/                          本機截圖（不納入版本控制）
```

## 本機測試

```
python3 -m http.server 8765        # 在此資料夾內
node test/pitch.test.js
node test/pitch-range.test.js
node test/e2e.cjs http://localhost:8765/
```

麥克風需要 HTTPS 或 localhost。

## 部署

整個資料夾就是靜態網站，可放在任何 HTTPS 靜態主機。所有路徑都是相對路徑，放在子路徑（例如 GitHub Pages 的 `/tuner/`）也能運作。
更新檔案後，請把 `sw.js` 裡的 `VERSION` 加一，手機端才會換掉舊快取。

## 已知限制

- 只能偵測單音，請一次只彈一條弦，並盡量在安靜處調音。
- 實機上的麥克風準度和雜訊還沒有在 Pixel 上驗證過，目前的準度數據來自合成訊號與假麥克風。
- 若手機的麥克風仍套用系統層級的音訊處理，準度可能下降（畫面下方會顯示偵測到的設定）。
- 極低音的衰減尾巴較弱時，讀數可能暫時消失，重彈一次即可。
