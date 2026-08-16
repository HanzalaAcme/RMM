import assert from "node:assert/strict";
import {
  analyzeModuleAi,
  moduleAiActionContract,
  moduleAiRegistry,
  resolveModuleAiAction
} from "../../server/services/ai/module-ai.service.js";

for (const [moduleKey, definition] of Object.entries(moduleAiRegistry)) {
  assert.ok(definition.actions.length > 0, `${moduleKey} must expose actions`);
  for (const actionKey of definition.actions) {
    assert.equal(resolveModuleAiAction(moduleKey, actionKey), actionKey);
    assert.deepEqual(moduleAiActionContract(moduleKey, actionKey), {
      module: moduleKey,
      action: actionKey,
      mode: "decision-support",
      mutates_records: false,
      human_review_required: true,
      tenant_scoped: true,
      evidence_required: true
    });
  }
}

assert.equal(resolveModuleAiAction("command", "not-real"), null);
assert.equal(resolveModuleAiAction("command", "custom-analysis", "show critical risks"), "critical-risks");

const planner = analyzeModuleAi({
  moduleKey: "planner",
  actionKey: "scheduling-risks",
  data: {
    planner: {
      open_tasks: 7,
      overdue_tasks: 2,
      meetings_today: 1,
      interviews_awaiting_scheduling: 3
    }
  }
});
assert.equal(planner.title, "Recruitment scheduling risk queue");
assert.equal(planner.severity, "High");
assert.ok(planner.evidence.some((item) => item.includes("3 interviews")));
assert.equal(planner.human_review_required, true);

console.log("Module AI action contracts: PASS");
