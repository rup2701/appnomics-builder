"use client";

import { useState } from "react";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground";

/** Where the frame starts: the site's home page, or one of its pages. Only paths on the same site; anything else is the home page. */
export function framePath(base: string, path: string): string {
  const root = base.replace(/\/+$/, "");
  const p = path.trim();
  if (!p || p === "/") return `${root}/`;
  return /^\/[\w\-/.#?=&%]*$/.test(p) && !p.startsWith("//") ? `${root}${p}` : `${root}/`;
}

/**
 * The live site, in a frame next to the chat (step 1 of live previews): the real site, clickable, at desktop or phone width.
 * The built sites send no headers that block framing. A private test behind a login shows its login page here.
 */
/** refreshKey: changes when a change is published, so the frame loads the site again on its own. */
export default function LiveSiteView({ url, siteName, refreshKey = 0 }: { url: string; siteName: string; refreshKey?: number }) {
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [path, setPath] = useState("/");
  const [typed, setTyped] = useState("/");
  const [reloads, setReloads] = useState(0);
  const host = url.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const src = framePath(url, path);
  const go = () => {
    const p = typed.startsWith("/") ? typed : `/${typed}`;
    setPath(p);
    setTyped(p);
    setReloads((n) => n + 1);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="live-site">
      <div className="flex flex-wrap items-center gap-2 border-b border-foreground/10 px-3 py-2">
        <form
          className="flex min-w-0 flex-1 basis-40 items-center overflow-hidden rounded-full bg-foreground/[0.05] pl-3 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            go();
          }}
        >
          {/* A long address shrinks with an ellipsis rather than running under the buttons; the whole address is in the tooltip. */}
          <span className="min-w-0 truncate text-foreground/60" title={`${host}${path}`}>{host}</span>
          <label className="sr-only" htmlFor="live-path">Page on {siteName}</label>
          <input
            id="live-path"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="w-20 min-w-[3.5rem] flex-1 bg-transparent py-1.5 pr-3 text-foreground outline-none"
            spellCheck={false}
          />
        </form>
        <button
          type="button"
          onClick={() => setReloads((n) => n + 1)}
          title="Reload"
          aria-label="Reload the site"
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-foreground/72 hover:bg-foreground/[0.06] hover:text-foreground ${focusRing}`}
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" />
          </svg>
        </button>
        <div role="group" aria-label="Width" className="inline-flex shrink-0 rounded-full bg-foreground/[0.06] p-0.5">
          {(["desktop", "phone"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={device === d}
              onClick={() => setDevice(d)}
              className={`rounded-full px-3 py-1 text-xs capitalize ${focusRing} ${device === d ? "bg-white shadow-sm" : "text-foreground/72"}`}
            >
              {d}
            </button>
          ))}
        </div>
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className={`shrink-0 whitespace-nowrap rounded-full border border-foreground/15 px-3 py-1 text-xs text-foreground/88 hover:border-foreground/50 ${focusRing}`}
        >
          Open in a new tab
        </a>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-foreground/[0.03]">
        <iframe
          key={`${src}#${reloads}#${refreshKey}`}
          src={src}
          title={`${siteName}, live`}
          className={`block h-full border-0 bg-white ${device === "phone" ? "mx-auto my-4 h-[calc(100%-2rem)] w-[390px] rounded-2xl shadow-sm ring-1 ring-foreground/10" : "w-full"}`}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
        />
      </div>
      <p className="border-t border-foreground/10 px-3 py-1.5 text-xs text-foreground/60">This is your live site. Links work inside it, and it reloads by itself when a change is published.</p>
    </div>
  );
}
