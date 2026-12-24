---
name: dev-up
description: 開／閂 Design Flow 本機開發環境（SSH 通道 → API → 網站 → 健康檢查：MySQL、Nextcloud、IT 嘅 Qwen）。當用戶講「開工」「開環境」「開 Design Flow」「start dev」「dev up」，或者要開始改呢個項目但 5175/8787/3307 未行，就用。用戶講「收工」「閂環境」「dev down」就用收工部分。
---

# Design Flow 開工／收工

用戶每次開發前都已經閂晒所有 server。目標：一句指示就起好成個環境，用戶唯一要做嘅係輸入 SSH 密碼。

全部步驟已寫成 `scripts/dev-up.ps1`，唔使逐步手做。用戶唔經 Claude 都可以 `npm run up` 或雙擊 `scripts\dev-up.cmd`。

## 開工

1. 先檢查狀態，唔好盲目開：
   ```powershell
   foreach ($p in 3307,8787,5175) { "$p " + (Test-NetConnection 127.0.0.1 -Port $p -WarningAction SilentlyContinue).TcpTestSucceeded }
   ```
2. 執行（timeout 設 600000，因為要等用戶打密碼）：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-up.ps1
   ```
   **喺執行之前**同用戶講一句：「SSH 視窗彈出嚟後輸入伺服器密碼；打字唔顯示，冇反應即係連咗，唔好閂。」SSH 通道已開就唔使講。
3. 睇輸出：最後一行「全部通過」先算開好。將結果用一個細表報告（SSH / API / 網站 / MySQL / Nextcloud / Qwen）。
   Qwen 只係提示：唔通都照開工，但要話畀用戶知 AI 功能暫時用唔到。

## 連線資料嘅來源

IT 嘅最新版本：`ckw-user-development\Resource\from IT\Design Team Platform login information_R2.docx`（R2，2026-12-17）。文件同一欄密碼後面可能跟住括號備註（例如「this password for you to api upload the file」），核對時要先切走括號部分；Nextcloud 有兩個密碼，網頁登入嗰個唔入 `.env`，`NEXT_CLOUD_PW`（app password，29 字元）先係 `NEXTCLOUD_PASSWORD`。IT 出新版時：
- 只可以用「只比較、唔印數值」嘅方法核對 `server/.env` 同文件（例如逐項比較相等同長度）。抽文件文字時，密碼、金鑰欄一律遮蔽；欄名可能係 `PW`、`NEXT_CLOUD_PW`、`API_KEY` 等，regex 要包埋底線分隔嘅寫法。
- 有改動就叫用戶自己更新 `server/.env`，再開工驗證。

## 收工

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-up.ps1 -Stop
```
佢只閂 5175、8787、3307 三個 port 上嘅程序。

## 出錯時

| 症狀 | 原因 / 做法 |
|---|---|
| SSH 等 180 秒都未開 | 密碼錯或者用戶未打。叫用戶睇 SSH 視窗。見到 `REMOTE HOST IDENTIFICATION HAS CHANGED` → 停手，通知 IT，唔好自己改 known_hosts |
| `db` 報 `ECONNREFUSED 127.0.0.1:3307` | SSH 通道冇開或者斷咗 |
| `db` 報 `caching_sha2_password` | `server/.env` 嘅 `DB_HOST` 唔係 `127.0.0.1`。只有 loopback 先准攞 MySQL 公開金鑰（`server/src/stateStore.js`） |
| API 起唔到，視窗寫 `missing: ACCESS_PASSWORD` 或者 `at least 12 characters` | `server/.env` 未填全站密碼，叫用戶自己加（最少 12 個字元） |
| `db`／`dms` 只寫 `error (see the API log)` | 未登入時唔會顯示原因，睇 API 視窗嗰行 `[health]` |
| `dms` 唔係 true | Nextcloud 帳號、密碼或者 `NEXTCLOUD_ROOT` 錯，叫用戶自己核對 `server/.env` |
| `llm` 係 `not configured` | `server/.env` 未填 `VLLM_BASE_URL` / `VLLM_MODEL` / `VLLM_API_KEY` |
| `llm` 報 `HTTP 502` / `unreachable` | IT 嘅 vLLM 主機冇開（網址係 temp-llm-api，臨時性質），唔關我哋事；通知 IT |
| `llm` 報 `API key refused` / `model … not served` | key 錯或者 IT 換咗模型名，對返 IT 文件 |
| 改咗 server 代碼冇生效 | API 係 `npm start`，冇 watch。喺 API 視窗 Ctrl+C 再 `npm start`，或者先收工再開工 |
| port 被舊程序佔住 | 先收工（`-Stop`）再開工 |

## 規矩

- 唔可以讀、印或者 commit `server/.env` 嘅任何數值。要檢查只可以睇 key 名同長度。
- SSH 密碼一定由用戶自己打，唔好代入、唔好建議寫入檔案。
- 網站用 Claude 嘅瀏覽器預覽亦得：script 加 `-NoBrowser`，再用 `preview_start` `design-flow`（同一個 port 5175，已行緊就會沿用）。
- 背景知識：`docs/TESTENV.md`。
