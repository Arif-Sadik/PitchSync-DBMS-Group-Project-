"use client";

import { motion } from "framer-motion";
import { useState } from "react";
import Link from "next/link";
import { Eye } from "lucide-react";
import { getRole } from "@/config/roles";
import { useAuth } from "@/features/auth";
import { Sidebar } from "@/components/navigation/sidebar";
import { TopBar } from "./top-bar";
import { MainContent } from "./main-content";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const { role: roleId, session } = useAuth();
  const role = getRole(roleId);
  if (!role) return null;
  const style = { "--primary": role.accent, "--primary-hover": role.accentHover, "--primary-soft": role.accentSoft } as React.CSSProperties;
  return (
    <div style={style} className="min-h-screen overflow-x-hidden">
      <Sidebar role={role} open={navigationOpen} onClose={() => setNavigationOpen(false)} integrityScope={session?.integrityScope} />
      <div className="min-h-screen lg:pl-[248px]">
        <TopBar onOpenNavigation={() => setNavigationOpen(true)} />
        {roleId === "guest" ? (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border)] bg-[var(--bd-green-soft)] px-4 py-2 text-sm text-[var(--bd-green-deep)] sm:px-5 lg:px-7">
            <Eye className="size-4 shrink-0" />
            <span className="font-semibold">Guest mode: read-only.</span>
            <span>You can view every record, but nothing can be changed.</span>
            <Link href="/sign-in" className="font-semibold underline underline-offset-2 hover:no-underline">Log in</Link>
          </div>
        ) : null}
        <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
          <MainContent>{children}</MainContent>
        </motion.div>
      </div>
    </div>
  );
}
