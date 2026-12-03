# Scanly

A responsive QR scanner web app and installable PWA.

## Features
- Scan QR codes with the device camera (requires HTTPS and camera permission).
- Upload an image or screenshot containing a QR code.
- Recognizes web URLs, Instagram, TikTok, QRIS-style payment payloads, Wi-Fi strings, vCards, email, phone and plain text.
- Copy and share scan results.
- Local scan history stored in the current browser.
- Basic warnings for shortened or unusual web links.
- Offline app shell through a service worker.

## Run locally
Serve this folder over HTTP (camera access generally requires HTTPS or localhost). For example:
`python -m http.server 8000`

## GitHub Pages
In repository Settings → Pages, choose **Deploy from a branch**, select **main** and **/(root)**. Save, then wait for Pages to publish.

## Payment safety
Scanly only reads and displays QR data. It does not process, authorize or confirm payments. QRIS codes are not universally deep-linkable to a specific payment app, so open your trusted payment app and scan/verify the code there. Always confirm recipient and amount inside that app.

## Privacy
Camera frames are processed locally in the browser. Scan history is kept in browser localStorage and is not synced.
