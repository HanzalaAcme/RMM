export class IResumeParserProvider {
  async parseResume() {
    throw new Error("parseResume must be implemented by a resume parser provider");
  }
}

export class MockResumeParserProvider extends IResumeParserProvider {
  async parseResume({ candidate, document }) {
    return {
      provider: "mock",
      parserVersion: "dev-structured-v1",
      confidence: 0.72,
      reviewStatus: "manual_review",
      parsed: {
        name: candidate?.full_name || null,
        email: candidate?.email_normalized || null,
        phone: candidate?.phone_normalized || null,
        education: [],
        experience: [],
        skills: candidate?.skills || [],
        certifications: [],
        languages: candidate?.languages || [],
        source_document: document?.id || null
      }
    };
  }
}

export class AzureDocumentIntelligenceResumeParserProvider extends IResumeParserProvider {
  async parseResume() {
    throw new Error("Azure Document Intelligence parser is not configured.");
  }
}

export class ResumeParserService {
  constructor({ provider = new MockResumeParserProvider(), queue }) {
    this.provider = provider;
    this.queue = queue;
  }

  enqueueParsingJob(payload) {
    if (this.queue) return this.queue(payload);
    return { queued: true, provider: this.provider.constructor.name, payload };
  }

  async parseNow(payload) {
    return this.provider.parseResume(payload);
  }
}
