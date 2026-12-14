import type { IntegrityScope, RoleId } from "@/features/auth/types";

const allRoles: readonly RoleId[] = [
  "super-admin",
  "board-admin",
  "performance-manager",
  "match-official",
  "integrity-officer",
  "player",
  "guest",
];
const managementRoles: readonly RoleId[] = ["super-admin", "board-admin", "performance-manager"];
const registryEditors: readonly RoleId[] = ["super-admin", "board-admin"];
// Guests can open the same read-only pages as an administrator, but none of the edit/new pages.
const competitionRoles: readonly RoleId[] = ["super-admin", "board-admin", "performance-manager", "match-official", "player", "guest"];
const performanceRoles: readonly RoleId[] = ["super-admin", "board-admin", "performance-manager", "player", "guest"];
const integrityRoles: readonly RoleId[] = ["super-admin", "integrity-officer", "guest"];
const integrityManagerOnlyRoutes = [
  "/integrity/complaints",
  "/integrity/complaints/[complaintId]",
  "/integrity/reports",
];

const profileRoles: readonly RoleId[] = [
  "super-admin",
  "board-admin",
  "performance-manager",
  "match-official",
  "integrity-officer",
];

export const routeAccess: Readonly<Record<string, readonly RoleId[]>> = {
  "/super-admin/dashboard": ["super-admin"],
  "/board-admin/dashboard": ["board-admin"],
  "/performance/dashboard": ["performance-manager"],
  "/match-official/dashboard": ["match-official"],
  "/integrity/dashboard": ["integrity-officer"],
  "/player/dashboard": ["player"],
  "/guest/dashboard": ["guest"],
  "/players": [...managementRoles, "guest"],
  "/players/new": [...registryEditors],
  "/players/[playerId]": [...managementRoles, "integrity-officer", "player", "guest"],
  "/players/[playerId]/edit": [...registryEditors],
  "/teams": [...managementRoles, "guest"],
  "/teams/[teamId]": [...managementRoles, "integrity-officer", "guest"],
  "/tournaments": ["super-admin", "board-admin", "guest"],
  "/tournaments/[tournamentId]": ["super-admin", "board-admin", "guest"],
  "/matches": [...competitionRoles],
  "/matches/[matchId]": [...competitionRoles],
  "/performance/players": ["super-admin", "board-admin", "performance-manager", "guest"],
  "/performance/players/[playerId]": [...performanceRoles],
  "/integrity/complaints": [...integrityRoles],
  "/integrity/complaints/[complaintId]": [...integrityRoles],
  "/integrity/cases": [...integrityRoles],
  "/integrity/cases/[caseId]": [...integrityRoles],
  "/integrity/rulebook": [...integrityRoles],
  "/integrity/rulebook/[ruleId]": [...integrityRoles],
  "/integrity/reports": [...integrityRoles],
  "/profile": [...profileRoles],
  "/super-admin/integrity-officers": [
    "super-admin",
    "guest",
  ],
};

const dynamicRoutePatterns: readonly [RegExp, string][] = [
  [/^\/players\/[^/]+\/edit$/, "/players/[playerId]/edit"],
  [/^\/players\/[^/]+$/, "/players/[playerId]"],
  [/^\/teams\/[^/]+$/, "/teams/[teamId]"],
  [/^\/tournaments\/[^/]+$/, "/tournaments/[tournamentId]"],
  [/^\/matches\/[^/]+$/, "/matches/[matchId]"],
  [/^\/performance\/players\/[^/]+$/, "/performance/players/[playerId]"],
  [/^\/integrity\/complaints\/[^/]+$/, "/integrity/complaints/[complaintId]"],
  [/^\/integrity\/cases\/[^/]+$/, "/integrity/cases/[caseId]"],
  [/^\/integrity\/rulebook\/[^/]+$/, "/integrity/rulebook/[ruleId]"],
];

export function normalizeRoute(pathname: string) {
  if (routeAccess[pathname]) return pathname;
  return dynamicRoutePatterns.find(([pattern]) => pattern.test(pathname))?.[1] ?? pathname;
}

export function canAccessIntegrityOfficer(
  scope: IntegrityScope | undefined,
  pathname: string,
) {
  const normalized = normalizeRoute(pathname);

  if (!routeAccess[normalized]?.includes("integrity-officer")) {
    return false;
  }

  if (scope === "MANAGER") {
    return true;
  }

  if (scope === "INVESTIGATOR") {
    return !integrityManagerOnlyRoutes.includes(normalized);
  }

  return false;
}

export function canAccessRoute(
  role: RoleId,
  pathname: string,
  integrityScope?: IntegrityScope,
) {
  if (role === "integrity-officer") {
    return canAccessIntegrityOfficer(integrityScope, pathname);
  }
  return routeAccess[normalizeRoute(pathname)]?.includes(role) ?? false;
}

export function canAnyRoleAccess(pathname: string) {
  const permitted = routeAccess[normalizeRoute(pathname)];
  return permitted ? allRoles.some((role) => permitted.includes(role)) : false;
}
