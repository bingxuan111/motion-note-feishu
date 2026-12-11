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

test("retains cooldown rows measured in seconds or repetitions", () => {
  const result = parseTrainingDocument(`
动作 1：杠铃划船（15 分钟）
拉伸放松（5 分钟）
内容
时长
要点
凳子压背（正压）
15 秒
用小凳子，先正着压背
凳子压背（侧压）
左右各一次
正压后左侧、右侧各压一次
`);

  assert.deepEqual(
    result.post_workout_stretches.map(({ sequence, name, time, duration_minutes, notes }) => ({
      sequence, name, time, duration_minutes, notes,
    })),
    [
      { sequence: 1, name: "凳子压背（正压）", time: "15 秒", duration_minutes: 0.25, notes: "用小凳子，先正着压背" },
      { sequence: 2, name: "凳子压背（侧压）", time: "左右各一次", duration_minutes: null, notes: "正压后左侧、右侧各压一次" },
    ],
  );
  assert.equal(result.items.length, 1);
});

test("keeps rest instructions and converts unambiguous durations to seconds", () => {
  const cases = [
    ["30s", 30],
    ["约 60 sec", 60],
    ["休息 1 min 30 sec 后开始", 90],
    ["一分三十秒", 90],
    ["半分钟", 30],
    ["30–60 秒", 45],
    ["1 分钟至 90 秒", 75],
    ["1′30″", 90],
    ["无需休息", 0],
    ["等呼吸平稳再开始", null],
  ];
  const rows = cases.map(([rest], index) => `动作 ${index + 1}：动作名\n组间休息：${rest}`);
  const structured = parseTrainingDocument(rows.join("\n"));
  assert.deepEqual(structured.items.map(({ rest_text, rest_seconds }) => [rest_text, rest_seconds]), cases);

  const compact = parseTrainingDocument("划船：3 组，组间休息 1 min 30 sec\n深蹲：组间休息 等呼吸平稳再开始");
  assert.deepEqual(compact.items.map(({ rest_text, rest_seconds }) => [rest_text, rest_seconds]), [["1 min 30 sec", 90], ["等呼吸平稳再开始", null]]);
  assert.equal(compact.items[0].duration_minutes, null);
});

test("matches action guidance across demonstration annotations without merging variants", () => {
  const result = parseTrainingDocument(`
训练动作要点
1. 杠铃划船（本课为动作示范讲解）
站位准备：双手半握杆
动作路径：把杆拉到小腹
常见错误：不要耸肩
2. 高位下拉（宽距）
站位与准备
宽握
3. 高位下拉（窄距）
站位与准备
窄握
周中复习计划
动作 1：杠铃划船（（15 分钟））
组间休息
60s
动作 2：高位下拉（窄距）
动作 3：高位下拉
`);
  assert.deepEqual(result.items.map(({ name, preparation, movement_trajectory }) => ({ name, preparation, movement_trajectory })), [
    { name: "杠铃划船", preparation: "双手半握杆", movement_trajectory: "把杆拉到小腹" },
    { name: "高位下拉（窄距）", preparation: "窄握", movement_trajectory: null },
    { name: "高位下拉", preparation: null, movement_trajectory: null },
  ]);
  assert.equal(result.items[0].duration_minutes, 15);
  assert.equal(result.items[0].rest_seconds, 60);
});

test("parses mixed table, list, and field layouts in source order", () => {
  const result = parseTrainingDocument(`
训练日期：２０２４年２月２９日
预计时长：1 小时 15 分钟
## 一、训练前热身
| 动作名称 | 持续时间 | 说明 |
| --- | --- | --- |
| 肩胛活动 | 按需 | 激活背部 |
## 二、主训练
| 项目名称 | 训练组数 | 每组次数 | 组间间歇 | 负重 |
| 吊环划船 | 三组 | 10–12次 | 半分钟 | 自重 |
动作２、深蹲（45s）
**组数**：４组
站位准备：双脚打开
动作轨迹：屈膝下蹲
- 平板支撑：30s，组间休息 1m
## 三、课后拉伸
- 背阔肌放松（每侧 30s）
- 胸肌伸展：按需
- 肩部放松
注意事项
本段不属于训练项目。
`);
  assert.equal(result.time, "2024-02-29");
  assert.equal(result.duration_minutes, 75);
  assert.deepEqual(result.pre_workout.map(({ name, time, notes }) => [name, time, notes]), [["肩胛活动", "按需", "激活背部"]]);
  assert.deepEqual(result.items.map(({ name, sets, duration_minutes, rest_seconds }) => [name, sets, duration_minutes, rest_seconds]),
    [["吊环划船", 3, null, 30], ["深蹲", 4, 0.75, null], ["平板支撑", null, 0.5, 60]]);
  assert.equal(result.items[1].preparation, "双脚打开");
  assert.equal(result.items[1].movement_trajectory, "屈膝下蹲");
  assert.deepEqual(result.post_workout_stretches.map(({ name, time }) => [name, time]),
    [["背阔肌放松", "每侧 30s"], ["胸肌伸展", "按需"], ["肩部放松", null]]);
});

test("keeps the original text when dates and numbers cannot be stored", () => {
  const raw = "训练计划\n训练日期：2026-02-30\n预计时长：100000 小时\n动作 1：测试\n组数：90000组\n备注：留  两个空格";
  const result = parseTrainingDocument(raw);
  assert.equal(result.time, null);
  assert.equal(result.duration_minutes, null);
  assert.equal(result.items[0].sets, null);
  assert.equal(result.raw_content, raw);
});

test("uses named guidance when no separate main training list is present", () => {
  const result = parseTrainingDocument("训练动作要点\n一、杠铃划船\n起始姿势：屈髋\n动作过程：拉到小腹");
  assert.deepEqual(result.items.map(({ name, preparation, movement_trajectory }) => [name, preparation, movement_trajectory]),
    [["杠铃划船", "屈髋", "拉到小腹"]]);
});
