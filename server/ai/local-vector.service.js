const DEFAULT_DIMENSIONS = 96;

const STOP_WORDS = new Set([
  "and", "are", "for", "from", "has", "have", "the", "this", "that", "with", "will", "you",
  "your", "our", "their", "role", "job", "candidate", "required", "preferred", "experience"
]);

const SYNONYMS = new Map([
  ["payroll", ["salary", "compensation", "wages", "hris"]],
  ["finance", ["accounting", "erp", "controls", "audit"]],
  ["analytics", ["reporting", "dashboard", "insights", "bi"]],
  ["integration", ["api", "rest", "middleware", "migration"]],
  ["recruitment", ["talent", "hiring", "sourcing", "ats"]],
  ["governance", ["compliance", "policy", "controls", "audit"]],
  ["javascript", ["node", "react", "frontend"]],
  ["sql", ["database", "postgres", "mysql", "queries"]],
  ["azure", ["cloud", "entra", "blob", "microsoft"]]
]);

export function normalizeAiText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeAiText(value) {
  const rawTokens = normalizeAiText(value)
    .split(/\s+/)
    .map((token) => token.replace(/^-+|-+$/g, ""))
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
  const expanded = [];
  for (const token of rawTokens) {
    expanded.push(token);
    for (const [root, related] of SYNONYMS.entries()) {
      if (token === root || related.includes(token)) {
        expanded.push(root, ...related);
      }
    }
  }
  return expanded;
}

function hashToken(token) {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function textToLocalEmbedding(value, dimensions = DEFAULT_DIMENSIONS) {
  const vector = Array.from({ length: dimensions }, () => 0);
  const tokens = tokenizeAiText(value);
  for (const token of tokens) {
    const hash = hashToken(token);
    const slot = hash % dimensions;
    const sign = hash % 2 === 0 ? 1 : -1;
    const weight = token.length > 4 ? 1.25 : 1;
    vector[slot] += sign * weight;
  }
  const norm = Math.sqrt(vector.reduce((sum, valueAtIndex) => sum + valueAtIndex ** 2, 0)) || 1;
  return vector.map((valueAtIndex) => valueAtIndex / norm);
}

export function cosineSimilarity(left, right) {
  const length = Math.min(left.length, right.length);
  if (!length) return 0;
  let dot = 0;
  for (let index = 0; index < length; index += 1) dot += left[index] * right[index];
  return Math.max(0, Math.min(1, dot));
}

export function requisitionEmbeddingText(requisition = {}) {
  return [
    requisition.title,
    requisition.jd_summary,
    requisition.department,
    requisition.grade,
    requisition.work_mode,
    (requisition.required_skills || []).join(" "),
    (requisition.nice_to_have || []).join(" ")
  ].filter(Boolean).join(" ");
}

export function candidateEmbeddingText(candidate = {}, application = {}) {
  const profile = candidate.profile || {};
  return [
    (candidate.skills || []).join(" "),
    (candidate.languages || []).join(" "),
    candidate.location,
    candidate.work_auth,
    (profile.talent_pools || []).join(" "),
    profile.experience_years ? `${profile.experience_years} years experience` : "",
    (application.matched_skills || []).join(" "),
    application.requisition_title,
    application.stage
  ].filter(Boolean).join(" ");
}

export function localVectorMatch({ queryText, candidate, application, requisition }) {
  const targetText = requisition ? requisitionEmbeddingText(requisition) : queryText;
  const candidateText = candidateEmbeddingText(candidate, application);
  const vectorScore = cosineSimilarity(textToLocalEmbedding(targetText), textToLocalEmbedding(candidateText));
  const queryTokens = new Set(tokenizeAiText(targetText));
  const candidateTokens = new Set(tokenizeAiText(candidateText));
  const matchedConcepts = [...queryTokens].filter((token) => candidateTokens.has(token));
  const missingConcepts = [...queryTokens].filter((token) => !candidateTokens.has(token)).slice(0, 8);
  const lexicalScore = queryTokens.size ? matchedConcepts.length / queryTokens.size : 0;
  const score = Math.round((vectorScore * 0.7 + lexicalScore * 0.3) * 100);
  return {
    score: Math.max(0, Math.min(100, score)),
    vector_score: Math.round(vectorScore * 100),
    lexical_score: Math.round(lexicalScore * 100),
    matched_concepts: matchedConcepts.slice(0, 10),
    missing_concepts: missingConcepts,
    mode: "local-vector"
  };
}
