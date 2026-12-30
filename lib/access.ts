/** Role homes and path allow-lists. Pure: no database. */

import type { Role } from "./rbac.ts";

export const MARKETING_PATHS = [
  "/app/marketing",
  "/app/leads",
  "/app/followups",
  "/app/appointments",
  "/app/referrals",
  "/app/security",
  "/app/sop",
] as const;

export const HR_PATHS = [
  "/app/staff",
  "/app/security",
  "/app/sop",
  "/api/payroll",
] as const;

/** Staff document files are opened from the HR vault. */
const HR_EXTRA = ["/app/files"] as const;

function cleanPath(pathname: string): string {
  const path = pathname.split("?")[0] || "/";
  if (path.length > 1 && path.endsWith("/")) return path.slice(0, -1);
  return path;
}

function matches(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Where each role lands after sign-in, and where the brand mark should go. */
export function roleHome(role: Role): string {
  switch (role) {
    case "owner":
    case "area_manager":
      return "/app/overview";
    case "manager":
      return "/app/desk";
    case "marketing":
      return "/app/marketing";
    case "hr":
      return "/app/staff";
    case "accountant":
      return "/app/books";
    case "treasury":
      return "/app/treasury";
    case "compliance":
      return "/app/holds";
    default:
      return "/app";
  }
}

/**
 * Marketing and HR may open only their department modules.
 * Every other role keeps the existing page-level guards.
 */
export function canAccessPath(role: Role, pathname: string): boolean {
  const path = cleanPath(pathname);
  if (
    path === "/" ||
    path.startsWith("/login") ||
    path.startsWith("/v/") ||
    path.startsWith("/q/") ||
    path.startsWith("/api/rates") ||
    path.startsWith("/_next")
  ) {
    return true;
  }
  if (role === "marketing") return MARKETING_PATHS.some((p) => matches(path, p));
  if (role === "hr") {
    return HR_PATHS.some((p) => matches(path, p)) || HR_EXTRA.some((p) => matches(path, p));
  }
  return true;
}

export function denyHome(role: Role): string {
  return `${roleHome(role)}?error=${encodeURIComponent("You do not have access to that.")}`;
}
