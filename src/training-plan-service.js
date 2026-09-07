import { randomUUID } from "node:crypto";
import { insertTrainingPlan } from "./database.js";
import { parseTrainingDocument } from "./training-plan-parser.js";

export async function writeTrainingData({ rawContent, sourceURL, documentType = null, documentToken = null }) {
  if (typeof sourceURL !== "string" || !sourceURL.trim()) throw new TypeError("source_url must not be empty");
  try {
    new URL(sourceURL);
  } catch {
    throw new TypeError("source_url must be a valid URL");
  }

  const analyzed = parseTrainingDocument(rawContent);
  const plan = {
    itemid: randomUUID(),
    ...analyzed,
    source_url: sourceURL.trim(),
    document_type: documentType,
    document_token: documentToken,
    imported_at: new Date().toISOString(),
  };
  await insertTrainingPlan(plan);
  return plan;
}
