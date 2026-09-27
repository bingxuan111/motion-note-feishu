import assert from "node:assert/strict";
import { closeDatabase, getPool } from "../src/database.js";

const baseURL = `http://127.0.0.1:${process.env.PORT || 3000}`;
const headers = { "x-motionnote-key": process.env.APP_SYNC_SECRET };
let testItemId;

try {
  const health = await fetch(`${baseURL}/health`);
  assert.equal(health.status, 200);

  const unauthorized = await fetch(`${baseURL}/api/latest-plan/abstract`);
  assert.equal(unauthorized.status, 401);

  const write = await fetch(`${baseURL}/api/write-data`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({
      raw_content: `HTTP检查训练
训练日期：2026-09-13
预计时长：20 分钟
训练动作要点
1. 徒手深蹲
站位与准备
双脚与肩同宽
动作轨迹
下蹲后站起
护具使用
护膝
佩戴在膝关节处
疼痛时立即停止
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
      source_url: "https://example.com/docx/http-check",
      document_token: "http-check-token",
    }),
  });
  assert.equal(write.status, 201);
  const written = await write.json();
  testItemId = written.plan.itemid;

  const abstract = await fetch(`${baseURL}/api/latest-plan/abstract`, { headers });
  const abstractBody = await abstract.json();
  assert.equal(abstract.status, 200);
  assert.equal(abstractBody.item_id, testItemId);
  assert.equal(abstractBody.document_url, "https://example.com/docx/http-check");
  assert.equal(abstractBody.document_token, "http-check-token");
  assert.equal(abstractBody.pre_workout_content_ids.length, 1);
  assert.equal(abstractBody.pre_workout_contents[0].id, abstractBody.pre_workout_content_ids[0]);
  assert.equal(abstractBody.pre_workout_contents[0].name, "动态拉伸");
  assert.equal(abstractBody.post_workout_stretch_content_ids.length, 1);
  assert.equal(abstractBody.post_workout_stretch_contents[0].id, abstractBody.post_workout_stretch_content_ids[0]);
  assert.equal(abstractBody.post_workout_stretch_contents[0].name, "股四头肌拉伸");

  const preWorkout = await fetch(`${baseURL}/api/latest-plan/pre_workout?itemid=${testItemId}`, { headers });
  const preWorkoutBody = await preWorkout.json();
  assert.equal(preWorkout.status, 200);
  assert.equal(preWorkoutBody.length, 1);
  assert.equal(preWorkoutBody[0].name, "动态拉伸");

  const postWorkout = await fetch(`${baseURL}/api/latest-plan/post_workout_stretch?itemid=${testItemId}`, { headers });
  const postWorkoutBody = await postWorkout.json();
  assert.equal(postWorkout.status, 200);
  assert.equal(postWorkoutBody.length, 1);
  assert.equal(postWorkoutBody[0].name, "股四头肌拉伸");

  const trainingItem = await fetch(`${baseURL}/api/latest-plan/train_item?itemid=${testItemId}&seqn=1`, { headers });
  const trainingItemBody = await trainingItem.json();
  assert.equal(trainingItem.status, 200);
  assert.equal(trainingItemBody.item_id, testItemId);
  assert.equal(trainingItemBody.sequence_no, 1);
  assert.equal(trainingItemBody.preparation, "双脚与肩同宽");
  assert.equal(trainingItemBody.movement_trajectory, "下蹲后站起");
  assert.equal(Object.hasOwn(trainingItemBody, "created_at"), false);

  const oldLatestPlan = await fetch(`${baseURL}/api/latest-plan`, { headers });
  assert.equal(oldLatestPlan.status, 404);

  const recent = await fetch(`${baseURL}/api/recent-plans?limit=1`, { headers });
  const recentBody = await recent.json();
  assert.equal(recent.status, 200);
  assert.equal(recentBody.count, 1);
  assert.equal(recentBody.plans[0].itemid, testItemId);

  const invalidLimit = await fetch(`${baseURL}/api/recent-plans?limit=101`, { headers });
  assert.equal(invalidLimit.status, 400);
  console.log("HTTP health, authentication, write, latest and recent-plan endpoints are working");
} finally {
  if (testItemId) await getPool().execute("DELETE FROM training_plans WHERE item_id = ?", [testItemId]);
  await closeDatabase();
}
