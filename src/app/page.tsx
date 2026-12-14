"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getRole } from "@/config/roles";
import { useAuth } from "@/features/auth";
import { PitchSyncHero } from "@/features/landing/pitchsync-hero";

export default function HomePage() {
  const auth = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!auth.hydrated) return;
    if (auth.signedIn && auth.role && auth.role !== "guest") {
      const destination = getRole(auth.role)?.dashboardRoute;
      if (destination) {
        router.replace(destination);
      }
    }
  }, [auth.hydrated, auth.role, auth.signedIn, router]);

  return <PitchSyncHero />;
}
