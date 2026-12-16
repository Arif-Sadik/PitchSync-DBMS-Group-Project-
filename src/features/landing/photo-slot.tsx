"use client";

import Image from "next/image";
import { useState } from "react";

const formats = ["webp", "jpg", "jpeg", "png", "avif"];

export function PhotoSlot({ src, alt, className = "", label = "Photograph" }: { src: string; alt: string; className?: string; label?: string }) {
  const [failed, setFailed] = useState(false);
  const basename = src.replace(/\.(webp|jpg|jpeg|png|avif)$/i, "");
  const preferred = formats.findIndex((format) => src.toLowerCase().endsWith(`.${format}`));
  const candidates = preferred >= 0 ? [src, ...formats.filter((_, i) => i !== preferred).map((format) => `${basename}.${format}`)] : formats.map((format) => `${basename}.${format}`);
  const [candidate, setCandidate] = useState(0);
  return <div className={`relative overflow-hidden bg-[#0a513b] ${className}`}>
    <div className="photo-placeholder absolute inset-0 flex flex-col justify-between p-6 text-[#d3e4d8] sm:p-8"><span aria-hidden="true" className="heading-font text-5xl font-semibold leading-none opacity-25 sm:text-7xl">PS /<br />FIELD NOTES</span><span className="text-xs font-semibold uppercase tracking-[.18em]">{label}</span></div>
    {!failed && <Image key={candidates[candidate]} src={candidates[candidate]} alt={alt} fill sizes="(max-width: 768px) 100vw, 70vw" className={src.includes("history-01-") || src.includes("history-03-") ? "object-contain" : "object-cover"} onError={() => { if (candidate + 1 < candidates.length) setCandidate(candidate + 1); else setFailed(true); }} />}
  </div>;
}
