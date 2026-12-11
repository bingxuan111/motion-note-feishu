import { randomUUID } from "node:crypto";
import { insertTrainingPlan } from "./database.js";
import { parseTrainingDocument } from "./training-plan-parser.js";

export async function writeTrainingData({ rawContent, sourceURL, documentType = null, documentToken = null }) {
  if (typeof rawContent !== "string" || !rawContent.trim()) throw new TypeError("raw_content must not be empty");
  if (typeof sourceURL !== "string" || !sourceURL.trim()) throw new TypeError("source_url must not be empty");
  const source = sourceURL.trim();
  try {
    new URL(source);
  } catch {
    throw new TypeError("source_url must be a valid URL");
  }
  if ([...source].length > 2048) throw new TypeError("source_url must be at most 2048 characters");
  for (const [name, value, max] of [["document_type", documentType, 16], ["document_token", documentToken, 255]]) {
    if (value !== null && (typeof value !== "string" || [...value].length > max)) {
      throw new TypeError(name + " must be a string with at most " + max + " characters");
    }
  }

  let analyzed;
  try {
    analyzed = parseTrainingDocument(rawContent);
  } catch (error) {
    console.error("Training document parser failed, saving the original document", error.name);
    analyzed = {
      time: null,
      title: rawContent.trim().split(/\r?\n/, 1)[0],
      duration_minutes: null,
      raw_content: rawContent,
      pre_workout: [],
      items: [],
      post_workout_stretches: [],
      protective_gear: [],
      import_issues: [{ kind: "skipped", location: "文档", field: "解析时发生异常" }],
    };
  }
  const hasStructuredItems = [analyzed.pre_workout, analyzed.items, analyzed.post_workout_stretches, analyzed.protective_gear]
    .some(items => items.length > 0);
  const plan = {
    itemid: randomUUID(),
    ...analyzed,
    source_url: source,
    document_type: documentType,
    document_token: documentToken,
    imported_at: new Date().toISOString(),
  };
  const ids = await insertTrainingPlan(plan);
  return {
    ...plan,
    parse_status: hasStructuredItems ? "structured" : "raw_only",
    replaced_plan_count: ids.replacedPlanCount,
    import_issues: [...analyzed.import_issues, ...ids.issues],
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
