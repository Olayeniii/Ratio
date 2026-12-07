import { describe, expect, it, vi } from "vitest";
import {
  readSidebarCollapsed,
  SIDEBAR_COLLAPSED_KEY,
  writeSidebarCollapsed,
} from "./sidebar";

function fakeStorage(initial: Record<string, string> = {}) {
  const store = { ...initial };
  return {
    getItem: vi.fn((k: string) => (k in store ? store[k] : null)),
    setItem: vi.fn((k: string, v: string) => {
      store[k] = v;
    }),
    removeItem: vi.fn((k: string) => {
      delete store[k];
    }),
    clear: vi.fn(() => {
      for (const k of Object.keys(store)) delete store[k];
    }),
    key: vi.fn((i: number) => Object.keys(store)[i] ?? null),
    get length() {
      return Object.keys(store).length;
    },
  };
}

describe("sidebar collapse persistence", () => {
  it("defaults to expanded when nothing is stored", () => {
    vi.stubGlobal("window", { localStorage: fakeStorage() });
    expect(readSidebarCollapsed()).toBe(false);
  });

  it("reads a stored collapsed state", () => {
    vi.stubGlobal("window", {
      localStorage: fakeStorage({ [SIDEBAR_COLLAPSED_KEY]: "1" }),
    });
    expect(readSidebarCollapsed()).toBe(true);
  });

  it("treats garbage as expanded", () => {
    vi.stubGlobal("window", {
      localStorage: fakeStorage({ [SIDEBAR_COLLAPSED_KEY]: "banana" }),
    });
    expect(readSidebarCollapsed()).toBe(false);
  });

  it("returns expanded when storage throws", () => {
    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("denied");
      },
    });
    expect(readSidebarCollapsed()).toBe(false);
    expect(() => writeSidebarCollapsed(true)).not.toThrow();
  });

  it("writes 1/0 and round-trips", () => {
    const storage = fakeStorage();
    vi.stubGlobal("window", { localStorage: storage });
    writeSidebarCollapsed(true);
    expect(storage.setItem).toHaveBeenCalledWith(SIDEBAR_COLLAPSED_KEY, "1");
    expect(readSidebarCollapsed()).toBe(true);
    writeSidebarCollapsed(false);
    expect(storage.setItem).toHaveBeenCalledWith(SIDEBAR_COLLAPSED_KEY, "0");
    expect(readSidebarCollapsed()).toBe(false);
  });
});
