/**
 * Client-side claim helper for the connected-wallet "Get mUSDC" button.
 * POSTs to the server proxy (/api/faucet), never to the faucet directly.
 * The result carries the faucet's own message on failure — the caller
 * shows it verbatim and never invents a success.
 */
export type ClaimResult =
  | { ok: true; amountUsdc: number; solTopUpLamports?: number }
  | { ok: false; error: string; status: number };

export async function claimMusdc(
  wallet: string,
  fetchFn: typeof fetch = fetch,
): Promise<ClaimResult> {
  let res: Response;
  try {
    res = await fetchFn("/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet }),
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Network error — try again.", status: 0 };
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error =
      typeof (body as { error?: unknown } | null)?.error === "string"
        ? (body as { error: string }).error
        : `Faucet claim failed (${res.status}).`;
    return { ok: false, error, status: res.status };
  }
  const amountUsdc =
    typeof (body as { amountUsdc?: unknown } | null)?.amountUsdc === "number"
      ? (body as { amountUsdc: number }).amountUsdc
      : 10;
  const solTopUpLamports =
    typeof (body as { solTopUpLamports?: unknown } | null)?.solTopUpLamports === "number"
      ? (body as { solTopUpLamports: number }).solTopUpLamports
      : undefined;
  return { ok: true, amountUsdc, solTopUpLamports };
}
