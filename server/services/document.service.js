import crypto from "node:crypto";
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { del, get, put } from "@vercel/blob";

export class IDocumentStorageProvider {
  async putObject() {
    throw new Error("putObject must be implemented by a document storage provider");
  }

  async getSecureDownloadUrl() {
    throw new Error("getSecureDownloadUrl must be implemented by a document storage provider");
  }

  async getObject() {
    throw new Error("getObject must be implemented by a document storage provider");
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
    const extension = path.extname(fileName || "").toLowerCase();
    const baseName = path.basename(fileName || "document").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "document";
    const safeCategory = String(category || "documents").toLowerCase().replace(/[^\w-]+/g, "-");
    const storagePath = path.join(
      `tenant-${tenantId || "default"}`,
      safeCategory,
      `${crypto.randomUUID()}-${baseName}${extension && !baseName.toLowerCase().endsWith(extension) ? extension : ""}`
    );
    const destination = path.resolve(this.rootDir, storagePath);
    mkdirSync(path.dirname(destination), { recursive: true });
    copyFileSync(localPath, destination);
    return {
      provider: "local",
      storagePath,
      checksum,
      fileName,
      category,
      tenantId
    };
  }

  async putBuffer({ buffer, tenantId, category, fileName }) {
    const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
    const safeName = path.basename(fileName || "document").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "document";
    const safeCategory = String(category || "documents").toLowerCase().replace(/[^\w-]+/g, "-");
    const storagePath = path.join(`tenant-${tenantId || "default"}`, safeCategory, `${crypto.randomUUID()}-${safeName}`);
    const destination = path.resolve(this.rootDir, storagePath);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, buffer);
    return { provider: "local", storagePath, checksum, fileName: safeName, category, tenantId };
  }

  async getSecureDownloadUrl({ storagePath }) {
    return { url: `/api/documents/download/${encodeURIComponent(storagePath)}`, expiresInSeconds: 300 };
  }

  async deleteObject({ storagePath }) {
    const relative = path.relative(this.rootDir, path.resolve(this.rootDir, storagePath));
    if (!relative || relative.split(path.sep)[0] === ".." || path.isAbsolute(relative)) {
      throw new Error("Document storage path is outside the storage directory.");
    }
    rmSync(path.resolve(this.rootDir, relative), { force: true });
  }

  async getObject({ storagePath }) {
    const resolvedPath = path.isAbsolute(storagePath)
      ? storagePath
      : path.resolve(this.rootDir, storagePath);
    if (!existsSync(resolvedPath)) {
      const legacyPath = path.resolve(process.cwd(), storagePath);
      if (!existsSync(legacyPath)) {
        const error = new Error("Document file is no longer available in local storage.");
        error.statusCode = 404;
        throw error;
      }
      return { body: createReadStream(legacyPath) };
    }
    return { body: createReadStream(resolvedPath) };
  }
}

export class VercelBlobDocumentStorageProvider extends IDocumentStorageProvider {
  constructor({ token, access = "private", getBlob = get } = {}) {
    super();
    this.token = token;
    this.access = access;
    this.getBlob = getBlob;
  }

  objectKey({ tenantId, category, fileName }) {
    const extension = path.extname(fileName || "").toLowerCase();
    const baseName = path.basename(fileName || "document").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "document";
    const safeCategory = String(category || "documents").toLowerCase().replace(/[^\w-]+/g, "-");
    return `tenants/${tenantId || "default"}/${safeCategory}/${crypto.randomUUID()}-${baseName}${extension && !baseName.toLowerCase().endsWith(extension) ? extension : ""}`;
  }

  async putObject({ localPath, tenantId, category, fileName }) {
    const bytes = readFileSync(localPath);
    const checksum = crypto.createHash("sha256").update(bytes).digest("hex");
    const storagePath = this.objectKey({ tenantId, category, fileName });
    const blob = await put(storagePath, bytes, {
      access: this.access,
      addRandomSuffix: false,
      contentType: contentTypeForFile(fileName),
      token: this.token
    });
    return {
      provider: "vercel-blob",
      storagePath: blob.pathname || storagePath,
      downloadUrl: blob.url,
      checksum,
      fileName,
      category,
      tenantId
    };
  }

  async putBuffer({ buffer, tenantId, category, fileName, contentType }) {
    const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
    const storagePath = this.objectKey({ tenantId, category, fileName });
    const blob = await put(storagePath, buffer, {
      access: this.access,
      addRandomSuffix: false,
      contentType: contentType || contentTypeForFile(fileName),
      token: this.token
    });
    return {
      provider: "vercel-blob",
      storagePath: blob.pathname || storagePath,
      downloadUrl: blob.url,
      checksum,
      fileName,
      category,
      tenantId
    };
  }

  async getSecureDownloadUrl({ storagePath }) {
    return { url: `/api/documents/download/${encodeURIComponent(storagePath)}`, expiresInSeconds: 300 };
  }

  async getObject({ storagePath }) {
    const result = await this.getBlob(storagePath, { token: this.token, access: this.access });
    if (!result?.stream) {
      const error = new Error("Document file is no longer available in Blob storage.");
      error.statusCode = 404;
      throw error;
    }
    return {
      body: Readable.fromWeb(result.stream),
      contentType: result.blob.contentType,
      contentLength: result.blob.size
    };
  }

  async deleteObject({ storagePath }) {
    await del(storagePath, { token: this.token });
  }
}

function contentTypeForFile(fileName = "") {
  const extension = path.extname(fileName).toLowerCase();
  if (extension === ".pdf") return "application/pdf";
  if (extension === ".doc") return "application/msword";
  if (extension === ".docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (extension === ".txt") return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

export class S3DocumentStorageProvider extends IDocumentStorageProvider {
  constructor({ bucket, region, client = null, signedUrlTtlSeconds = 300 } = {}) {
    super();
    if (!bucket) throw new Error("S3 document storage requires S3_DOCUMENT_BUCKET.");
    this.bucket = bucket;
    this.region = region;
    this.signedUrlTtlSeconds = Number(signedUrlTtlSeconds || 300);
    this.client = client || new S3Client({ region });
  }

  objectKey({ tenantId, category, fileName }) {
    const extension = path.extname(fileName || "").toLowerCase();
    const baseName = path.basename(fileName || "document").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "document";
    const safeCategory = String(category || "documents").toLowerCase().replace(/[^\w-]+/g, "-");
    return `tenant/${tenantId || "default"}/${safeCategory}/${crypto.randomUUID()}-${baseName}${extension && !baseName.toLowerCase().endsWith(extension) ? extension : ""}`;
  }

  async putObject({ localPath, tenantId, category, fileName }) {
    const bytes = readFileSync(localPath);
    return this.putBuffer({ buffer: bytes, tenantId, category, fileName, contentType: contentTypeForFile(fileName) });
  }

  async putBuffer({ buffer, tenantId, category, fileName, contentType }) {
    const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
    const storagePath = this.objectKey({ tenantId, category, fileName });
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: storagePath,
      Body: buffer,
      ContentType: contentType || contentTypeForFile(fileName),
      Metadata: {
        tenant_id: String(tenantId || "default"),
        category: String(category || "documents"),
        checksum_sha256: checksum,
        original_file_name: String(fileName || "document").slice(0, 512)
      }
    }));
    return {
      provider: "s3",
      storagePath,
      checksum,
      fileName,
      category,
      tenantId
    };
  }

  async getSecureDownloadUrl({ storagePath }) {
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: storagePath });
    const url = await getSignedUrl(this.client, command, { expiresIn: this.signedUrlTtlSeconds });
    return { url, expiresInSeconds: this.signedUrlTtlSeconds };
  }

  async deleteObject({ storagePath }) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storagePath }));
  }

  async getObject({ storagePath }) {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: storagePath }));
    if (!response.Body) {
      const error = new Error("Document file is no longer available in S3 storage.");
      error.statusCode = 404;
      throw error;
    }
    return {
      body: response.Body,
      contentType: response.ContentType,
      contentLength: response.ContentLength
    };
  }
}

export function createDocumentStorageProvider(config = process.env) {
  if (config.DOCUMENT_STORAGE_PROVIDER === "s3") {
    return new S3DocumentStorageProvider({
      bucket: config.S3_DOCUMENT_BUCKET,
      region: config.S3_REGION || config.AWS_REGION || config.AWS_DEFAULT_REGION,
      signedUrlTtlSeconds: config.S3_SIGNED_URL_TTL_SECONDS || 300
    });
  }
  if (config.DOCUMENT_STORAGE_PROVIDER === "vercel-blob") {
    return new VercelBlobDocumentStorageProvider({
      token: config.BLOB_READ_WRITE_TOKEN,
      access: config.BLOB_ACCESS || "private"
    });
  }
  return new LocalDocumentStorageProvider({ rootDir: config.RMM_DOCUMENT_ROOT || "data/applicant-documents" });
}
