"use client";

import { motion, useReducedMotion } from "framer-motion";

export function SignInHero() {
  const prefersReducedMotion = useReducedMotion();

  const enterTransition = {
    duration: 0.42,
    ease: [0.22, 1, 0.36, 1] as const,
  };

  return (
    <section
      aria-labelledby="signin-hero-title"
      className="flex min-h-[420px] min-w-0 flex-col max-md:min-h-0"
    >
      <div className="my-auto max-w-2xl max-md:my-8">
        <motion.p
          initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={enterTransition}
          className="mb-5 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.2em] text-white/75"
        >
          <span aria-hidden="true" className="h-px w-8 bg-[var(--bd-red)]" />
          PitchSync
        </motion.p>

        <motion.h1
          id="signin-hero-title"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...enterTransition, delay: 0.06 }}
          className="heading-font text-[clamp(3.5rem,5.4vw,5.6rem)] font-semibold leading-[0.93] tracking-[-0.02em] max-md:text-5xl"
        >
          Cricket operations,
          <br />
          connected
          <span aria-hidden="true" className="text-[var(--bd-red)]">
            .
          </span>
        </motion.h1>

        <motion.p
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...enterTransition, delay: 0.12 }}
          className="mt-5 max-w-xl text-lg leading-7 text-white/75 max-md:max-w-sm max-md:text-base max-md:leading-7"
        >
          Manage performance, competition, administration, and integrity from
          one unified platform.
        </motion.p>

      </div>

      <p className="text-xs font-medium uppercase tracking-[0.13em] text-white/60 max-md:hidden">
        Performance · Competition · Integrity
      </p>
    </section>
  );
}
