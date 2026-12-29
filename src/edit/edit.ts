import {
  RECORD_FIELDS,
  RECORD_SECTIONS,
  type AutofillRecord,
  type RecordFieldDefinition,
} from "../types/record";
import {
  applyTheme,
  storeTheme,
  watchTheme,
  type ThemePreference,
} from "../common/theme";
import {
  deleteRecord,
  getSettings,
  listRecords,
  normalizeSearchText,
  recordMatchesQuery,
  saveRecord,
  saveSettings,
  takePendingCapture,
} from "../utils/localStore";

const fieldSections = document.querySelector<HTMLDivElement>("#field-sections")!;
const recordsList = document.querySelector<HTMLDivElement>("#records-list")!;
const recordStatus = document.querySelector<HTMLDivElement>("#record-status")!;
const editorForm = document.querySelector<HTMLFormElement>("#record-form")!;
const recordCount = document.querySelector<HTMLElement>("#record-count")!;
const searchInput = document.querySelector<HTMLInputElement>("#search")!;
const recordEditor = document.querySelector<HTMLElement>("#record-editor")!;
const addRecordButton = document.querySelector<HTMLButtonElement>("#add-record")!;

const photoVideo = document.querySelector<HTMLVideoElement>("#photo-video")!;
const photoPreview = document.querySelector<HTMLImageElement>("#photo-preview")!;
const photoPlaceholder = document.querySelector<HTMLElement>("#photo-placeholder")!;
const photoCountdown = document.querySelector<HTMLElement>("#photo-countdown")!;
const photoStatus = document.querySelector<HTMLElement>("#photo-status")!;
const photoFileInput = document.querySelector<HTMLInputElement>("#photo-file")!;
const photoStartButton = document.querySelector<HTMLButtonElement>("#photo-start")!;
const photoCaptureButton = document.querySelector<HTMLButtonElement>("#photo-capture")!;
const photoRetakeButton = document.querySelector<HTMLButtonElement>("#photo-retake")!;
const photoUploadButton = document.querySelector<HTMLButtonElement>("#photo-upload")!;
const photoRemoveButton = document.querySelector<HTMLButtonElement>("#photo-remove")!;
const autoCaptureInput = document.querySelector<HTMLInputElement>("#auto-capture")!;
const jsonFileInput = document.querySelector<HTMLInputElement>("#json-file")!;

let records: AutofillRecord[] = [];
let editingId: number | string | undefined;
let currentCustomFields: Record<string, string> = {};
let currentPhoto = "";
let photoStream: MediaStream | null = null;
let autoPhotoCaptureEnabled = true;
let autoCaptureInterval = 0;

/** Smooth scrolling unless the operator prefers reduced motion. */
function smoothScrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function showStatus(
  target: HTMLElement,
  message: string,
  type: "success" | "error" | "warning" = "success",
): void {
  target.textContent = message;
  target.className = `status ${type}`;
}

const toastElement = document.querySelector<HTMLElement>("#toast")!;
let toastTimer = 0;

/** Fixed banner so import/save feedback is visible without scrolling the long form. */
function showToast(
  message: string,
  type: "success" | "error" | "warning" | "info" = "success",
  duration = 10000,
): void {
  window.clearTimeout(toastTimer);
  toastElement.textContent = message;
  toastElement.className = `toast ${type}`;
  toastElement.hidden = false;
  toastTimer = window.setTimeout(() => {
    toastElement.hidden = true;
  }, duration);
}

toastElement.addEventListener("click", () => {
  window.clearTimeout(toastTimer);
  toastElement.hidden = true;
});

function scrollToSavedRecords(): void {
  document.querySelector<HTMLElement>("#saved-records")?.scrollIntoView({
    behavior: smoothScrollBehavior(),
    block: "start",
  });
}

function setPhotoStatus(
  message: string,
  type: "success" | "error" | "warning" = "success",
): void {
  photoStatus.textContent = message;
  photoStatus.className = `status ${type}`;
}

function syncPhotoControls(): void {
  const streaming = photoStream !== null;
  photoStartButton.hidden = streaming || Boolean(currentPhoto);
  photoCaptureButton.hidden = !streaming;
  photoRetakeButton.hidden = streaming || !currentPhoto;
  photoRemoveButton.hidden = !currentPhoto;
}

function clearPhoto(): void {
  currentPhoto = "";
  photoPreview.hidden = true;
  photoPreview.removeAttribute("src");
  photoPlaceholder.hidden = photoStream !== null;
  syncPhotoControls();
}

function showPhoto(dataUrl: string): void {
  currentPhoto = dataUrl;
  photoPreview.src = dataUrl;
  photoPreview.hidden = false;
  photoPlaceholder.hidden = true;
  syncPhotoControls();
}

function cancelAutoCapture(): void {
  window.clearInterval(autoCaptureInterval);
  autoCaptureInterval = 0;
  photoCountdown.hidden = true;
  photoCountdown.textContent = "";
}

function stopCamera(): void {
  cancelAutoCapture();
  photoStream?.getTracks().forEach((track) => track.stop());
  photoStream = null;
  photoVideo.srcObject = null;
  photoVideo.hidden = true;
  photoPlaceholder.hidden = Boolean(currentPhoto);
  syncPhotoControls();
}

async function startCamera(): Promise<boolean> {
  if (photoStream) return true;
  if (!navigator.mediaDevices?.getUserMedia) {
    setPhotoStatus("This browser has no camera access. Use Upload file instead.", "warning");
    return false;
  }
  try {
    photoStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 960 }, facingMode: "user" },
      audio: false,
    });
  } catch {
    setPhotoStatus("Camera could not start. Allow camera access or use Upload file.", "error");
    return false;
  }
  photoVideo.srcObject = photoStream;
  photoVideo.hidden = false;
  photoPreview.hidden = true;
  photoPlaceholder.hidden = true;
  try {
    await photoVideo.play();
  } catch {
    // Autoplay may be blocked; the stream still appears in the preview.
  }
  syncPhotoControls();
  return true;
}

function capturePhoto(): boolean {
  const width = photoVideo.videoWidth;
  const height = photoVideo.videoHeight;
  if (!width || !height) {
    setPhotoStatus("The camera is still warming up. Wait a moment, then capture.", "warning");
    return false;
  }
  const scale = Math.min(1, 720 / width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) {
    setPhotoStatus("This browser could not capture the photo.", "error");
    return false;
  }
  context.drawImage(photoVideo, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  stopCamera();
  showPhoto(dataUrl);
  return true;
}

function beginAutoCapture(delaySeconds = 3): void {
  if (recordEditor.hidden || !autoPhotoCaptureEnabled || currentPhoto || photoStream) return;
  void startCamera().then((started) => {
    if (!started || !autoPhotoCaptureEnabled || currentPhoto) return;
    let remaining = delaySeconds;
    photoCountdown.hidden = false;
    photoCountdown.textContent = `Auto capture in ${remaining}s`;
    window.clearInterval(autoCaptureInterval);
    autoCaptureInterval = window.setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        photoCountdown.textContent = `Auto capture in ${remaining}s`;
        return;
      }
      window.clearInterval(autoCaptureInterval);
      autoCaptureInterval = 0;
      if (capturePhoto()) {
        setPhotoStatus("Photo captured automatically. Retake if needed.", "success");
      }
    }, 1000);
  });
}

function compressImage(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 720 / image.width);
      if (scale === 1 && dataUrl.length < 220_000) {
        resolve(dataUrl);
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        resolve(dataUrl);
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    image.onerror = () => resolve(dataUrl);
    image.src = dataUrl;
  });
}

function addFieldControl(field: RecordFieldDefinition, parent: HTMLElement): void {
  const wrapper = document.createElement("div");
  wrapper.className = field.control === "checkbox"
    ? "field field-checkbox-row"
    : "field";
  const id = `field-${String(field.key)}`;
  const label = document.createElement("label");
  label.htmlFor = id;
  label.textContent = field.label;

  if (field.control === "radio") {
    wrapper.append(label);
    const options = document.createElement("div");
    options.className = "radio-options";
    for (const [index, option] of (field.options ?? []).entries()) {
      const optionLabel = document.createElement("label");
      optionLabel.className = "radio-option";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = String(field.key);
      input.id = `${id}-${index}`;
      input.value = option;
      input.required = Boolean(field.required && index === 0);
      const text = document.createElement("span");
      text.textContent = option;
      optionLabel.append(input, text);
      options.append(optionLabel);
    }
    wrapper.append(options);
  } else if (field.control === "checkbox") {
    const checkboxLabel = document.createElement("label");
    checkboxLabel.className = "checkbox-option";
    checkboxLabel.htmlFor = id;
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = String(field.key);
    input.id = id;
    input.value = "1";
    checkboxLabel.append(document.createTextNode(field.label), input);
    wrapper.append(checkboxLabel);
  } else if (field.control === "select") {
    const select = document.createElement("select");
    select.name = String(field.key);
    select.id = id;
    select.required = Boolean(field.required);
    select.append(new Option("Select an option", ""));
    for (const option of field.options ?? []) {
      select.append(new Option(option, option));
    }
    wrapper.append(label, select);
  } else {
    const input = document.createElement("input");
    input.type = field.control === "email" || field.control === "date" ? field.control : "text";
    input.name = String(field.key);
    input.id = id;
    input.required = Boolean(field.required);
    if (field.control === "date") input.setAttribute("autocomplete", "bday");
    // Bangla name fields stay first-class (DESIGN.md §10).
    if (String(field.key).endsWith("_bn")) {
      input.lang = "bn";
      input.dir = "auto";
    }
    wrapper.append(label, input);
  }
  parent.append(wrapper);
}

function buildSection(
  section: (typeof RECORD_SECTIONS)[number],
  hideHeading = false,
): HTMLElement {
  const container = section.collapsible
      ? document.createElement("details")
      : document.createElement("section");
  container.className = "record-section";
  if (section.title === "Identity Documents") container.classList.add("identity-section");
  if (!hideHeading) {
    if (section.collapsible) {
      const summary = document.createElement("summary");
      summary.textContent = section.title;
      container.append(summary);
    } else {
      const heading = document.createElement("h2");
      heading.className = "form-section-title";
      heading.textContent = section.title;
      container.append(heading);
    }
  }
  const grid = document.createElement("div");
  if (section.title === "Identity Documents") {
    grid.className = "form-grid identity-fields";
  } else if (
    section.title === "Present Address" ||
    section.title === "Permanent Address"
  ) {
    grid.className = "form-grid address-fields";
  } else {
    grid.className = "form-grid";
  }
  for (const field of section.fields) {
    if (section.title === "Permanent Address" && field.key === "is_permanent_same") {
      continue;
    }
    addFieldControl(field, grid);
  }
  container.append(grid);
  return container;
}

function buildAddressPair(
  present: (typeof RECORD_SECTIONS)[number],
  permanent: (typeof RECORD_SECTIONS)[number],
): HTMLElement {
  const pair = document.createElement("div");
  pair.className = "address-pair";
  const heading = document.createElement("div");
  heading.className = "address-pair-heading";
  const addressTitle = document.createElement("h2");
  addressTitle.textContent = "Address Details";
  heading.append(addressTitle);

  const sameAddressField = permanent.fields.find(
    (field) => field.key === "is_permanent_same",
  );
  if (sameAddressField) addFieldControl(sameAddressField, heading);

  const subheading = document.createElement("div");
  subheading.className = "address-pair-subheading";
  for (const section of [present, permanent]) {
    const title = document.createElement("h2");
    title.textContent = section.title;
    subheading.append(title);
  }

  pair.append(
    heading,
    subheading,
    buildSection(present, true),
    buildSection(permanent, true),
  );
  return pair;
}

function buildForm(): void {
  const present = RECORD_SECTIONS.find((section) => section.title === "Present Address");
  const permanent = RECORD_SECTIONS.find((section) => section.title === "Permanent Address");
  const addedAddressSections = new Set<string>();

  for (const section of RECORD_SECTIONS) {
    if (section.title === "Present Address" && present && permanent) {
      fieldSections.append(buildAddressPair(present, permanent));
      addedAddressSections.add("Present Address");
      addedAddressSections.add("Permanent Address");
      continue;
    }
    if (addedAddressSections.has(section.title)) continue;
    fieldSections.append(buildSection(section));
  }
}

function updateSpouseField(): void {
  const maritalStatus = editorForm.elements.namedItem("marital_status");
  const spouseInput = editorForm.elements.namedItem("spouse_name");
  if (spouseInput instanceof HTMLInputElement) {
    spouseInput.disabled =
      !(maritalStatus instanceof HTMLSelectElement) ||
      maritalStatus.value !== "Married";
  }
}

const ADDRESS_PAIRS = [
  ["present_careof", "permanent_careof"],
  ["present_village", "permanent_village"],
  ["present_district", "permanent_district"],
  ["present_upazila", "permanent_upazila"],
  ["present_post", "permanent_post"],
  ["present_postcode", "permanent_postcode"],
] as const;

function updatePermanentAddress(copyPresent: boolean): void {
  const same = editorForm.elements.namedItem("is_permanent_same");
  if (!(same instanceof HTMLInputElement)) return;
  for (const [presentKey, permanentKey] of ADDRESS_PAIRS) {
    const present = editorForm.elements.namedItem(presentKey);
    const permanent = editorForm.elements.namedItem(permanentKey);
    if (!(present instanceof HTMLInputElement || present instanceof HTMLSelectElement)) continue;
    if (!(permanent instanceof HTMLInputElement || permanent instanceof HTMLSelectElement)) continue;
    permanent.disabled = same.checked;
    if (copyPresent && same.checked) permanent.value = present.value;
  }
}

function setControlValue(key: string, value: string): void {
  const controls = Array.from(
    editorForm.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      `[name="${CSS.escape(key)}"]`,
    ),
  );
  if (!controls.length) return;
  const first = controls[0];
  if (first instanceof HTMLSelectElement) {
    if (value && !Array.from(first.options).some((option) => option.value === value)) {
      first.append(new Option(value, value));
    }
    first.value = value;
  } else if (first.type === "radio") {
    for (const control of controls) {
      if (control instanceof HTMLInputElement) {
        control.checked = control.value.toLocaleLowerCase() === value.toLocaleLowerCase();
      }
    }
  } else if (first.type === "checkbox") {
    first.checked = ["1", "true", "yes", "checked"].includes(value.toLocaleLowerCase());
  } else {
    first.value = value;
  }
}

function getControlValue(field: RecordFieldDefinition): string {
  const controls = Array.from(
    editorForm.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      `[name="${CSS.escape(String(field.key))}"]`,
    ),
  );
  if (!controls.length) return "";
  const first = controls[0];
  if (first instanceof HTMLSelectElement) return first.value;
  if (first.type === "radio") {
    return controls.find(
      (control): control is HTMLInputElement =>
        control instanceof HTMLInputElement && control.checked,
    )?.value ?? "";
  }
  if (first.type === "checkbox") return first.checked ? "1" : "0";
  return first.value;
}

function collectRecord(): Partial<AutofillRecord> {
  const record: Partial<AutofillRecord> = {
    custom_fields: { ...currentCustomFields },
    photo: currentPhoto,
  };
  for (const field of RECORD_FIELDS) {
    const value = getControlValue(field);
    Object.assign(record, { [field.key]: value });
  }
  return record;
}

const IMPORT_ALIASES: Record<string, string> = {
  phone: "mobile",
  full_name: "name",
  father_name: "father",
  mother_name: "mother",
  date_of_birth: "dob",
};

function toFieldString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

async function loadSingleImportedJson(source: Record<string, unknown>): Promise<void> {
  editorForm.reset();
  clearPhoto();
  currentCustomFields = {};
  editingId = undefined;
  document.querySelector<HTMLElement>("#form-title")!.textContent = "Add a record";
  document.querySelector<HTMLButtonElement>("#save-record")!.textContent = "Save Record";
  const sourceValues = new Map(
    Object.entries(source).map(([key, value]) => [key.toLocaleLowerCase(), value]),
  );
  const custom: Record<string, string> = {};
  for (const field of RECORD_FIELDS) {
    const key = String(field.key);
    const value = sourceValues.has(key.toLocaleLowerCase())
      ? sourceValues.get(key.toLocaleLowerCase())
      : sourceValues.get(
          Object.keys(IMPORT_ALIASES).find((alias) => IMPORT_ALIASES[alias] === key) ?? "",
        );
    if (value !== undefined) setControlValue(key, toFieldString(value));
  }

  const recognized = new Set([
    ...RECORD_FIELDS.map((field) => String(field.key).toLocaleLowerCase()),
    ...Object.keys(IMPORT_ALIASES),
    "custom_fields",
    "photo",
    "id",
    "created_at",
  ]);
  for (const [key, value] of Object.entries(source)) {
    if (!recognized.has(key.toLocaleLowerCase())) custom[key] = toFieldString(value);
  }
  const importedCustom = sourceValues.get("custom_fields");
  if (importedCustom && typeof importedCustom === "object" && !Array.isArray(importedCustom)) {
    for (const [key, value] of Object.entries(importedCustom as Record<string, unknown>)) {
      custom[key] = toFieldString(value);
    }
  }
  currentCustomFields = custom;
  const importedPhoto = sourceValues.get("photo");
  if (typeof importedPhoto === "string" && importedPhoto.startsWith("data:image/")) {
    showPhoto(importedPhoto);
  }
  updatePermanentAddress(false);
  updateSpouseField();

  const missingRequired = RECORD_FIELDS.filter((field) => {
    if (!field.required) return false;
    const control = editorForm.querySelector(
      `[name="${CSS.escape(String(field.key))}"]`,
    );
    // Disabled fields (e.g. permanent address copied from present) are not required.
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      if (control.disabled) return false;
    }
    return !getControlValue(field).trim();
  });
  showStatus(
    recordStatus,
    missingRequired.length
      ? `JSON loaded, but ${missingRequired.length} required ${missingRequired.length === 1 ? "field is" : "fields are"} still empty. Fill them (marked *), then save.`
      : "JSON loaded. Review the fields, then save the record.",
    missingRequired.length ? "warning" : "success",
  );
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function textValue(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return value === null || value === undefined ? "" : String(value).trim();
}

function objectValue(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = record[key];
  return isRecordObject(value) ? value : {};
}

function truthyFlag(value: unknown): boolean {
  return (
    value === true ||
    ["true", "yes", "1"].includes(String(value ?? "").trim().toLocaleLowerCase())
  );
}

/** BD Teletalk Assistant backup profiles are nested; detect them by `basic`. */
function isTeletalkProfile(source: Record<string, unknown>): boolean {
  return isRecordObject(source.basic);
}

/**
 * Map one nested BD Teletalk Assistant profile to this extension's flat
 * record fields. Data with no flat equivalent (JSC, employment,
 * nationality, driving licence) is preserved in custom_fields.
 * Note: in that format `basic.nid` / `basic.birthRegistration` hold the
 * document numbers themselves, so the Yes/No status is derived.
 */
function teletalkProfileToFlat(profile: Record<string, unknown>): Record<string, unknown> {
  const basic = objectValue(profile, "basic");
  const present = objectValue(profile, "presentAddress");
  const permanent = objectValue(profile, "permanentAddress");
  const flat: Record<string, unknown> = {};
  const custom: Record<string, string> = {};
  const set = (key: string, value: string): void => {
    if (value) flat[key] = value;
  };
  const setCustom = (key: string, value: string): void => {
    if (value) custom[key] = value;
  };

  set("name", textValue(basic, "applicantNameEn"));
  set("name_bn", textValue(basic, "applicantNameBn"));
  set("father", textValue(basic, "fatherNameEn"));
  set("father_bn", textValue(basic, "fatherNameBn"));
  set("mother", textValue(basic, "motherNameEn"));
  set("mother_bn", textValue(basic, "motherNameBn"));
  set("dob", textValue(basic, "dateOfBirth"));
  set("religion", textValue(basic, "religion"));
  set("gender", textValue(basic, "gender"));
  set("marital_status", textValue(basic, "maritalStatus"));
  set("mobile", textValue(basic, "mobile"));
  set("email", textValue(basic, "email"));
  set("quota", textValue(basic, "quota"));
  set("dep_status", textValue(basic, "departmentalStatus"));

  const nidNumber = textValue(basic, "nid");
  set("nid_no", nidNumber);
  if (nidNumber) flat.nid = "Yes";
  const bregNumber = textValue(basic, "birthRegistration");
  set("breg_no", bregNumber);
  if (bregNumber) flat.breg = "Yes";
  const passportNumber = textValue(basic, "passportId");
  set("passport_no", passportNumber);
  if (passportNumber) flat.passport = "Yes";

  set("created_at", textValue(profile, "createdAt"));
  setCustom("nationality", textValue(basic, "nationality"));
  setCustom("display_name", textValue(profile, "displayName"));
  setCustom("teletalk_profile_id", textValue(profile, "profileId"));

  const addressPairs: Array<[Record<string, unknown>, string]> = [
    [present, "present"],
    [permanent, "permanent"],
  ];
  for (const [address, prefix] of addressPairs) {
    set(`${prefix}_careof`, textValue(address, "careOf"));
    set(`${prefix}_village`, textValue(address, "villageRoadHouseFlat"));
    set(`${prefix}_district`, textValue(address, "district"));
    set(`${prefix}_upazila`, textValue(address, "upazilaPs"));
    set(`${prefix}_post`, textValue(address, "postOffice"));
    set(`${prefix}_postcode`, textValue(address, "postCode"));
  }
  if (truthyFlag(permanent.sameAsPresent)) flat.is_permanent_same = "1";

  const education = objectValue(profile, "education");
  const levels = [
    { key: "jsc", prefix: "jsc_", flat: false },
    { key: "ssc", prefix: "ssc_", flat: true },
    { key: "hsc", prefix: "hsc_", flat: true },
    { key: "graduation", prefix: "gra_", flat: true },
    { key: "masters", prefix: "mas_", flat: true },
  ] as const;
  for (const level of levels) {
    const ed = objectValue(education, level.key);
    if (!truthyFlag(ed.applicable)) continue;
    const p = level.prefix;
    const eduSet = (suffix: string, value: string): void => {
      if (level.flat) set(`${p}${suffix}`, value);
      else setCustom(`${p}${suffix}`, value);
    };
    eduSet("exam", textValue(ed, "examination"));
    eduSet("roll", textValue(ed, "roll"));
    eduSet("group", textValue(ed, "groupSubject"));
    eduSet("result", textValue(ed, "result"));
    eduSet("year", textValue(ed, "passingYear"));
    const registration =
      textValue(ed, "registration") ||
      textValue(ed, "registrationNo") ||
      textValue(ed, "reg");
    if (level.key === "ssc" || level.key === "hsc") {
      eduSet("board", textValue(ed, "board"));
      eduSet("reg", registration);
      setCustom(`${p}institute`, textValue(ed, "institute"));
    } else if (level.key === "graduation" || level.key === "masters") {
      eduSet("subject", textValue(ed, "subjectDegree"));
      eduSet("institute", textValue(ed, "institute"));
      eduSet("duration", textValue(ed, "courseDuration"));
      setCustom(`${p}board`, textValue(ed, "board"));
      setCustom(`${p}registration`, registration);
    } else {
      eduSet("board", textValue(ed, "board"));
      eduSet("institute", textValue(ed, "institute"));
      eduSet("subject_degree", textValue(ed, "subjectDegree"));
      eduSet("course_duration", textValue(ed, "courseDuration"));
      eduSet("registration", registration);
    }
  }

  const employment = Array.isArray(profile.employment) ? profile.employment : [];
  employment.forEach((job, index) => {
    if (!isRecordObject(job)) return;
    const p = `employment_${index + 1}_`;
    setCustom(`${p}designation`, textValue(job, "designation"));
    setCustom(`${p}organization`, textValue(job, "organization"));
    setCustom(`${p}address`, textValue(job, "address"));
    setCustom(`${p}service_from`, textValue(job, "serviceFrom"));
    setCustom(`${p}service_to`, textValue(job, "serviceTo"));
    setCustom(`${p}employed_on`, textValue(job, "employedOn"));
    setCustom(`${p}job_description`, textValue(job, "jobDescription"));
    if ("currentlyWorking" in job) {
      setCustom(`${p}currently_working`, truthyFlag(job.currentlyWorking) ? "Yes" : "No");
    }
  });

  setCustom(
    "driving_licence_3_years_experience",
    textValue(objectValue(profile, "otherQualifications"), "drivingLicenceWithThreeYearsExperience"),
  );

  if (Object.keys(custom).length) flat.custom_fields = custom;
  return flat;
}

/** The saved record that already has this mobile AND this name, if any. */
async function findSamePerson(mobile: string, name: string): Promise<AutofillRecord | null> {
  const targetName = normalizeSearchText(name);
  const saved = await listRecords();
  return (
    saved.find(
      (item) =>
        (item.mobile ?? "").trim() === mobile &&
        normalizeSearchText(item.name ?? "") === targetName,
    ) ?? null
  );
}

/** A saved record carrying this BD Teletalk profile id in its custom fields. */
async function findByTeletalkProfileId(profileId: string): Promise<AutofillRecord | null> {
  if (!profileId) return null;
  const saved = await listRecords();
  return (
    saved.find((item) => item.custom_fields?.teletalk_profile_id === profileId) ?? null
  );
}

/** Load one flat record into the form and save it immediately. */
async function importFlatRecord(
  flat: Record<string, unknown>,
  multiRecordFile: boolean,
): Promise<"inserted" | "updated"> {
  await loadSingleImportedJson(flat);
  const data = collectRecord();
  const mobile = data.mobile?.trim() ?? "";
  const name = textValue(flat, "name");
  const nameBn = textValue(flat, "name_bn");
  const profileId = textValue(objectValue(flat, "custom_fields"), "teletalk_profile_id");
  // In a multi-profile backup every entry must be kept, even a profile that
  // is still empty. A single file with no name and no number, however, is an
  // empty export, not a person.
  if (!mobile && !name && !nameBn && !multiRecordFile) {
    throw new Error("no name or mobile number");
  }
  const payload: Partial<AutofillRecord> = { ...data, mobile, dob: data.dob || null };
  // Keep an existing photo if the file does not carry one.
  if (!payload.photo) delete payload.photo;
  // Two relatives can share one mobile number in a backup. Keep both people
  // instead of letting the second silently overwrite the first. Re-importing
  // the same backup still updates, because mobile AND name then match.
  const existing =
    (profileId ? await findByTeletalkProfileId(profileId) : null) ??
    (await findSamePerson(mobile, name));
  const targetId = existing?.id ?? editingId;
  return saveRecord(
    {
      ...payload,
      ...(targetId !== undefined ? { id: targetId } : {}),
    },
    {
      allowDuplicateMobile: multiRecordFile && existing === null,
      allowEmptyMobile: true,
    },
  );
}

function fileName(source: Record<string, unknown>): string {
  return textValue(source, "name_bn") || textValue(source, "name") || textValue(source, "mobile");
}

/**
 * Import every record in the file and save it straight away, then report
 * exactly what happened. Older builds only filled the form for single-record
 * files, so clicking Import looked like it did nothing until Save was found
 * at the bottom of the very long page.
 */
async function loadImportedJson(parsed: unknown): Promise<void> {
  let items: unknown[] = [];
  let sourceLabel = "import file";
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (isRecordObject(parsed)) {
    if (Array.isArray(parsed.profiles)) {
      items = parsed.profiles;
      sourceLabel = "Teletalk backup";
    } else if (isRecordObject(parsed.record)) {
      items = [parsed.record];
    } else if (Array.isArray(parsed.records)) {
      items = parsed.records;
      if (parsed.kind === "backup" && parsed.app === "free-auto-job-fill") {
        sourceLabel = "backup";
      }
    } else {
      items = [parsed];
    }
  }
  if (!items.length) {
    throw new Error("This file has no records to import.");
  }

  let inserted = 0;
  let updated = 0;
  const skipped: string[] = [];
  let failedSingle = false;

  for (const [index, item] of items.entries()) {
    if (!isRecordObject(item)) {
      skipped.push(`#${index + 1}: not a record`);
      continue;
    }
    const flat = isTeletalkProfile(item) ? teletalkProfileToFlat(item) : item;
    const label = fileName(flat) || `#${index + 1}`;
    try {
      const result = await importFlatRecord(flat, items.length > 1);
      if (result === "inserted") inserted += 1;
      else updated += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "could not save";
      skipped.push(`${label}: ${message}`);
      // A lone file with no profile data at all: keep whatever was loaded so
      // nothing is cleared unexpectedly.
      if (items.length === 1 && message === "no name or mobile number") failedSingle = true;
    }
  }

  const saved = inserted + updated;

  if (failedSingle) {
    const message =
      "This file has no profile data — it has no name or mobile number. Open a saved record and use its Export button to make a usable file.";
    showStatus(recordStatus, message, "warning");
    showToast(message, "warning", 14000);
    return;
  }

  if (saved === 0) {
    const message = `Nothing was ${sourceLabel === "backup" ? "restored" : "imported"}. ${skipped.join("; ")}`;
    showStatus(recordStatus, message, "error");
    showToast(message, "error", 14000);
    return;
  }

  closeEditor();
  await loadRecords().catch(() => undefined);

  if (items.length === 1) {
    const name = skipped.length || inserted === 0 ? "" : fileName(items[0] as Record<string, unknown>);
    const action = updated === 1 ? "updated the existing record" : "saved as a new record";
    const verb = sourceLabel === "backup" ? "Restored" : "Imported";
    const message = `${verb} ${name ? `"${name}"` : "1 record"} — ${action}. It is in Saved records below.`;
    showStatus(recordStatus, message);
    showToast(message, "success");
    scrollToSavedRecords();
    return;
  }

  const noun = sourceLabel === "Teletalk backup" || sourceLabel === "backup" ? "profiles" : "records";
  const verb = sourceLabel === "backup" ? "Restored" : "Imported";
  const summary = `${verb} ${saved} of ${items.length} ${noun} (${inserted} new, ${updated} updated).`;
  const message = skipped.length ? `${summary} Skipped — ${skipped.join("; ")}.` : `${summary} See Saved records below.`;
  showStatus(recordStatus, message, skipped.length ? "warning" : "success");
  showToast(message, skipped.length ? "warning" : "success", 14000);
  scrollToSavedRecords();
}

function populateForm(record: Partial<AutofillRecord>): void {
  for (const field of RECORD_FIELDS) {
    const value = record[field.key];
    if (value !== undefined && value !== null) {
      setControlValue(String(field.key), String(value));
    }
  }
  currentCustomFields = { ...(record.custom_fields ?? {}) };
  if (record.photo) showPhoto(record.photo);
  else clearPhoto();
  updatePermanentAddress(false);
  updateSpouseField();
}

function resetForm(): void {
  editorForm.reset();
  currentCustomFields = {};
  editingId = undefined;
  stopCamera();
  clearPhoto();
  setPhotoStatus("");
  document.querySelector<HTMLElement>("#form-title")!.textContent = "Add a record";
  document.querySelector<HTMLButtonElement>("#save-record")!.textContent = "Save Record";
  updatePermanentAddress(false);
  updateSpouseField();
  beginAutoCapture();
}

/** Reveal the editor only when the operator asks for it (Add New Data or Edit). */
function openEditor(): void {
  recordEditor.hidden = false;
  resetForm();
  recordEditor.scrollIntoView({ behavior: smoothScrollBehavior() });
}

/** Hide the editor again once saving, importing or closing is done. */
function closeEditor(): void {
  recordEditor.hidden = true;
  resetForm();
}

function startEditing(record: AutofillRecord): void {
  editingId = record.id;
  stopCamera();
  setPhotoStatus("");
  editorForm.reset();
  populateForm(record);
  document.querySelector<HTMLElement>("#form-title")!.textContent = "Edit record";
  document.querySelector<HTMLButtonElement>("#save-record")!.textContent = "Update Record";
  recordEditor.hidden = false;
  recordEditor.scrollIntoView({ behavior: smoothScrollBehavior() });
}

function downloadRecordJson(record: Partial<AutofillRecord>): void {
  const blob = new Blob([JSON.stringify(record, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(record.mobile?.trim() || record.name?.trim() || "autofill-record").replace(/[\\/:*?"<>|]+/g, "-")}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showStatus(recordStatus, "JSON exported.");
}

const BACKUP_APP = "free-auto-job-fill";

/** Download one JSON file without leaving the page. */
function downloadJsonFile(contents: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(contents, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Save every profile and photo in one file that Restore can load again. */
async function backupAllRecords(): Promise<void> {
  const saved = await listRecords();
  if (!saved.length) {
    const message = "There are no saved profiles to back up yet. Add or import a profile first.";
    showStatus(recordStatus, message, "warning");
    showToast(message, "warning");
    return;
  }
  const when = new Date();
  const stamp = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")}`;
  downloadJsonFile(
    {
      app: BACKUP_APP,
      kind: "backup",
      format_version: 1,
      exported_at: when.toISOString(),
      record_count: saved.length,
      records: saved,
    },
    `free-auto-job-fill-backup-${stamp}.json`,
  );
  const message = `Backed up ${saved.length} ${saved.length === 1 ? "profile" : "profiles"}. Keep the downloaded file somewhere safe — use Restore to load it again.`;
  showStatus(recordStatus, message);
  showToast(message, "success", 12000);
}

function exportJsonRecord(): void {
  const record = collectRecord();
  if (!record.mobile?.trim()) {
    showStatus(
      recordStatus,
      "Nothing to export yet. Open a saved record, or enter the mobile number in the form first.",
      "warning",
    );
    return;
  }
  if (editingId !== undefined) record.id = editingId;
  downloadRecordJson(record);
}

function renderRecords(): void {
  const term = searchInput.value.trim();
  const filtered = records.filter((record) => recordMatchesQuery(record, term));
  recordsList.replaceChildren();
  recordCount.textContent = `${filtered.length} ${filtered.length === 1 ? "record" : "records"}${term ? " found" : ""}`;
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = term ? "No records match your search." : "No records yet. Add your first record above.";
    recordsList.append(empty);
    return;
  }

  for (const record of filtered) {
    const card = document.createElement("article");
    card.className = "record-card";
    const thumb = document.createElement("div");
    thumb.className = "record-thumb";
    if (record.photo) {
      const image = document.createElement("img");
      image.src = record.photo;
      image.alt = "";
      thumb.append(image);
    } else {
      thumb.classList.add("record-thumb-empty");
      thumb.textContent = (record.name?.trim() || "?").charAt(0).toUpperCase();
    }
    const info = document.createElement("div");
    info.className = "record-info";
    const name = document.createElement("div");
    name.className = "record-name";
    name.textContent = record.name?.trim() || "Unnamed record";
    const mobile = document.createElement("div");
    mobile.className = "record-phone";
    mobile.textContent = record.mobile?.trim() || "No mobile number";
    const parentParts = [
      record.father?.trim() ? `Father: ${record.father.trim()}` : "",
      record.mother?.trim() ? `Mother: ${record.mother.trim()}` : "",
    ].filter(Boolean);
    info.append(name, mobile);
    if (parentParts.length) {
      const parents = document.createElement("div");
      parents.className = "record-parents";
      parents.textContent = parentParts.join(" · ");
      info.append(parents);
    }
    const actions = document.createElement("div");
    actions.className = "record-actions";
    const edit = document.createElement("button");
    edit.className = "button secondary";
    edit.type = "button";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => startEditing(record));
    const exportRecord = document.createElement("button");
    exportRecord.className = "button secondary";
    exportRecord.type = "button";
    exportRecord.textContent = "Export";
    exportRecord.addEventListener("click", () => downloadRecordJson(record));
    const remove = document.createElement("button");
    remove.className = "button danger";
    remove.type = "button";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => {
      if (record.id === undefined || !window.confirm(`Delete the record for ${record.mobile}?`)) return;
      void deleteRecordFlow(record);
    });
    actions.append(edit, exportRecord, remove);
    card.append(thumb, info, actions);
    recordsList.append(card);
  }
}

async function loadRecords(): Promise<void> {
  records = await listRecords();
  renderRecords();
}

async function deleteRecordFlow(record: AutofillRecord): Promise<void> {
  try {
    await deleteRecord(record.id!);
    records = records.filter((item) => item.id !== record.id);
    renderRecords();
    showStatus(recordStatus, "Record deleted.");
  } catch (error) {
    showStatus(recordStatus, error instanceof Error ? error.message : "Could not delete record.", "error");
  }
}

buildForm();
updateSpouseField();
editorForm.querySelector<HTMLSelectElement>('[name="marital_status"]')?.addEventListener("change", updateSpouseField);
editorForm.querySelector<HTMLInputElement>('[name="is_permanent_same"]')?.addEventListener("change", () => {
  const same = editorForm.elements.namedItem("is_permanent_same");
  updatePermanentAddress(same instanceof HTMLInputElement && same.checked);
});
for (const [presentKey] of ADDRESS_PAIRS) {
  editorForm.querySelector<HTMLInputElement | HTMLSelectElement>(
    `[name="${CSS.escape(presentKey)}"]`,
  )?.addEventListener("input", () => {
    const same = editorForm.elements.namedItem("is_permanent_same");
    updatePermanentAddress(same instanceof HTMLInputElement && same.checked);
  });
}

// Native validation blocks the submit silently on this very long form;
// surface the reason in the status line next to the Save button.
editorForm.addEventListener(
  "invalid",
  () => {
    const message = "Some required fields are missing. Fill every field marked *, then save again.";
    showStatus(recordStatus, message, "error");
    showToast(message, "error", 12000);
  },
  true,
);

editorForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    const data = collectRecord();
    const mobile = data.mobile?.trim();
    if (!mobile) {
      const message = "Mobile is required to save a record.";
      showStatus(recordStatus, message, "error");
      showToast(message, "error");
      return;
    }
    data.mobile = mobile;
    try {
      data.dob = data.dob || null;
      const result = await saveRecord({
        ...data,
        ...(editingId !== undefined ? { id: editingId } : {}),
      });
      const successMessage = result === "updated"
        ? "Record updated successfully!"
        : "New record saved successfully!";
      showStatus(recordStatus, successMessage);
      showToast(successMessage, "success");
      closeEditor();
      try {
        await loadRecords();
      } catch (error) {
        showStatus(
          recordStatus,
          `${successMessage} The saved-record list could not be refreshed: ${error instanceof Error ? error.message : "Unknown error."}`,
          "warning",
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save record.";
      showStatus(recordStatus, message, "error");
      showToast(message, "error");
    }
  })();
});

document.querySelector<HTMLButtonElement>("#import-json-file")!.addEventListener("click", () => {
  jsonFileInput.click();
});

jsonFileInput.addEventListener("change", () => {
  const file = jsonFileInput.files?.[0];
  // Reset so picking the same file again still fires "change".
  jsonFileInput.value = "";
  if (!file) return;
  showToast(`Reading ${file.name}…`, "info", 4000);
  void (async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error(`"${file.name}" is not valid JSON. Choose a .json file exported from this page or a Teletalk backup.`);
    }
    await loadImportedJson(parsed);
  })().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Could not import JSON.";
    showStatus(recordStatus, message, "error");
    showToast(message, "error", 14000);
  });
});

document.querySelector<HTMLButtonElement>("#export-json")!.addEventListener("click", exportJsonRecord);
document.querySelectorAll<HTMLButtonElement>(".import-json-btn").forEach((button) => {
  button.addEventListener("click", () => jsonFileInput.click());
});
document.querySelector<HTMLButtonElement>("#backup-records")!.addEventListener("click", () => {
  void backupAllRecords().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Could not create the backup.";
    showStatus(recordStatus, message, "error");
    showToast(message, "error", 14000);
  });
});
document.querySelector<HTMLButtonElement>("#restore-records")!.addEventListener("click", () => {
  jsonFileInput.click();
});
document.querySelectorAll<HTMLButtonElement>(".export-json-btn").forEach((button) => {
  button.addEventListener("click", exportJsonRecord);
});
document.querySelector<HTMLButtonElement>("#cancel-edit")!.addEventListener("click", closeEditor);
addRecordButton.addEventListener("click", openEditor);
searchInput.addEventListener("input", renderRecords);

photoStartButton.addEventListener("click", () => {
  setPhotoStatus("");
  void startCamera();
});
photoCaptureButton.addEventListener("click", () => {
  if (capturePhoto()) {
    setPhotoStatus("Photo captured. It will be saved with this record.", "success");
  }
});
photoRetakeButton.addEventListener("click", () => {
  clearPhoto();
  setPhotoStatus("");
  void startCamera();
});
photoUploadButton.addEventListener("click", () => photoFileInput.click());
photoRemoveButton.addEventListener("click", () => {
  stopCamera();
  clearPhoto();
  setPhotoStatus("Photo removed from this record.", "warning");
});
photoFileInput.addEventListener("change", () => {
  const file = photoFileInput.files?.[0];
  photoFileInput.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    void compressImage(String(reader.result)).then((dataUrl) => {
      stopCamera();
      showPhoto(dataUrl);
      setPhotoStatus("Photo loaded from the selected file.", "success");
    });
  };
  reader.onerror = () => setPhotoStatus("The selected image could not be read.", "error");
  reader.readAsDataURL(file);
});
async function applyPendingCapture(): Promise<void> {
  const pending = await takePendingCapture();
  if (!pending) return;
  const captured = pending.record;
  editorForm.reset();
  stopCamera();
  clearPhoto();
  editingId = undefined;
  currentCustomFields = { ...pending.customFields };
  for (const field of RECORD_FIELDS) {
    const value = captured[String(field.key)];
    if (typeof value === "string" && value.trim()) {
      setControlValue(String(field.key), value);
    }
  }
  updatePermanentAddress(false);
  updateSpouseField();
  recordEditor.hidden = false;
  recordEditor.scrollIntoView({ behavior: smoothScrollBehavior() });
  showStatus(
    recordStatus,
    "Values captured from the page were loaded here. Check them, add the mobile number if it is empty, and save the record.",
    "warning",
  );
}

autoCaptureInput.addEventListener("change", () => {
  autoPhotoCaptureEnabled = autoCaptureInput.checked;
  void saveSettings({ autoPhotoCapture: autoPhotoCaptureEnabled }).catch(() => undefined);
  if (autoPhotoCaptureEnabled) {
    if (!currentPhoto && editingId === undefined) beginAutoCapture();
  } else {
    stopCamera();
    setPhotoStatus("Auto capture is off. Use Start camera or Upload file.", "warning");
  }
});

const themeButtons = document.querySelectorAll<HTMLButtonElement>(".seg-item[data-theme-value]");

function syncThemeControl(preference: ThemePreference): void {
  themeButtons.forEach((button) => {
    const isChecked = button.dataset.themeValue === preference;
    button.setAttribute("aria-checked", isChecked ? "true" : "false");
    // Roving tabindex: the checked radio is the group's one tab stop.
    button.tabIndex = isChecked ? 0 : -1;
  });
}

function chooseTheme(value: string | undefined): void {
  if (value !== "light" && value !== "system" && value !== "dark") return;
  syncThemeControl(value);
  void storeTheme(value).catch(() => {
    showStatus(recordStatus, "Could not save the theme.", "error");
  });
}

themeButtons.forEach((button, index) => {
  button.addEventListener("click", () => chooseTheme(button.dataset.themeValue));
  button.addEventListener("keydown", (event) => {
    const lastIndex = themeButtons.length - 1;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = index === lastIndex ? 0 : index + 1;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = index === 0 ? lastIndex : index - 1;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = lastIndex;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const next = themeButtons[nextIndex];
    chooseTheme(next.dataset.themeValue);
    next.focus();
  });
});

// Keep this surface in sync when the popup changes the theme (and vice versa).
watchTheme(syncThemeControl);

const mode = new URLSearchParams(location.search).get("mode");
if (mode === "add" || mode === "capture") {
  recordEditor.hidden = false;
  recordEditor.scrollIntoView();
}
void (async () => {
  try {
    const settings = await getSettings();
    applyTheme(settings.theme);
    syncThemeControl(settings.theme);
    autoPhotoCaptureEnabled = settings.autoPhotoCapture;
  } catch {
    autoPhotoCaptureEnabled = true;
  }
  autoCaptureInput.checked = autoPhotoCaptureEnabled;
  try {
    await loadRecords();
  } catch (error) {
    recordCount.textContent = "Could not load records";
    recordsList.replaceChildren();
    const message = document.createElement("div");
    message.className = "empty";
    message.textContent = error instanceof Error ? error.message : "Could not load records.";
    recordsList.append(message);
  }
  if (mode === "capture") {
    await applyPendingCapture();
  }
  if (!currentPhoto && editingId === undefined) beginAutoCapture();
})();
