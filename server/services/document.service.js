import crypto from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

export class IDocumentStorageProvider {
  async putObject() {
    throw new Error("putObject must be implemented by a document storage provider");
  }

  async getSecureDownloadUrl() {
    throw new Error("getSecureDownloadUrl must be implemented by a document storage provider");
  }
}

export class LocalDocumentStorageProvider extends IDocumentStorageProvider {
  constructor({ rootDir }) {
    super();
    this.rootDir = rootDir;
    mkdirSync(rootDir, { recursive: true });
  }

  async putObject({ localPath, tenantId, category, fileName }) {
    const bytes = readFileSync(localPath);
    const checksum = crypto.createHash("sha256").update(bytes).digest("hex");
    return {
      provider: "local",
      storagePath: path.relative(this.rootDir, localPath),
      checksum,
      fileName,
      category,
      tenantId
    };
  }

  async getSecureDownloadUrl({ storagePath }) {
    return { url: `/api/documents/download/${encodeURIComponent(storagePath)}`, expiresInSeconds: 300 };
  }
}

export class AzureBlobDocumentStorageProvider extends IDocumentStorageProvider {
  async putObject() {
    throw new Error("Azure Blob document storage is not configured. Set AZURE_STORAGE_CONNECTION_STRING and container settings.");
  }

  async getSecureDownloadUrl() {
    throw new Error("Azure Blob secure download URLs require Azure SDK configuration.");
  }
}

export function createDocumentStorageProvider(config = process.env) {
  if (config.DOCUMENT_STORAGE_PROVIDER === "azure-blob") return new AzureBlobDocumentStorageProvider();
  return new LocalDocumentStorageProvider({ rootDir: config.RMM_DOCUMENT_ROOT || "data/applicant-documents" });
}
