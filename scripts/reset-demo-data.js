import { getDb } from "../server/db.js";

const db = getDb();
const trialPatterns = ["Trial %", "Demo %", "Security Test %"];

db.exec("BEGIN");
try {
  for (const pattern of trialPatterns) {
    const candidates = db.prepare("SELECT id FROM candidates WHERE full_name LIKE ?").all(pattern);
    for (const candidate of candidates) {
      db.prepare("DELETE FROM applications WHERE candidate_id = ?").run(candidate.id);
      db.prepare("DELETE FROM candidate_documents WHERE candidate_id = ?").run(candidate.id);
      db.prepare("DELETE FROM candidate_identities WHERE candidate_id = ?").run(candidate.id);
      db.prepare("DELETE FROM candidates WHERE id = ?").run(candidate.id);
    }
  }
  db.exec("COMMIT");
  console.log("Demo candidate data reset completed");
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
