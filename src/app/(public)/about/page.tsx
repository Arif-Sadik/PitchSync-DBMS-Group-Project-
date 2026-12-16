import type { Metadata } from "next";
import { team } from "@/config/public-site";
import { PhotoSlot } from "@/features/landing/photo-slot";
import { PublicPage } from "@/features/landing/public-page";

export const metadata: Metadata = { title: "About" };

export default function AboutPage() {
  return <PublicPage eyebrow="About PitchSync" title="Built around the people behind the game." intro="PitchSync is an academic database project connecting cricket administration, competition, performance and integrity.">
    <section className="grid gap-10 lg:grid-cols-2"><div><p className="story-label">Our story</p><h2 className="story-heading mt-5">A closer look at cricket operations.</h2></div><div className="space-y-5 text-lg leading-8 text-[var(--text-muted)]"><p>Cricket is supported by people and records beyond the boundary. PitchSync brings these operational relationships together in one system.</p><p>As part of our development process, we visited the Bangladesh Cricket Board and National Cricket Academy to learn about the context of the game.</p></div></section>
    <figure className="mt-16"><PhotoSlot src="/images/bcb/bcb-visit-team.jpeg?v=2" alt="PitchSync development team during a visit to the BCB National Cricket Academy" label="BCB National Cricket Academy team photograph" className="aspect-[16/9]" /><figcaption className="mt-3 text-sm text-[var(--text-muted)]">PitchSync team visit · National Cricket Academy</figcaption></figure>
    <section className="mt-24 border-t border-[var(--border)] pt-12"><p className="story-label">The people</p><h2 className="story-heading mt-5">The development team.</h2><div className="mt-12 grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 lg:grid-cols-5">{team.map((member, index) => <article key={member.name} className={index % 2 ? "lg:pt-10" : ""}><PhotoSlot src={member.image} alt={`Portrait of ${member.name}`} label={member.name} className="aspect-[4/5]" /><p className="mt-4 text-xs text-[var(--bd-green)]">0{index + 1}</p><h3 className="mt-2 text-base font-semibold">{member.name}</h3></article>)}</div><p className="mt-14 text-sm text-[var(--text-muted)]">An academic project by the PitchSync team · CSE Level-3, Military Institute of Science and Technology (MIST).</p></section>
  </PublicPage>;
}
