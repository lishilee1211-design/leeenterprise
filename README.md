# M/s Lee Enterprise — website, client portal & office app

Live site: https://lishilee1211-design.github.io/leeenterprise/

| Page | What it is |
|---|---|
| `index.html` | Company website (Lee Enterprise + T.N Consultant work) |
| `work.html` | Client portal (project code) and owner project updates |
| `expenses.html` | Staff expense tally (Lee / T.N) and owner approval |
| `manager.html` | Office Manager (needs the API key in the Apps Script) |
| `card.html` | Visiting card with QR code |

- `config.js` holds the Google Apps Script backend link.
- `apps-script/Code.gs` is the backend code (Google Sheet "Lee Enterprise Office").
- `android/` is the Android app. Every push builds a new APK: **Actions → Build APK → Artifacts → LeeEnterprise-apk**.

## Client-only project pages (Model Village, Chiputa, Tayum Sanjo)
Drawings, videos, sheets and 3D models of client jobs are stored **encrypted** in `<project>/v/`.
The page asks for the client code and opens the files only in the client's browser (`lib/vault.js`).
To add or update files: keep the plain files in a private folder on the office PC (never on GitHub) with the full page as `page.html`, then run
`node tools/vault/lock.mjs <private-folder> <project-folder> <CLIENT-CODE>`.
