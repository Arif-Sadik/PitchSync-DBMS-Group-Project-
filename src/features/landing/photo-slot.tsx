"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

const formats = ["jpg", "jpeg", "png", "webp", "avif"];
type Candidate = { src: string; modified: number; priority: number };

export function PhotoSlot({ src, alt, className = "", label = "Photograph" }: { src: string; alt: string; className?: string; label?: string }) {
  const basename = src.replace(/\.(webp|jpg|jpeg|png|avif)$/i, "");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidate, setCandidate] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const found = await Promise.all(formats.map(async (format, priority) => {
        const path = `${basename}.${format}`;
        try {
          const response = await fetch(path, { method: "HEAD", cache: "no-store" });
          if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
          const modified = Date.parse(response.headers.get("last-modified") ?? "") || 0;
          const version = response.headers.get("etag") ?? String(modified);
          return { src: `${path}?v=${encodeURIComponent(version)}`, modified, priority };
        } catch { return null; }
      }));
      if (active) {
        setCandidates(found.filter((item): item is Candidate => item !== null).sort((a, b) => b.modified - a.modified || a.priority - b.priority));
        setCandidate(0);
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [basename]);
  const selected = candidates[candidate];
  return <div className={`relative overflow-hidden bg-[#0a513b] ${className}`}>
    <div className="photo-placeholder absolute inset-0 flex flex-col justify-between p-6 text-[#d3e4d8] sm:p-8"><span aria-hidden="true" className="heading-font text-5xl font-semibold leading-none opacity-25 sm:text-7xl">PS /<br />FIELD NOTES</span><span className="text-xs font-semibold uppercase tracking-[.18em]">{label}</span></div>
    {selected && <Image key={selected.src} src={selected.src} alt={alt} fill sizes="(max-width: 768px) 100vw, 70vw" className={src.includes("history-01-") || src.includes("history-03-") ? "object-contain" : "object-cover"} onError={() => setCandidate(candidate + 1)} />}
  </div>;
}
