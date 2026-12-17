import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getAdminUser, hasStudentRecord } from "@/utils/admin";
import { logout } from "@/app/(portal)/profile/actions";
import { AdminAreaBand, AdminNav, OutreachSubNav } from "@/components/admin/admin-nav";
import { OutreachHubSwitch } from "@/components/admin/outreach-hub-switch";

// Auth gate lives HERE (server layout), matching (auth)/ and (portal)/.
// src/proxy.ts only refreshes the session cookie — never gate routes there.
export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const admin = await getAdminUser();
  // Anyone who isn't an active admin is bounced out. We deliberately never say
  // "you're not an admin" — that would confirm the dashboard exists to anyone
  // who guesses the URL. Signed-in non-staff go straight to their own portal
  // rather than via /login, which would only bounce them there anyway and
  // makes the app look broken while testing.
  if (!admin) {
    const supabase = createClient(await cookies());
    const {
      data: { user },
    } = await supabase.auth.getUser();
    redirect(user ? "/portal" : "/login");
  }

  const alsoStudent = await hasStudentRecord(admin.id);

  return (
    <div className="flex min-h-screen flex-col bg-grey-tint4">
      <a
        href="#admin-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3
          focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-3
          focus:text-base focus:font-bold focus:text-teal-dark"
      >
        Skip to content
      </a>

      <header className="bg-white px-6 pt-3">
        <div className="flex w-full flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-6">
            <Link href="/admin" className="pb-3" aria-label="Launchpad admin home">
              <Image
                src="/brand/launchpad-logo-main-color.svg"
                alt="Launchpad Philly"
                width={140}
                height={42}
                priority
              />
            </Link>
            <AdminNav isSuperAdmin={admin.isSuperAdmin} />
          </div>

          <div className="flex items-center gap-3 pb-3">
            <span className="text-xs">
              {admin.displayName}
              {admin.isSuperAdmin && (
                <span className="ml-1 rounded-full bg-teal-tint3 px-3 py-1 text-xs font-bold text-teal-dark">
                  Super admin
                </span>
              )}
            </span>
            {/* Staff emails are shared with students here, so one person can
                hold both roles — link across rather than locking either out. */}
            {alsoStudent && (
              <Link className="text-xs text-teal-dark underline" href="/portal">
                My application
              </Link>
            )}
            <form action={logout}>
              <button
                type="submit"
                className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs
                  font-bold text-teal-dark hover:bg-grey-tint4 focus:outline-none
                  focus-visible:ring-2 focus-visible:ring-teal-dark"
              >
                Log out
              </button>
            </form>
            <OutreachHubSwitch />
          </div>
        </div>
      </header>
      <AdminAreaBand />
      <OutreachSubNav />

      <main id="admin-content" className="mx-auto w-full max-w-7xl flex-1 px-6 py-9">
        {children}
      </main>
    </div>
  );
}
