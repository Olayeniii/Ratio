/**
 * Sidebar collapse — persisted choice, read once on mount.
 *
 * The sidebar renders expanded on the server (and on first paint) and the
 * stored state is applied in an effect, so there is no hydration mismatch.
 * The helpers are storage-safe: they return the default when there is no
 * window/localStorage or the stored value is garbage.
 */

export const SIDEBAR_COLLAPSED_KEY = "ratio:sidebar-collapsed";

export function readSidebarCollapsed(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    const raw = window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
    return raw === "1" || raw === "true";
  } catch {
    return false;
  }
}

export function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // Storage unavailable (private mode, quota) — the toggle still works
    // for this session; the choice just does not persist.
  }
}
