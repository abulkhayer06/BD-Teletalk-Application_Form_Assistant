import type { AutofillRecord } from "../types/record";

const RECORDS_KEY = "autofill_records";
const SETTINGS_KEY = "autofill_settings";
const PENDING_CAPTURE_KEY = "pending_capture";

/** Light / dark / system theme preference (DESIGN.md §9). */
export type ThemePreference = "light" | "system" | "dark";

export interface AppSettings {
  /** Automatically save form values from the active page when the popup opens. */
  autoCapture: boolean;
  /** Start the camera and take the applicant photo automatically for a new person. */
  autoPhotoCapture: boolean;
  /** Colour theme: pinned light/dark, or system (the default for older installs). */
  theme: ThemePreference;
}

const DEFAULT_SETTINGS: AppSettings = {
  autoCapture: true,
  autoPhotoCapture: true,
  theme: "system",
};

export interface PendingCapture {
  record: Record<string, string>;
  customFields: Record<string, string>;
  capturedAt: string;
}

export async function getSettings(): Promise<AppSettings> {
  const stored = await chrome.storage.local.get([SETTINGS_KEY]);
  const value = stored[SETTINGS_KEY];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_SETTINGS };
  }
  const candidate = value as Partial<AppSettings>;
  return {
    autoCapture:
      typeof candidate.autoCapture === "boolean"
        ? candidate.autoCapture
        : DEFAULT_SETTINGS.autoCapture,
    autoPhotoCapture:
      typeof candidate.autoPhotoCapture === "boolean"
        ? candidate.autoPhotoCapture
        : DEFAULT_SETTINGS.autoPhotoCapture,
    theme:
      candidate.theme === "light" || candidate.theme === "dark" || candidate.theme === "system"
        ? candidate.theme
        : DEFAULT_SETTINGS.theme,
  };
}

export async function saveSettings(
  patch: Partial<AppSettings>,
): Promise<AppSettings> {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function savePendingCapture(
  capture: Omit<PendingCapture, "capturedAt">,
): Promise<void> {
  await chrome.storage.local.set({
    [PENDING_CAPTURE_KEY]: {
      ...capture,
      capturedAt: new Date().toISOString(),
    },
  });
}

export async function takePendingCapture(): Promise<PendingCapture | null> {
  const stored = await chrome.storage.local.get([PENDING_CAPTURE_KEY]);
  const value = stored[PENDING_CAPTURE_KEY];
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  await chrome.storage.local.remove([PENDING_CAPTURE_KEY]);
  const candidate = value as Partial<PendingCapture>;
  return {
    record:
      candidate.record && typeof candidate.record === "object"
        ? (candidate.record as Record<string, string>)
        : {},
    customFields:
      candidate.customFields && typeof candidate.customFields === "object"
        ? (candidate.customFields as Record<string, string>)
        : {},
    capturedAt:
      typeof candidate.capturedAt === "string" ? candidate.capturedAt : "",
  };
}

async function readRecords(): Promise<AutofillRecord[]> {
  const stored = await chrome.storage.local.get([RECORDS_KEY]);
  const value = stored[RECORDS_KEY];
  return Array.isArray(value) ? (value as AutofillRecord[]) : [];
}

async function writeRecords(records: AutofillRecord[]): Promise<void> {
  await chrome.storage.local.set({ [RECORDS_KEY]: records });
}

function recordTimestamp(record: AutofillRecord): number {
  const parsed = record.created_at ? Date.parse(record.created_at) : Number.NaN;
  if (Number.isFinite(parsed)) return parsed;
  return Number(record.id) || 0;
}

export async function listRecords(): Promise<AutofillRecord[]> {
  const records = await readRecords();
  return [...records].sort(
    (first, second) =>
      recordTimestamp(second) - recordTimestamp(first) ||
      (Number(second.id) || 0) - (Number(first.id) || 0),
  );
}

export async function findByMobile(
  mobile: string,
): Promise<AutofillRecord | null> {
  const target = mobile.trim();
  if (!target) return null;
  const records = await readRecords();
  return records.find((record) => record.mobile?.trim() === target) ?? null;
}

/** Lower-case a query/value and fold Bengali digits to ASCII so "০১৭…" matches "017…". */
export function normalizeSearchText(value: string): string {
  return value
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .toLocaleLowerCase()
    .trim();
}

function digitsOnly(value: string | undefined | null): string {
  return normalizeSearchText(value ?? "").replace(/\D/g, "");
}

/**
 * True when a record matches a popup/Data Manager search: name (English or
 * Bangla), father name, mobile number, or NID / birth-registration number.
 * Numeric fields compare digit-only, so formatting and Bengali digits are OK.
 */
export function recordMatchesQuery(record: AutofillRecord, query: string): boolean {
  const needle = normalizeSearchText(query);
  if (!needle) return true;
  const textHit = [record.name, record.name_bn, record.father, record.father_bn].some((value) =>
    normalizeSearchText(value ?? "").includes(needle),
  );
  if (textHit) return true;
  const needleDigits = needle.replace(/\D/g, "");
  if (needleDigits.length < 2) return false;
  return [record.mobile, record.nid_no, record.nid, record.breg_no].some((value) =>
    digitsOnly(value).includes(needleDigits),
  );
}

/** All saved records matching a name / mobile / NID search, newest first. */
export async function searchRecords(query: string): Promise<AutofillRecord[]> {
  const records = await listRecords();
  return records.filter((record) => recordMatchesQuery(record, query));
}

export async function findById(
  id: number | string,
): Promise<AutofillRecord | null> {
  const records = await readRecords();
  return (
    records.find((record) => String(record.id) === String(id).trim()) ?? null
  );
}

export async function saveRecord(
  record: Partial<AutofillRecord>,
  options: { allowDuplicateMobile?: boolean; allowEmptyMobile?: boolean } = {},
): Promise<"inserted" | "updated"> {
  const mobile = record.mobile?.trim();
  if (!mobile && !options.allowEmptyMobile) {
    throw new Error("Mobile is required to save a record.");
  }

  const records = await readRecords();
  const idIndex =
    record.id === undefined || record.id === null
      ? -1
      : records.findIndex((item) => String(item.id) === String(record.id));
  const index =
    idIndex !== -1
      ? idIndex
      : options.allowDuplicateMobile || !mobile
        ? -1
        : records.findIndex((item) => item.mobile?.trim() === mobile);

  if (index !== -1) {
    const existing = records[index];
    const merged: AutofillRecord = {
      ...existing,
      ...record,
      mobile: mobile ?? existing.mobile ?? "",
      id: existing.id,
      created_at: existing.created_at ?? new Date().toISOString(),
    };
    if (!merged.photo) delete merged.photo;
    records[index] = merged;
    await writeRecords(records);
    return "updated";
  }

  const nextId =
    records.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
  const inserted: AutofillRecord = {
    ...(record as AutofillRecord),
    mobile: mobile ?? "",
    id: nextId,
    created_at: new Date().toISOString(),
  };
  if (!inserted.photo) delete inserted.photo;
  records.push(inserted);
  await writeRecords(records);
  return "inserted";
}

export async function deleteRecord(id: number | string): Promise<void> {
  const records = await readRecords();
  const next = records.filter((record) => String(record.id) !== String(id).trim());
  if (next.length === records.length) {
    throw new Error("That record no longer exists.");
  }
  await writeRecords(next);
}

export async function countRecords(): Promise<number> {
  return (await readRecords()).length;
}

export async function clearAllRecords(): Promise<void> {
  await writeRecords([]);
}
