"use client";

import Link from "next/link";
import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import type { MotionValue } from "framer-motion";
import { roles } from "@/config/roles";
import { history, historyCredits } from "@/config/public-site";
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
  return <details className="mx-auto max-w-[1440px] px-6 pb-12 text-sm text-[#d3e4d8] lg:px-12"><summary className="w-fit cursor-pointer underline underline-offset-4">Historical image credits</summary><ul className="mt-4 space-y-2 leading-6">{historyCredits.map((credit) => <li key={credit.title}>{credit.sourceUrl ? <a className="underline" href={credit.sourceUrl}>{credit.title}</a> : credit.title} — {credit.creator} · {credit.source} · {credit.license}</li>)}</ul></details>;
}

function HistoryLayer({ index, progress }: { index: number; progress: MotionValue<number> }) {
  const item = history[index];
  const start = index * .225;
  const opacity = useTransform(progress, [start, start + .09, start + .22, start + .32], [0, 1, 1, 0]);
  const textOpacity = useTransform(progress, [start, start + .09, start + .19, start + .27], [0, 1, 1, 0]);
  const imageX = useTransform(progress, [start, start + .13, start + .32], index % 2 ? [240, 0, -145] : [-210, 0, 120]);
  const imageY = useTransform(progress, [start, start + .13, start + .32], [145, 0, -125]);
  const imageScale = useTransform(progress, [start, start + .17, start + .32], index === 0 ? [.8, 1, .87] : [.86, 1.05, .94]);
  const textY = useTransform(progress, [start, start + .12, start + .27], [150, 0, -120]);
  return <>
    <motion.div style={{ opacity: textOpacity, y: textY }} className={`history-layer-copy history-layer-copy-${index}`}><p className="story-label">0{index + 1} / {item.era}</p><h3 className="heading-font mt-4 text-[clamp(2.7rem,4.3vw,5rem)] font-semibold leading-[.98]">{item.title}</h3><p className="mt-5 max-w-sm text-lg leading-8 text-[#d3e4d8]">{item.text}</p></motion.div>
    <motion.div style={{ opacity, x: imageX, y: imageY, scale: imageScale }} className={`history-layer-image history-layer-image-${index}`}><PhotoSlot src={item.image} alt={item.alt} className="h-full w-full" /></motion.div>
  </>;
}

function CapabilityLayer({ index, progress }: { index: number; progress: MotionValue<number> }) {
  const start = index * .2;
  const opacity = useTransform(progress, [start, start + .08, start + .17, start + .27], [0, 1, 1, 0]);
  const x = useTransform(progress, [start, start + .14, start + .4], [100, 0, -40]);
  const y = useTransform(progress, [start, start + .14, start + .34], [35, 0, -55]);
  return <motion.div style={{ opacity, x, y }} className="capability-row"><span className="capability-number">0{index + 1}</span><div><h3 className="heading-font text-[clamp(1.8rem,2.7vw,2.8rem)] font-semibold leading-tight">{capabilities[index][0]}</h3><p className="mt-2 text-base leading-7 text-[#d3e4d8]">{capabilities[index][1]}</p></div></motion.div>;
}

function WorkspaceLayer({ index, progress }: { index: number; progress: MotionValue<number> }) {
  const start = index * .145;
  const opacity = useTransform(progress, index === 5 ? [start, start + .07, 1] : [start, start + .07, start + .15, start + .25], index === 5 ? [0, 1, 1] : [0, 1, 1, 0]);
  const y = useTransform(progress, index === 5 ? [start, start + .1, 1] : [start, start + .1, start + .25], index === 5 ? [70, 0, 0] : [70, 0, -65]);
  return <motion.div style={{ opacity, y }} className="workspace-layer"><p className="workspace-eyebrow">Workspace / 0{index + 1}</p><h3 className="heading-font mt-3 text-[clamp(2.5rem,4vw,4.5rem)] font-semibold leading-none">{roles[index].shortLabel}</h3><p className="mt-4 max-w-lg text-lg leading-8 text-white/75">{roles[index].description}</p><div className="workspace-wireframe" aria-label="Workspace areas"><div className="wireframe-top"><span /><span /><span /><p>PitchSync / {roles[index].shortLabel}</p></div><div className="wireframe-body"><div className="wireframe-side"><i /><i /><i /><i /></div><div className="wireframe-content"><p>Workspace areas</p><div className="flex flex-wrap gap-2">{workspaceModules[index].map((module) => <span key={module}>{module}</span>)}</div><div className="wireframe-lines"><i /><i /><i /></div></div></div></div></motion.div>;
}

function HistoryIntro({ section }: { section: React.RefObject<HTMLElement | null> }) {
  const { scrollYProgress } = useScroll({ target: section, offset: ["start end", "start start"] });
  const eyebrowOpacity = useTransform(scrollYProgress, [0, .38, .55], [0, 0, 1]);
  const eyebrowY = useTransform(scrollYProgress, [0, .55], [45, 0]);
  const headingOpacity = useTransform(scrollYProgress, [0, .58, .82], [0, 0, 1]);
  const headingY = useTransform(scrollYProgress, [0, .82], [90, 0]);
  const reduced = useReducedMotion();
  return <div className="mx-auto max-w-[1440px] px-6 pt-20 lg:px-12 lg:pt-24"><motion.p style={reduced ? undefined : { opacity: eyebrowOpacity, y: eyebrowY }} className="story-label">02 / Bangladesh cricket</motion.p><motion.h2 style={reduced ? undefined : { opacity: headingOpacity, y: headingY }} className="story-heading mt-4 max-w-4xl">A story bigger than the boundary.</motion.h2></div>;
}

function HistoryStory() {
  const section = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });
  return <section id="history" ref={section} className="scroll-mt-16 bg-[#e8eee7]">
    <HistoryIntro section={section} />
    <div className="history-stage hidden lg:block"><div className="history-sticky history-composition">{history.map((item, index) => <HistoryLayer key={item.title} index={index} progress={scrollYProgress} />)}</div></div>
    <div className="space-y-12 px-6 py-12 lg:hidden">{history.map((item, i) => <article key={item.title}><p className="story-label">0{i + 1} / {item.era}</p><h3 className="heading-font mt-3 text-4xl font-semibold">{item.title}</h3><p className="my-4 max-w-lg leading-7 text-[#52655b]">{item.text}</p><PhotoSlot src={item.image} alt={item.alt} className="aspect-[3/2]" /></article>)}</div>
    <Credits />
  </section>;
}

export function PublicStory() {
  const overviewRef = useRef<HTMLElement>(null);
  const rolesRef = useRef<HTMLElement>(null);
  const bcbRef = useRef<HTMLElement>(null);
  const { scrollYProgress: overviewProgress } = useScroll({ target: overviewRef, offset: ["start start", "end end"] });
  const { scrollYProgress: rolesProgress } = useScroll({ target: rolesRef, offset: ["start start", "end end"] });
  const roleTrackY = useTransform(rolesProgress, [0, 1], [100, -145]);
  const overviewIntroOpacity = useTransform(overviewProgress, [0, .25, .4], [1, 1, 0]);
  const overviewIntroY = useTransform(overviewProgress, [0, .25, .55], [0, 0, -180]);
  const overviewHeadingOpacity = useTransform(overviewProgress, [0, .58, .76], [1, 1, 0]);
  const overviewHeadingY = useTransform(overviewProgress, [0, .56, .86], [0, 0, -180]);
  const { scrollYProgress: bcbProgress } = useScroll({ target: bcbRef, offset: ["start end", "end start"] });
  const firstPhotoY = useTransform(bcbProgress, [0, .45, 1], [140, 0, -110]);
  const secondPhotoY = useTransform(bcbProgress, [0, .55, 1], [230, 0, -80]);
  const firstPhotoScale = useTransform(bcbProgress, [0, .45, 1], [.9, 1, .96]);
  const reduced = useReducedMotion();
  return <>
    <section id="overview" ref={overviewRef} className="overview-section scroll-mt-16"><div className="overview-grid"><div className="overview-heading"><motion.div style={reduced ? undefined : { opacity: overviewHeadingOpacity, y: overviewHeadingY }}><p className="story-label">01 / Project overview</p><h2 className="story-heading mt-5">One system.<br />The whole game.</h2></motion.div><motion.p style={reduced ? undefined : { opacity: overviewIntroOpacity, y: overviewIntroY }} className="overview-intro mt-6 max-w-md text-lg leading-8 text-[#d3e4d8]">PitchSync connects the records and workflows behind cricket, from administration to integrity.</motion.p></div><div className="overview-capabilities hidden lg:block">{capabilities.map((item, index) => <CapabilityLayer key={item[0]} index={index} progress={overviewProgress} />)}</div><div className="overview-mobile lg:hidden">{capabilities.map(([title, text], index) => <div className="capability-row" key={title}><span className="capability-number">0{index + 1}</span><div><h3 className="heading-font text-3xl">{title}</h3><p>{text}</p></div></div>)}</div></div></section>
    <HistoryStory />
    <section id="bcb-visit" ref={bcbRef} className="bcb-section scroll-mt-16"><div className="mx-auto max-w-[1440px] px-6 lg:px-12"><div className="grid gap-6 lg:grid-cols-[1.2fr_.8fr]"><div><p className="story-label">03 / Field research</p><h2 className="story-heading mt-4 max-w-4xl">Built with the field in mind.</h2></div><p className="max-w-lg self-end text-lg leading-8 text-[#d3e4d8]">PitchSync was informed by our visit to the Bangladesh Cricket Board and conversations around cricket administration and operational workflows.</p></div><div className="bcb-photo-grid"><motion.figure style={reduced ? undefined : { y: firstPhotoY, scale: firstPhotoScale }} className="bcb-photo-first"><PhotoSlot src="/images/bcb/bcb-meeting-01.jpeg" alt="PitchSync meeting with Bangladesh Cricket Board officials" label="BCB meeting photograph" className="aspect-[16/10]" /><figcaption className="mt-3 text-sm text-[#d3e4d8]">Meeting with Bangladesh Cricket Board officials</figcaption></motion.figure><motion.figure style={reduced ? undefined : { y: secondPhotoY }} className="bcb-photo-second"><PhotoSlot src="/images/bcb/bcb-meeting-02.jpeg" alt="PitchSync team during a Bangladesh Cricket Board visit" label="BCB meeting photograph" className="aspect-[4/3]" /><figcaption className="mt-3 text-sm text-[#d3e4d8]">Field research at the Bangladesh Cricket Board</figcaption><Link href="/about" className="mt-8 inline-block border-b border-[#e65d68] pb-1 text-sm font-semibold text-white">Meet the team →</Link></motion.figure></div></div></section>
    <section id="roles" ref={rolesRef} className="workspace-section scroll-mt-16"><div className="workspace-sticky mx-auto max-w-[1440px] px-6 lg:px-12"><p className="story-label !text-[#b3d0be]">04 / Role workspaces</p><h2 className="story-heading mt-4 max-w-4xl">Different roles. One connected game.</h2><div className="workspace-grid"><motion.div style={reduced ? undefined : { y: roleTrackY }} className="workspace-list">{roles.map((role, index) => <div key={role.id} className="workspace-button"><span>0{index + 1}</span><strong>{role.shortLabel}</strong></div>)}</motion.div><div className="workspace-preview hidden lg:block">{roles.map((role, index) => <WorkspaceLayer key={role.id} index={index} progress={rolesProgress} />)}</div><div className="lg:hidden">{roles.map((role, index) => <div key={role.id} className="border-t border-white/25 py-5"><p className="text-sm text-white/60">0{index + 1}</p><h3 className="heading-font text-3xl">{role.shortLabel}</h3><p className="mt-2 text-white/75">{role.description}</p></div>)}</div></div></div></section>
  </>;
}
