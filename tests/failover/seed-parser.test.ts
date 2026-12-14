import { describe, expect, it } from "vitest";

import { documentId } from "@/lib/db/failover/registry";
import { parseDefaultSeedFiles } from "@/lib/db/failover/seed-parser";

describe("SQL seed parser for MongoDB equivalence", () => {
  it("parses V003 + V004 + V005 into idempotent WriteOps matching Oracle state", async () => {
    const parsed = await parseDefaultSeedFiles(process.cwd(), new Date("2026-09-01T12:00:00.000Z"));

    expect(parsed.totalRows).toBe(272);
    expect(parsed.countsByTable.person).toBe(17); // 8 players + 6 core admins + 3 V005 officers
    expect(parsed.countsByTable.player).toBe(8);
    expect(parsed.countsByTable.admin).toBe(9);
    expect(parsed.countsByTable.team).toBe(5);
    expect(parsed.countsByTable.integrity_officer_access).toBe(5);
    expect(parsed.countsByTable.investigation_finding).toBe(6);

    // Check V005 normalization update ran on case_record and investigates
    const byKey = new Map(
      parsed.ops
        .filter((op): op is Extract<typeof op, { kind: "upsert" }> => op.kind === "upsert")
        .map((op) => [`${op.table}:${documentId(op.table, op.key)}`, op]),
    );

    const ayeshaAccess = byKey.get("integrity_officer_access:200007");
    expect(ayeshaAccess?.data.access_scope).toBe("INVESTIGATOR");

    // Soft-deleted team row 5 preserved cleanly
    const oldTownTeam = byKey.get("team:5");
    expect(oldTownTeam?.data.team_name).toBe("Old Town XI");
    expect(oldTownTeam?.data.is_deleted).toBe(1);

    // Composite object types preserved cleanly on person
    const arif = byKey.get("person:100001");
    expect(arif?.data.first_name).toBe("Arif");
    expect(arif?.data.present_address).toEqual({
      address_line: "House 18, Road 7",
      upazila_or_thana: "Dhanmondi",
      district: "Dhaka",
      division: "Dhaka",
    });

    // Manager assignment (200005) normalized to is_deleted = 1 by V005
    const managerInvestigations = parsed.ops.filter(
      (op): op is Extract<typeof op, { kind: "upsert" }> =>
        op.kind === "upsert" && op.table === "investigates" && op.data.admin_id === 200005,
    );
    expect(managerInvestigations.length).toBeGreaterThan(0);
    expect(managerInvestigations.every((op) => op.data.is_deleted === 1)).toBe(true);
  });
});
