export function resolveTenantIdFromSession(session) {
  return session?.tenant_id || null;
}
