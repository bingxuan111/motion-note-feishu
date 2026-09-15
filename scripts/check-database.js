import assert from "node:assert/strict";
import { closeDatabase, getPool, initializeDatabase, selectRecentTrainingPlans } from "../src/database.js";
import { writeTrainingData } from "../src/training-plan-service.js";

let testItemId;
try {
  await initializeDatabase();
  const plan = await writeTrainingData({
    rawContent: `数据库检查训练
训练日期：2026-09-06
预计时长：20 分钟
训练动作要点
1. 徒手深蹲
站位与准备
双脚与肩同宽
动作轨迹
屈髋下蹲后站起
护具使用
护膝
佩戴在膝关节处
如有疼痛立即停止
训练核心原则
热身（3 分钟）
内容
时长
要点
动态拉伸
3 min
活动髋关节
动作 1：徒手深蹲（12 分钟）
组数
3 组
次数
12 次/组
组间休息
60 秒
拉伸放松（5 分钟）
内容
时长
要点
股四头肌拉伸
5 min
每侧保持拉伸`,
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
  assert.equal(stored.items[0].preparation, "双脚与肩同宽");
  assert.equal(stored.items[0].movement_trajectory, "屈髋下蹲后站起");
  assert.equal(stored.pre_workout.length, 1);
  assert.equal(stored.post_workout_stretches.length, 1);
  assert.equal(stored.pre_workout_content_ids.length, 1);
  assert.equal(stored.pre_workout_content_ids[0], stored.pre_workout[0].content_id);
  assert.equal(stored.post_workout_stretch_content_ids.length, 1);
  assert.equal(stored.post_workout_stretch_content_ids[0], stored.post_workout_stretches[0].content_id);
  assert.equal(stored.protective_gear.length, 1);
  assert.equal(stored.protective_gear[0].name, "护膝");
  assert.match(stored.protective_gear[0].precautions, /疼痛/);
  console.log("MySQL schema, transaction write and relation query are working");
} finally {
  if (testItemId) await getPool().execute("DELETE FROM training_plans WHERE item_id = ?", [testItemId]);
  await closeDatabase();
}
