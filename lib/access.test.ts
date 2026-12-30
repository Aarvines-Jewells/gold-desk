import assert from "node:assert/strict";
import { test } from "node:test";
import { canAccessPath, roleHome } from "./access.ts";
import { defaultLimit } from "./rbac.ts";
import { navForRole } from "./nav.ts";

test("each role lands on its department home", () => {
  assert.equal(roleHome("owner"), "/app/overview");
  assert.equal(roleHome("area_manager"), "/app/overview");
  assert.equal(roleHome("manager"), "/app/desk");
  assert.equal(roleHome("marketing"), "/app/marketing");
  assert.equal(roleHome("hr"), "/app/staff");
  assert.equal(roleHome("accountant"), "/app/books");
  assert.equal(roleHome("treasury"), "/app/treasury");
  assert.equal(roleHome("compliance"), "/app/holds");
  assert.equal(roleHome("counter"), "/app");
  assert.equal(roleHome("appraiser"), "/app");
  assert.equal(roleHome("field"), "/app");
});

test("marketing and hr have zero payout, top-up and transfer limits", () => {
  for (const role of ["marketing", "hr"] as const) {
    assert.equal(defaultLimit(role, "payout"), 0);
    assert.equal(defaultLimit(role, "topup"), 0);
    assert.equal(defaultLimit(role, "transfer"), 0);
  }
});

test("marketing may open only marketing modules", () => {
  for (const path of ["/app/marketing", "/app/marketing/export/meta", "/app/leads", "/app/followups", "/app/appointments", "/app/referrals", "/app/security", "/app/sop", "/"]) {
    assert.equal(canAccessPath("marketing", path), true, path);
  }
  for (const path of ["/app", "/app/tickets/1", "/app/books", "/app/treasury", "/app/vendors", "/app/lots", "/app/dispatch", "/app/staff/payroll", "/app/holds", "/app/police", "/app/settings", "/app/audit"]) {
    assert.equal(canAccessPath("marketing", path), false, path);
  }
});

test("hr may open only people modules", () => {
  for (const path of ["/app/staff", "/app/staff/leave", "/app/staff/payroll", "/app/staff/payroll/export", "/api/payroll/12/payslip", "/app/staff/documents", "/app/files/9", "/app/security", "/app/sop", "/"]) {
    assert.equal(canAccessPath("hr", path), true, path);
  }
  for (const path of ["/app", "/app/tickets/1", "/app/books", "/app/treasury", "/app/vendors", "/app/lots", "/app/dispatch", "/app/marketing", "/app/leads", "/app/holds", "/app/police", "/app/settings", "/app/audit"]) {
    assert.equal(canAccessPath("hr", path), false, path);
  }
});

test("department nav hides modules the role cannot open", () => {
  const marketing = navForRole("marketing").links.map((l) => l.href);
  assert.deepEqual(marketing.filter((h) => h !== "/").sort(), ["/app/appointments", "/app/followups", "/app/leads", "/app/marketing", "/app/referrals", "/app/security", "/app/sop"].sort());
  const hr = navForRole("hr").links.map((l) => l.href);
  assert.ok(hr.includes("/app/staff/payroll"));
  assert.equal(hr.includes("/app"), false);
  assert.equal(hr.includes("/app/marketing"), false);
  assert.equal(navForRole("owner").home, "/app/overview");
  assert.equal(navForRole("marketing").tabs.length, 4);
  assert.equal(navForRole("hr").tabs.length, 4);
});
