# Free Auto Job Fill v1

**Developer:** Abul Khayer

Free Auto Job Fill is a free, open-source, **100% offline** Chrome extension for saving personal, education, and photo details — typed by hand or captured automatically from a filled form — and reusing them on supported job application forms.

It is built with **Chrome Manifest V3, TypeScript, and Vite**. There is **no server, no Supabase project, no login, and no network request**: every record and every applicant photo is stored in `chrome.storage.local` inside your own browser profile. Because the data is local, it works without an internet connection (the job site itself still needs a connection).

> **Website compatibility:** The extension is designed for Teletalk and supported Bangladesh government job application forms. Matching is based on form labels and field names, so other websites may not be compatible and autofill should always be checked before submitting.
>
> **Device note:** Records are per browser profile. To move data to another computer, use **Export JSON** on the Data Manager page and import it there.

## What you can do

- **Fill repetitive applications:** Reuse English and Bangla-name fields, contact details, identity document numbers, present and permanent addresses with dependent fields, and academic records such as SSC, HSC or Diploma, Graduation, and Masters.
- **Auto capture a filled form:** With auto capture on, opening the popup reads the values already typed on the active page and saves them under the person's mobile number, so the same details can be reused next time. Use **Capture from page** to capture explicitly.
- **Capture an applicant photo:** Auto photo capture opens the camera for each new person and stores their photo with the record. The photo is shown in the popup and the records list, so the same person's photo is available next time.
- **Look up a profile by name, mobile number or NID:** Type at least 2 characters in the popup search box, click the matching result to check it is the right person, then select **Fill up**.
- **Back up and restore:** Click **Back up** in the Saved records header to download every profile (including photos and custom fields) as one `free-auto-job-fill-backup-YYYY-MM-DD.json` file. On this or another device, open the Data Manager and click **Restore**, then choose that file — every profile is added back, and profiles that already exist are updated instead of duplicated. Keep the backup file somewhere safe; nothing is uploaded.
- **Manage profiles:** The Data Manager opens on **Saved records**, with the editor form hidden until you need it — click **Add New Data** or a card's **Edit** button to open it, and **Close** to put it away. Use the popup's **Add New Data** button or open the full-page **Edit Page** to add, view, search, update, and delete records. Export a profile as JSON, or use **Import JSON** (next to Add New Data and at the bottom of the editor next to Export) to load a `.json` file — every profile in the file is saved immediately, a banner reports how many were added or updated, and the page scrolls to the saved records. Profiles that have no mobile number are saved by name instead of being skipped, so an export never loses a person. A BD Teletalk Assistant plaintext backup (`bd-teletalk-backup-*.json` with a `profiles` list) is also accepted: every profile is mapped and saved directly — even one that is still empty — so the imported list matches the backup exactly, with JSC, employment and nationality preserved in custom fields. Extra values are kept in custom fields. The popup lists every saved profile as soon as it opens, so no typing is needed to find an imported person.
- **Stay private:** No account, no cloud database, no tracking. Everything stays on this device.

## Install the extension in Chrome

You can load a pre-built extension or build it from source.

### Option A: Load a pre-built `dist` folder

If the release or source archive you downloaded includes a ready-to-load `dist` folder, you can load it directly. Choose the `dist` directory itself in Chrome's **Load unpacked** dialog. If there is no `dist` folder, use Option B to build one.

### Option B: Build from source

1. Install [Node.js 20 or later](https://nodejs.org/) and npm.
2. In the project folder, install dependencies and build:

   ```sh
   npm install
   npm run build
   ```

   The build runs the TypeScript check and writes the loadable extension to `dist/`.

### Load the build in Chrome

1. In Chrome, open [`chrome://extensions`](chrome://extensions).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `dist` folder (or the included pre-built folder).
4. The extension should appear in your toolbar or in Chrome's Extensions menu. Pin it there for easier access.

## Install the extension in Firefox

A ready Firefox build is produced alongside the Chrome one.

- **Quick test (temporary add-on):** open [`about:debugging#/runtime/this-firefox`](about:debugging#/runtime/this-firefox) in Firefox, click **Load Temporary Add-on…**, and pick `artifacts-firefox/free_auto_job_fill-<version>.zip` (or `dist-firefox/manifest.json`). Temporary add-ons last until Firefox restarts.
- **Permanent install:** the ZIP is unsigned, so normal Firefox will remove it on restart. Sign it on [addons.mozilla.org](https://addons.mozilla.org/developers/) and install the signed `.xpi`, or use a Firefox build that allows unsigned add-ons.
- **Build/package it yourself:**

  ```sh
  npm run package:firefox
  npm run lint:firefox
  ```

  `package:firefox` runs `npm run build`, adapts the output into `dist-firefox/` (Firefox event-page background, `browser.*` namespace, Gecko manifest settings), and packages the ZIP into `artifacts-firefox/`. The Firefox build requires Firefox 142 or later and needs no extra permissions compared with Chrome.

## Capture a filled application

Auto capture is **on by default** and saves the values that are already filled on the active job form.

1. Open the application form and fill in the applicant's details (or use **Fill** to load an existing record).
2. Open the extension popup. It reads the visible fields on the page and saves them under the mobile number it finds.
3. If the mobile number is missing, the Data Manager opens with the captured values and prompts you to add it, then save.
4. Next time the same person applies, enter the mobile number in the popup and select **Fill**, or let auto capture read the new page again.

Use the **Capture from page** button in the popup to capture manually at any time, and turn the popup's **Auto capture** switch off if you do not want pages read automatically.

## Add a profile with a photo

1. In the popup, select **Add New Data**. The Data Manager opens with the record editor.
2. Open the extension's **Data Manager** tab if it is not focused. The first time, Chrome asks for camera permission — select **Allow**. Auto photo capture is on by default.
3. Stand the applicant in front of the camera. A three-second countdown runs, then the photo is captured automatically. Use **Retake** for a new photo, **Start camera** if the preview is closed, **Upload file** if there is no camera, or **Remove photo** to clear it.
4. Fill in the personal, address, and education fields. **Save Record** stores the profile and the photo in this browser.
5. Open a supported application form in a tab. Reload the page if it was already open when you installed or updated the extension.
6. Open the popup and search by the person's name, mobile number or NID. Click the matching result — the popup shows the person's photo, name, mobile, father, NID and date of birth so you can confirm you picked the right record — then select **Fill up**.
7. Check every populated field for accuracy before submitting the form. If no result appears, check the spelling, or search by mobile number or NID instead.

### Auto photo capture

Auto photo capture is stored separately from page auto capture and can be toggled from the photo card in the Data Manager. When it is on:

- The camera opens automatically for every new person (new record, after saving, or after **Cancel edit**).
- A short countdown appears on the preview, then the photo is captured.
- The captured photo is saved with the record, so you do not need to retake it next time.
- Editing an existing record does not open the camera automatically; use **Retake** or **Start camera** instead.

Photos are scaled to at most 720 px wide and saved as compressed JPEG data URLs. The extension requests the `unlimitedStorage` permission so a large list of photos is not limited by the default extension storage quota.

## Data fields and form matching

| Group | Examples |
| --- | --- |
| Personal details | `mobile`, English and Bangla names, date of birth, religion, gender, marital status, spouse, quota, departmental status, email |
| Identity documents | NID, birth registration, and passport status and numbers |
| Present and permanent addresses | Care-of name, village/town, district, upazila, post office, and post code; whether the permanent address is the same |
| SSC / equivalent | Examination, board, roll, registration, group, passing year, result type, and result |
| HSC / Diploma / equivalent | Examination, board, roll, registration, group, passing year, result type, and result |
| Graduation / equivalent | Degree, subject, institute, passing year, duration, result type, and result |
| Masters / equivalent | Degree, subject, institute, passing year, duration, result type, and result |
| Applicant photo | Stored with the record as `photo`; never typed into a text field |
| Custom fields | Additional key/value data stored in the `custom_fields` object |

The content script checks visible, enabled form inputs, selects, text areas, checkboxes, and radio buttons. It matches record fields against normalized input names and IDs, placeholders, labels, accessible names, and nearby section headings. It also recognizes common aliases. Select values are filled when an existing option matches; dependent or dynamically revealed fields are retried as the page updates. Custom field keys can also be used for matching. Different sites use different markup, so a field may not match or a select may need a compatible option. Review the result manually.

Photo upload fields on job sites are **not** filled automatically; attach the saved photo manually when the site requires it.

## Project structure

```text
auto-fill-v1/
├── manifest.json
├── package.json
├── package-lock.json
├── tsconfig.json
├── vite.config.ts
├── README.md
├── src/
│   ├── background/
│   │   └── background.ts
│   ├── content/
│   │   └── content.ts
│   ├── edit/
│   │   ├── edit.html
│   │   ├── edit.ts
│   │   └── edit.css
│   ├── icons/
│   │   ├── icon.svg       # Logo source (violet form + check badge)
│   │   └── icon16/48/128.png
│   ├── popup/
│   │   ├── popup.html
│   │   ├── popup.ts
│   │   └── popup.css
│   ├── types/
│   │   ├── chrome.d.ts
│   │   └── record.ts
│   ├── common/
│   │   └── theme.ts       # Light / Dark / System theme (MD3 tokens)
│   ├── styles/
│   │   └── tokens.css     # Material 3 baseline violet tokens (light + dark)
│   └── utils/
│       └── localStore.ts   # chrome.storage.local records, photos, settings, pending capture
└── dist/                   # Generated by npm run build; load this folder in Chrome
```

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Camera does not open | Allow camera access for the extension when Chrome asks, close other apps that use the camera, then select **Start camera** or **Upload file**. |
| Auto photo capture is off | Turn on **Auto photo capture** in the photo card of the Data Manager. |
| Nothing is auto captured from the page | Turn on **Auto capture** in the popup, make sure the form has filled values and a mobile number, or use **Capture from page**. |
| Photo not saved | The photo is saved when you select **Save Record**; a capture alone does not store a record. |
| No matching record in the popup | Make sure a record exists, type at least 2 characters, and try the name, mobile number or NID as saved. Click a result first, then select **Fill up**. |
| Some fields stay empty | Confirm the page is supported, the field is visible and enabled, and a select has a matching option. Check the form before submitting. |
| NID / birth-registration select and number stay empty | Save the number in the record; **Fill up** then auto-selects **Yes** on its status dropdown and enters the number. If it still fails, the portal uses wording the matcher does not know — note the exact label/field name and report it without personal data. |
| "The specified value "Bangladeshi" cannot be parsed…" on the portal | Fixed in v1.2.5: the Nationality field leaked into the NID field on older captures. Update the extension, refresh the form page, and in the record editor set the **NID** dropdown to **Yes** and re-save to clean the stored value. |
| Records disappeared | Data is stored per browser profile. Check you are using the same Chrome profile and did not clear extension data. |
| Extension changes do not appear | Rebuild with `npm run build`, then reload the extension from `chrome://extensions` and refresh the form page. |

## Privacy

All data is kept in `chrome.storage.local` for this extension in your browser profile. Nothing is uploaded, synced, or sent to a remote service by the extension. Exporting JSON creates a local file you control. Chrome profile data may be readable by anyone with access to that computer and browser profile, so protect the device and consider removing records you no longer need.

## Contributing

Bug reports and contributions are welcome. For a change, create a focused branch, make the smallest useful update, and describe how it was tested in your pull request. Before submitting code, run:

```sh
npm run typecheck
npm run build
```

When reporting a form compatibility issue, include the website and the relevant field labels or names, but remove personal information, credentials, and photos.
