import type { Metadata } from "next";

import { PublicPage } from "@/features/landing/public-page";

export const metadata: Metadata = { title: "About" };

const facts = [
  { label: "Database", value: "Oracle Database 19c" },
  { label: "Application", value: "Next.js App Router, React, TypeScript" },
  { label: "Data access", value: "Server-only oracledb with bind variables" },
  { label: "Access control", value: "Signed HttpOnly session, six roles" },
];

const team = [
  "Md. Arif Sadik Molla",
  "Nitun Kundu Swapnil",
  "Faisal Ahmed Saad",
  "Safatul Jannat Shupti",
];

export default function AboutPage() {
  return (
    <PublicPage
      eyebrow="About PitchSync"
      title="Built to keep cricket records in order."
      intro="PitchSync is a cricket administration, performance, competition and integrity-management platform, built as an academic database systems project."
    >
      <div className="grid gap-10 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-5 text-base leading-7 text-[var(--text-muted)]">
          <p>
            It brings players, teams, tournaments, matches, career statistics
            and integrity cases into a single relational database. The browser
            never talks to Oracle directly. Every request passes through an
            authenticated server route that checks the user&apos;s role first.
          </p>
          <p>
            Integrity work follows a strict workflow: a complaint becomes a
            case, an eligible investigator is assigned, rulebook clauses and
            evidence are attached, and findings are reviewed by a manager.
          </p>
        </div>

        <dl className="grid gap-3">
          {facts.map((fact) => (
            <div
              key={fact.label}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4"
            >
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                {fact.label}
              </dt>
              <dd className="mt-1 text-sm font-semibold">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <section aria-labelledby="team-title" className="mt-14 border-t border-[var(--border)] pt-10">
        <h2 id="team-title" className="heading-font text-3xl font-semibold">
          Developed by
        </h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {team.map((name) => (
            <li
              key={name}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-sm font-semibold"
            >
              {name}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-[var(--text-muted)]">
          CSE Level-3, Military Institute of Science and Technology (MIST).
        </p>
      </section>
    </PublicPage>
  );
}
