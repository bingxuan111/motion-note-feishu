const maxSmallInt = 65_535;
const unspecified = /^(?:-|—|–|暂无|待定|不限|自定|按需|视情况|无|N\/A)$/i;

function normalizeText(value) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError("raw_content must not be empty");
  return value.replace(/\r\n?/g, "\n").trim();
}

function stripSectionPrefix(value) {
  return value
    .replace(/^#{1,6}\s+/, "")
    .replace(/^(?:[一二三四五六七八九十]+|\d+|[０-９]+)[、.．)）]\s*/, "")
    .replace(/^[•●▪*-]\s+/, "")
    .trim();
}

function plainLabel(value) {
  return stripSectionPrefix(value).replace(/^(?:\*\*|__)(.+)(?:\*\*|__)$/, "$1").trim();
}

const warmUpHeading = /^(?:训练前热身|运动前热身|运动前准备|训练前准备|热身运动|热身)/;
const cooldownHeading = /^(?:训练后拉伸(?:放松)?|运动后拉伸(?:放松)?|课后拉伸|拉伸与放松|拉伸放松|收操放松|冷身|收操|拉伸|放松)/;
const mainHeading = /^(?:主要训练|主训练|正式训练|训练动作)(?!要点)/;
const nonExerciseHeading = /^(?:注意事项|训练记录|护具(?:使用|建议)?|训练核心原则|训练知识要点|周中复习计划|复习计划)(?:$|\s|[：:（(·])/;

function sectionType(line) {
  const heading = plainLabel(line);
  for (const [pattern, type] of [[warmUpHeading, "热身"], [cooldownHeading, "拉伸放松"], [mainHeading, "主要训练"]]) {
    const match = heading.match(pattern);
    if (match && /^(?:[：:]?\s*$|[：:]?\s*[（(\d半一二两三四五六七八九十])/.test(heading.slice(match[0].length))) return type;
  }
  return null;
}

function tableCells(line) {
  if (line.includes("\t")) return line.split("\t").map(cell => cell.trim());
  if (!/[|｜]/.test(line)) return null;
  const cells = line.replace(/^[|｜]\s*|\s*[|｜]$/g, "").split(/[|｜]/).map(cell => cell.trim());
  return cells.length > 1 ? cells : null;
}

const fieldLabels = new Map([
  ["组数", "sets"], ["训练组数", "sets"],
  ["次数", "repetitions"], ["每组次数", "repetitions"], ["重复次数", "repetitions"], ["每组", "repetitions"],
  ["组间休息", "rest"], ["组间间歇", "rest"], ["休息", "rest"], ["间歇", "rest"], ["休息时间", "rest"],
  ["重量", "weight"], ["负重", "weight"], ["配重", "weight"], ["训练重量", "weight"],
  ["时长", "duration"], ["时间", "duration"], ["训练时长", "duration"], ["持续时间", "duration"],
  ["要点", "notes"], ["备注", "notes"], ["说明", "notes"], ["动作要点", "notes"], ["注意事项", "notes"],
  ["站位与准备", "preparation"], ["站位准备", "preparation"], ["动作准备", "preparation"], ["做前准备", "preparation"], ["动作规范", "preparation"], ["站位与握法", "preparation"], ["起始姿势", "preparation"], ["准备", "preparation"], ["设置", "preparation"],
  ["动作轨迹", "movement_trajectory"], ["动作路径", "movement_trajectory"], ["发力逻辑", "movement_trajectory"], ["动作过程", "movement_trajectory"], ["发力", "movement_trajectory"],
  ["项目名称", "name"], ["动作名称", "name"], ["训练项目", "name"], ["动作", "name"], ["名称", "name"], ["内容", "name"], ["项目", "name"],
]);

function fieldValue(line) {
  const cells = tableCells(line);
  const [label, value] = cells?.length === 2 ? cells : line.split(/[:：]/, 1);
  const key = fieldLabels.get(plainLabel(label).replace(/\s+/g, ""));
  return key ? { key, value: (value ?? line.slice(label.length + 1)).trim() } : null;
}

function itemFields(lines) {
  const fields = {};
  const declared = new Set();
  let key;
  for (const line of lines) {
    if (/^(?:项目|字段)\s*[|｜\t]\s*(?:内容|值)$/.test(line)) continue;
    const field = fieldValue(line);
    if (field) {
      key = field.key === "name" ? undefined : field.key;
      if (key) declared.add(key);
      if (key && field.value) fields[key] = field.value;
    } else if (key && !fields[key]) {
      fields[key] = line;
    } else if (key && ["notes", "preparation", "movement_trajectory"].includes(key)) {
      fields[key] += "\n" + line;
    }
  }
  return { fields, declared };
}

const reportableFields = new Map([
  ["sets", "组数"], ["repetitions", "每组次数"], ["rest", "组间休息"], ["duration", "时长"],
  ["weight", "重量"], ["preparation", "站位准备"], ["movement_trajectory", "动作轨迹"],
]);

function numberFrom(value) {
  const text = String(value || "").normalize("NFKC");
  const match = text.match(new RegExp("^(?:约|共)?\\s*(" + clockAmount + ")\\s*(?:组|$)"));
  if (!match) return null;
  const number = clockQuantity(match[1]);
  return Number.isInteger(number) && number <= maxSmallInt ? number : null;
}

function minutesFrom(value, max = 999_999.99) {
  const seconds = secondsFrom(value);
  const minutes = seconds === null ? null : Number((seconds / 60).toFixed(2));
  return minutes !== null && minutes <= max ? minutes : null;
}

const clockAmount = String.raw`\d+(?:\.\d+)?|半|[一二两三四五六七八九]?十[一二三四五六七八九]?|[零〇一二两三四五六七八九]`;
const clockUnit = String.raw`小时|钟头|时|分钟|分|秒钟|秒|[′']|[″"]|(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])`;
const clockDuration = new RegExp(
  String.raw`(${clockAmount})\s*(?:(${clockUnit})?\s*[-–—~至到]\s*(${clockAmount})\s*(${clockUnit})|(${clockUnit}))`,
  "gi",
);
const chineseDigits = new Map(Object.entries({ 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }));

function clockQuantity(amount) {
  if (amount === "半") return 0.5;
  if (!amount.includes("十")) return chineseDigits.get(amount) ?? Number(amount);
  const [tens, ones] = amount.split("十");
  return (chineseDigits.get(tens) ?? 1) * 10 + (chineseDigits.get(ones) ?? 0);
}

function secondsPerUnit(unit) {
  if (/^(?:小时|钟头|时|h)/i.test(unit)) return 3600;
  return /^(?:分|m|[′'])/i.test(unit) ? 60 : 1;
}

function secondsFrom(value) {
  if (!value) return null;
  const text = value.replaceAll("″", '"').normalize("NFKC").trim();
  if (/^(?:无|无休息|无需休息|不休息|免休息|no\s*rest)[。.!！]?$/i.test(text)) return 0;
  const durations = [...text.matchAll(clockDuration)];
  if (durations.length === 0) return null;

  let seconds = 0;
  let previous;
  let previousUnit = Infinity;
  for (const match of durations) {
    const [, first, firstUnit, end, endUnit, singleUnit] = match;
    const unit = secondsPerUnit(singleUnit || endUnit);
    if (previous) {
      const between = text.slice(previous.index + previous[0].length, match.index);
      if (!singleUnit || !previous[5] || unit >= previousUnit || !/^\s*(?:又\s*)?$/.test(between)) return null;
    }
    const start = clockQuantity(first) * (firstUnit ? secondsPerUnit(firstUnit) : unit);
    seconds += singleUnit ? start : (start + clockQuantity(end) * unit) / 2;
    previous = match;
    previousUnit = unit;
  }
  return seconds <= 4_294_967_295 ? Math.round(seconds) : null;
}

function dateFrom(lines) {
  const candidates = [
    ...lines.filter((line) => /训练日期|训练时间/.test(line)),
    ...lines,
  ];
  for (const line of candidates) {
    const match = line.normalize("NFKC").match(/\b(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?!\d)/);
    if (match) {
      const [, year, month, day] = match;
      const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
      if (date.getUTCFullYear() === Number(year) && date.getUTCMonth() + 1 === Number(month) && date.getUTCDate() === Number(day)) {
        return date.toISOString().slice(0, 10);
      }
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
  );
}

function totalDurationFrom(lines, title) {
  const label = /^(?:总时长|预计时长|训练总时长)\s*[:：]?\s*/;
  const index = lines.findIndex(line => label.test(stripSectionPrefix(line)));
  const total = index < 0 ? title : stripSectionPrefix(lines[index]).replace(label, "") || lines[index + 1];
  const minutes = minutesFrom(total, maxSmallInt);
  return minutes === null ? null : Math.round(minutes);
}

function actionTitle(line) {
  return stripSectionPrefix(line).match(/^(?:训练)?动作\s*[0-9０-９一二三四五六七八九十]+\s*(?:[:：、.．-]\s*|\s+)(.+)$/)?.[1];
}

function titleAndDuration(title) {
  const suffix = title.match(/[（(]+\s*([^（）()]+?)\s*[）)]+\s*$/);
  const duration = suffix && timedSectionDuration(suffix[1]) ? suffix[1] : null;
  return { name: duration ? title.slice(0, suffix.index).trim() : title.trim(), duration };
}

function exerciseItem(name, fields = {}, category = "主要训练", issues, declared = []) {
  const minutes = minutesFrom(fields.duration);
  const sets = numberFrom(fields.sets);
  const rest = secondsFrom(fields.rest);
  const location = category + "「" + name + "」";
  for (const key of declared) {
    if (reportableFields.has(key) && !fields[key]) {
      issues?.push({ kind: "missing", location, field: reportableFields.get(key) });
    }
  }
  if (fields.sets && sets === null && !unspecified.test(fields.sets)) {
    issues?.push({ kind: "invalid", location, field: "组数" });
  }
  // Descriptions and counts are valid text even if they cannot be expressed in minutes or seconds.
  if (minutes === null && fields.duration && /\d/.test(fields.duration.normalize("NFKC")) && !timedSectionDuration(fields.duration)) {
    issues?.push({ kind: "text_only", location, field: "时长" });
  }
  if (rest === null && fields.rest && /\d/.test(fields.rest.normalize("NFKC"))) {
    issues?.push({ kind: "text_only", location, field: "组间休息" });
  }
  return {
    sequence: 0,
    category,
    time: fields.duration ?? null,
    duration_minutes: minutes,
    name,
    sets,
    repetitions_per_set: fields.repetitions ?? null,
    rest_seconds: rest,
    rest_text: fields.rest ?? null,
    training_weight: fields.weight ?? null,
    preparation: fields.preparation ?? null,
    movement_trajectory: fields.movement_trajectory ?? null,
    notes: fields.notes ?? null,
  };
}

function parseExerciseItems(lines, issues, lineNumbers) {
  const headings = [];
  lines.forEach((line, index) => {
    const title = actionTitle(line);
    if (title && !unspecified.test(title)) headings.push({ index, ...titleAndDuration(title) });
    else if (title) headings.push({ index, name: "" });
    else if (/^(?:训练)?动作\s*[0-9０-９一二三四五六七八九十]+\s*[:：、.．-]?$/.test(stripSectionPrefix(line))) {
      headings.push({ index, name: "" });
    }
  });

  return headings.map((heading, position) => {
    if (!heading.name) {
      issues.push({ kind: "skipped", location: "文档第 " + lineNumbers[heading.index] + " 行", field: "动作名称缺失" });
      return { index: heading.index, item: null };
    }
    const following = lines.slice(heading.index + 1, headings[position + 1]?.index);
    const boundary = following.findIndex(line =>
      sectionType(line) || nonExerciseHeading.test(stripSectionPrefix(line))
      || tableColumns(line) || parseCompactItem(line, "主要训练"));
    const { fields, declared } = itemFields(boundary < 0 ? following : following.slice(0, boundary));
    return {
      index: heading.index,
      item: exerciseItem(heading.name, { duration: heading.duration, ...fields }, "主要训练", issues, declared),
    };
  });
}

function timedSectionDuration(text) {
  const value = text.normalize("NFKC").trim();
  if (unspecified.test(value)) return true;
  if (/^(?:左右(?:两侧)?|每侧|每边|两侧|双侧)?\s*(?:各\s*)?[0-9零〇一二两三四五六七八九十百]+\s*(?:次|组)(?:\s*[/／]\s*(?:侧|组))?$/.test(value)) return true;
  return /[0-9半零一二两三四五六七八九十]/.test(value)
    && /(?:秒钟?|分钟?|小时|[smh]|secs?|seconds?|mins?|minutes?|hrs?|hours?|[′″'"])(?:\s*(?:[/／]侧|每侧|左右各))?$/i.test(value)
    && secondsFrom(value) !== null;
}

function parseTimedRows(entries, category, issues) {
  const rows = entries.filter(({ line }) => !fieldValue(line) && !tableCells(line));
  const names = [];
  for (let index = 0; index < rows.length; index += 1) {
    const { line } = rows[index];
    const { name, duration } = titleAndDuration(plainLabel(line));
    const following = rows[index + 1]?.line;
    if (timedSectionDuration(name)) continue;
    if (!duration && following && timedSectionDuration(following)) {
      names.push({ index, name, duration: following, linesUsed: 2 });
      index += 1;
    } else if (duration || /^(?:[-•●▪*]\s+|\d+[.、)）])/.test(line)) {
      names.push({ index, name, duration, linesUsed: 1 });
    }
  }
  return names.map(({ index, name, duration, linesUsed }, position) => {
    const next = names[position + 1]?.index;
    const instructions = rows.slice(index + linesUsed, next).map(({ line }) => line).join("\n");
    return { index: rows[index].index, item: exerciseItem(name, { duration, notes: instructions || null }, category, issues) };
  });
}

function parseCompactItem(original, category, issues) {
  const line = stripSectionPrefix(original);
  const match = line.match(/^([^：:]+)[：:]\s*(.+)$/);
  if (!match || fieldValue(line) || /^(训练日期|训练时间|预计时长|总时长|目标|建议时间|下次训练)$/.test(match[1].trim())) return null;
  if (actionTitle(line) || tableCells(line)) return null;
  const { name, duration } = titleAndDuration(match[1]);
  const details = match[2];
  const rest = details.match(/(?:组间休息|组间间歇|休息时间)\s*[:：]?\s*([^，,。；;]+)/);
  const activity = (rest ? details.replace(rest[0], "") : details).normalize("NFKC");
  const time = activity.split(/[，,。；;]/).map(value => value.trim()).find(value => timedSectionDuration(value));
  const sets = activity.match(new RegExp("(" + clockAmount + ")\\s*组"))?.[0];
  const reps = activity.match(/\d+(?:\s*[-–~至]\s*\d+)?\s*次(?:\s*[/／]\s*组)?/)?.[0];
  const weight = details.match(/(?:重量|负重|配重)\s*[:：]?\s*([^，,。；;]+)/)?.[1];
  if (!sets && !reps && !rest && !weight && !time && !duration && !/\d+\s*(?:kg|公斤)/i.test(activity)) {
    if (category === "训练" || !/^(?:[-•●▪*]\s+|\d+[.、)）])/.test(original)) return null;
  }
  return exerciseItem(name, { duration: duration || time, sets, repetitions: reps, rest: rest?.[1].trim(), weight, notes: details }, category, issues);
}

function tableColumns(line) {
  const cells = tableCells(line);
  if (!cells) return null;
  const keys = cells.map(cell => fieldLabels.get(plainLabel(cell).replace(/\s+/g, "")));
  return keys.includes("name") && keys.some(key => key && key !== "name") ? keys : null;
}

function parseDocumentItems(lines, issues, lineNumbers) {
  const itemAt = new Map(parseExerciseItems(lines, issues, lineNumbers).map(entry => [entry.index, entry.item]));
  const found = [];
  let category = "训练";
  let columns = null;
  let timedRows = [];
  const flush = () => {
    if (!timedRows.length) return;
    found.push(...parseTimedRows(timedRows, category, issues));
    timedRows = [];
  };

  for (const [index, line] of lines.entries()) {
    const heading = sectionType(line);
    const explicit = itemAt.get(index);
    if (heading || itemAt.has(index) || nonExerciseHeading.test(stripSectionPrefix(line)) || guidanceHeading(line)) {
      flush();
      columns = null;
      category = heading || explicit?.category || null;
      if (explicit) found.push({ index, item: explicit });
      continue;
    }
    if (!category) continue;

    const header = tableColumns(line);
    const cells = tableCells(line);
    if (header) {
      flush();
      columns = header;
      continue;
    }
    if (columns && cells) {
      if (cells.every(cell => /^:?-{2,}:?$/.test(cell))) continue;
      const fields = Object.fromEntries(columns.flatMap((key, position) =>
        key && cells[position] ? [[key, cells[position]]] : []));
      if (fields.name && !unspecified.test(fields.name)) {
        found.push({ index, item: exerciseItem(fields.name, fields, category, issues, new Set(columns)) });
      } else if (cells.some(cell => cell && !unspecified.test(cell))) {
        issues.push({ kind: "skipped", location: "文档第 " + lineNumbers[index] + " 行", field: "表格项目名称缺失" });
      }
      continue;
    }
    columns = null;
    const compact = parseCompactItem(line, category, issues);
    if (compact) {
      flush();
      found.push({ index, item: compact });
    } else if (category === "热身" || category === "拉伸放松") {
      timedRows.push({ index, line });
    }
  }
  flush();
  return found.sort((left, right) => left.index - right.index).map(({ item }) => item);
}

function actionGuidanceName(name) {
  return name.normalize("NFKC")
    .replace(/\s*\((?:(?:本课|本次|本节课)(?:为|仅|只)|仅|只)?\s*(?:教练\s*)?(?:动作\s*)?(?:示范(?:讲解)?|讲解)\s*\)$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findActionGuidance(guidance, name) {
  const exact = guidance.get(name);
  if (exact || guidance.size === 0) return exact;

  const normalized = actionGuidanceName(name);
  const matches = [...guidance].filter(([label]) => actionGuidanceName(label) === normalized);
  return matches.length === 1 ? matches[0][1] : undefined;
}

function guidanceHeading(line) {
  return /^(?:训练动作要点|训练动作详解|动作要点|动作说明|动作指导)[：:]?$/.test(plainLabel(line));
}

function parseActionGuidance(lines) {
  const start = lines.findIndex(guidanceHeading);
  if (start < 0) return new Map();
  const relativeEnd = lines.slice(start + 1).findIndex(line =>
    sectionType(line) || actionTitle(line) || nonExerciseHeading.test(stripSectionPrefix(line)));
  const end = relativeEnd < 0 ? lines.length : start + 1 + relativeEnd;
  const guidance = new Map();
  let current = null;
  let mode = null;

  for (const line of lines.slice(start + 1, end)) {
    const action = line.match(/^(?:#{1,6}\s+)?(?:[0-9０-９]+|[一二三四五六七八九十]+)[.．、)）]\s*(.+)$/);
    if (action) {
      current = { preparation: [], movement_trajectory: [] };
      guidance.set(action[1].trim(), current);
      mode = null;
      continue;
    }
    const field = fieldValue(line);
    if (field) {
      mode = ["preparation", "movement_trajectory"].includes(field.key) ? field.key : null;
      if (current && mode && field.value) current[mode].push(field.value);
      continue;
    }
    if (/^(?:常见错误|重量与组数|训练安排)(?:\s*[:：]|$)/.test(stripSectionPrefix(line))) {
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
  const start = lines.findIndex(line => /^(?:护具使用|护具建议|护具)[：:]?$/.test(stripSectionPrefix(line)));
  if (start < 0) return [];
  const relativeEnd = lines.slice(start + 1).findIndex(line =>
    sectionType(line) || actionTitle(line) || nonExerciseHeading.test(stripSectionPrefix(line)));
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
    const match = stripSectionPrefix(line).match(gearPattern);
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
  const lines = [];
  const lineNumbers = [];
  const issues = [];
  for (const [index, text] of rawContent.replace(/\r\n?/g, "\n").split("\n").entries()) {
    const line = text.replace(/\u00a0/g, " ").replace(/[ ]{2,}/g, " ").replace(/^ +| +$/g, "");
    if (line.trim() && !/^[-*_]{3,}$/.test(line)) {
      lines.push(line.includes("\t") ? line : line.trim());
      lineNumbers.push(index + 1);
    }
  }
  const title = titleFrom(lines);
  const guidance = parseActionGuidance(lines);
  const parsedItems = parseDocumentItems(lines, issues, lineNumbers);
  for (const item of parsedItems) {
    const match = findActionGuidance(guidance, item.name);
    item.preparation ??= match?.preparation ?? null;
    item.movement_trajectory ??= match?.movement_trajectory ?? null;
  }
  const preWorkout = parsedItems.filter((item) => item.category === "热身");
  const postWorkoutStretches = parsedItems.filter((item) => item.category === "拉伸放松");
  const items = parsedItems.filter((item) => !["热身", "拉伸放松"].includes(item.category));
  if (items.length === 0) {
    for (const [name, fields] of guidance) {
      if (fields.preparation || fields.movement_trajectory) items.push(exerciseItem(name, fields));
    }
  }
  const gear = parseProtectiveGear(lines);
  const sections = [["热身", preWorkout], ["主要训练", items], ["拉伸放松", postWorkoutStretches], ["护具", gear]];
  for (const [name, group] of sections) {
    if (group.length > maxSmallInt) {
      issues.push({ kind: "skipped", location: name, field: (group.length - maxSmallInt) + " 项超出可入库数量" });
      group.length = maxSmallInt;
    }
    group.forEach((item, index) => { item.sequence = index + 1; });
  }
  const date = dateFrom(lines);
  const duration = totalDurationFrom(lines, title);
  if (date === null) {
    const hasDate = lines.some(line => /训练日期|训练时间|20[0-9０-９]{2}\s*[-/.年]/.test(line.normalize("NFKC")));
    issues.push({ kind: hasDate ? "invalid" : "missing", location: "训练计划", field: "训练日期" });
  }
  if (duration === null) {
    const hasDuration = lines.some(line => /^(?:总时长|预计时长|训练总时长)/.test(stripSectionPrefix(line)));
    issues.push({ kind: hasDuration ? "invalid" : "missing", location: "训练计划", field: "总时长" });
  }
  const declaredSections = new Set(lines.map(sectionType).filter(Boolean));
  for (const [name, group] of sections.slice(0, 3)) {
    if (!group.length && (declaredSections.has(name) || (name === "主要训练" && (preWorkout.length || postWorkoutStretches.length || gear.length)))) {
      issues.push({ kind: "skipped", location: name, field: "未识别到可入库项目" });
    }
  }
  const reported = new Set(issues.map(({ location, field }) => location + "\0" + field));
  for (const item of items) {
    const location = item.category + "「" + item.name + "」";
    const missing = [];
    if (item.time === null && item.sets === null && !reported.has(location + "\0组数") && !reported.has(location + "\0时长")) {
      missing.push("组数或动作时长");
    }
    if (item.sets !== null && !item.repetitions_per_set && !reported.has(location + "\0每组次数")) missing.push("每组次数");
    if (item.sets > 1 && !item.rest_text && !reported.has(location + "\0组间休息")) missing.push("组间休息");
    if (missing.length) issues.push({ kind: "missing", location, field: missing.join("、") });
  }

  return {
    time: date,
    title,
    duration_minutes: duration,
    raw_content: normalizedContent,
    pre_workout: preWorkout,
    items,
    post_workout_stretches: postWorkoutStretches,
    protective_gear: gear,
    import_issues: issues,
  };
}
