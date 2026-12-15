import { SiteNav } from "./site-nav";
import { SiteFooter } from "./site-footer";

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

      <SiteFooter />
    </div>
  );
}
