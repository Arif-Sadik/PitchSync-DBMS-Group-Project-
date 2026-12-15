"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

import { PitchSyncMark } from "@/components/branding/pitchsync-mark";
import { cn } from "@/lib/utils";

const links = [
  { href: "/#overview", label: "Overview" },
  { href: "/#history", label: "Bangladesh Cricket" },
  { href: "/#bcb-visit", label: "BCB Visit" },
  { href: "/#roles", label: "Workspaces" },
  { href: "/about", label: "About" },
  { href: "/sign-in", label: "Log in" },
  { href: "/sign-up", label: "Sign up" },
] as const;

export function SiteNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-white/12 bg-[#042c25]/88 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-4 px-6 py-3 lg:px-10">
        <Link href="/" aria-label="PitchSync home" onClick={() => setOpen(false)}>
          <PitchSyncMark dark compact />
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
          {links.map((link) => {
            const active = pathname === link.href;
            const cta = link.href === "/sign-up";
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 items-center whitespace-nowrap rounded-[10px] px-3.5 text-sm font-semibold transition-colors",
                  cta
                    ? "ml-2 bg-[var(--text-on-dark)] text-[var(--bd-green-darker)] hover:bg-white"
                    : active
                      ? "bg-white/14 text-white"
                      : "text-white/78 hover:bg-white/10 hover:text-white",
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <button
          type="button"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((value) => !value)}
          className="inline-flex size-10 items-center justify-center rounded-[10px] border border-white/22 text-white lg:hidden"
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {open ? (
        <nav
          id="mobile-nav"
          aria-label="Primary mobile"
          className="border-t border-white/12 px-6 pb-4 pt-2 lg:hidden"
        >
          <ul className="grid gap-1">
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  onClick={() => setOpen(false)}
                  aria-current={pathname === link.href ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center rounded-[10px] px-3 text-sm font-semibold",
                    pathname === link.href
                      ? "bg-white/14 text-white"
                      : "text-white/80 hover:bg-white/10",
                  )}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
