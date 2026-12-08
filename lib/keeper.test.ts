import { describe, expect, it } from "vitest";
import { evaluateKeeper, evaluateWindowKeeper } from "./keeper";

const deadline = new Date("2026-12-11T20:00:00Z");
const after = new Date("2026-12-11T20:05:00Z");
const path = (low: number, high: number, complete = true) => ({ low, high, complete, source: "pyth-pro-history-1m" });

describe("keeper — symbol in the reason strings", () => {
  it("evaluateKeeper names the market's symbol (BTC), not SOL", () => {
    const d = evaluateKeeper({
      now: after,
      deadline,
      liquidation: 40000,
      side: "long",
      price: 39000,
      priceSource: "pyth-push-devnet",
      priceAgeSecs: 5,
      symbol: "BTC",
    });
    expect(d.winner).toBe("yes");
    expect(d.reason).toMatch(/^BTC\/USD \$39000\.00 <= liquidation \$40000\.00/);
    expect(d.reason).not.toMatch(/SOL/);
  });

  it("evaluateKeeper names the market's symbol (ETH) on SURVIVE", () => {
    const d = evaluateKeeper({
      now: after,
      deadline,
      liquidation: 1200,
      side: "long",
      price: 1441,
      priceSource: "pyth-push-devnet",
      priceAgeSecs: 5,
      symbol: "ETH",
    });
    expect(d.winner).toBe("no");
    expect(d.reason).toMatch(/^ETH\/USD \$1441\.00 did not reach liquidation \$1200\.00/);
    expect(d.reason).not.toMatch(/SOL/);
  });

  it("evaluateKeeper defaults to SOL when no symbol is given", () => {
    const d = evaluateKeeper({
      now: after,
      deadline,
      liquidation: 165,
      side: "long",
      price: 120,
      priceSource: "pyth-push-devnet",
      priceAgeSecs: 5,
    });
    expect(d.winner).toBe("yes");
    expect(d.reason).toMatch(/^SOL\/USD/);
  });

  it("evaluateWindowKeeper names the market's symbol (BTC) on a window touch", () => {
    const d = evaluateWindowKeeper({
      now: after,
      deadline,
      liquidation: 40000,
      side: "long",
      symbol: "BTC",
      path: path(39500, 48000),
    });
    expect(d.winner).toBe("yes");
    expect(d.reason).toMatch(/^BTC\/USD window low \$39500\.00 <= liquidation \$40000\.00/);
    expect(d.reason).not.toMatch(/SOL/);
  });

  it("evaluateWindowKeeper names the market's symbol (ETH) on SURVIVE", () => {
    const d = evaluateWindowKeeper({
      now: after,
      deadline,
      liquidation: 1200,
      side: "long",
      symbol: "ETH",
      path: path(1400, 1500),
    });
    expect(d.winner).toBe("no");
    expect(d.reason).toMatch(/^ETH\/USD never reached liquidation \$1200\.00/);
  });

  it("evaluateWindowKeeper defaults to SOL when no symbol is given", () => {
    const d = evaluateWindowKeeper({
      now: after,
      deadline,
      liquidation: 165,
      side: "long",
      path: path(170, 190),
    });
    expect(d.winner).toBe("no");
    expect(d.reason).toMatch(/^SOL\/USD never reached liquidation/);
  });
});
