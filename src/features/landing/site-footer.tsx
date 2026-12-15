import Link from "next/link";

export function SiteFooter() {
  return <footer className="bg-[#032b23] text-[#f6f3e9]">
    <div className="mx-auto grid max-w-[1280px] gap-10 px-6 py-14 md:grid-cols-2 lg:px-10">
      <div><p className="heading-font text-3xl font-semibold">PitchSync<span className="text-[var(--bd-red)]">.</span></p><p className="mt-3 text-white/70">Cricket operations, connected.</p></div>
      <div className="md:text-right"><nav aria-label="Footer" className="flex flex-wrap gap-5 text-sm md:justify-end"><Link href="/about">About</Link><Link href="/#overview">Project overview</Link><Link href="/#roles">Role workspaces</Link></nav><p className="mt-7 text-sm text-white/65">Military Institute of Science and Technology (MIST) · CSE Level-3</p><p className="mt-2 text-sm text-white/65">Developed by the PitchSync team</p></div>
    </div>
  </footer>;
}
