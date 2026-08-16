import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { createDocumentStorageProvider } from "../server/services/document.service.js";
import { getDb } from "../server/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

dotenv.config({ path: path.join(rootDir, ".env.local"), override: false, quiet: true });
dotenv.config({ path: path.join(rootDir, ".env"), override: false, quiet: true });

if (!process.env.BLOB_READ_WRITE_TOKEN) {
  throw new Error("BLOB_READ_WRITE_TOKEN is required to upload existing local documents to Vercel Blob.");
}

process.env.DOCUMENT_STORAGE_PROVIDER = "vercel-blob";
const db = getDb();
const provider = createDocumentStorageProvider(process.env);

function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}

function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}

function localPathFromBlobId(blobId) {
  if (!blobId || String(blobId).startsWith("vercel-blob://")) return null;
  const value = String(blobId).replace(/^local:\/\//, "");
  if (path.isAbsolute(value) && existsSync(value)) return value;
  const direct = path.resolve(rootDir, value);
  if (existsSync(direct)) return direct;
  const documentPath = path.resolve(rootDir, "data", "applicant-documents", value);
  if (existsSync(documentPath)) return documentPath;
  return null;
}

let uploaded = 0;
let skipped = 0;

for (const document of all(`
  SELECT cd.*, c.tenant_id
  FROM candidate_documents cd
  JOIN candidates c ON c.id = cd.candidate_id
  WHERE cd.blob_id NOT LIKE 'vercel-blob://%'
`)) {
  const localPath = localPathFromBlobId(document.blob_id);
  if (!localPath) {
    skipped += 1;
    continue;
  }
  const stored = await provider.putObject({
    localPath,
    tenantId: document.tenant_id,
    category: document.category,
    fileName: document.file_name
  });
  const nextBlobId = `${stored.provider}://${stored.storagePath}`;
  run("UPDATE candidate_documents SET blob_id = ? WHERE id = ?", nextBlobId, document.id);
  run("UPDATE candidates SET resume_blob_id = ? WHERE id = ? AND resume_blob_id = ?", nextBlobId, document.candidate_id, document.blob_id);
  uploaded += 1;
}

for (const metadata of all(`
  SELECT *
  FROM document_metadata
  WHERE storage_provider <> 'vercel-blob'
`)) {
  const localPath = localPathFromBlobId(metadata.storage_path);
  if (!localPath) {
    skipped += 1;
    continue;
  }
  const stored = await provider.putObject({
    localPath,
    tenantId: metadata.tenant_id,
    category: metadata.category,
    fileName: metadata.file_name
  });
  run(`
    UPDATE document_metadata
    SET storage_provider = ?, storage_path = ?, checksum = ?
    WHERE id = ?
  `, stored.provider, stored.storagePath, stored.checksum, metadata.id);
  uploaded += 1;
}

console.log(JSON.stringify({ uploaded, skipped }, null, 2));
