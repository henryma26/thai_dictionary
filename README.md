# 泰語快查

一個不需要後端的離線泰文雙向字典 PWA。詞庫從 Notion CSV 匯入後，只會保存在裝置的 IndexedDB，不會上傳。

## 功能

- 泰文、中文、英文及 Remark 即時搜尋（支援忽略泰文聲調符號容錯搜尋及關鍵字高亮）
- **ElevenLabs AI 發音**（預設使用 `eleven_v4`，支援切換 `eleven_v4_turbo` / `eleven_v3`）
  - 點按泰文字或喇叭按鈕即播發音，並支援 `0.75x` 慢速播放（不額外扣額度）
  - **IndexedDB 本機音訊快取**：聽過的字自動存於本機，重複播放零消耗且支援離線播放，亦可一鍵預載全部收藏發音
  - 未設定 API Key 或離線未快取時自動降級至系統泰文語音（可於設定開關）
- **廣東話轉泰文雙語氣翻譯＋常用句庫**（DeepSeek API，香港直連可用，預設 `deepseek-flash`，亦相容 OpenRouter 等 OpenAI 格式端點）
  - 一次輸入廣東話，同時輸出**地道口語（ภาษาพูด）**及**正式／職場／考試書面語（ภาษาทางการ）**，附羅馬拼音、廣東話近似讀音、用法貼士及**逐詞拆解**
  - 整句及拆解後的每個泰文字均可一按播放 ElevenLabs AI 發音（含 `0.75x` 慢速與離線快取）
  - 內置永久**常用句庫（IndexedDB）**，一按儲存常用句子（保留口語＋正式雙版本），支援句庫內即時搜尋與離線重聽
- **跨裝置雲端同步（GitHub Gist）＋ JSON 備份還原**
  - 將「常用句庫」與「收藏詞彙」自動雙向合併同步至私人 Secret Gist，另一部手機或電腦貼上同一條僅限 `gist` 權限的 GitHub Token 即自動拉取還原
  - 另支援一鍵匯出／匯入 JSON 檔案備份（匯入自動智能合併，不會覆蓋較新資料）
- **收藏頁內搜尋**：於收藏清單內即時篩選詞彙
- **閃卡溫習模式**：支援「收藏詞彙／全部詞庫」及「睇字估意思／聽聲估意思」雙模式，搭配 AI 發音、隨機洗牌與未熟記重溫
- 一按複製泰文、CSV 更新保留收藏、深淺色主題手動切換及 Android / iOS / 桌面 PWA 安裝

## 設定 ElevenLabs、DeepSeek 與跨裝置同步

1. 開啟「詞庫」分頁：
   - **ElevenLabs AI 發音**：貼上你的 ElevenLabs API Key、載入聲音或貼上 Voice ID，按「儲存設定」及「測試發音」。
   - **DeepSeek 泰文翻譯**：貼上於 `platform.deepseek.com` 建立的 DeepSeek API Key（只保存在本機瀏覽器），按「儲存設定」及「測試翻譯」。
   - **跨裝置雲端同步（GitHub Gist）**：於 GitHub 建立一條只勾選 `gist` 權限的 Personal Access Token，貼上後按「儲存並立即同步」；換另一部手機或電腦貼上同一條 Token 即會自動同步你的常用句庫與收藏。

## 支援的 CSV 欄位

必要欄位：

- 泰文：`標題` 或 `泰文`
- 翻譯：`中文/英文意思`、`英文/中文意思` 或 `英文/中文`

選用欄位：

- `Remark`、`備註` 或 `註解`

CSV 必須使用 UTF-8 編碼。由 Notion 直接匯出的 CSV 已符合要求。

## 本機預覽

PWA 的離線功能需要透過 `localhost` 或 HTTPS 開啟，不能直接雙擊 `index.html`。

如果電腦已有 Python：

```powershell
python -m http.server 8080
```

然後開啟 <http://localhost:8080>。

## 部署及安裝

將所有檔案部署到任何 HTTPS 靜態網站服務，例如 GitHub Pages。Android 安裝步驟：

1. 使用 Chrome 開啟網站。
2. 按瀏覽器選單的「安裝應用程式」或 App 詞庫頁面的「安裝到主畫面」。
3. 開啟 App，在「詞庫」頁匯入從 Notion 下載的 CSV。

往後更新詞庫時，只需要再次匯入最新 CSV。
