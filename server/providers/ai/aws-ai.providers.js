import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { DetectDocumentTextCommand, GetDocumentTextDetectionCommand, StartDocumentTextDetectionCommand, TextractClient } from "@aws-sdk/client-textract";
import { ComprehendClient, DetectDominantLanguageCommand, DetectKeyPhrasesCommand, DetectPiiEntitiesCommand } from "@aws-sdk/client-comprehend";
import { GetTranscriptionJobCommand, StartTranscriptionJobCommand, TranscribeClient } from "@aws-sdk/client-transcribe";
import { BedrockAgentRuntimeClient, RetrieveCommand } from "@aws-sdk/client-bedrock-agent-runtime";
import { InvokeEndpointCommand, SageMakerRuntimeClient } from "@aws-sdk/client-sagemaker-runtime";
import { awsAiConfig } from "../../ai/aws-ai-config.js";

function notConfigured(service) {
  const error = new Error(`${service} is not configured for this environment.`);
  error.code = "AWS_AI_NOT_CONFIGURED";
  return error;
}

export class TextractDocumentProvider {
  constructor({ env = process.env, client = null, s3Client = null } = {}) {
    const root = awsAiConfig(env);
    this.config = root.textract;
    this.s3 = s3Client || (this.config.configured && this.config.resumeBucket ? new S3Client({ region: root.region }) : null);
    this.client = client || (this.config.configured && root.region ? new TextractClient({ region: root.region }) : null);
  }

  async extractText({ bytes, pdf = false }) {
    if (!this.config.configured) throw notConfigured("Amazon Textract");
    const body = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
    if (pdf && !this.s3) {
      throw Object.assign(new Error("A private Textract résumé bucket is required for PDFs."), { code: "TEXTRACT_RESUME_BUCKET_REQUIRED" });
    }
    if (!body.length || (!pdf && body.length > this.config.maxSyncBytes)) {
      const error = new Error("Document is empty or exceeds the configured synchronous Textract limit.");
      error.code = "TEXTRACT_DOCUMENT_SIZE_INVALID";
      throw error;
    }
    const response = pdf
      ? await this.extractFromS3(body)
      : await this.client.send(new DetectDocumentTextCommand({ Document: { Bytes: body } }));
    const lines = (response.Blocks || [])
      .filter((block) => block.BlockType === "LINE" && block.Text)
      .map((block) => block.Text.trim())
      .filter(Boolean);
    return {
      provider: "amazon-textract",
      requestId: response.$metadata?.requestId || null,
      text: lines.join("\n"),
      pages: response.DocumentMetadata?.Pages || null,
      lineCount: lines.length
    };
  }

  async extractFromS3(bytes) {
    const Bucket = this.config.resumeBucket;
    const Key = "textract-resume-temp/" + randomUUID() + ".pdf";
    await this.s3.send(new PutObjectCommand({ Bucket, Key, Body: bytes, ContentType: "application/pdf", ServerSideEncryption: "AES256" }));
    try {
      const abortSignal = AbortSignal.timeout(45000);
      const { JobId } = await this.client.send(new StartDocumentTextDetectionCommand({ DocumentLocation: { S3Object: { Bucket, Name: Key } } }), { abortSignal });
      let response = await this.client.send(new GetDocumentTextDetectionCommand({ JobId }), { abortSignal });
      while (response.JobStatus === "IN_PROGRESS") {
        await delay(1000, undefined, { signal: abortSignal });
        response = await this.client.send(new GetDocumentTextDetectionCommand({ JobId }), { abortSignal });
      }
      if (response.JobStatus !== "SUCCEEDED") throw new Error("Textract did not finish reading all résumé pages.");
      const blocks = [...(response.Blocks || [])];
      let token = response.NextToken;
      while (token) {
        const page = await this.client.send(new GetDocumentTextDetectionCommand({ JobId, NextToken: token }), { abortSignal });
        blocks.push(...(page.Blocks || []));
        token = page.NextToken;
      }
      return { ...response, Blocks: blocks.sort((a, b) => (a.Page || 1) - (b.Page || 1)) };
    } finally {
      await this.s3.send(new DeleteObjectCommand({ Bucket, Key }));
    }
  }
}

export class ComprehendLanguageProvider {
  constructor({ env = process.env, client = null } = {}) {
    const root = awsAiConfig(env);
    this.config = root.comprehend;
    this.client = client || new ComprehendClient({ region: root.region });
  }

  async analyze({ text, includePii = true }) {
    if (!this.config.configured) throw notConfigured("Amazon Comprehend");
    const source = String(text || "").trim().slice(0, 90000);
    if (!source) return { provider: "amazon-comprehend", language: this.config.languageCode, keyPhrases: [], piiEntities: [] };
    const languageResponse = await this.client.send(new DetectDominantLanguageCommand({ Text: source.slice(0, 5000) }));
    const language = languageResponse.Languages?.[0]?.LanguageCode || this.config.languageCode;
    const [keyPhraseResponse, piiResponse] = await Promise.all([
      this.client.send(new DetectKeyPhrasesCommand({ Text: source, LanguageCode: language })),
      includePii
        ? this.client.send(new DetectPiiEntitiesCommand({ Text: source, LanguageCode: language }))
        : Promise.resolve({ Entities: [] })
    ]);
    return {
      provider: "amazon-comprehend",
      language,
      keyPhrases: (keyPhraseResponse.KeyPhrases || []).map((item) => ({ text: item.Text, score: item.Score })),
      piiEntities: (piiResponse.Entities || []).map((item) => ({
        type: item.Type,
        score: item.Score,
        beginOffset: item.BeginOffset,
        endOffset: item.EndOffset
      }))
    };
  }
}

export class TranscribeInterviewProvider {
  constructor({ env = process.env, client = null } = {}) {
    const root = awsAiConfig(env);
    this.config = root.transcribe;
    this.client = client || new TranscribeClient({ region: root.region });
  }

  async start({ jobName, mediaUri, mediaFormat = "mp3" }) {
    if (!this.config.configured) throw notConfigured("Amazon Transcribe");
    const response = await this.client.send(new StartTranscriptionJobCommand({
      TranscriptionJobName: jobName,
      LanguageCode: this.config.languageCode,
      MediaFormat: mediaFormat,
      Media: { MediaFileUri: mediaUri },
      OutputBucketName: this.config.outputBucket,
      Settings: { ShowSpeakerLabels: true, MaxSpeakerLabels: 10 }
    }));
    return { provider: "amazon-transcribe", job: response.TranscriptionJob || null };
  }

  async status(jobName) {
    if (!this.config.configured) throw notConfigured("Amazon Transcribe");
    const response = await this.client.send(new GetTranscriptionJobCommand({ TranscriptionJobName: jobName }));
    return { provider: "amazon-transcribe", job: response.TranscriptionJob || null };
  }
}

export class BedrockKnowledgeBaseProvider {
  constructor({ env = process.env, client = null } = {}) {
    const root = awsAiConfig(env);
    this.config = root.knowledgeBase;
    this.client = client || new BedrockAgentRuntimeClient({ region: root.region });
  }

  async retrieve({ query, resultCount = this.config.resultCount }) {
    if (!this.config.configured) throw notConfigured("Amazon Bedrock Knowledge Bases");
    const response = await this.client.send(new RetrieveCommand({
      knowledgeBaseId: this.config.knowledgeBaseId,
      retrievalQuery: { text: String(query || "").trim() },
      retrievalConfiguration: { vectorSearchConfiguration: { numberOfResults: resultCount } }
    }));
    return {
      provider: "amazon-bedrock-knowledge-bases",
      requestId: response.$metadata?.requestId || null,
      results: (response.retrievalResults || []).map((item) => ({
        text: item.content?.text || "",
        score: item.score ?? null,
        location: item.location || null,
        metadata: item.metadata || {}
      }))
    };
  }
}

export class SageMakerScoringProvider {
  constructor({ env = process.env, client = null } = {}) {
    const root = awsAiConfig(env);
    this.config = root.sagemaker;
    this.timeoutMs = Math.max(1000, Math.min(30000, Number(env.SAGEMAKER_TIMEOUT_MS || 5000)));
    this.client = client || new SageMakerRuntimeClient({ region: root.region });
  }

  async score(payload) {
    if (!this.config.configured) throw notConfigured("Amazon SageMaker");
    const response = await this.client.send(new InvokeEndpointCommand({
      EndpointName: this.config.endpointName,
      ContentType: "application/json",
      Accept: "application/json",
      Body: Buffer.from(JSON.stringify(payload))
    }), { abortSignal: AbortSignal.timeout(this.timeoutMs) });
    const raw = new TextDecoder().decode(response.Body || new Uint8Array());
    if (raw.length > 262144) throw new Error("SageMaker response exceeds the ranking contract limit.");
    return {
      provider: "amazon-sagemaker",
      endpoint: this.config.endpointName,
      requestId: response.$metadata?.requestId || null,
      result: raw ? JSON.parse(raw) : {}
    };
  }
}

export function createTextractProvider(options = {}) {
  const provider = new TextractDocumentProvider(options);
  return provider.config.configured ? provider : null;
}
