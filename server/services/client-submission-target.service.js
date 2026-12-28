export function requisitionClientTarget(one, tenantId, requisitionId) {
  return one(`
    WITH origins AS (
      SELECT id, service_client_id, requirement_code
      FROM service_requirements
      WHERE tenant_id = ? AND requisition_id = ?
        AND COALESCE(json_extract(fulfillment_strategy_json, '$.source'), '') <> 'requisition_send_to_client'
    )
    SELECT origin.id AS requirement_id, origin.requirement_code, client.*
    FROM origins origin
    JOIN service_clients client ON client.id = origin.service_client_id AND client.tenant_id = ?
    WHERE NOT EXISTS (SELECT 1 FROM origins other WHERE other.service_client_id <> origin.service_client_id)
    ORDER BY origin.id
    LIMIT 1
  `, tenantId, requisitionId, tenantId);
}

export function submissionMatchesClient(one, submission) {
  if (Number(submission.requirement_client_id) !== Number(submission.service_client_id)) return false;
  return !submission.requisition_id || Number(requisitionClientTarget(
    one, submission.tenant_id, submission.requisition_id
  )?.id) === Number(submission.service_client_id);
}
