# PlumeCoreAI 本機執行端（Windows）

這是 PlumeCoreAI 網頁版的第一版本機橋接程式。安裝程式會把 Node.js 執行環境與橋接程式一併安裝，因此一般使用者不需要另外安裝 Node.js。

## 功能

- 自動檢查本機 Ollama（預設 http://127.0.0.1:11434）。
- 讀取已安裝模型清單。
- 提供本機對話測試頁。
- PlumeCoreAI GitHub Pages 網站每次送出問題時，可呼叫本機模型先產生一份參考答覆，再把這份答覆交給雲端 AI 討論。
- 只監聽 127.0.0.1:47321，並限制瀏覽器來源為 PlumeCoreAI 網站及本機測試頁。

## 安裝與使用

1. 先安裝並啟動 Ollama，至少下載一個模型。
2. 執行 PlumeCoreAI-Local-Agent-Setup.exe。
3. 安裝程式會在背景啟動本機執行端，並開啟測試頁。
4. 測試頁顯示 Ollama 已連線且列出模型後，即可登入 PlumeCoreAI 網站使用。

本機測試網址：http://127.0.0.1:47321/  
本機 API：http://127.0.0.1:47321/api/health

## 安全範圍

此版本只提供 Ollama 模型偵測與文字對話。**不會執行 PowerShell、CMD、任意程式，不會讀寫你的檔案，也不會把本機 Ollama 暴露到網際網路。** 未來電腦操作功能應另外設計權限詢問、路徑限制與操作紀錄，不應直接開放模型執行任意指令。

## 開發測試

需要 Node.js 20 或更新版本。執行：node local-agent/agent.mjs

測試頁可在 http://127.0.0.1:47321/ 開啟。

## 建置 Windows 安裝檔

GitHub Actions 會下載官方 Node.js Windows x64 執行檔、呼叫 Inno Setup，並將安裝檔發佈到 GitHub Releases。產出的安裝檔不包含 Ollama，也不包含任何 AI 模型權重；模型由使用者現有的 Ollama 管理。
