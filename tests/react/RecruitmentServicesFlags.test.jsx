import { describe, expect, it } from "vitest";
import { isRecruitmentServicesUiEnabled } from "../../src/modules/recruitment-services/flags.js";

describe("Recruitment Services UI flags", () => {
  it("keeps the module enabled by default and allows explicit opt-out", () => {
    expect(isRecruitmentServicesUiEnabled({})).toBe(true);
    expect(isRecruitmentServicesUiEnabled({ VITE_RECRUITMENT_SERVICES_ENABLED: "false" })).toBe(false);
    expect(isRecruitmentServicesUiEnabled({ VITE_RECRUITMENT_SERVICES_ENABLED: "true" })).toBe(true);
  });
});
