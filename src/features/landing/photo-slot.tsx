"use client";

import Image from "next/image";
import { useState } from "react";

export function PhotoSlot({ src, alt, className = "", label = "Photograph" }: { src: string; alt: string; className?: string; label?: string }) {
  const [failure, setFailure] = useState<{ src: string; failed: boolean }>({ src, failed: false });
  const failed = failure.src === src && failure.failed;
  return <div className={`relative overflow-hidden bg-[#0a513b] ${className}`}>
    <div className="photo-placeholder absolute inset-0 flex flex-col justify-between p-6 text-[#d3e4d8] sm:p-8"><span aria-hidden="true" className="heading-font text-5xl font-semibold leading-none opacity-25 sm:text-7xl">PS /<br />FIELD NOTES</span><span className="text-xs font-semibold uppercase tracking-[.18em]">{label}</span></div>
    {!failed && <Image key={src} src={src} alt={alt} fill sizes="(max-width: 768px) 100vw, 70vw" className={src.includes("history-01-") || src.includes("history-03-") ? "object-contain" : "object-cover"} onError={() => setFailure({ src, failed: true })} />}
  </div>;
}
