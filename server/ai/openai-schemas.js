import { z } from "zod";

export const recommendationExplanationSchema = z.object({
  summary: z.string().min(1).max(700),
  strengths: z.array(z.string().min(1).max(240)).max(6).default([]),
  risks: z.array(z.string().min(1).max(240)).max(6).default([]),
  recruiter_next_step: z.string().min(1).max(300),
  confidence: z.number().min(0).max(1).default(0.7),
  human_review_required: z.literal(true).default(true)
});

export const analyticsAnswerSchema = z.object({
  answer: z.string().min(1).max(1200),
  metrics_used: z.array(z.string()).default([]),
  findings: z.array(z.string()).default([]),
  recommended_actions: z.array(z.string()).default([]),
  limitations: z.array(z.string()).default([]),
  data_as_of: z.string()
});

export function zodJsonSchema(name, schema) {
  // Small hand-authored JSON schema for the models used in this app. Zod remains
  // the runtime authority after the model returns data.
  if (schema === recommendationExplanationSchema) {
    return {
      type: "json_schema",
      name,
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["summary", "strengths", "risks", "recruiter_next_step", "confidence", "human_review_required"],
        properties: {
          summary: { type: "string" },
          strengths: { type: "array", items: { type: "string" } },
          risks: { type: "array", items: { type: "string" } },
          recruiter_next_step: { type: "string" },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          human_review_required: { type: "boolean", const: true }
        }
      }
    };
  }
  return {
    type: "json_schema",
    name,
    strict: true,
    schema: {
      type: "object",
      additionalProperties: true
    }
  };
}
