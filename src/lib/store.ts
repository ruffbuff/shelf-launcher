import { invoke } from "@tauri-apps/api/core";

/** Favorites and settings: the `shelf.*` keys, kept in shelf-data/settings.json. */
let values: Record<string, string> = {};
/** False when the file could not be read: it is then never written over. */
let writable = false;

const fromLocalStorage = () => {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith("shelf.")) out[k] = localStorage.getItem(k) as string;
  }
  return out;
};

// one save at a time: parallel calls may arrive out of order and leave an older snapshot on disk
let saving: Promise<unknown> = Promise.resolve();
const save = () => {
  if (!writable) return;
  saving = saving
    .then(() => invoke("save_settings", { json: JSON.stringify(values, null, 2) }))
    .catch((e) => console.error("save settings", e));
};

/** Must finish before the first render; the getters are synchronous. */
export async function loadStore() {
  try {
    const json = await invoke<string | null>("load_settings");
    writable = true;
    if (json === null) {
      // no file yet: carry over what older versions kept in the webview
      values = fromLocalStorage();
      save();
    } else {
      values = Object.fromEntries(
        Object.entries(JSON.parse(json) as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"),
      );
    }
  } catch (e) {
    console.error("load settings", e);
    values = fromLocalStorage();
  }
}

export const getItem = (key: string): string | null => values[key] ?? null;

export function setItem(key: string, value: string) {
  if (values[key] === value) return;
  values[key] = value;
  save();
}
