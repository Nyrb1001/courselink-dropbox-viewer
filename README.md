# CourseLink grading scripts

I put together a few small browser scripts to make grading on CourseLink less painful:

- **Quiz PDF viewer and rubric auto-scroll (`pdf_viewer.user.js`):** Opens attached student PDFs in a floating window during quiz grading and automatically expands and scrolls down to the rubric.
- **PHYS\*1080 quiz grader (`courselink_pdf_grader_viewer.user.js`):** Opens attached PDFs, images, and text/code files in a floating window alongside mirrored manual grade boxes, written answers, and live-synced question feedback.
- **Dropbox `.py` and `.png` viewer (`courselink_dropbox_viewer.user.js`):** Lets you inspect `.py` and `.png` dropbox submissions without downloading every file one by one.

All three run through Violentmonkey, a free browser extension. Setup takes about two minutes.

## Installing Violentmonkey

Install Violentmonkey from your browser's extension store:

- Chrome, Edge, or Brave: https://chromewebstore.google.com/detail/violentmonkey/jinjaccalgkegednnccohejagnlnfdag
- Firefox: https://addons.mozilla.org/en-US/firefox/addon/violentmonkey/

One quick extra step if you use Chrome, Edge, or Brave: recent Chromium versions block userscripts until you flip a setting. Go to `chrome://extensions` (or `edge://extensions`), open Violentmonkey's Details page, and turn on "Allow User Scripts". If you don't see that toggle, turn on "Developer mode" in the top right of the extensions page instead. Firefox doesn't need any extra steps.

## Adding the CourseLink scripts

Once Violentmonkey is installed, open whichever link you need in your browser. Violentmonkey will catch the link and open an install screen. Click "Confirm installation" and you're done.

- Quiz PDF viewer and rubric auto-scroll: https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/pdf_viewer.user.js
- PHYS\*1080 quiz PDF/file viewer, written answers & grade mirror: https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/courselink_pdf_grader_viewer.user.js
- Dropbox `.py` and `.png` viewer: https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/courselink_dropbox_viewer.user.js

Note: if you install both quiz scripts (`pdf_viewer.user.js` and `courselink_pdf_grader_viewer.user.js`), only keep one enabled at a time in Violentmonkey since both target CourseLink quiz grading pages.

If you already pasted an older copy of any script into Violentmonkey earlier, delete that old copy first and install fresh from the link above. Otherwise you'll end up with two copies running at the same time.

After installing, refresh any CourseLink tab you already had open. The scripts only activate on CourseLink grading pages, so they stay out of the way everywhere else.

## Keeping them updated

Because these install directly from GitHub, Violentmonkey will pull fixes automatically in the background whenever I push a new version. If I mention an update and you want it right away, click the Violentmonkey icon in your toolbar, open the Dashboard, and hit "Check for updates". (GitHub's cache can lag a few minutes after a push, so give it a minute if it doesn't show up right away.)

If something breaks on a specific quiz or dropbox, shoot me a message and I'll patch it.
