import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManager } from "@/lib/auth/server";
import { reviewFindingWithFailover } from "@/lib/db/failover/integrity-repository";

export const runtime = "nodejs";

const reviewSchema = z.object({
  reviewStatus: z.enum([
    "ACCEPTED",
    "REVISION_REQUESTED",
    "REJECTED",
  ]),
  managerComment: z.string().trim().max(1000).optional(),
  caseAction: z.enum(["refer", "close"]).optional(),
  authority: z.string().trim().max(200).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ caseId: string; playerId: string }> },
) {
  const session = await requireIntegrityManager();

  if (!session) {
    return apiError("Integrity Manager access is required.", 403);
  }

  const { caseId, playerId } = await params;

  if (!/^\d+$/.test(caseId) || !/^\d+$/.test(playerId)) {
    return apiError("Invalid case or player reference.", 400);
  }

  const parsed = reviewSchema.safeParse(
    await request.json().catch(() => null),
  );

  if (!parsed.success) {
    return apiError("Provide a supported review status.", 400);
  }

  const managerComment = parsed.data.managerComment ?? null;

  if (
    (parsed.data.reviewStatus === "REVISION_REQUESTED" ||
      parsed.data.reviewStatus === "REJECTED") &&
    !managerComment
  ) {
    return apiError(
      "A manager comment is required for this review status.",
      400,
    );
  }

  if (
    parsed.data.caseAction &&
    parsed.data.reviewStatus !== "ACCEPTED"
  ) {
    return apiError(
      "A case action can only accompany an accepted finding.",
      400,
    );
  }

  const authority = parsed.data.authority ?? null;

  if (parsed.data.caseAction === "refer" && !authority) {
    return apiError(
      "A referral authority is required.",
      400,
    );
  }

  try {
    const caseFollowUp =
      parsed.data.caseAction === "refer"
        ? ({ action: "refer", authority: authority! } as const)
        : parsed.data.caseAction === "close"
          ? ({ action: "close" } as const)
          : undefined;

    const reviewed = await reviewFindingWithFailover(
      {
        caseId: Number(caseId),
        playerId: Number(playerId),
        reviewerId: Number(session.personId),
        reviewStatus: parsed.data.reviewStatus,
        managerComment,
      },
      caseFollowUp,
    );

    const result = {
      reviewed,
      caseAction: reviewed ? (caseFollowUp?.action ?? null) : null,
    };

    if (!result.reviewed) {
      return apiError(
        "No active finding exists for this involvement.",
        404,
      );
    }

    return NextResponse.json({
      data: {
        reviewed: true,
        ...(result.caseAction ? { caseAction: result.caseAction } : {}),
      },
    });
  } catch (error) {
    logServerError("integrity review finding", error);
    return apiError("Unable to review this finding.");
  }
}