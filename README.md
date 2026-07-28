# 泰語快查

一個不需要後端的離線泰文雙向字典 PWA。詞庫從 Notion CSV 匯入後，只會保存在裝置的 IndexedDB，不會上傳。

## 功能

- 泰文、中文、英文及 Remark 即時搜尋
- 完全符合、開頭符合及包含關鍵字排序
- CSV 更新、欄位驗證及重複資料處理
- 收藏詞彙、最近搜尋及深色模式
- 安裝到 Android 主畫面後離線使用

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
