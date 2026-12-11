const issueLabels = {
  missing: "缺失，相关字段留空",
  invalid: "格式不正确或超出范围，相关字段留空",
  text_only: "无法换算成数值，已保留文字",
  skipped: "未入库",
  truncated: "超出字段长度，完整内容见原文",
};
const issueOrder = ["skipped", "invalid", "missing", "truncated", "text_only"];

function shortText(value, length) {
  const chars = [...value.replace(/\s+/g, " ")];
  return chars.length > length ? chars.slice(0, length).join("") + "…" : chars.join("");
}

export function formatImportReply(plan) {
  const issues = plan.import_issues;
  const rawOnly = plan.parse_status === "raw_only";
  const replacement = plan.replaced_plan_count
    ? `已替换此文档的 ${plan.replaced_plan_count} 条旧计划。\n`
    : "";
  if (!rawOnly && !issues.length) {
    const content = plan.raw_content.replace(/[#*_>]/g, "").replace(/\x60/g, "").replace(/\n{3,}/g, "\n\n").trim();
    const summary = content.length > 900 ? content.slice(0, 900) + "…" : content;
    return `导入成功。训练计划已写入数据库。\n${replacement}共导入 ${plan.pre_workout.length} 项运动前准备、${plan.items.length} 个主训练动作、${plan.post_workout_stretches.length} 项运动后拉伸和 ${plan.protective_gear.length} 种护具。App 里点“同步最新私教课”即可导入。\n\n${summary}`;
  }

  const firstLine = rawOnly
    ? "仅保存了文档原文，未识别到可入库的训练项目。"
    : `部分导入成功。已写入 ${plan.pre_workout.length} 项热身、${plan.items.length} 项主训练、${plan.post_workout_stretches.length} 项拉伸和 ${plan.protective_gear.length} 项护具。以下数据需要核对。`;
  const visible = issues.toSorted((left, right) => issueOrder.indexOf(left.kind) - issueOrder.indexOf(right.kind))
    .slice(0, 8).map(({ kind, location, field }) =>
    `• ${shortText(location, 60)}：${shortText(field, 45)}（${issueLabels[kind]}）`);
  if (issues.length > visible.length) visible.push(`另有 ${issues.length - visible.length} 项未逐条显示。`);
  return [firstLine, ...(replacement ? [replacement.trimEnd()] : []), ...visible, "请在原文中补全或修正对应数据后重新发送链接。"].join("\n");
}

export function formatImportFailure(stage) {
  return {
    message: "未能读取这条消息，未导入数据。请直接发送飞书训练文档链接。",
    document: "无法读取飞书文档，未导入数据。请检查链接、文档权限或文档类型后重试。",
    empty: "文档正文为空，未导入数据。请补充训练计划正文后重新发送链接。",
    data: "文档来源信息缺失或格式不正确，未导入数据。请重新发送完整的飞书文档链接。",
    database: "数据库写入失败。请稍后重试，若仍失败请联系管理员检查服务。",
  }[stage];
}
