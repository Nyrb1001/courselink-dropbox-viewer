# CourseLink grading scripts

I put together two small browser scripts to make quiz grading on CourseLink less painful:

- **PHYS\*1130 / PHYS\*1010 quiz viewer (`1130_1010_viewer.user.js`):** Opens attached student files (PDFs, PNG/JPG/HEIC images, DOCX, Apple Pages, and text files) in a floating window with the student's name in the header, and automatically expands and scrolls down to the rubric.
- **PHYS\*1080 / PHYS\*1070 / PHYS\*1300 quiz grader (`1080_1070_1300_grader_viewer.user.js`):** Opens attached files (PDFs, PNG/JPG/HEIC images, DOCX, Apple Pages, and text files) in a floating window. You can also grade from this window as changes in the html viewer will sync with courselink.

Both run through Violentmonkey, a free browser extension (I know, it's a terrible name). Setup takes about two minutes.

The only quirk is you need to "save draft" or publish before you select the courselink arrow to go to the next student's submission. The hope is that this should streamline the currently workflow of > scroll to bottom of page > download pdf >open in new window> grade.
## Installing Violentmonkey

Install Violentmonkey from your browser's extension store:

- Chrome, Edge, or Brave: https://chromewebstore.google.com/detail/violentmonkey/jinjaccalgkegednnccohejagnlnfdag
- Firefox: https://addons.mozilla.org/en-US/firefox/addon/violentmonkey/

One quick extra step if you use Chrome, Edge, or Brave: recent Chromium versions block userscripts until you flip a setting. Go to `chrome://extensions` (or `edge://extensions`), open Violentmonkey's Details page, and turn on "Allow User Scripts". If you don't see that toggle, turn on "Developer mode" in the top right of the extensions page instead. Firefox doesn't need any extra steps.

## Adding the CourseLink scripts

Once Violentmonkey is installed, open whichever link you need in your browser. Violentmonkey will catch the link and open an install screen. Click "Confirm installation" and you're done.

- PHYS\*1130 / PHYS\*1010 quiz viewer and rubric auto-scroll: https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/1130_1010_viewer.user.js
- PHYS\*1080 / PHYS\*1070 / PHYS\*1300 quiz viewer, written answers & grade mirror: https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/1080_1070_1300_grader_viewer.user.js

Note: if you install both scripts (`1130_1010_viewer.user.js` and `1080_1070_1300_grader_viewer.user.js`), only keep one enabled at a time in Violentmonkey since both target CourseLink quiz grading pages.


After installing, refresh any CourseLink tab you already had open. The scripts only activate on CourseLink grading pages, so they stay out of the way everywhere else.

## Keeping them updated

Because these install directly from GitHub, Violentmonkey will pull fixes automatically in the background whenever I push a new version. If I mention an update and you want it right away, click the Violentmonkey icon in your toolbar, open the Dashboard, and hit "Check for updates". (GitHub's cache can lag a few minutes after a push, so give it a minute if it doesn't show up right away.)
