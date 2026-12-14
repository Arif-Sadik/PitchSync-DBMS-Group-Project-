import type { Metadata } from "next";
import Link from "next/link";
import { Eye, Lock } from "lucide-react";

import { EnterGuestButton } from "@/features/landing/enter-guest-button";
import { PublicPage } from "@/features/landing/public-page";

export const metadata: Metadata = { title: "View as guest" };

const canDo = [
  "Browse players, teams, tournaments and matches",
  "Open career and match performance records",
  "Read integrity complaints, cases and the rulebook",
  "Open integrity reports",
];

const cannotDo = [
  "Create, edit or delete any record",
  "Register players or open cases",
  "Assign investigators or review findings",
  "See account or profile pages",
];

export default function GuestPage() {
  return (
    <PublicPage
      eyebrow="Guest access"
      title="Look around without an account."
      intro="Guest mode opens the real PitchSync records for viewing only. Every change is blocked on the server, not just hidden in the interface."
    >
      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6" aria-labelledby="can-title">
          <h2 id="can-title" className="heading-font flex items-center gap-2 text-3xl font-semibold">
            <Eye className="size-6 text-[var(--bd-green)]" />
            What you can do
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm leading-6 text-[var(--text-muted)]">
            {canDo.map((item) => (
              <li key={item} className="flex gap-2.5">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--bd-green)]" />
                {item}
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6" aria-labelledby="cannot-title">
          <h2 id="cannot-title" className="heading-font flex items-center gap-2 text-3xl font-semibold">
            <Lock className="size-6 text-[var(--bd-red-deep)]" />
            What is blocked
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm leading-6 text-[var(--text-muted)]">
            {cannotDo.map((item) => (
              <li key={item} className="flex gap-2.5">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--bd-red-deep)]" />
                {item}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="mt-10 flex flex-wrap items-start gap-4">
        <EnterGuestButton className="inline-flex min-h-12 items-center gap-2 rounded-[11px] bg-[var(--bd-green)] px-6 text-sm font-semibold text-white transition-colors hover:bg-[var(--bd-green-hover)] disabled:opacity-60" />
        <Link
          href="/sign-in"
          className="inline-flex min-h-12 items-center rounded-[11px] border border-[var(--border-strong)] bg-white px-6 text-sm font-semibold transition-colors hover:bg-[var(--surface)]"
        >
          Log in instead
        </Link>
      </div>
    </PublicPage>
  );
}
