"use client";

import { useRef } from "react";
import Link from "next/link";
import { useReducedMotion, useScroll } from "framer-motion";
import { ArrowDown, ArrowRight } from "lucide-react";

import { roles } from "@/config/roles";
import { ExplodedPitch3D } from "./exploded-pitch-3d";
import { SiteNav } from "./site-nav";

export function PitchSyncHero() {
  const reduceMotion = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);

  const { scrollYProgress } = useScroll({
    target: stageRef,
    offset: ["start start", "end end"],
  });

  function scrollToRoles() {
    document
      .getElementById("roles")
      ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  }

  return (
    <div className="bg-[var(--background)] text-[var(--text)]">
      <SiteNav />

      <main>
        {/* 3D Exploded Cricket Pitch Hero + Scroll Choreography */}
        <section
          id="pitch-showcase"
          ref={stageRef}
          aria-labelledby="hero-title"
          className="relative h-[260vh] bg-[#03211b] text-[var(--text-on-dark)] lg:h-[320vh]"
        >
          <div className="sticky top-[65px] flex min-h-[calc(100dvh-65px)] items-center overflow-x-clip">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_36%,rgba(244,42,65,0.12),transparent_24%),radial-gradient(circle_at_68%_46%,rgba(255,247,224,0.09),transparent_38%),linear-gradient(135deg,#03211b_0%,#063d32_52%,#005840_100%)]"
            />
            <div
              aria-hidden="true"
              className="pitch-grid pointer-events-none absolute inset-0 opacity-25"
            />

            <div className="relative z-10 mx-auto grid w-full max-w-[1280px] grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] items-center gap-6 px-6 py-6 lg:gap-10 lg:px-10 max-lg:grid-cols-1 max-lg:gap-4">
              {/* Left Column: Clean Editorial Headline & CTAs */}
              <div className="min-w-0 max-lg:order-2">
                <p className="mb-4 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.2em] text-white/75">
                  <span
                    aria-hidden="true"
                    className="h-px w-8 bg-[var(--bd-red)]"
                  />
                  Bangladesh Cricket Operations
                </p>

                <h1
                  id="hero-title"
                  className="heading-font text-[clamp(3rem,5.2vw,5.4rem)] font-semibold leading-[0.93] tracking-[-0.02em] text-[var(--text-on-dark)]"
                >
                  Cricket operations,
                  <br />
                  connected
                  <span aria-hidden="true" className="text-[var(--bd-red)]">
                    .
                  </span>
                </h1>

                <p className="mt-6 max-w-lg text-lg leading-8 text-white/78 max-sm:text-base max-sm:leading-7">
                  Performance, competition, administration and integrity, managed
                  from one unified platform.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-3.5">
                  <Link
                    href="/sign-in"
                    className="group inline-flex min-h-12 items-center gap-2 rounded-[11px] bg-[var(--text-on-dark)] px-6 text-sm font-semibold text-[var(--bd-green-darker)] shadow-[0_14px_34px_rgba(2,28,23,0.34)] transition-colors hover:bg-white"
                  >
                    Log in
                    <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </Link>
                  <Link
                    href="/guest"
                    className="inline-flex min-h-12 items-center rounded-[11px] border border-white/28 bg-white/8 px-6 text-sm font-semibold text-[var(--text-on-dark)] transition-colors hover:border-white/45 hover:bg-white/14"
                  >
                    View as guest
                  </Link>
                </div>

                <button
                  type="button"
                  onClick={scrollToRoles}
                  className="mt-10 inline-flex min-h-9 items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-white/65 transition-colors hover:text-white"
                >
                  Scroll to explore
                  <ArrowDown className="size-3.5" />
                </button>
              </div>

              {/* Right Column: Realistic 3D Exploded Cricket Pitch */}
              <div className="min-w-0 max-lg:order-1">
                <ExplodedPitch3D progress={scrollYProgress} />
              </div>
            </div>
          </div>
        </section>

        {/* Role Workspaces Section */}
        <section
          id="roles"
          aria-labelledby="roles-title"
          className="bg-[var(--background)] py-20"
        >
          <div className="mx-auto w-full max-w-[1280px] px-6 lg:px-10">
            <p className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.18em] text-[var(--bd-green)]">
              <span
                aria-hidden="true"
                className="h-px w-6 bg-[var(--bd-red)]"
              />
              Role workspaces
            </p>
            <h2
              id="roles-title"
              className="heading-font mt-3 text-4xl font-semibold tracking-[-0.015em] sm:text-5xl"
            >
              One sign in, a workspace for every role.
            </h2>

            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {roles.map((role) => {
                const Icon = role.icon;
                return (
                  <li
                    key={role.id}
                    className="flex items-start gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--bd-green-soft)] text-[var(--bd-green)]">
                      <Icon className="size-5" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold">{role.label}</h3>
                      <p className="mt-1 text-sm leading-6 text-[var(--text-muted)]">
                        {role.description}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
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
