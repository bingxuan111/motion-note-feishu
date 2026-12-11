import test from "node:test";
import assert from "node:assert/strict";
import { parseTrainingDocument } from "../src/training-plan-parser.js";
import { formatImportFailure, formatImportReply } from "../src/feishu-import-message.js";

test("reports skipped rows and invalid or missing fields in the Feishu reply", () => {
  const plan = parseTrainingDocument([
    "",
    "训练日期：2026-02-30",
    "总时长：20 分钟",
    "主训练",
    "| 动作名称 | 组数 | 每组次数 |",
    "| | 3 | 12 |",
    "动作 1：",
    "组数：2",
    "动作 2：杠铃划船",
    "组数：90000组",
    "站位准备：",
    "组间休息：30毫秒",
  ].join("\n"));
  assert.equal(plan.items.length, 1);
  const reply = formatImportReply({ ...plan, parse_status: "structured" });
  assert.match(reply, /^部分导入成功。/);
  assert.match(reply, /文档第 6 行：表格项目名称缺失（未入库）/);
  assert.match(reply, /文档第 7 行：动作名称缺失（未入库）/);
  assert.match(reply, /训练日期（格式不正确或超出范围，相关字段留空）/);
  assert.match(reply, /杠铃划船」：组数（格式不正确或超出范围，相关字段留空）/);
  assert.match(reply, /杠铃划船」：站位准备（缺失，相关字段留空）/);
  assert.match(reply, /组间休息（无法换算成数值，已保留文字）/);
});

test("distinguishes raw-only, successful and failed imports", () => {
  const raw = parseTrainingDocument("训练随记\n今天只记录训练感受");
  assert.match(formatImportReply({ ...raw, parse_status: "raw_only" }), /仅保存了文档原文/);
  const complete = parseTrainingDocument("训练日期：2026-01-10\n总时长：20 分钟\n动作 1：深蹲（20 分钟）\n组数：3\n次数：12\n组间休息：30s");
  assert.deepEqual(complete.import_issues, []);
  assert.match(formatImportReply({ ...complete, parse_status: "structured" }), /^导入成功。训练计划已写入数据库。/);
  const replaced = formatImportReply({ ...complete, parse_status: "structured", replaced_plan_count: 2 });
  assert.match(replaced, /^导入成功。训练计划已写入数据库。\n已替换此文档的 2 条旧计划。/);
  assert.match(formatImportFailure("empty"), /正文为空，未导入数据/);
  assert.match(formatImportFailure("database"), /数据库写入失败/);
});
