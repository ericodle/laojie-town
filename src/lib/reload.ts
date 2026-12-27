import { useEffect, useState } from 'preact/hooks';

/** Installed apps have no reload button of their own, so the town brings one. */

const BACK = 'laojie:back';

/** Loads the page again, and with it any new version. Give the place they are in to bring them back there. */
export function reload(place: string | null): void {
  try { if (place) sessionStorage.setItem(BACK, place); else sessionStorage.removeItem(BACK); } catch { /* They'll land on the home screen instead. */ }
  location.reload();
}

/** Where a reload should bring them back to. It only answers once. */
export function returning(): string | null {
  try {
    const place = sessionStorage.getItem(BACK);
    sessionStorage.removeItem(BACK);
    return place;
  } catch { return null; }
}

const EVERY_MS = 15 * 60000, REST_MS = 60000;

/** Whether the town has been updated since this page was loaded. Looked up on coming back to the app, and now and then. */
export function useNewVersion(): boolean {
  const [found, setFound] = useState(false);
  useEffect(() => {
    // Every build gives its script a new name, so a page that no longer mentions ours is a newer one.
    const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
    if (!mine || found) return;
    const { pathname } = new URL(mine.src);
    let last = Date.now();
    const look = async () => {
      if (document.hidden || Date.now() - last < REST_MS) return;
      last = Date.now();
      const res = await fetch('/', { cache: 'no-cache' }).catch(() => null);
      const page = res?.ok ? await res.text().catch(() => '') : '';
      if (page.includes('/assets/') && !page.includes(pathname)) setFound(true);
    };
    const check = () => void look(), every = setInterval(check, EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(every); document.removeEventListener('visibilitychange', check); };
  }, [found]);
  return found;
}
