export function sessionActor(session) {
  if (!session) return { authenticated: false };
  return {
    authenticated: true,
    actor_type: session.actor_type,
    role: session.role,
    tenant_id: session.tenant_id,
    user_id: session.user_id,
    candidate_id: session.candidate_id
  };
}
