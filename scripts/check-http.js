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
      raw_content: "HTTP检查训练\n训练日期：2026-09-06\n预计时长：20 分钟\n一、主要训练\n1. 徒手深蹲：3 组 × 12 次，组间休息 60 秒",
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
