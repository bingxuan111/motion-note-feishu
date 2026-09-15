import test from "node:test";
import assert from "node:assert/strict";
import { parseTrainingDocument } from "../src/training-plan-parser.js";

const structuredSample = `
个人健身笔记

臀腿专项训练记录 · 2026-08-08 私教课

训练动作要点
1. 直腿硬拉
站位与准备
两脚与肩同宽，杠铃置于两脚中间
动作轨迹
杠铃沿大腿上下移动，全程过膝盖
2. 负重臀桥
设置
负重杆卡在胯部，两脚打开至 1.5 倍肩宽
发力
顶胯瞬间靠臀大肌收缩主导

护具使用
助力带
掌心覆盖助力带后由内向外转一圈勒紧
适配硬拉等拉类动作
训练腰带
训练前完全勒紧，通过外力限制腰椎过度弯曲
训练结束后立即松开，避免影响呼吸

训练核心原则

周中复习计划 · 1小时臀腿训练
目标：复习巩固私教课动作
总时长：约 60 分钟
热身（5-8 分钟）
内容
时长
要点
动态拉伸
3 min
髋关节环绕、弓步拉伸、腿摆
空手深蹲
2 min
找发力感，膝盖对齐脚尖
动作 1：直腿硬拉（15 分钟）
项目
内容
组数
4 组
次数
8-12 次/组
重量
每次递增 5kg
组间休息
90 秒
要点
腰背挺直不弯腰
动作 2：负重臀桥（8 分钟）
项目
内容
组数
3 组
次数
12 次/组
重量
40kg 起步
组间休息
60 秒
要点
顶胯时臀大肌收缩
拉伸放松（5 分钟）
内容
时长
要点
臀部拉伸
2 min
每侧 1 分钟
`;

test("parses the supplied Feishu training-plan structure", () => {
  const result = parseTrainingDocument(structuredSample);
  assert.equal(result.time, "2026-08-08");
  assert.equal(result.title, "周中复习计划 · 1小时臀腿训练");
  assert.equal(result.duration_minutes, 60);
  assert.deepEqual(result.pre_workout.map((item) => item.name), ["动态拉伸", "空手深蹲"]);
  assert.deepEqual(result.items.map((item) => item.name), ["直腿硬拉", "负重臀桥"]);
  assert.deepEqual(result.post_workout_stretches.map((item) => item.name), ["臀部拉伸"]);
  assert.equal(result.items[0].sets, 4);
  assert.equal(result.items[0].repetitions_per_set, "8-12 次/组");
  assert.equal(result.items[0].rest_seconds, 90);
  assert.equal(result.items[0].preparation, "两脚与肩同宽，杠铃置于两脚中间");
  assert.equal(result.items[0].movement_trajectory, "杠铃沿大腿上下移动，全程过膝盖");
  assert.equal(result.items[1].training_weight, "40kg 起步");
  assert.equal(result.protective_gear.length, 2);
  assert.equal(result.protective_gear[0].name, "助力带");
  assert.match(result.protective_gear[1].precautions, /立即松开/);
});

test("parses a compact list when the document has no structured sections", () => {
  const result = parseTrainingDocument(`基础训练\n训练日期：2026-09-04\n预计时长：45 分钟\n一、主要训练\n1. 徒手深蹲：3 组 × 12 次，组间休息 60 秒\n2. 负重臀桥：3 组 × 10 次，重量 40kg`);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].name, "徒手深蹲");
  assert.equal(result.items[0].sets, 3);
  assert.equal(result.items[0].rest_seconds, 60);
  assert.equal(result.items[1].training_weight, "40kg");
  assert.deepEqual(result.pre_workout, []);
  assert.deepEqual(result.post_workout_stretches, []);
  assert.deepEqual(result.protective_gear, []);
});
