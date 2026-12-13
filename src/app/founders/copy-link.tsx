"use client";

import { useState } from "react";

/** Copies a proposal's address, so it never has to be typed again. */
export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard?.writeText(url).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {})}
      className="rounded-lg border border-foreground/15 px-2.5 py-1 text-xs text-foreground/70 hover:text-foreground"
    >
      {done ? "Copied" : "Copy link"}
    </button>
  );
}
