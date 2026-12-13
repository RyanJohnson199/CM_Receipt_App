# CM Receipts

A simple iPhone app for snapping receipts. Take a photo, and it becomes a
one-page PDF saved into the Google Drive folder for the current event.

- **Event dropdown:** pick which event (Drive folder) receipts go to, or add a new one from the app.
- **Works with bad signal:** receipts are saved on the phone and upload automatically when the connection comes back.
- **No Google account needed for users:** uploads go through a small Google Apps Script that runs as you, so people only need the app link and a passcode.
- **Free:** no App Store, no Apple developer account.

```
iPhone (web app on Home Screen)  ──photo → PDF──▶  Google Apps Script (runs as you)  ──▶  Google Drive
                                                                                           CM Receipts/
                                                                                             Fall Gala 2026/
                                                                                             Spring Retreat/
```

## What's in this repo

| Path | What it is |
|---|---|
| `docs/` | The app itself: a static website that installs to the iPhone Home Screen. |
| `docs/config.js` | The one setting you fill in: your Apps Script URL. |
| `apps-script/Code.gs` | The backend you paste into Google Apps Script. |

---

## Setup (one time, about 15 minutes)

### 1. Set up the Drive folder

1. In Google Drive, create (or pick) the folder that will hold all receipts, for example **CM Receipts**.
2. Inside it, create one subfolder per event, for example **Fall Gala 2026**. These become the choices in the app's dropdown. You can also add events later from the app.
3. Open the main folder and copy its ID from the address bar. It's the part after `/folders/`:
   `https://drive.google.com/drive/folders/`**`1AbCdEfGhIjKlMnOpQrStUvWxYz`**
4. Share the folder in Drive with anyone who should be able to *see* the receipts. Uploading doesn't need it.

> A personal Gmail account can't create a Google "Shared drive" (that's a Workspace
> feature), but a regular folder you share works exactly the same here. If you do
> use a Shared drive, that works too, as long as your account can add files to it.

### 2. Create the backend (Google Apps Script)

1. Go to <https://script.google.com>, signed in as the account that owns the folder, and click **New project**.
2. Name it **CM Receipts**. Delete the starter code, then paste in everything from [`apps-script/Code.gs`](apps-script/Code.gs).
3. Near the top, replace `PASTE_YOUR_FOLDER_ID_HERE` with the folder ID from step 1. Click **Save** (💾).
4. Set the passcode: click **Project Settings** (⚙ on the left) → **Script Properties** → **Add script property**.
   - Property: `PASSCODE`
   - Value: whatever passcode you want users to type, for example `receipts2026`
   - Click **Save script properties**.
5. Deploy it: click **Deploy** → **New deployment** → click the ⚙ next to "Select type" → **Web app**.
   - Description: `CM Receipts`
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click **Deploy**.
6. Click **Authorize access** and choose your account. Google will warn "Google hasn't verified this app", because it's your own script. Click **Advanced** → **Go to CM Receipts (unsafe)** → **Allow**.
7. Copy the **Web app URL** (it ends in `/exec`). Open it in a browser: you should see `{"ok":true,"app":"CM Receipts backend"}`.

> **Changing the script later:** use **Deploy → Manage deployments → ✏️ Edit →
> Version: New version → Deploy**. That keeps the same URL. A *New deployment*
> would give you a new URL.

### 3. Point the app at your backend

Open [`docs/config.js`](web/config.js) and paste the URL:

```js
window.CM_CONFIG = {
  SCRIPT_URL: 'https://script.google.com/macros/s/AKfy.../exec',
};
```

(If you skip this, each user can paste the URL in the app under **Settings → Advanced** instead.)

### 4. Put the app online

The `docs/` folder needs to be on any HTTPS website. Two free options:

- **Netlify Drop (easiest):** go to <https://app.netlify.com/drop>, make a free account, and drag the **`web`** folder onto the page. You get a link like `https://cm-receipts-123.netlify.app`. You can rename it in Site settings. To update, drag the folder again on the site's **Deploys** tab.
- **GitHub Pages:** this repository is private, and Pages on a private repository needs a paid GitHub plan. On a free plan you'd have to make the repository public. Nothing secret is in the code, because the passcode lives in Apps Script. Then use **Settings → Pages**, deploy from the branch, and serve the `/docs` folder (or move its files to the root or `/docs`).

### 5. Install on each iPhone

1. Open the app link in **Safari**. It must be Safari to install it.
2. Tap the **Share** button → **Add to Home Screen** → **Add**.
3. Open **CM Receipts** from the Home Screen, enter your **name** and the **passcode**, and tap **Save**.

> Set up from the Home Screen icon, not in Safari. iPhone keeps the Home Screen
> app's settings separate from Safari's.

---

## Using it

1. Pick the **Current event** from the dropdown. It stays selected until you change it. Choose **+ New event…** to create a new event folder.
2. Tap **Take photo of receipt**, or *choose from Photos*.
3. If needed, rotate it or turn on **Enhance** (black-and-white, higher contrast, good for faded receipts). Add an optional note like "Costco – snacks".
4. Tap **Upload PDF**.

Files are named like `2026-12-13 14.32.05 - Ryan - Costco snacks.pdf`. Each file's Drive description records who submitted it, the note and the capture time.

If there's no signal, the receipt waits on the phone ("1 receipt waiting to upload") and is sent automatically when the app is next open with a connection. You can also tap **Retry now**.

## Security notes

- Anyone with the app link **and** the passcode can upload PDFs and create event folders, but only inside your main receipts folder. The script refuses any other folder.
- They can't read, download or delete anything through the app.
- To lock people out, change `PASSCODE` in Script Properties. No redeploy is needed. Everyone then re-enters the new passcode in Settings.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Wrong passcode" | Check the `PASSCODE` script property, and the passcode in the app's Settings. |
| "Server passcode not set up yet" | Add the `PASSCODE` script property (step 2.4). |
| Dropdown is empty | Create subfolders in the main folder, then tap ↻. Check `ROOT_FOLDER_ID` in the script. |
| Error mentioning permission or "Exception" | Re-run authorization: in the script editor, pick `doGet` and click **Run**, then accept the prompts. |
| Changed the script but nothing's different | Publish a **new version** of the existing deployment (see the note in step 2). |

## Testing locally

```bash
cd web && python3 -m http.server 8000
```

Then open <http://localhost:8000>. The camera button opens a file picker on a computer.
