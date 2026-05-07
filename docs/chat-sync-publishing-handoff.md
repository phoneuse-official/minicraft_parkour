# Chat Sync: 100+/Day Generation and iPhone Publishing

Use this note to keep the generation chat and publishing chat from editing over each other.

## Split of responsibility

The generation chat owns:

- Daily100 and batch production.
- Script quality, render quality, speed, prompt tuning, and queue picking.
- `app/discovery/page.tsx`
- `app/api/production/daily100`
- `lib/productionJobs.ts`

The publishing chat owns:

- Google Drive to Google Sheet to iPhone Shortcut publishing flow.
- `lib/iphonePublishing.ts`
- `app/api/publishing/iphone/route.ts`
- Publishing Queue schema.
- iPhone Shortcut API contract.

Shared files:

- `lib/autoProduceClient.ts`: keep a single publishing hook after `readyToPost && Drive uploaded`.
- `lib/googleDrive.ts`: keep only reusable Google Drive/Sheets helpers here. Do not add platform publishing API logic.

## Current publishing implementation

The publishing flow deliberately does not call Instagram, TikTok, or YouTube official publishing APIs. It prepares tasks for iPhone real-device posting with a final human confirmation in the app.

Added files:

- `lib/iphonePublishing.ts`
- `app/api/publishing/iphone/route.ts`

Modified files:

- `lib/googleDrive.ts`: added Google Sheets scope, `getGoogleWorkspaceAuth`, `getDriveRuntime`, `ensureNamedFolder`, and `moveFileToFolder`.
- `lib/autoProduceClient.ts`: after `readyToPost && driveUpload.status === "uploaded"`, calls `enqueueReadyRenderedVideos({ companyId, limit: 15 })`.
- `.env.example`: added `IPHONE_PUBLISHING_SHEET_ID` and `IPHONE_PUBLISHING_SHORTCUT_TOKEN`.

## API contract

Setup publishing folders and Sheet:

```text
GET /api/publishing/iphone?action=setup
```

Enqueue ready-to-post Drive videos into the publishing Sheet:

```text
POST /api/publishing/iphone
{ "action": "enqueue", "companyId": "interviewcoder", "limit": 30 }
```

Claim the next task for an iPhone Shortcut:

```text
GET /api/publishing/iphone?action=claim&platform=tiktok&format=text
```

Mark a claimed task after posting:

```text
POST /api/publishing/iphone
{ "action": "update", "taskId": "...", "status": "POSTED", "postedUrl": "..." }
```

Supported statuses:

- `READY`
- `POSTING`
- `POSTED`
- `FAILED`
- `NEEDS_REVIEW`

Supported platforms:

- `instagram`
- `tiktok`
- `youtube`

## Message to paste into the generation chat

```text
同步一下：另一个 chat 已经实现了“非官方 API”的发布中控，不走 Instagram/TikTok/YouTube 官方发布 API。

已新增：
- lib/iphonePublishing.ts
- app/api/publishing/iphone/route.ts

已修改：
- lib/googleDrive.ts：新增 Google Sheets scope、getGoogleWorkspaceAuth、getDriveRuntime、ensureNamedFolder、moveFileToFolder
- lib/autoProduceClient.ts：在 readyToPost && Drive uploaded 后调用 enqueueReadyRenderedVideos({ companyId, limit: 15 })
- .env.example：新增 IPHONE_PUBLISHING_SHEET_ID、IPHONE_PUBLISHING_SHORTCUT_TOKEN

API contract：
- GET /api/publishing/iphone?action=setup
- POST /api/publishing/iphone { "action": "enqueue", "companyId": "interviewcoder", "limit": 30 }
- GET /api/publishing/iphone?action=claim&platform=tiktok&format=text
- POST /api/publishing/iphone { "action": "update", "taskId": "...", "status": "POSTED", "postedUrl": "..." }

请你继续专注 Daily100 生成、UI、速度和质量。不要重写 publishing route / iphonePublishing。共享文件 lib/autoProduceClient.ts 和 lib/googleDrive.ts 如果要改，保留上面的 publishing hook 和 helper。
```

## Verification

After generation-side changes are done, run:

```bash
npm run lint
npx tsc --noEmit --incremental false
npm run build
```

Publishing smoke test:

1. `GET /api/publishing/iphone?action=setup`
2. `POST /api/publishing/iphone` with `{ "action": "enqueue", "companyId": "interviewcoder", "limit": 3 }`
3. `GET /api/publishing/iphone?action=claim&platform=tiktok&format=text`
4. `POST /api/publishing/iphone` with `{ "action": "update", "taskId": "...", "status": "POSTED", "postedUrl": "..." }`

Success means:

- The Sheet has task rows.
- The Drive file moves through `Ready`, `Posting`, and `Posted`.
- The iPhone gets a video link plus caption text.
