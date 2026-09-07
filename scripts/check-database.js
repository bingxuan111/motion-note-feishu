import assert from "node:assert/strict";
import { closeDatabase, getPool, initializeDatabase, selectRecentTrainingPlans } from "../src/database.js";
import { writeTrainingData } from "../src/training-plan-service.js";

let testItemId;
try {
  await initializeDatabase();
  const plan = await writeTrainingData({
    rawContent: "数据库检查训练\n训练日期：2026-09-06\n预计时长：20 分钟\n一、主要训练\n1. 徒手深蹲：3 组 × 12 次，组间休息 60 秒",
    sourceURL: "https://example.com/docx/database-check",
    documentType: "docx",
    documentToken: "database-check",
  });
  testItemId = plan.itemid;

  const recent = await selectRecentTrainingPlans(100);
  const stored = recent.find((candidate) => candidate.itemid === testItemId);
  assert.ok(stored, "new plan should be queryable");
  assert.equal(stored.items.length, 1);
  assert.equal(stored.items[0].name, "徒手深蹲");
  console.log("MySQL schema, transaction write and relation query are working");
} finally {
  if (testItemId) await getPool().execute("DELETE FROM training_plans WHERE item_id = ?", [testItemId]);
  await closeDatabase();
}
