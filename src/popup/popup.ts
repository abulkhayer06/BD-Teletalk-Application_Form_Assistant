import {
  loadTheme,
  resolvedTheme,
  storeTheme,
  watchTheme,
  type ThemePreference,
} from "../common/theme";
import type { AutofillRecord } from "../types/record";
import {
  clearAllRecords,
  countRecords,
  findByMobile,
  getSettings,
  listRecords,
  savePendingCapture,
  saveRecord,
  saveSettings,
  searchRecords,
} from "../utils/localStore";

interface CaptureResponse {
  ok?: boolean;
  count?: number;
  fields?: number;
  record?: Record<string, string>;
  customFields?: Record<string, string>;
  frames?: number;
  failedFrames?: number;
  error?: string;
}

interface FillResponse {
  ok?: boolean;
  count?: number;
  frames?: number;
  failedFrames?: number;
  error?: string;
}

const mainView = document.querySelector<HTMLElement>("#main-view")!;
const settingsView = document.querySelector<HTMLElement>("#settings-view")!;
const fillStatus = document.querySelector<HTMLElement>("#fill-status")!;
const settingsStatus = document.querySelector<HTMLElement>("#settings-status")!;
const storageInfo = document.querySelector<HTMLElement>("#storage-info")!;
const phoneInput = document.querySelector<HTMLInputElement>("#phone")!;
const savedPhones = document.querySelector<HTMLDataListElement>("#saved-phones")!;
const recordHint = document.querySelector<HTMLElement>("#record-hint")!;
const autoCaptureInput = document.querySelector<HTMLInputElement>("#auto-capture")!;
const captureButton = document.querySelector<HTMLButtonElement>("#capture-page")!;
const profilePreview = document.querySelector<HTMLElement>("#profile-preview")!;
const profilePhoto = document.querySelector<HTMLImageElement>("#profile-photo")!;
const profileInitial = document.querySelector<HTMLElement>("#profile-initial")!;
const profileName = document.querySelector<HTMLElement>("#profile-name")!;
const profilePhone = document.querySelector<HTMLElement>("#profile-phone")!;
const profileDetails = document.querySelector<HTMLElement>("#profile-details")!;
const searchResultsEl = document.querySelector<HTMLElement>("#search-results")!;
const fillButton = document.querySelector<HTMLButtonElement>("#fill-button")!;
const themeToggle = document.querySelector<HTMLButtonElement>("#theme-toggle")!;
const iconSun = document.querySelector<SVGSVGElement>("#icon-sun")!;
const iconMoon = document.querySelector<SVGSVGElement>("#icon-moon")!;

let currentTheme: ThemePreference = "system";

function syncThemeIcon(preference: ThemePreference): void {
  const dark = resolvedTheme(preference) === "dark";
  if (dark) {
    iconSun.removeAttribute("hidden");
    iconMoon.setAttribute("hidden", "");
  } else {
    iconSun.setAttribute("hidden", "");
    iconMoon.removeAttribute("hidden");
  }
  const label = dark ? "Switch to light theme" : "Switch to dark theme";
  themeToggle.setAttribute("aria-label", label);
  themeToggle.title = label;
}

themeToggle.addEventListener("click", () => {
  const next: ThemePreference = resolvedTheme(currentTheme) === "dark" ? "light" : "dark";
  currentTheme = next;
  syncThemeIcon(next);
  void storeTheme(next).catch(() => {
    showStatus(fillStatus, "Could not save the theme.", "error");
  });
});

// Keep this surface in sync when the Data Manager changes the theme (and vice versa).
watchTheme((preference) => {
  currentTheme = preference;
  syncThemeIcon(preference);
});

function showStatus(
  target: HTMLElement,
  message: string,
  type: "success" | "error" | "warning",
): void {
  target.textContent = message;
  target.className = `status ${type}`;
}

function countPopulatedProfileFields(record: object): number {
  return Object.entries(record).filter(
    ([key, value]) =>
      !["id", "created_at", "custom_fields", "photo"].includes(key) &&
      typeof value === "string" &&
      Boolean(value.trim()),
  ).length;
}

/** The record picked from the search results, verified by the operator before Fill up. */
let selectedRecord: AutofillRecord | null = null;
let currentResults: AutofillRecord[] = [];
let searchSeq = 0;

function recordKey(record: AutofillRecord): string {
  return String(record.id ?? record.mobile);
}

function sameRecord(first: AutofillRecord, second: AutofillRecord): boolean {
  return (
    first === second ||
    (first.id !== undefined && second.id !== undefined && String(first.id) === String(second.id)) ||
    first.mobile === second.mobile
  );
}

/** Masked identifier for result rows, e.g. 017•••••123 / ••••••••1234. */
function maskIdentifier(value: string | undefined, prefix: number, suffix: number, dots: number): string {
  const trimmed = (value ?? "").trim();
  if (trimmed.length <= prefix + suffix) return trimmed;
  return `${trimmed.slice(0, prefix)}${"•".repeat(dots)}${trimmed.slice(-suffix)}`;
}

function syncResultSelection(): void {
  const selectedKey = selectedRecord ? recordKey(selectedRecord) : null;
  searchResultsEl
    .querySelectorAll<HTMLElement>(".search-result")
    .forEach((row) => {
      const isSelected = row.dataset.recordKey === selectedKey;
      row.classList.toggle("is-selected", isSelected);
      row.setAttribute("aria-pressed", isSelected ? "true" : "false");
    });
}

/** "English (বাংলা)" when a Bangla version is saved, otherwise whichever exists. */
function formatParentName(english: string | undefined, bangla: string | undefined): string {
  const en = english?.trim() ?? "";
  const bn = bangla?.trim() ?? "";
  if (en && bn && bn !== en) return `${en} (${bn})`;
  return en || bn;
}

function renderProfile(record: AutofillRecord | null): void {
  selectedRecord = record;
  fillButton.disabled = !record;
  if (!record) {
    profilePreview.hidden = true;
    profileDetails.textContent = "";
    syncResultSelection();
    return;
  }
  const name = record.name?.trim() || "Unnamed record";
  profilePreview.hidden = false;
  profileName.textContent = name;
  profilePhone.textContent = record.mobile;
  profileInitial.textContent = name.charAt(0).toUpperCase();
  const fatherName = formatParentName(record.father, record.father_bn);
  const motherName = formatParentName(record.mother, record.mother_bn);
  profileDetails.textContent = [
    fatherName ? `Father: ${fatherName}` : "",
    motherName ? `Mother: ${motherName}` : "",
    record.nid_no?.trim() ? `NID: ${record.nid_no.trim()}` : "",
    record.dob ? `DOB: ${record.dob}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (record.photo) {
    profilePhoto.src = record.photo;
    profilePhoto.hidden = false;
    profileInitial.hidden = true;
  } else {
    profilePhoto.removeAttribute("src");
    profilePhoto.hidden = true;
    profileInitial.hidden = false;
  }
  syncResultSelection();
}

function renderSearchResults(results: AutofillRecord[], emptyQuery = ""): void {
  currentResults = results;
  searchResultsEl.replaceChildren();
  if (!results.length) {
    if (emptyQuery) {
      searchResultsEl.hidden = false;
      const empty = document.createElement("div");
      empty.className = "search-result-empty";
      empty.textContent = `No saved record matches “${emptyQuery}”.`;
      searchResultsEl.append(empty);
    } else {
      searchResultsEl.hidden = true;
    }
    return;
  }
  searchResultsEl.hidden = false;
  for (const record of results.slice(0, 8)) {
    const name = record.name?.trim() || "Unnamed record";
    const row = document.createElement("button");
    row.type = "button";
    row.className = "search-result";
    row.dataset.recordKey = recordKey(record);
    row.setAttribute("aria-pressed", "false");
    if (record.photo) {
      const image = document.createElement("img");
      image.src = record.photo;
      image.alt = "";
      row.append(image);
    } else {
      const initial = document.createElement("span");
      initial.className = "search-result-initial";
      initial.setAttribute("aria-hidden", "true");
      initial.textContent = name.charAt(0).toUpperCase();
      row.append(initial);
    }
    const text = document.createElement("div");
    text.className = "search-result-text";
    const nameEl = document.createElement("div");
    nameEl.className = "search-result-name";
    nameEl.textContent = name;
    const meta = document.createElement("div");
    meta.className = "search-result-meta";
    const mobileSpan = document.createElement("span");
    mobileSpan.className = "mono";
    const mobileText = record.mobile?.trim() ?? "";
    mobileSpan.textContent = mobileText
      ? maskIdentifier(mobileText, 3, 3, 5)
      : "No mobile number";
    meta.append(mobileSpan);
    if (record.nid_no?.trim()) {
      meta.append(document.createTextNode(" · NID "));
      const nidSpan = document.createElement("span");
      nidSpan.className = "mono";
      nidSpan.textContent = maskIdentifier(record.nid_no, 0, 4, 8);
      meta.append(nidSpan);
    }
    if (record.father?.trim()) {
      meta.append(document.createTextNode(` · Father: ${record.father.trim()}`));
    }
    if (record.mother?.trim()) {
      meta.append(document.createTextNode(` · Mother: ${record.mother.trim()}`));
    }
    if (record.dob) meta.append(document.createTextNode(` · DOB ${record.dob}`));
    text.append(nameEl, meta);
    row.append(text);
    row.addEventListener("click", () => selectRecord(record));
    searchResultsEl.append(row);
  }
  if (results.length > 8) {
    const more = document.createElement("div");
    more.className = "search-result-more";
    more.textContent = `+${results.length - 8} more — keep typing to narrow the results.`;
    searchResultsEl.append(more);
  }
  syncResultSelection();
}

/** Clicking a result only selects it for checking; Fill up runs the fill. */
function selectRecord(record: AutofillRecord): void {
  phoneInput.value = record.mobile;
  renderProfile(record);
  renderSearchResults(currentResults);
  // Re-rendering replaced the clicked row; keep keyboard focus on its replacement.
  searchResultsEl
    .querySelector<HTMLElement>(`[data-record-key="${CSS.escape(recordKey(record))}"]`)
    ?.focus({ preventScroll: true });
  const name = record.name?.trim() || "Unnamed record";
  fillStatus.textContent = `Selected ${name}. Check the details above are correct, then click Fill up.`;
  fillStatus.className = "status";
}

async function runSearch(query: string): Promise<AutofillRecord[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    renderSearchResults([]);
    return [];
  }
  const seq = ++searchSeq;
  let results: AutofillRecord[];
  try {
    results = await searchRecords(trimmed);
  } catch (error) {
    if (seq === searchSeq) {
      renderSearchResults([]);
      showStatus(
        fillStatus,
        error instanceof Error ? error.message : "Could not search the saved records.",
        "error",
      );
    }
    return [];
  }
  if (seq !== searchSeq) return currentResults;
  renderSearchResults(results, results.length ? "" : trimmed);
  return results;
}

/**
 * Show every saved profile as soon as the popup opens. Imported profiles are
 * otherwise invisible until a search is typed, which makes a successful
 * import look like nothing happened.
 */
async function showAllRecords(): Promise<void> {
  try {
    renderSearchResults(await listRecords());
  } catch {
    renderSearchResults([]);
  }
}

function openMain(): void {
  settingsView.hidden = true;
  mainView.hidden = false;
}

function openSettings(): void {
  mainView.hidden = true;
  settingsView.hidden = false;
  void refreshStorageInfo();
}

async function refreshSummary(): Promise<void> {
  const records = await listRecords();
  recordHint.textContent = records.length
    ? `${records.length} saved ${records.length === 1 ? "record" : "records"} on this device.`
    : "No saved records yet. Capture a filled page or add data manually.";
  savedPhones.replaceChildren(
    ...records.map((record) => {
      const option = document.createElement("option");
      option.value = record.mobile;
      if (record.name?.trim()) option.label = record.name.trim();
      return option;
    }),
  );
}

async function refreshStorageInfo(): Promise<void> {
  const total = await countRecords();
  storageInfo.textContent = `${total} ${total === 1 ? "record" : "records"} stored in this browser. Export a record from the Data Manager for a backup.`;
}

async function captureFromPage(auto: boolean): Promise<void> {
  let response: CaptureResponse | undefined;
  try {
    response = await chrome.runtime.sendMessage({
      type: "CAPTURE_ACTIVE_TAB",
    }) as CaptureResponse;
  } catch {
    if (auto) return;
    showStatus(fillStatus, "Could not read the active page. Reload the page and try again.", "error");
    return;
  }
  if (!response?.ok) {
    if (auto) return;
    showStatus(fillStatus, response?.error ?? "Could not read the active page.", "error");
    return;
  }

  const record = response.record ?? {};
  const customFields = response.customFields ?? {};
  const count = response.count ?? 0;
  const mobile = (record.mobile ?? "").trim();

  if (!count) {
    if (!auto) {
      showStatus(
        fillStatus,
        "No filled form fields were found on this page. Type the person's details (or autofill them), then capture again.",
        "warning",
      );
    }
    return;
  }

  if (mobile) phoneInput.value = mobile;

  if (!mobile) {
    if (auto) return;
    renderProfile(null);
    await savePendingCapture({ record, customFields });
    showStatus(
      fillStatus,
      `Captured ${count} fields. Add the mobile number in the editor to save this person for next time.`,
      "warning",
    );
    void chrome.tabs.create({
      url: chrome.runtime.getURL("src/edit/edit.html?mode=capture"),
    });
    return;
  }

  if (auto && (count < 2 || !/^\+?[\d\s-]{9,}$/.test(mobile))) return;

  const existing = await findByMobile(mobile);
  const action = await saveRecord({
    ...record,
    mobile,
    custom_fields: { ...(existing?.custom_fields ?? {}), ...customFields },
  } satisfies Partial<AutofillRecord>);
  await refreshSummary();
  if (!phoneInput.value.trim()) await showAllRecords();
  renderProfile(await findByMobile(mobile));
  const frameNote = response.failedFrames
    ? ` (${response.failedFrames} frame(s) could not be read)`
    : "";
  showStatus(
    fillStatus,
    auto
      ? `Auto captured ${count} fields for ${mobile}. Use Fill up next time to reuse them.${frameNote}`
      : `${action === "updated" ? "Updated" : "Saved"} ${count} captured fields for ${mobile}.${frameNote}`,
    "success",
  );
}

document.querySelector<HTMLButtonElement>("#settings-toggle")!.addEventListener("click", () => {
  if (settingsView.hidden) openSettings();
  else openMain();
});
document.querySelector<HTMLButtonElement>("#settings-back")!.addEventListener("click", openMain);
document.querySelector<HTMLButtonElement>("#open-manager")!.addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("src/edit/edit.html") });
});
document.querySelector<HTMLButtonElement>("#clear-data")!.addEventListener("click", () => {
  if (!window.confirm("Delete every saved record from this browser? This cannot be undone.")) return;
  void clearAllRecords().then(async () => {
    showStatus(settingsStatus, "All saved data deleted.", "success");
    renderProfile(null);
    renderSearchResults([]);
    await refreshSummary();
    await refreshStorageInfo();
  }).catch((error: unknown) => {
    showStatus(settingsStatus, error instanceof Error ? error.message : "Could not delete the saved data.", "error");
  });
});

autoCaptureInput.addEventListener("change", () => {
  void saveSettings({ autoCapture: autoCaptureInput.checked }).catch((error: unknown) => {
    showStatus(fillStatus, error instanceof Error ? error.message : "Could not save the setting.", "error");
  });
  if (autoCaptureInput.checked) void captureFromPage(false);
});

captureButton.addEventListener("click", () => {
  captureButton.disabled = true;
  fillStatus.textContent = "Capturing…";
  fillStatus.className = "status";
  void captureFromPage(false).finally(() => {
    captureButton.disabled = false;
  });
});

async function fillSelectedRecord(record: AutofillRecord): Promise<void> {
  fillStatus.textContent = "Filling…";
  fillStatus.className = "status";
  try {
      const populatedFields = countPopulatedProfileFields(record);
      const result = await chrome.runtime.sendMessage({
        type: "FILL_ACTIVE_TAB",
        payload: record,
      }) as FillResponse;
      if (!result?.ok) throw new Error(result?.error ?? "Could not fill this page.");
      if (!result.count) {
        const detail = result.failedFrames
          ? ` Could not reach ${result.failedFrames} page frame(s).`
          : "";
        showStatus(
          fillStatus,
          `No matching visible fields found on this page. The saved record has ${populatedFields} populated profile fields.${detail}`,
          "warning",
        );
        return;
      }
      const frameSummary = result.frames && result.frames > 1
        ? ` across ${result.frames} frames`
        : "";
      const failureSummary = result.failedFrames
        ? ` (${result.failedFrames} frame(s) could not be reached)`
        : "";
      if (populatedFields <= 3) {
        showStatus(
          fillStatus,
          `This saved record has only ${populatedFields} non-empty profile fields. Capture the full form or edit the record to fill more fields.`,
          "warning",
        );
        return;
      }
      if (result.count <= 3) {
        showStatus(
          fillStatus,
          `Filled ${result.count} page fields, but the saved record has ${populatedFields} populated fields. Reload the page and try again.`,
          "warning",
        );
        return;
      }
      showStatus(
        fillStatus,
        `Filled ${result.count} fields${frameSummary} successfully!${failureSummary}`,
        result.failedFrames ? "warning" : "success",
      );
  } catch (error) {
    showStatus(fillStatus, error instanceof Error ? error.message : "Autofill failed.", "error");
  }
}

// Typing searches by name, mobile or NID and lists clickable matches.
// Editing the query drops any previous selection, so Fill up never runs
// against a record the operator is no longer looking at.
phoneInput.addEventListener("input", () => {
  renderProfile(null);
  fillStatus.textContent = "";
  fillStatus.className = "status";
  const query = phoneInput.value.trim();
  if (!query) {
    searchSeq += 1;
    void showAllRecords();
    return;
  }
  if (query.length < 2) {
    searchSeq += 1;
    renderSearchResults([]);
    return;
  }
  void runSearch(query);
});

document.querySelector<HTMLFormElement>("#fill-form")!.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    if (selectedRecord) {
      await fillSelectedRecord(selectedRecord);
      return;
    }
    const query = phoneInput.value.trim();
    if (!query) {
      showStatus(fillStatus, "Search by name, mobile number or NID first.", "error");
      return;
    }
    if (query.length < 2) {
      showStatus(fillStatus, "Type at least 2 characters to search.", "warning");
      return;
    }
    fillStatus.textContent = "Searching…";
    fillStatus.className = "status";
    const results = await runSearch(query);
    if (!results.length) {
      showStatus(
        fillStatus,
        `No saved record matches “${query}”. Use Capture from page or Add New Data to save this person first.`,
        "warning",
      );
      return;
    }
    showStatus(
      fillStatus,
      results.length === 1
        ? "1 match found — click the result to check it is the right person, then click Fill up."
        : `${results.length} matches found — click the result you want to check, then click Fill up.`,
      "warning",
    );
  })();
});

document.querySelector<HTMLButtonElement>("#add-record")!.addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("src/edit/edit.html?mode=add") });
});
document.querySelector<HTMLButtonElement>("#edit-records")!.addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("src/edit/edit.html") });
});

void (async () => {
  const settings = await getSettings();
  currentTheme = await loadTheme();
  syncThemeIcon(currentTheme);
  autoCaptureInput.checked = settings.autoCapture;
  openMain();
  await refreshSummary();
  await showAllRecords();
  if (settings.autoCapture) void captureFromPage(true);
})().catch(() => {
  openMain();
  showStatus(fillStatus, "Could not load the saved settings.", "error");
});
