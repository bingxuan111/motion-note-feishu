function normalizeText(value) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\u00a0]+/g, " ")
    .replace(/[ ]{2,}/g, " ")
    .trim();
}

function stripSectionPrefix(value) {
  return value.replace(/^[一二三四五六七八九十]+[、.．]\s*/, "").trim();
}

function numberFrom(value) {
  const match = String(value || "").match(/\d+/);
  return match ? Number(match[0]) : null;
}

function minutesFrom(value) {
  const text = String(value || "");
  const rangeMatch = text.match(/(\d+(?:\.\d+)?)\s*[-–~至]\s*(\d+(?:\.\d+)?)\s*(?:分钟|min)/i);
  if (rangeMatch) return Number(((Number(rangeMatch[1]) + Number(rangeMatch[2])) / 2).toFixed(2));
  const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:小时|h(?:ours?)?)/i);
  const minuteMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:分钟|min(?:utes?)?)/i);
  if (hourMatch || minuteMatch) {
    return Number(((Number(hourMatch?.[1] || 0) * 60) + Number(minuteMatch?.[1] || 0)).toFixed(2));
  }
  return null;
}

function secondsFrom(value) {
  const text = String(value || "");
  const secondMatch = text.match(/(\d+(?:\.\d+)?)\s*秒/);
  if (secondMatch) return Math.round(Number(secondMatch[1]));
  const minuteMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:分钟|min)/i);
  return minuteMatch ? Math.round(Number(minuteMatch[1]) * 60) : null;
}

function dateFrom(lines) {
  const candidates = [
    ...lines.filter((line) => /训练日期|训练时间/.test(line)),
    ...lines,
  ];
  for (const line of candidates) {
    const match = line.match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/);
    if (match) {
      const [, year, month, day] = match;
      return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    }
  }
  return null;
}

function titleFrom(lines) {
  return (
    lines.find((line) => /计划/.test(line) && /训练/.test(line)) ||
    lines.find((line) => /训练/.test(line) && /20\d{2}/.test(line)) ||
    lines[0] ||
    "飞书训练计划"
  ).slice(0, 255);
}

function totalDurationFrom(lines, title) {
  const totalLine = lines.find((line) => /总时长|预计时长/.test(line));
  return minutesFrom(totalLine || title);
}

function labeledValue(lines, label) {
  const index = lines.findIndex((line) => line === label);
  return index >= 0 ? lines[index + 1] || null : null;
}

function parseExerciseItems(lines) {
  const headings = [];
  const expression = /^动作\s*(\d+)\s*[:：]\s*(.+?)(?:[（(]\s*([^）)]+)\s*[）)])?$/;
  lines.forEach((line, index) => {
    const match = stripSectionPrefix(line).match(expression);
    if (match) headings.push({ index, sequence: Number(match[1]), name: match[2].trim(), duration: match[3]?.trim() || null });
  });

  return headings.map((heading, position) => {
    const end = headings[position + 1]?.index ?? lines.findIndex((line, index) => index > heading.index && /^拉伸放松/.test(stripSectionPrefix(line)));
    const segment = lines.slice(heading.index + 1, end > heading.index ? end : lines.length);
    const sets = labeledValue(segment, "组数");
    const repetitions = labeledValue(segment, "次数");
    const weight = labeledValue(segment, "重量");
    const rest = labeledValue(segment, "组间休息");
    return {
      sequence: heading.sequence,
      category: "主要训练",
      time: heading.duration,
      duration_minutes: minutesFrom(heading.duration),
      name: heading.name,
      sets: numberFrom(sets),
      repetitions_per_set: repetitions,
      rest_seconds: secondsFrom(rest),
      training_weight: weight,
      preparation: null,
      movement_trajectory: null,
      notes: labeledValue(segment, "要点"),
    };
  });
}

function parseTimedSectionItems(lines, category) {
  const headingIndex = lines.findIndex((line) => {
    const normalized = stripSectionPrefix(line);
    return normalized === category || normalized.startsWith(`${category}（`) || normalized.startsWith(`${category}(`);
  });
  if (headingIndex < 0) return [];

  const isNextSection = (line) => {
    const normalized = stripSectionPrefix(line);
    return /^动作\s*\d+\s*[:：]/.test(normalized) ||
      (category === "热身" && /^拉伸放松/.test(normalized)) ||
      /^(注意事项|训练记录)/.test(normalized);
  };
  const relativeEnd = lines.slice(headingIndex + 1).findIndex(isNextSection);
  const end = relativeEnd < 0 ? lines.length : headingIndex + 1 + relativeEnd;
  const segment = lines.slice(headingIndex + 1, end).filter((line) => !["内容", "时长", "要点"].includes(line));
  const items = [];

  for (let index = 1; index < segment.length; index += 1) {
    const duration = segment[index];
    if (!/^\d+(?:\.\d+)?(?:\s*[-–~至]\s*\d+(?:\.\d+)?)?\s*(?:分钟|min)$/i.test(duration)) continue;
    const name = segment[index - 1];
    if (!name || /^(组数|次数|重量|组间休息)$/.test(name)) continue;
    const notes = segment[index + 1] && !/^\d+(?:\.\d+)?\s*(?:分钟|min)$/i.test(segment[index + 1])
      ? segment[index + 1]
      : null;
    items.push({
      sequence: 0,
      category,
      time: duration,
      duration_minutes: minutesFrom(duration),
      name,
      sets: null,
      repetitions_per_set: null,
      rest_seconds: null,
      training_weight: null,
      preparation: null,
      movement_trajectory: null,
      notes,
    });
  }
  return items;
}

function parseCompactItems(lines) {
  const items = [];
  let category = "训练";
  for (const originalLine of lines) {
    const sectionLine = stripSectionPrefix(originalLine);
    if (/^热身/.test(sectionLine)) category = "热身";
    else if (/^(主要训练|训练动作)/.test(sectionLine)) category = "主要训练";
    else if (/^(拉伸|放松)/.test(sectionLine)) category = "拉伸放松";

    const line = originalLine.replace(/^[-•]\s*/, "").replace(/^\d+[.、]\s*/, "");
    const match = line.match(/^([^：:]+)[：:]\s*(.+)$/);
    if (!match || !/(?:\d+\s*组|\d+\s*次|\d+\s*秒|\d+\s*分钟|\d+\s*min|\d+\s*kg|\d+\s*公斤)/i.test(match[2])) continue;
    if (/^(训练日期|训练时间|预计时长|总时长|目标|建议时间)$/.test(match[1].trim())) continue;
    const details = match[2];
    const setsMatch = details.match(/(\d+)\s*组/);
    const repetitionsMatch = details.match(/(?:[×xX*]|每组)\s*(\d+(?:\s*[-–~至]\s*\d+)?\s*次)/);
    const restMatch = details.match(/组间休息\s*([^，,。；;]+)/);
    const weightMatch = details.match(/(?:重量|负重)\s*([^，,。；;]+)/);
    const durationMatch = details.match(/\d+(?:\.\d+)?(?:\s*[-–~至]\s*\d+(?:\.\d+)?)?\s*(?:分钟|min)/i);
    items.push({
      sequence: items.length + 1,
      category,
      time: durationMatch?.[0] || null,
      duration_minutes: minutesFrom(durationMatch?.[0]),
      name: match[1].trim(),
      sets: setsMatch ? Number(setsMatch[1]) : null,
      repetitions_per_set: repetitionsMatch?.[1]?.replace(/\s+/g, " ") || null,
      rest_seconds: secondsFrom(restMatch?.[1]),
      training_weight: weightMatch?.[1]?.trim() || null,
      preparation: null,
      movement_trajectory: null,
      notes: details,
    });
  }
  return items;
}

function parseActionGuidance(lines) {
  const start = lines.findIndex((line) => line === "训练动作要点");
  if (start < 0) return new Map();
  const relativeEnd = lines.slice(start + 1).findIndex((line) => /^(护具使用|周中复习计划)/.test(line));
  const end = relativeEnd < 0 ? lines.length : start + 1 + relativeEnd;
  const preparationLabels = new Set(["站位与准备", "动作规范", "站位与握法", "设置"]);
  const trajectoryLabels = new Set(["动作轨迹", "发力逻辑", "发力"]);
  const otherLabels = new Set(["常见错误", "重量与组数", "训练安排", "要点"]);
  const guidance = new Map();
  let current = null;
  let mode = null;

  for (const line of lines.slice(start + 1, end)) {
    const action = line.match(/^\d+[.、]\s+(.+)$/);
    if (action) {
      current = { preparation: [], movement_trajectory: [] };
      guidance.set(action[1].trim(), current);
      mode = null;
      continue;
    }
    if (preparationLabels.has(line)) {
      mode = "preparation";
      continue;
    }
    if (trajectoryLabels.has(line)) {
      mode = "movement_trajectory";
      continue;
    }
    if (otherLabels.has(line)) {
      mode = null;
      continue;
    }
    if (current && mode) current[mode].push(line);
  }

  for (const [name, content] of guidance) {
    guidance.set(name, {
      preparation: content.preparation.join("\n") || null,
      movement_trajectory: content.movement_trajectory.join("\n") || null,
    });
  }
  return guidance;
}

function parseProtectiveGear(lines) {
  const start = lines.findIndex((line) => line === "护具使用");
  if (start < 0) return [];
  const relativeEnd = lines.slice(start + 1).findIndex((line) => /^(训练核心原则|周中复习计划)/.test(line));
  const end = relativeEnd < 0 ? lines.length : start + 1 + relativeEnd;
  const gearPattern = /^(助力带|健身手套|训练腰带|举重腰带|护腕|护膝|护肘|护踝|拉力带|举重鞋)(?:[：:]?\s*(.*))?$/;
  const gear = [];
  let current = null;

  const finishCurrent = () => {
    if (!current) return;
    const fragments = current.lines
      .flatMap((line) => line.split(/(?<=[。；;])|，(?=避免|禁止|不可|不要|立即|不提供|不能)/))
      .map((line) => line.trim())
      .filter(Boolean);
    const precautions = fragments.filter((line) => /避免|禁止|不可|不要|立即|不提供|不能|风险|疼痛|不适|过紧/.test(line));
    const usage = fragments.filter((line) => !precautions.includes(line));
    gear.push({
      sequence: gear.length + 1,
      name: current.name,
      usage_instructions: usage.join("\n") || null,
      precautions: precautions.join("\n") || null,
    });
  };

  for (const line of lines.slice(start + 1, end)) {
    const match = line.match(gearPattern);
    if (match) {
      finishCurrent();
      current = { name: match[1], lines: match[2] ? [match[2]] : [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  finishCurrent();
  return gear;
}

export function parseTrainingDocument(rawContent) {
  const normalizedContent = normalizeText(rawContent);
  if (!normalizedContent) throw new TypeError("raw_content must not be empty");
  const lines = normalizedContent.split("\n").map((line) => line.trim()).filter(Boolean);
  const title = titleFrom(lines);
  const guidance = parseActionGuidance(lines);
  const exerciseItems = parseExerciseItems(lines).map((item) => ({
    ...item,
    ...(guidance.get(item.name) || {}),
  }));
  const structuredItems = [
    ...parseTimedSectionItems(lines, "热身"),
    ...exerciseItems,
    ...parseTimedSectionItems(lines, "拉伸放松"),
  ];
  const parsedItems = structuredItems.length > 0 ? structuredItems : parseCompactItems(lines);
  for (const item of parsedItems) Object.assign(item, guidance.get(item.name) || {});
  const preWorkout = parsedItems.filter((item) => item.category === "热身");
  const postWorkoutStretches = parsedItems.filter((item) => item.category === "拉伸放松");
  const items = parsedItems.filter((item) => !["热身", "拉伸放松"].includes(item.category));
  for (const group of [preWorkout, items, postWorkoutStretches]) {
    group.forEach((item, index) => { item.sequence = index + 1; });
  }

  return {
    time: dateFrom(lines),
    title,
    duration_minutes: totalDurationFrom(lines, title),
    raw_content: normalizedContent,
    pre_workout: preWorkout,
    items,
    post_workout_stretches: postWorkoutStretches,
    protective_gear: parseProtectiveGear(lines),
  };
}
