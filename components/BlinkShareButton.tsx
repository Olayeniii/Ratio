"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";
import Button from "@/components/ui/Button";
import { blinkActionUrl, dialToUrl } from "@/lib/blinks";

/**
 * Share as Blink — copies the dial.to link for one market's Solana
 * Action. The link unfurls into REKT / SURVIVE buttons wherever Blinks
 * are supported (X, Discord, Telegram). Open markets only — callers
 * render this only while the market is open.
 *
 * The action URL is built from the current origin, so the link always
 * points at the deployment the user is looking at. If the clipboard
 * write fails (insecure context, denied permission), the dial.to link
 * opens in a new tab instead so the share still happens.
 */
export default function BlinkShareButton({ marketId }: { marketId: string }) {
  const [copied, setCopied] = useState(false);

  const share = async () => {
    const url = dialToUrl(blinkActionUrl(window.location.origin, marketId));
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <Button size="sm" variant="secondary" onClick={() => void share()} aria-live="polite">
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-molten" aria-hidden /> Blink link copied
        </>
      ) : (
        <>
          <Share2 className="h-3.5 w-3.5" aria-hidden /> Share as Blink
        </>
      )}
    </Button>
  );
}
