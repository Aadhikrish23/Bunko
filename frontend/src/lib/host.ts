// What Bunko's screens need to know about where they are running. Standalone, these defaults stand; the Hina
// plugin (hina/plugin.tsx) changes them before anything renders.

export interface Host {
  /** True inside Hina, which signs people in and does not offer every standalone feature. */
  hosted: boolean;
  /** The API to call, when it is not the standalone server's. */
  apiBaseUrl: string | null;
  /** How requests are sent. Hina's adds its sign-in. */
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Where dialogs and measuring elements go, and what carries the theme. */
  root: HTMLElement | null;
}

export const host: Host = {
  hosted: false,
  apiBaseUrl: null,
  fetch: (url, init) => fetch(url, init),
  root: null,
};

export const overlayRoot = (): HTMLElement => host.root ?? document.body;
export const themeRoot = (): HTMLElement => host.root ?? document.documentElement;
