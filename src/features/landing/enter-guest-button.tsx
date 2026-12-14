"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";

import { useAuth } from "@/features/auth";

export function EnterGuestButton({ className }: { className?: string }) {
  const { enterGuest } = useAuth();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function start() {
    setPending(true);
    setFailed(false);
    const ok = await enterGuest();
    if (ok) {
      router.replace("/guest/dashboard");
      return;
    }
    setFailed(true);
    setPending(false);
  }

  return (
    <div>
      <button
        type="button"
        onClick={start}
        disabled={pending}
        className={className}
      >
        {pending ? "Opening guest view…" : "Enter guest mode"}
        <ArrowRight className="size-4" />
      </button>
      {failed ? (
        <p role="alert" className="mt-3 text-sm font-medium text-[var(--danger)]">
          Could not start guest mode. Please try again.
        </p>
      ) : null}
    </div>
  );
}
