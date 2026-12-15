"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll } from "framer-motion";
import { roles } from "@/config/roles";
import { history } from "@/config/public-site";
import { PhotoSlot } from "./photo-slot";

const capabilities = [
  ["Cricket administration", "Player and team records in one place."],
  ["Competition operations", "Tournaments, matches and the teams involved."],
  ["Player & performance", "Career records and match performance."],
  ["Integrity & compliance", "Complaints, cases and rulebook records."],
];

const workspaceModules = [
  ["Cricket records", "Competition", "Integrity oversight"],
  ["Players", "Teams", "Tournaments", "Matches"],
  ["Player careers", "Performance", "Match summaries"],
  ["Assignments", "Matches", "Match administration"],
  ["Complaints", "Cases", "Rulebook"],
  ["My profile", "Career", "Teams", "Performance"],
];

function Credits() {
  return <details className="mx-auto max-w-[1440px] px-6 pb-12 text-sm text-[#40584a] lg:px-12"><summary className="w-fit cursor-pointer underline underline-offset-4">Historical image credits</summary><ul className="mt-4 space-y-2 leading-6"><li><a className="underline" href="https://commons.wikimedia.org/wiki/File:Bangladesh_national_cricket_team_1986.jpg">1986 team</a> — Leemon2010, <a className="underline" href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>.</li><li><a className="underline" href="https://commons.wikimedia.org/wiki/File:Mushfiqur_Rahim_batting_against_England_at_Lords_in_2010.jpg">Mushfiqur Rahim at Lord’s</a> — Paul Hudson, <a className="underline" href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>.</li><li><a className="underline" href="https://commons.wikimedia.org/wiki/File:Bangladesh_Team_Returning_to_Dressing_Room.jpg">Team returning to the dressing room</a> — Mohammed Tawsif Salam, <a className="underline" href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>.</li><li><a className="underline" href="https://commons.wikimedia.org/wiki/File:Bangladesh_team_on_practice_session_at_Sher-e-Bangla_National_Cricket_Stadium_(1).jpg">Team practice</a> — Nurunnaby Chowdhury (Hasive), <a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.</li></ul><p className="mt-3">Images converted to WebP; the practice image was also resized.</p></details>;
}

function HistoryStory() {
  const section = useRef<HTMLElement>(null);
  const [chapter, setChapter] = useState(0);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });
  useMotionValueEvent(scrollYProgress, "change", (progress) => setChapter(Math.min(3, Math.floor(progress * 4))));
  return <section id="history" ref={section} className="scroll-mt-16 bg-[#e8eee7]">
    <div className="mx-auto max-w-[1440px] px-6 pt-20 lg:px-12 lg:pt-24"><p className="story-label">02 / Bangladesh cricket</p><h2 className="story-heading mt-4 max-w-4xl">A story bigger than the boundary.</h2></div>
    <div className="history-stage hidden lg:block"><div className="history-sticky"><div className="history-copy"><span className="history-count">0{chapter + 1} <span>/ 04</span></span><AnimatePresence mode="wait"><motion.div key={chapter} initial={reduced ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0, y: -12 }} transition={{ duration: reduced ? 0 : 0.35 }}><p className="story-label">{history[chapter].era}</p><h3 className="heading-font mt-4 text-[clamp(2.7rem,4.3vw,5rem)] font-semibold leading-[.98]">{history[chapter].title}</h3><p className="mt-5 max-w-sm text-lg leading-8 text-[#52655b]">{history[chapter].text}</p></motion.div></AnimatePresence><div className="history-progress" aria-hidden="true">{history.map((item, i) => <span key={item.title} className={i === chapter ? "is-active" : ""} />)}</div></div><div className="history-visual"><AnimatePresence mode="sync">{history.map((item, i) => i === chapter && <motion.div key={item.title} initial={reduced ? false : { opacity: 0, scale: .98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .55 }} className={`history-frame history-frame-${i}`}><PhotoSlot src={item.image} alt={item.alt} label="Bangladesh cricket history" className="h-full w-full" /></motion.div>)}</AnimatePresence></div></div></div>
    <div className="space-y-12 px-6 py-12 lg:hidden">{history.map((item, i) => <article key={item.title}><p className="story-label">0{i + 1} / {item.era}</p><h3 className="heading-font mt-3 text-4xl font-semibold">{item.title}</h3><p className="my-4 max-w-lg leading-7 text-[#52655b]">{item.text}</p><PhotoSlot src={item.image} alt={item.alt} className="aspect-[3/2]" /></article>)}</div>
    <Credits />
  </section>;
}

export function PublicStory() {
  const [active, setActive] = useState(0);
  const [activeCapability, setActiveCapability] = useState(0);
  const overviewRef = useRef<HTMLElement>(null);
  const rolesRef = useRef<HTMLElement>(null);
  const { scrollYProgress: overviewProgress } = useScroll({ target: overviewRef, offset: ["start start", "end end"] });
  const { scrollYProgress: rolesProgress } = useScroll({ target: rolesRef, offset: ["start start", "end end"] });
  useMotionValueEvent(overviewProgress, "change", (progress) => setActiveCapability(Math.min(3, Math.floor(progress * 4))));
  useMotionValueEvent(rolesProgress, "change", (progress) => setActive(Math.min(5, Math.floor(progress * 6))));
  const reduced = useReducedMotion();
  return <>
    <section id="overview" ref={overviewRef} className="overview-section scroll-mt-16"><div className="overview-grid"><div className="overview-heading"><p className="story-label">01 / Project overview</p><h2 className="story-heading mt-5">One system.<br />The whole game.</h2><p className="mt-6 max-w-md text-lg leading-8 text-[#d3e4d8]">PitchSync connects the records and workflows behind cricket, from administration to integrity.</p></div><div className="overview-capabilities">{capabilities.map(([title, text], index) => <div key={title} className={`capability-row ${activeCapability === index ? "is-active" : ""}`}><span className="capability-number">0{index + 1}</span><div><h3 className="heading-font text-[clamp(1.8rem,2.7vw,2.8rem)] font-semibold leading-tight">{title}</h3><p className="mt-2 text-base leading-7 text-[#d3e4d8]">{text}</p></div></div>)}</div></div></section>
    <HistoryStory />
    <section id="bcb-visit" className="bcb-section scroll-mt-16"><div className="mx-auto max-w-[1440px] px-6 lg:px-12"><div className="grid gap-6 lg:grid-cols-[1.2fr_.8fr]"><div><p className="story-label">03 / Field research</p><h2 className="story-heading mt-4 max-w-4xl">Built with the field in mind.</h2></div><p className="max-w-lg self-end text-lg leading-8 text-[#52655b]">PitchSync was informed by our visit to the Bangladesh Cricket Board and conversations around cricket administration and operational workflows.</p></div><div className="bcb-photo-grid"><motion.figure initial={reduced ? false : { opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .15 }} transition={{ duration: .7 }} className="bcb-photo-first"><PhotoSlot src="/images/bcb/bcb-meeting-01.webp" alt="PitchSync meeting with Bangladesh Cricket Board officials" label="BCB meeting photograph" className="aspect-[16/10]" /><figcaption className="mt-3 text-sm text-[#52655b]">Meeting with Bangladesh Cricket Board officials</figcaption></motion.figure><motion.figure initial={reduced ? false : { opacity: 0, y: 35 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .15 }} transition={{ duration: .7 }} className="bcb-photo-second"><PhotoSlot src="/images/bcb/bcb-meeting-02.webp" alt="PitchSync team during a Bangladesh Cricket Board visit" label="BCB meeting photograph" className="aspect-[4/3]" /><figcaption className="mt-3 text-sm text-[#52655b]">Field research at the Bangladesh Cricket Board</figcaption><Link href="/about" className="mt-8 inline-block border-b border-[#006a4e] pb-1 text-sm font-semibold text-[#006a4e]">Meet the team →</Link></motion.figure></div></div></section>
    <section id="roles" ref={rolesRef} className="workspace-section scroll-mt-16"><div className="workspace-sticky mx-auto max-w-[1440px] px-6 lg:px-12"><p className="story-label !text-[#b3d0be]">04 / Role workspaces</p><h2 className="story-heading mt-4 max-w-4xl">Different roles. One connected game.</h2><div className="workspace-grid"><div className="workspace-list">{roles.map((role, index) => <button key={role.id} type="button" onClick={() => setActive(index)} onFocus={() => setActive(index)} onMouseEnter={() => setActive(index)} aria-pressed={index === active} className={`workspace-button ${index === active ? "is-active" : ""}`}><span>0{index + 1}</span><strong>{role.shortLabel}</strong><i aria-hidden="true">↗</i></button>)}</div><div className="workspace-preview" aria-live="polite"><AnimatePresence mode="wait"><motion.div key={active} initial={reduced ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0, y: -8 }} transition={{ duration: reduced ? 0 : .22 }}><p className="workspace-eyebrow">Workspace / 0{active + 1}</p><h3 className="heading-font mt-3 text-[clamp(2.5rem,4vw,4.5rem)] font-semibold leading-none">{roles[active].shortLabel}</h3><p className="mt-4 max-w-lg text-lg leading-8 text-white/75">{roles[active].description}</p><div className="workspace-wireframe" aria-label="Workspace areas"><div className="wireframe-top"><span /><span /><span /><p>PitchSync / {roles[active].shortLabel}</p></div><div className="wireframe-body"><div className="wireframe-side"><i /><i /><i /><i /></div><div className="wireframe-content"><p>Workspace areas</p><div className="flex flex-wrap gap-2">{workspaceModules[active].map((module) => <span key={module}>{module}</span>)}</div><div className="wireframe-lines"><i /><i /><i /></div></div></div></div></motion.div></AnimatePresence></div></div></div></section>
  </>;
}
