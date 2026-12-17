"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export type KeyItem = { code: string; name: string; means: string; action: string; count: number; href: string; active: boolean };

// The Students segment key as a small popup card: one row per segment, each a link that filters the table to it.
// Closes on Escape, on a click outside, or when a row is picked. The button says how many segments are showing.
export function SegmentKey({ items, allHref, allCount, allActive }: { items: KeyItem[]; allHref: string; allCount: number; allActive: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    const onClick = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onClick); };
  }, [open]);

  const row = "block w-full px-3 py-2 text-left hover:bg-grey-tint4";
  return (
    <div ref={box} className="relative inline-block">
      <button
        ref={button} type="button" aria-expanded={open} aria-controls="segment-key" onClick={() => setOpen((o) => !o)}
        className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark hover:bg-grey-tint4 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-dark"
      >
        What these mean {open ? "▴" : "▾"}
      </button>
      {open && (
        <div id="segment-key" role="region" aria-label="What each group means" className="absolute left-0 z-20 mt-2 w-[26rem] max-w-[90vw] rounded-lg border border-grey-tint1 bg-white shadow-lg">
          <ul className="divide-y divide-grey-tint3">
            <li>
              <Link href={allHref} onClick={() => setOpen(false)} className={`${row} ${allActive ? "bg-teal-tint3/40" : ""}`}>
                <span className="font-bold">All</span> <span className="text-xs">({allCount})</span>
              </Link>
            </li>
            {items.map((i) => (
              <li key={i.code}>
                <Link href={i.href} onClick={() => setOpen(false)} aria-current={i.active ? "true" : undefined} className={`${row} ${i.active ? "bg-teal-tint3/40" : ""}`}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span><span className="block font-bold">{i.name}</span><span className="block text-base">{i.means}</span></span>
                    <span className="text-xs font-bold">{i.count}</span>
                  </span>
                  <span className="block text-xs">{i.action}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
