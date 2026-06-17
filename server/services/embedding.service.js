export class IEmbeddingProvider {
  async embed() {
    throw new Error("embed must be implemented by an embedding provider");
  }
}

export class MockEmbeddingProvider extends IEmbeddingProvider {
  async embed({ text }) {
    const tokens = String(text || "").toLowerCase().split(/\W+/).filter(Boolean);
    return { model: "mock-keyword-v1", dimensions: tokens.length, fingerprint: [...new Set(tokens)].sort().join("|") };
  }
}

export class AzureOpenAIEmbeddingProvider extends IEmbeddingProvider {
  async embed() {
    throw new Error("Azure OpenAI embeddings are not configured.");
  }
}

export class ICandidateVectorIndex {
  async upsertCandidate() {
    throw new Error("upsertCandidate must be implemented by a vector index");
  }

  async searchCandidates() {
    throw new Error("searchCandidates must be implemented by a vector index");
  }
}

export class MockCandidateVectorIndex extends ICandidateVectorIndex {
  async upsertCandidate({ candidateId }) {
    return { vectorDocumentId: `mock-candidate-${candidateId}`, status: "indexed" };
  }

  async searchCandidates({ query }) {
    return { provider: "mock", query, results: [] };
  }
}

export class AzureAISearchCandidateIndex extends ICandidateVectorIndex {
  async upsertCandidate() {
    throw new Error("Azure AI Search candidate index is not configured.");
  }

  async searchCandidates() {
    throw new Error("Azure AI Search candidate index is not configured.");
  }
}
