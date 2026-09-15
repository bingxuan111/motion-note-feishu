import assert from "node:assert/strict";
import { closeDatabase, getPool } from "../src/database.js";

const baseURL = `http://127.0.0.1:${process.env.PORT || 3000}`;
const headers = { "x-motionnote-key": process.env.APP_SYNC_SECRET };
let testItemId;

try {
  const health = await fetch(`${baseURL}/health`);
  assert.equal(health.status, 200);

  const unauthorized = await fetch(`${baseURL}/api/latest-plan`);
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
    }),
  });
  assert.equal(write.status, 201);
  const written = await write.json();
  testItemId = written.plan.itemid;

  const latest = await fetch(`${baseURL}/api/latest-plan`, { headers });
  const latestBody = await latest.json();
  assert.equal(latest.status, 200);
  assert.equal(latestBody.plan.itemid, testItemId);
  assert.equal(latestBody.plan.items[0].preparation, "双脚与肩同宽");
  assert.equal(latestBody.plan.items[0].movement_trajectory, "下蹲后站起");
  assert.equal(latestBody.plan.pre_workout.length, 1);
  assert.equal(latestBody.plan.post_workout_stretches.length, 1);
  assert.equal(latestBody.plan.pre_workout_content_ids[0], latestBody.plan.pre_workout[0].content_id);
  assert.equal(latestBody.plan.post_workout_stretch_content_ids[0], latestBody.plan.post_workout_stretches[0].content_id);
  assert.equal(latestBody.plan.protective_gear[0].name, "护膝");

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
