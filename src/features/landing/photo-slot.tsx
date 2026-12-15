"use client";

import Image from "next/image";
import { useState } from "react";

export function PhotoSlot({ src, alt, className = "", label = "Photograph" }: { src: string; alt: string; className?: string; label?: string }) {
  const [failed, setFailed] = useState(false);
  return <div className={`relative overflow-hidden bg-[#dce6dd] ${className}`}>
    {failed ? <div className="absolute inset-0 flex items-center justify-center bg-[#dce6dd] p-6 text-center text-xs font-semibold uppercase tracking-[.18em] text-[#315c4d]">{label}</div> : <Image src={src} alt={alt} fill sizes="(max-width: 768px) 100vw, 70vw" className={src.includes("history-01-") || src.includes("history-03-") ? "object-contain" : "object-cover"} onError={() => setFailed(true)} />}
  </div>;
}
