"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

import { roles } from "@/config/roles";
import { cn } from "@/lib/utils";

export function SignInHero() {
  const [selectedRoleId, setSelectedRoleId] = useState(roles[0].id);
  const prefersReducedMotion = useReducedMotion();

  const activeRole =
    roles.find((role) => role.id === selectedRoleId) ?? roles[0];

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

        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...enterTransition, delay: 0.18 }}
          className="mt-6 max-w-xl rounded-2xl border border-white/16 bg-[#03251f]/55 p-4 backdrop-blur-md"
        >
          <div className="flex flex-wrap gap-1.5">
            {roles.map((role) => {
              const selected = role.id === activeRole.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setSelectedRoleId(role.id)}
                  aria-pressed={selected}
                  className={cn(
                    "min-h-7 rounded-full border px-2.5 text-[11px] font-semibold transition-colors",
                    selected
                      ? "border-[var(--bd-red)] bg-[var(--text-on-dark)] text-[var(--bd-green-darker)]"
                      : "border-white/18 bg-white/6 text-white/80 hover:border-white/35 hover:text-white",
                  )}
                >
                  {role.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="mt-3 min-h-[40px]">
            <AnimatePresence mode="wait">
              <motion.p
                key={activeRole.id}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="text-xs leading-5 text-white/80"
              >
                <span className="font-semibold text-[var(--text-on-dark)]">
                  {activeRole.label}:
                </span>{" "}
                {activeRole.description}
              </motion.p>
            </AnimatePresence>
          </div>
        </motion.div>
      </div>

      <p className="text-xs font-medium uppercase tracking-[0.13em] text-white/60 max-md:hidden">
        Performance · Competition · Integrity
      </p>
    </section>
  );
}
