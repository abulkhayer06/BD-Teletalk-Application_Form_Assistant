interface FillMessage {
  type: "AUTOFILL_RECORD";
  record: Record<string, unknown>;
}

interface CaptureMessage {
  type: "CAPTURE_FORM";
}

interface CaptureResult {
  count: number;
  fields: number;
  record: Record<string, string>;
  customFields: Record<string, string>;
}

type FormElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const FIELD_ALIASES: Record<string, string[]> = {
  mobile: ["mobile", "phone", "telephone", "contact"],
  name: ["name", "fullname", "full_name", "applicant_name", "name_en"],
  name_bn: ["name_bn", "name_bengali", "bangla_name", "name_in_bangla"],
  father: ["father", "father_name", "fathers_name", "father_name_en"],
  father_bn: ["father_bn", "father_name_bn", "fathers_name_bn"],
  mother: ["mother", "mother_name", "mothers_name", "mother_name_en"],
  mother_bn: ["mother_bn", "mother_name_bn", "mothers_name_bn"],
  email: ["email", "e_mail"],
  dob: ["dob", "birth", "date_of_birth", "birthdate"],
  // NOTE: no bare "national" alias — it substring-matches "Nationality"
  // and pulls the value "Bangladeshi" into the NID field.
  nid: [
    "nid", "nid_card", "national_id", "national_id_card",
    "identity", "have_nid", "has_nid", "have_national_id",
  ],
  nid_no: [
    "nid_no", "nid_number", "nid_card_no", "nid_card_number", "nid_num",
    "national_id_no", "national_id_number", "national_id_card_no",
    "national_id_card_number",
  ],
  breg: [
    "breg", "birth_reg", "birth_registration", "birth_reg_card",
    "birth_registration_card",
  ],
  breg_no: [
    "breg_no", "breg_number", "birth_reg_no", "birth_reg_number",
    "birth_registration_no", "birth_registration_number",
    "birth_registration_card_no", "birth_registration_card_number",
    "registration_no", "registration_number",
  ],
  passport: ["passport", "passport_status"],
  passport_no: ["passport_no", "passport_number", "passport_num"],
  present_careof: ["present_careof", "present_care_of"],
  present_village: ["present_village", "present_village_town"],
  present_district: ["present_district"],
  present_upazila: ["present_upazila"],
  present_post: ["present_post", "present_post_office"],
  present_postcode: ["present_postcode", "present_post_code"],
  permanent_careof: ["permanent_careof", "permanent_care_of"],
  permanent_village: ["permanent_village", "permanent_village_town"],
  permanent_district: ["permanent_district"],
  permanent_upazila: ["permanent_upazila"],
  permanent_post: ["permanent_post", "permanent_post_office"],
  permanent_postcode: ["permanent_postcode", "permanent_post_code"],
  ssc_exam: ["ssc_exam", "ssc_examination"],
  ssc_board: ["ssc_board"],
  ssc_roll: ["ssc_roll", "ssc_roll_no"],
  ssc_reg: ["ssc_reg", "ssc_registration", "ssc_registration_no"],
  ssc_group: ["ssc_group", "ssc_subject"],
  ssc_year: ["ssc_year", "ssc_passing_year"],
  ssc_result_type: ["ssc_result_type"],
  ssc_result: ["ssc_result"],
  hsc_exam: ["hsc_exam", "hsc_examination"],
  hsc_board: ["hsc_board"],
  hsc_roll: ["hsc_roll", "hsc_roll_no"],
  hsc_reg: ["hsc_reg", "hsc_registration", "hsc_registration_no"],
  hsc_group: ["hsc_group", "hsc_subject"],
  hsc_year: ["hsc_year", "hsc_passing_year"],
  hsc_result_type: ["hsc_result_type"],
  hsc_result: ["hsc_result"],
  gra_exam: ["gra_exam", "graduation_exam", "graduation_degree"],
  gra_subject: ["gra_subject", "graduation_subject"],
  gra_institute: ["gra_institute", "graduation_institute"],
  gra_year: ["gra_year", "graduation_year"],
  gra_duration: ["gra_duration", "graduation_duration"],
  gra_result_type: ["gra_result_type", "graduation_result_type"],
  gra_result: ["gra_result", "graduation_result"],
  mas_exam: ["mas_exam", "masters_exam", "masters_degree"],
  mas_subject: ["mas_subject", "masters_subject"],
  mas_institute: ["mas_institute", "masters_institute"],
  mas_year: ["mas_year", "masters_year"],
  mas_duration: ["mas_duration", "masters_duration"],
  mas_result_type: ["mas_result_type", "masters_result_type"],
  mas_result: ["mas_result", "masters_result"],
  is_permanent_same: ["is_permanent_same", "same_as_present"],
  gender: ["gender", "sex"],
  religion: ["religion"],
  marital_status: ["marital_status", "marital"],
  spouse_name: ["spouse_name", "spouse"],
  quota: ["quota"],
  dep_status: ["dep_status", "dependency_status"],
};

const SKIP_INPUT_TYPES = new Set([
  "hidden",
  "submit",
  "button",
  "reset",
  "file",
  "image",
  "password",
  "search",
]);

const PLACEHOLDER_OPTION =
  /^(select|select one|select an option|select option|choose|choose one|choose an option|--.*|none|n\/a)$/i;

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}

function visible(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" &&
    element.getClientRects().length > 0;
}

const STATUS_KEYS = new Set(["nid", "breg", "passport"]);
const NUMBER_KEYS = new Set(["nid_no", "breg_no", "passport_no"]);

/** The portal's Nationality field (usually preset to "Bangladeshi") is not part of the record model. */
function isNationalityElement(element: FormElement): boolean {
  const probes = [
    element.name,
    element.id,
    element.getAttribute("placeholder") ?? "",
    element.getAttribute("aria-label") ?? "",
    labelText(element),
  ].map(normalize);
  return probes.some((probe) => probe.includes("nationality"));
}

function labelText(element: FormElement): string {
  const associated = element.labels
    ? Array.from(element.labels).map((label) => label.innerText).join(" ")
    : "";
  const wrapping = element.closest("label")?.textContent ?? "";
  return `${associated} ${wrapping}`.trim();
}

function sectionContext(element: HTMLElement): string {
  let parent = element.parentElement;
  for (let depth = 0; parent && depth < 7; depth += 1, parent = parent.parentElement) {
    const heading = parent.querySelector<HTMLElement>(
      ":scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > legend, :scope > [role='heading']",
    );
    if (heading) return heading.innerText || heading.textContent || "";
    const ariaLabel = parent.getAttribute("aria-label");
    if (ariaLabel) return ariaLabel;
  }
  return "";
}

function matchScore(element: FormElement, keys: string[]): number {
  const probes = [
    element.name,
    element.id,
    element.getAttribute("placeholder") ?? "",
    element.getAttribute("aria-label") ?? "",
    element.getAttribute("autocomplete") ?? "",
    labelText(element),
    sectionContext(element),
  ].map(normalize).filter(Boolean);
  let score = 0;
  for (const key of keys) {
    const normalizedKey = normalize(key);
    if (!normalizedKey) continue;
    for (const probe of probes) {
      if (probe === normalizedKey) score = Math.max(score, 1000 + normalizedKey.length);
      else if (probe.includes(normalizedKey)) score = Math.max(score, 100 + normalizedKey.length);
    }
    const grouped = /^(ssc|hsc|gra|mas|present|permanent)_/.exec(key.toLocaleLowerCase());
    if (grouped) {
      const fieldPart = normalize(key.slice(grouped[0].length));
      const hasGroupContext = probes.some((probe) => probe.includes(grouped[1]));
      const matchesFieldLabel = probes.some(
        (probe) => probe === fieldPart || probe.includes(fieldPart),
      );
      if (hasGroupContext && matchesFieldLabel) {
        score = Math.max(score, 700 + normalizedKey.length);
      }
    }
  }
  return score;
}

function eligibleElements(): FormElement[] {
  return Array.from(
    document.querySelectorAll<FormElement>("input, select, textarea"),
  ).filter((element) => {
    if (!visible(element) || element.disabled) return false;
    if (
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
      element.readOnly
    ) return false;
    if (element instanceof HTMLInputElement) {
      return !SKIP_INPUT_TYPES.has(element.type);
    }
    return true;
  });
}

function setValue(element: FormElement, value: string): boolean {
  if (element instanceof HTMLInputElement && element.type === "radio") {
    if (normalize(element.value) !== normalize(value)) return false;
    element.checked = true;
  } else if (element instanceof HTMLInputElement && element.type === "checkbox") {
    const normalized = normalize(value);
    element.checked = ["true", "yes", "1", "checked", "on"].includes(normalized);
  } else {
    let selectedValue = value;
    if (element instanceof HTMLSelectElement) {
      const expected = normalize(value);
      // Yes/No selects sometimes use Y/N, 1/0 or true/false option values.
      const synonyms =
        expected === "yes"
          ? ["y", "true", "1"]
          : expected === "no"
            ? ["n", "false", "0"]
            : [];
      const option = Array.from(element.options).find((candidate) => {
        const candidateValue = normalize(candidate.value);
        const candidateText = normalize(candidate.textContent ?? "");
        return (
          candidateValue === expected ||
          candidateText === expected ||
          synonyms.includes(candidateValue) ||
          synonyms.includes(candidateText)
        );
      });
      if (!option) return false;
      selectedValue = option.value;
    }

    const prototype = element instanceof HTMLInputElement
      ? HTMLInputElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLTextAreaElement.prototype;
    const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (valueSetter) valueSetter.call(element, selectedValue);
    else element.value = selectedValue;
  }

  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  element.dispatchEvent(new Event("blur", { bubbles: true }));
  const previousBorder = element.style.getPropertyValue("border");
  const previousPriority = element.style.getPropertyPriority("border");
  // --ttaf-fill-accent from src/styles/tokens.css, mirrored for page context.
  const fillAccent = window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "#D0BCFF"
    : "#6750A4";
  element.style.setProperty("border", `2px solid ${fillAccent}`, "important");
  window.setTimeout(() => {
    if (previousBorder) {
      element.style.setProperty("border", previousBorder, previousPriority);
    } else {
      element.style.removeProperty("border");
    }
  }, 2000);
  return true;
}

async function fillRecord(record: Record<string, unknown>): Promise<number> {
  const fields: Array<{ key: string; aliases: string[]; value: string }> = [];
  const knownKeys = new Set<string>();
  const addField = (key: string, aliases: string[], value: unknown): void => {
    if (typeof value !== "string" || !value.trim() || knownKeys.has(key)) return;
    fields.push({ key, aliases, value });
    knownKeys.add(key);
  };
  const customFields = record.custom_fields;
  if (customFields && typeof customFields === "object" && !Array.isArray(customFields)) {
    for (const [key, value] of Object.entries(customFields as Record<string, unknown>)) {
      addField(key, [key], value);
    }
  }
  // Drop polluted status values saved by older captures (e.g. the
  // nationality "Bangladeshi" captured into `nid`): only real Yes/No
  // answers count, anything else behaves as "not set" so the
  // number-derived "Yes" below can still apply.
  const sourceRecord = { ...record };
  for (const statusKey of STATUS_KEYS) {
    const statusValue = sourceRecord[statusKey];
    if (
      typeof statusValue === "string" &&
      statusValue.trim() &&
      !["yes", "no", "y", "n", "true", "false", "1", "0"].includes(normalize(statusValue))
    ) {
      sourceRecord[statusKey] = "";
    }
  }
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    addField(field, aliases, sourceRecord[field]);
  }
  for (const [key, value] of Object.entries(record)) {
    if (
      key === "custom_fields" ||
      key === "id" ||
      key === "created_at" ||
      key === "photo"
    ) continue;
    if (!(key in FIELD_ALIASES)) addField(key, [key], value);
  }

  // A saved number implies "Yes" on its status select (NID / birth
  // registration / passport), even when that dropdown was left blank in
  // the editor — portals often reveal the number field only after "Yes".
  for (const [statusKey, numberKey] of [
    ["nid", "nid_no"],
    ["breg", "breg_no"],
    ["passport", "passport_no"],
  ] as const) {
    const numberValue = record[numberKey];
    if (typeof numberValue === "string" && numberValue.trim()) {
      addField(statusKey, FIELD_ALIASES[statusKey], "Yes");
    }
  }

  const filled = new Set<FormElement>();
  for (const [section, prefix] of [
    ["if_applicable_hsc", "hsc_"],
    ["if_applicable_gra", "gra_"],
    ["if_applicable_mas", "mas_"],
  ]) {
    const hasSectionData = Object.entries(record).some(
      ([key, value]) =>
        key.startsWith(prefix) && typeof value === "string" && value.trim(),
    );
    if (!hasSectionData) continue;
    const checkbox = document.querySelector<HTMLInputElement>(
      `input[type="checkbox"][name="${CSS.escape(section)}"]`,
    );
    if (checkbox && !checkbox.disabled && !checkbox.checked && setValue(checkbox, "1")) {
      filled.add(checkbox);
    }
  }

  const deadline = Date.now() + 6000;
  let idleRounds = 0;
  while (Date.now() < deadline && idleRounds < 3) {
    let madeProgress = false;
    let pendingSelects = 0;
    const elements = eligibleElements();

    for (const element of elements) {
      if (filled.has(element)) continue;
      let bestMatch: (typeof fields)[number] | undefined;
      let bestScore = 0;
      for (const field of fields) {
        const score = matchScore(element, field.aliases);
        if (score > bestScore) {
          bestScore = score;
          bestMatch = field;
        }
      }
      if (!bestMatch) continue;
      // The Nationality field is not in the record model — never target it.
      if (isNationalityElement(element)) continue;
      // Never type a Yes/No status into a number box, or a number into a
      // select — alias scoring alone can tie on labels like
      // "National ID Card Number" (status alias substring-matches it too).
      const isNumberField = NUMBER_KEYS.has(bestMatch.key);
      const isStatusField = STATUS_KEYS.has(bestMatch.key);
      // Never put non-date text into a date input (or non-numeric text
      // into a number input): the browser flags bad input and the portal
      // then fails submission with "cannot be parsed, or is out of range".
      if (
        element instanceof HTMLInputElement &&
        element.type === "date" &&
        !/^\d{4}-\d{2}-\d{2}$/.test(bestMatch.value.trim())
      ) {
        continue;
      }
      if (
        element instanceof HTMLInputElement &&
        element.type === "number" &&
        !/^-?\d+(\.\d+)?$/.test(bestMatch.value.trim())
      ) {
        continue;
      }
      if (element instanceof HTMLSelectElement && isNumberField) continue;
      if (
        isStatusField &&
        (element instanceof HTMLTextAreaElement ||
          (element instanceof HTMLInputElement &&
            ["text", "tel", "number", ""].includes(element.type)))
      ) {
        continue;
      }
      if (element instanceof HTMLInputElement && element.type === "radio" &&
        normalize(element.value) !== normalize(bestMatch.value)) {
        continue;
      }
      if (setValue(element, bestMatch.value)) {
        filled.add(element);
        madeProgress = true;
      } else if (element instanceof HTMLSelectElement) {
        pendingSelects += 1;
      }
    }

    if (madeProgress) idleRounds = 0;
    else if (pendingSelects === 0) idleRounds += 1;
    else idleRounds = 0;
    await new Promise((resolve) => window.setTimeout(resolve, 150));
  }
  return filled.size;
}

function elementValue(element: FormElement): string {
  if (element instanceof HTMLInputElement) {
    if (element.type === "checkbox") return element.checked ? "1" : "";
    if (element.type === "radio") return element.checked ? element.value : "";
    return element.value;
  }
  if (element instanceof HTMLSelectElement) {
    const option = element.selectedOptions[0];
    if (!option || !option.value) return "";
    const text = (option.textContent ?? "").trim();
    if (!text || PLACEHOLDER_OPTION.test(text)) return "";
    return text;
  }
  return element.value;
}

function customFieldKey(element: FormElement): string {
  const raw = (element.name || element.id || "").trim();
  if (!raw || raw.length < 3 || raw.length > 40) return "";
  if (/^(ctl\d+|__|aspnet)/i.test(raw)) return "";
  if (!/^[a-z][a-z0-9_.-]*$/i.test(raw)) return "";
  if (raw in FIELD_ALIASES) return "";
  return raw;
}

function captureForm(): CaptureResult {
  const record: Record<string, string> = {};
  const customFields: Record<string, string> = {};
  const elements = eligibleElements();

  for (const element of elements) {
    const value = elementValue(element).trim();
    if (!value) continue;
    // Never capture the Nationality field ("Bangladeshi") into the record.
    if (isNationalityElement(element)) continue;

    let bestKey = "";
    let bestScore = 0;
    for (const [key, aliases] of Object.entries(FIELD_ALIASES)) {
      const score = matchScore(element, aliases);
      if (score > bestScore) {
        bestScore = score;
        bestKey = key;
      }
    }

    // Type-guard the mapping the same way fill does: a Yes/No status only
    // comes from a select/radio/checkbox, a number only from a text-like
    // input. Mismatches fall through to custom fields instead of polluting
    // the record (e.g. "Bangladeshi" landing in `nid`).
    const isTextLike =
      element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLInputElement &&
        element.type !== "radio" &&
        element.type !== "checkbox");
    const compatible =
      !(STATUS_KEYS.has(bestKey) && isTextLike) &&
      !(NUMBER_KEYS.has(bestKey) && element instanceof HTMLSelectElement);
    if (bestKey && compatible && bestScore >= 100 && !(bestKey in record)) {
      record[bestKey] = value;
      continue;
    }

    const customKey = customFieldKey(element);
    if (customKey && !(customKey in customFields)) {
      customFields[customKey] = value;
    }
  }

  return {
    count: Object.keys(record).length + Object.keys(customFields).length,
    fields: Object.keys(record).length,
    record,
    customFields,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const typed = message as { type?: string; record?: Record<string, unknown> };
  if (typed.type === "AUTOFILL_RECORD" && typed.record) {
    void fillRecord(typed.record).then((count) => sendResponse({ count }));
    return true;
  }
  if (typed.type === "CAPTURE_FORM") {
    sendResponse(captureForm());
    return false;
  }
  return false;
});
