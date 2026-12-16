"use client";

import { useRef } from "react";
import Link from "next/link";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { ArrowDown, ArrowRight } from "lucide-react";

import { ExplodedPitch3D } from "./exploded-pitch-3d";
import { SiteNav } from "./site-nav";
import { PublicStory } from "./public-story";
import { SiteFooter } from "./site-footer";

export function PitchSyncHero() {
  const reduceMotion = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);

  const { scrollYProgress } = useScroll({
    target: stageRef,
    offset: ["start start", "end end"],
  });
  const textOpacity = useTransform(scrollYProgress, [0, 0.45, 1], [1, 1, 0.15]);
  const textY = useTransform(scrollYProgress, [0, 1], [0, -65]);
  const stadiumY = useTransform(scrollYProgress, [0, 1], [0, -25]);
  const stadiumScale = useTransform(scrollYProgress, [0, 0.3, 0.8, 1], [1, 1.08, 2.1, 2.7]);
  const stadiumOpacity = useTransform(scrollYProgress, [0, 0.65, 1], [1, 1, 0.18]);

  function scrollToRoles() {
    document
      .getElementById("overview")
      ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
  }

  return (
    <div className="bg-[#04382d] text-[#f6f3e9]">
      <SiteNav />

      <main className="public-homepage">
        {/* 3D Exploded Cricket Pitch Hero + Scroll Choreography */}
        <section
          id="pitch-showcase"
          ref={stageRef}
          aria-labelledby="hero-title"
          className="relative h-[130vh] bg-[#032f27] text-[var(--text-on-dark)] lg:h-[200vh]"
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
              <motion.div initial={reduceMotion ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }} style={reduceMotion ? undefined : { opacity: textOpacity, y: textY }} className="min-w-0 max-lg:order-2">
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
              </motion.div>

              {/* Right Column: Realistic 3D Exploded Cricket Pitch */}
              <motion.div initial={reduceMotion ? false : { opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.9, delay: 0.15 }} style={reduceMotion ? undefined : { y: stadiumY, scale: stadiumScale, opacity: stadiumOpacity }} className="min-w-0 max-lg:order-1 origin-[60%_55%]">
                <ExplodedPitch3D progress={scrollYProgress} />
              </motion.div>
            </div>
          </div>
        </section>

        <PublicStory />
      </main>

      <SiteFooter />
    </div>
  );
}
