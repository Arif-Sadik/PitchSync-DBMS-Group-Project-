import { SignInForm } from "@/features/auth/sign-in-form";
import { HeroBackdrop } from "@/features/landing/hero-backdrop";
import { SiteNav } from "@/features/landing/site-nav";
import { SignInHero } from "@/features/landing/sign-in-hero";

export default function SignInPage() {
  return (
    <div className="bg-[var(--bd-green-darker)]">
      <SiteNav />
      <main>
        <HeroBackdrop className="min-h-[calc(100dvh-65px)]">
          <div className="mx-auto grid min-h-[calc(100dvh-65px)] w-full max-w-[1280px] grid-cols-[minmax(0,1fr)_minmax(400px,480px)] items-center gap-16 px-6 py-10 lg:px-10 max-lg:grid-cols-[minmax(0,1fr)_minmax(360px,430px)] max-lg:gap-10 max-md:grid-cols-1 max-md:py-8">
            <SignInHero />

            <section className="w-full min-w-0 max-w-full rounded-[20px] border border-white/35 bg-[rgba(251,248,240,.90)] p-8 text-[var(--text)] shadow-[0_24px_80px_rgba(2,28,23,.28)] backdrop-blur-[24px] max-md:p-6">
              <div className="mb-7 h-1 w-10 rounded-full bg-[var(--bd-red)]" />
              <h2 className="heading-font text-4xl font-semibold tracking-[-0.01em]">
                Welcome back
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                Sign in to access your workspace.
              </p>
              <SignInForm />
            </section>
          </div>
        </HeroBackdrop>
      </main>
    </div>
  );
}
