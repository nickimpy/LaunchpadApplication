"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The switch between the Outreach Hub and the rest of the admin. One button in the header on every admin page:
// "Outreach Hub" from anywhere else, "Back to admin" once you are inside the hub. The Outreach tab in the nav stays too.
export function OutreachHubSwitch() {
  const inHub = usePathname().startsWith("/admin/outreach");
  return inHub ? (
    <Link
      href="/admin"
      className="rounded-md border border-green-dark bg-white px-3 py-1 text-xs font-bold text-green-dark hover:bg-green-tint3
        focus:outline-none focus-visible:ring-2 focus-visible:ring-green-dark"
    >
      ← Back to admin
    </Link>
  ) : (
    <Link
      href="/admin/outreach"
      className="rounded-md bg-green-dark px-3 py-1 text-xs font-bold text-white hover:brightness-110
        focus:outline-none focus-visible:ring-2 focus-visible:ring-green-dark focus-visible:ring-offset-2"
    >
      Outreach Hub →
    </Link>
  );
}
