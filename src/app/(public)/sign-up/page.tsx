import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { roles } from "@/config/roles";
import { PublicPage } from "@/features/landing/public-page";

export const metadata: Metadata = { title: "Sign Up" };

export default function SignUpPage() {
  return (
    <PublicPage
      eyebrow="Sign Up"
      title="Accounts are issued by administrators."
      intro="PitchSync does not offer open self-registration. Each account is linked to a registered person and assigned one role, so access always matches a real responsibility."
    >
      <div className="grid gap-10 lg:grid-cols-[1fr_1fr]">
        <div>
          <h2 className="heading-font text-3xl font-semibold">How to get access</h2>
          <ol className="mt-5 space-y-4 text-sm leading-6 text-[var(--text-muted)]">
            <li className="flex gap-3">
              <span className="font-mono font-bold text-[var(--bd-red-deep)]">01</span>
              Ask a Super Administrator or Cricket Board Administrator to create your account and role.
            </li>
            <li className="flex gap-3">
              <span className="font-mono font-bold text-[var(--bd-red-deep)]">02</span>
              Receive your username and password from them.
            </li>
            <li className="flex gap-3">
              <span className="font-mono font-bold text-[var(--bd-red-deep)]">03</span>
              Log in. Your workspace opens automatically for your role.
            </li>
          </ol>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/sign-in"
              className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-[var(--bd-green)] px-5 text-sm font-semibold text-white transition-colors hover:bg-[var(--bd-green-hover)]"
            >
              I already have an account
              <ArrowRight className="size-4" />
            </Link>
            <Link
              href="/guest"
              className="inline-flex min-h-11 items-center rounded-[10px] border border-[var(--border-strong)] bg-white px-5 text-sm font-semibold transition-colors hover:bg-[var(--surface)]"
            >
              View as guest
            </Link>
          </div>
        </div>

        <div>
          <h2 className="heading-font text-3xl font-semibold">Available roles</h2>
          <ul className="mt-5 grid gap-3">
            {roles.map((role) => (
              <li
                key={role.id}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-3.5"
              >
                <p className="text-sm font-semibold">{role.label}</p>
                <p className="mt-0.5 text-sm text-[var(--text-muted)]">{role.description}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </PublicPage>
  );
}
