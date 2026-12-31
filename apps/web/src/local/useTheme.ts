import { useSyncExternalStore } from 'react';

const key = 'disfap-chat-theme';
const event = 'sdbx-theme-change';

function readTheme() {
  const saved = localStorage.getItem(key);
  return saved ? saved === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function subscribe(update: () => void) {
  window.addEventListener(event, update);
  window.addEventListener('storage', update);
  return () => {
    window.removeEventListener(event, update);
    window.removeEventListener('storage', update);
  };
}

export function useTheme() {
  const dark = useSyncExternalStore(subscribe, readTheme);
  function switchTheme() {
    localStorage.setItem(key, dark ? 'light' : 'dark');
    window.dispatchEvent(new Event(event));
  }
  return { dark, switchTheme };
}
