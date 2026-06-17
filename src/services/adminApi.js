import { api } from "./api.js";

export function getMasterData() {
  return api("/api/admin/master-data");
}

export function testNeonConnection() {
  return api("/api/integrations/neon/test", { method: "POST", body: JSON.stringify({}) });
}
