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
  const ids = await insertTrainingPlan(plan);
  return {
    ...plan,
    pre_workout_content_ids: ids.preWorkoutContentIds,
    post_workout_stretch_content_ids: ids.postWorkoutContentIds,
    pre_workout: plan.pre_workout.map((item, index) => ({ ...item, content_id: ids.preWorkoutContentIds[index] })),
    post_workout_stretches: plan.post_workout_stretches.map((item, index) => ({
      ...item,
      content_id: ids.postWorkoutContentIds[index],
    })),
    protective_gear: plan.protective_gear.map((gear, index) => ({ ...gear, gear_id: ids.protectiveGearIds[index] })),
  };
}
