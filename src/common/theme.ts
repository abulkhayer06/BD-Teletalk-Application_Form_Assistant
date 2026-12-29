import {
  getSettings,
  saveSettings,
  type ThemePreference,
} from "../utils/localStore";

export type { ThemePreference };

const SETTINGS_KEY = "autofill_settings";

/** Pin the theme on <html>; "system" removes the pin so the OS decides live. */
export function applyTheme(preference: ThemePreference): void {
  if (preference === "system") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.dataset.theme = preference;
  }
}

/** The theme actually on screen, resolving "system" against the OS setting. */
export function resolvedTheme(preference: ThemePreference): "light" | "dark" {
  if (preference === "light" || preference === "dark") return preference;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export async function loadTheme(): Promise<ThemePreference> {
  const settings = await getSettings();
  applyTheme(settings.theme);
  return settings.theme;
}

export async function storeTheme(preference: ThemePreference): Promise<void> {
  applyTheme(preference);
  await saveSettings({ theme: preference });
}

/**
 * Re-apply the theme when the other surface (popup / Data Manager) changes
 * it, so both update immediately (DESIGN.md §9). Returns nothing.
 */
export function watchTheme(onChange?: (preference: ThemePreference) => void): void {
  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    const next = changes[SETTINGS_KEY]?.newValue;
    if (!next || typeof next !== "object" || Array.isArray(next)) return;
    const theme = (next as { theme?: unknown }).theme;
    if (theme === "light" || theme === "dark" || theme === "system") {
      applyTheme(theme);
      onChange?.(theme);
    }
    });
  } catch {
    // Not running as an extension page — theme watching is a no-op.
  }
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", () => {
      void loadTheme().then((preference) => onChange?.(preference)).catch(() => undefined);
    });
}
