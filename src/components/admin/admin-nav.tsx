"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The Outreach Hub is not a tab here: it opens from the "Outreach Hub" button at the far right of the header, and its own pages
// show in the slim bar (OutreachSubNav) once you are inside it. Keeping it out of the tabs keeps the banner small.
//
// The admin header's three areas, shown as tabs so it's always clear which
// program you're working in: Foundations (teal), LiftOff (orange), and the
// staff-wide Admin pages (grey). Colour is never the only cue — each tab has
// a visible name and the current one is marked aria-current.

type Area = "foundations" | "liftoff" | "outreach" | "admin";

const AREAS: {
  key: Area;
  label: string;
  links: { href: string; label: string; superOnly?: boolean }[];
  tab: string;
  activeTab: string;
  band: string;
}[] = [
  {
    key: "foundations",
    label: "Foundations",
    links: [
      { href: "/admin", label: "Dashboard" },
      { href: "/admin/applicants", label: "Applicants" },
    ],
    tab: "bg-teal-tint3/30 hover:bg-teal-tint3/60",
    activeTab: "bg-teal-tint3 border-teal-dark",
    band: "bg-teal-dark",
  },
  {
    key: "liftoff",
    label: "LiftOff",
    links: [{ href: "/admin/liftoff", label: "Applications" }],
    tab: "bg-orange-tint3/30 hover:bg-orange-tint3/60",
    activeTab: "bg-orange-tint3 border-orange-dark",
    band: "bg-orange",
  },
  {
    key: "outreach",
    label: "Outreach",
    links: [
      { href: "/admin/outreach", label: "Partners" },
      { href: "/admin/outreach/students", label: "Students" },
      { href: "/admin/outreach/schedule", label: "Schedule" },
      { href: "/admin/outreach/mail-merge", label: "Mail merge" },
      { href: "/admin/outreach/queue", label: "Queue" },
      { href: "/admin/outreach/templates", label: "Templates" },
    ],
    tab: "bg-green-tint3/30 hover:bg-green-tint3/60",
    activeTab: "bg-green-tint3 border-green-dark",
    band: "bg-green",
  },
  {
    key: "admin",
    label: "Admin",
    links: [
      { href: "/admin/settings", label: "Settings" },
      { href: "/admin/staff", label: "Staff", superOnly: true },
    ],
    tab: "bg-grey-tint3/40 hover:bg-grey-tint3/70",
    activeTab: "bg-grey-tint3 border-grey",
    band: "bg-grey",
  },
];

function areaOf(path: string): Area {
  if (path.startsWith("/admin/liftoff")) return "liftoff";
  if (path.startsWith("/admin/outreach")) return "outreach";
  if (path.startsWith("/admin/settings") || path.startsWith("/admin/staff")) return "admin";
  return "foundations"; // dashboard, applicants, documents, duplicates
}

function linkActive(path: string, href: string) {
  if (href === "/admin") return path === "/admin";
  // Partners lives at /admin/outreach and has sub-pages; the other Outreach pages are their own links.
  if (href === "/admin/outreach") return path === href || path.startsWith(`${href}/partners`);
  return path === href || path.startsWith(`${href}/`);
}

export function AdminNav({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const path = usePathname();
  const current = areaOf(path);
  return (
    <nav aria-label="Admin sections" className="flex flex-wrap items-end gap-1">
      {AREAS.filter((a) => a.key !== "outreach").map((area) => {
        const active = area.key === current;
        const links = area.links.filter((l) => !l.superOnly || isSuperAdmin);
        return (
          <div
            key={area.key}
            className={`rounded-t-lg border-b-4 px-3 pb-2 pt-1 ${
              active ? area.activeTab : `border-transparent ${area.tab}`
            }`}
          >
            <span className="block text-xs font-bold uppercase tracking-wide text-grey">{area.label}</span>
            <span className="flex gap-3">
              {links.map((l) => {
                const on = linkActive(path, l.href);
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    aria-current={on ? "page" : undefined}
                    className={`font-bold text-teal-dark hover:underline ${on ? "underline decoration-2 underline-offset-4" : ""}`}
                  >
                    {l.label}
                  </Link>
                );
              })}
            </span>
          </div>
        );
      })}
    </nav>
  );
}

/** Thin coloured band under the header in the current area's colour. */
export function AdminAreaBand() {
  const current = areaOf(usePathname());
  const area = AREAS.find((a) => a.key === current)!;
  return <div aria-hidden="true" className={`h-1 ${area.band}`} />;
}

/**
 * The Outreach Hub's own pages as a slim bar under the header. Only shows inside the hub; the header button
 * ("Outreach Hub →") is the way in, so the top banner stays as small as it was.
 */
export function OutreachSubNav() {
  const path = usePathname();
  if (areaOf(path) !== "outreach") return null;
  const area = AREAS.find((a) => a.key === "outreach")!;
  return (
    <nav aria-label="Outreach Hub pages" className="border-b border-green-tint2 bg-green-tint3/40 px-6">
      <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-1 py-2">
        <span className="text-xs font-bold uppercase tracking-wide text-green-dark">Outreach Hub</span>
        {area.links.map((l) => {
          const on = linkActive(path, l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={on ? "page" : undefined}
              className={`text-xs font-bold text-green-dark hover:underline ${on ? "underline decoration-2 underline-offset-4" : ""}`}
            >
              {l.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
