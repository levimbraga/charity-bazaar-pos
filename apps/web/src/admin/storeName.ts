// The bazaar's name in the panel's own frame. The panel remembers the last name the
// server gave, so the sign-in screen (which cannot ask the server) shows it too.
import { DEFAULT_STORE_NAME } from '@charity-bazaar-pos/domain/sync';
import { useEffect, useState } from 'react';

const KEY = 'painel.storeName';
const CHANGED = 'painel:store-name';

export function rememberedStoreName(): string {
  try {
    return localStorage.getItem(KEY) || DEFAULT_STORE_NAME;
  } catch {
    return DEFAULT_STORE_NAME;
  }
}

export function rememberStoreName(name: string): void {
  try {
    localStorage.setItem(KEY, name);
  } catch {
    // Private browsing: the default name is shown instead.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** The remembered name, kept up to date when the panel saves or reads the settings. */
export function useRememberedStoreName(): string {
  const [name, setName] = useState(rememberedStoreName);
  useEffect(() => {
    const update = () => setName(rememberedStoreName());
    window.addEventListener(CHANGED, update);
    return () => window.removeEventListener(CHANGED, update);
  }, []);
  return name;
}
