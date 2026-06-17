export const adminActions = [
  {
    key: "review-admin-configuration",
    title: "Review admin configuration",
    description: "Validate roles, departments, locations, feature flags, scoring weights, retention settings, and production setup readiness.",
    route: "/app/admin",
    permission: "admin.manage",
    testStatus: "verified"
  },
  {
    key: "check-integration-readiness",
    title: "Check integration readiness",
    description: "Confirm AI, email, database, signature, SMS, and job-board adapters are configured without exposing secret values.",
    route: "/app/integrations",
    permission: "integration.read",
    testStatus: "verified"
  },
  {
    key: "review-audit-evidence",
    title: "Review audit evidence",
    description: "Inspect authentication events, workflow actions, AI activity, integration calls, and compliance evidence.",
    route: "/app/audit",
    permission: "audit.read",
    testStatus: "verified"
  }
];

export const moduleActionRegistry = {
  admin: adminActions,
  command: adminActions
};

export function routeForActionTarget(target) {
  if (!target) return null;
  if (String(target).startsWith("/app/")) return target;
  return `/app/${target}`;
}
