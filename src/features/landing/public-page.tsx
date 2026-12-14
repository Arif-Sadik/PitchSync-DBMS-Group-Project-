import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { SiteNav } from "./site-nav";

type PublicPageProps = {
  eyebrow: string;
  title: string;
  intro: string;
  children: React.ReactNode;
};

export function PublicPage({ eyebrow, title, intro, children }: PublicPageProps) {
  return (
    <div className="min-h-dvh bg-[var(--background)] text-[var(--text)]">
      <SiteNav />
      <main>
        <section className="bg-[linear-gradient(125deg,#042c25_0%,#063d32_55%,#005840_100%)] text-[var(--text-on-dark)]">
          <div className="mx-auto w-full max-w-[1280px] px-6 py-14 lg:px-10 lg:py-20">
            <p className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.2em] text-white/75">
              <span aria-hidden="true" className="h-px w-8 bg-[var(--bd-red)]" />
              {eyebrow}
            </p>
            <h1 className="heading-font mt-4 text-[clamp(2.8rem,6vw,4.6rem)] font-semibold leading-[0.95] tracking-[-0.02em]">
              {title}
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-8 text-white/78 max-sm:text-base max-sm:leading-7">
              {intro}
            </p>
          </div>
        </section>

        <div className="mx-auto w-full max-w-[1280px] px-6 py-14 lg:px-10">
          {children}
        </div>
      </main>

      <footer className="bg-[var(--bd-green-darker)] text-[var(--text-on-dark)]">
        <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 py-8 lg:px-10">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-white/70">
            PitchSync · Performance · Competition · Integrity
          </p>
          <Link
            href="/sign-in"
            className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-[var(--bd-red-deep)] px-4 text-xs font-semibold uppercase tracking-[0.08em] text-white transition-colors hover:bg-[var(--danger)]"
          >
            Log in
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </footer>
    </div>
  );
}
