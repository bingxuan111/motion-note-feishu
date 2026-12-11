import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const schemaPath = fileURLToPath(new URL("../database/schema.sql", import.meta.url));
let pool;

function columnText(value, max, bytes = false) {
  if (value == null) return null;
  if (bytes && Buffer.byteLength(value, "utf8") <= max) return value;
  if (!bytes && value.length <= max) return value;
  let size = 0;
  let end = 0;
  for (const character of value) {
    size += bytes ? Buffer.byteLength(character, "utf8") : 1;
    if (size > max) break;
    end += character.length;
  }
  return value.slice(0, end);
}

function databaseConfig() {
  const databaseURL = process.env.MYSQL_URL || process.env.DATABASE_URL;
  if (databaseURL) {
    const parsed = new URL(databaseURL);
    if (parsed.protocol !== "mysql:") throw new Error("MYSQL_URL must use the mysql:// protocol");
    return {
      host: parsed.hostname,
      port: Number(parsed.port || 3306),
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
      ssl: parsed.searchParams.get("ssl") === "true" ? {} : undefined,
    };
  }

  const host = process.env.MYSQL_HOST || process.env.MYSQLHOST;
  const user = process.env.MYSQL_USER || process.env.MYSQLUSER;
  const database = process.env.MYSQL_DATABASE || process.env.MYSQLDATABASE;
  if (!host || !user || !database) {
    throw new Error("Missing MYSQL_URL (or MYSQL_HOST, MYSQL_USER and MYSQL_DATABASE)");
  }
  return {
    host,
    port: Number(process.env.MYSQL_PORT || process.env.MYSQLPORT || 3306),
    user,
    password: process.env.MYSQL_PASSWORD || process.env.MYSQLPASSWORD || "",
    database,
  };
}

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      ...databaseConfig(),
      waitForConnections: true,
      connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT || 10),
      queueLimit: 0,
      charset: "utf8mb4",
      dateStrings: true,
      timezone: "Z",
    });
  }
  return pool;
}

export async function initializeDatabase() {
  const sql = await readFile(schemaPath, "utf8");
  const statements = sql.split(/;\s*(?:\n|$)/).map((statement) => statement.trim()).filter(Boolean);
  for (const statement of statements) await getPool().query(statement);
  await ensureColumn("training_plans", "pre_workout_content_ids", "JSON NULL AFTER duration_minutes");
  await ensureColumn("training_plans", "post_workout_stretch_content_ids", "JSON NULL AFTER pre_workout_content_ids");
  await ensureColumn("training_items", "preparation", "TEXT NULL AFTER training_weight");
  await ensureColumn("training_items", "movement_trajectory", "TEXT NULL AFTER preparation");
  await ensureColumn("training_items", "rest_text", "TEXT NULL AFTER rest_seconds");
}

async function ensureColumn(tableName, columnName, definition) {
  const [rows] = await getPool().execute(
    `SELECT 1
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
      LIMIT 1`,
    [tableName, columnName],
  );
  if (rows.length === 0) await getPool().query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
}

export async function closeDatabase() {
  if (!pool) return;
  await pool.end();
  pool = undefined;
}

function documentAddress(value) {
  try {
    const url = new URL(value);
    const path = url.pathname.match(/^\/(?:docx|docs|wiki)\/[A-Za-z0-9_-]+(?=\/?$)/)?.[0];
    const isFeishu = /(?:^|\.)(?:feishu\.cn|larksuite\.com|larkoffice\.com)$/i.test(url.hostname);
    if (isFeishu && path && (url.protocol === "https:" || url.protocol === "http:")) {
      return { key: url.origin + path, path };
    }
  } catch {
    // Older rows may contain source values that do not parse as URLs.
  }
  return { key: value, path: null };
}

async function priorDocumentItems(connection, source, address) {
  const [rows] = address.path
    ? await connection.execute("SELECT item_id, document_url FROM source_documents WHERE LOCATE(?, document_url) > 0", [address.path])
    : await connection.execute("SELECT item_id, document_url FROM source_documents WHERE document_url = ?", [source]);
  return rows.filter(row => documentAddress(row.document_url).key === address.key).map(row => row.item_id);
}

export async function insertTrainingPlan(plan) {
  const address = documentAddress(plan.source_url);
  const lockName = "motion-note:" + createHash("sha256").update(address.key).digest("base64url");
  const connection = await getPool().getConnection();
  let locked = false;
  let transaction = false;
  const issues = [];
  const textFor = location => (value, field, max, bytes = false) => {
    const stored = columnText(value, max, bytes);
    if (value != null && stored !== value) issues.push({ kind: "truncated", location, field });
    return stored;
  };
  try {
    // Release this connection-scoped lock only after commit or rollback, including on concurrent first imports.
    const [[lock]] = await connection.execute("SELECT GET_LOCK(?, 10) AS acquired", [lockName]);
    if (lock.acquired !== 1) throw new Error("Timed out waiting to import this document");
    locked = true;
    await connection.beginTransaction();
    transaction = true;
    const priorItems = await priorDocumentItems(connection, plan.source_url, address);
    const planText = textFor("训练计划");
    await connection.execute(
      `INSERT INTO training_plans
        (item_id, training_date, title, duration_minutes, raw_content, imported_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [plan.itemid, plan.time, planText(plan.title, "标题", 255), plan.duration_minutes, plan.raw_content, new Date(plan.imported_at)],
    );
    await connection.execute(
      `INSERT INTO source_documents
        (item_id, document_url, document_type, document_token)
       VALUES (?, ?, ?, ?)`,
      [plan.itemid, plan.source_url, plan.document_type, plan.document_token],
    );
    for (const item of plan.items) {
      const text = textFor("主训练第 " + item.sequence + " 项「" + item.name + "」");
      await connection.execute(
        `INSERT INTO training_items
          (item_id, sequence_no, category, duration_text, duration_minutes, name,
           set_count, repetitions_per_set, rest_seconds, rest_text, training_weight,
           preparation, movement_trajectory, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          plan.itemid,
          item.sequence,
          item.category,
          text(item.time, "时长", 64),
          item.duration_minutes,
          text(item.name, "动作名称", 255),
          item.sets,
          text(item.repetitions_per_set, "每组次数", 64),
          item.rest_seconds,
          text(item.rest_text, "组间休息", 65_535, true),
          text(item.training_weight, "重量", 128),
          text(item.preparation, "站位准备", 65_535, true),
          text(item.movement_trajectory, "动作轨迹", 65_535, true),
          text(item.notes, "备注", 65_535, true),
        ],
      );
    }
    const preWorkoutContentIds = await insertContentRows(connection, "pre_workout_items", plan.itemid, plan.pre_workout, textFor);
    const postWorkoutContentIds = await insertContentRows(
      connection,
      "post_workout_stretch_items",
      plan.itemid,
      plan.post_workout_stretches,
      textFor,
    );
    const protectiveGearIds = [];
    for (const gear of plan.protective_gear) {
      const text = textFor("护具第 " + gear.sequence + " 项「" + gear.name + "」");
      const [result] = await connection.execute(
        `INSERT INTO protective_gear_items
          (item_id, sequence_no, name, usage_instructions, precautions)
         VALUES (?, ?, ?, ?, ?)`,
        [plan.itemid, gear.sequence, text(gear.name, "名称", 128),
          text(gear.usage_instructions, "使用方式", 65_535, true), text(gear.precautions, "注意事项", 65_535, true)],
      );
      protectiveGearIds.push(result.insertId);
    }
    await connection.execute(
      `UPDATE training_plans
          SET pre_workout_content_ids = ?, post_workout_stretch_content_ids = ?
        WHERE item_id = ?`,
      [JSON.stringify(preWorkoutContentIds), JSON.stringify(postWorkoutContentIds), plan.itemid],
    );
    let replacedPlanCount = 0;
    if (priorItems.length) {
      const [deleted] = await connection.query("DELETE FROM training_plans WHERE item_id IN (?)", [priorItems]);
      replacedPlanCount = deleted.affectedRows;
    }
    await connection.commit();
    transaction = false;
    return { preWorkoutContentIds, postWorkoutContentIds, protectiveGearIds, issues, replacedPlanCount };
  } catch (error) {
    if (transaction) await connection.rollback().catch(() => connection.destroy());
    throw error;
  } finally {
    if (locked) {
      try {
        const [[lock]] = await connection.execute("SELECT RELEASE_LOCK(?) AS released", [lockName]);
        if (lock.released !== 1) connection.destroy();
      } catch {
        connection.destroy();
      }
    }
    connection.release();
  }
}

async function insertContentRows(connection, tableName, itemId, contentItems, textFor) {
  const contentIds = [];
  for (const item of contentItems) {
    const text = textFor(item.category + "第 " + item.sequence + " 项「" + item.name + "」");
    const [result] = await connection.execute(
      `INSERT INTO \`${tableName}\`
        (item_id, sequence_no, name, duration_text, duration_minutes, instructions)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [itemId, item.sequence, text(item.name, "名称", 255), text(item.time, "时长", 64),
        item.duration_minutes, text(item.notes, "说明", 65_535, true)],
    );
    contentIds.push(result.insertId);
  }
  return contentIds;
}

function mapItem(row) {
  return {
    time: row.duration_text,
    name: row.name,
    category: row.category,
    sets: row.set_count,
    repetitions_per_set: row.repetitions_per_set,
    rest_seconds: row.rest_seconds,
    rest_text: row.rest_text,
    training_weight: row.training_weight,
    preparation: row.preparation,
    movement_trajectory: row.movement_trajectory,
    notes: row.notes,
  };
}

function mapContentItem(row) {
  return {
    content_id: row.id,
    time: row.duration_text,
    name: row.name,
    instructions: row.instructions,
  };
}

function mapProtectiveGear(row) {
  return {
    gear_id: row.id,
    name: row.name,
    usage_instructions: row.usage_instructions,
    precautions: row.precautions,
  };
}

function groupByItemId(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const records = grouped.get(row.item_id) || [];
    records.push(row);
    grouped.set(row.item_id, records);
  }
  return grouped;
}

function jsonIdList(value) {
  if (Array.isArray(value)) return value;
  if (value == null || value === "") return [];
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function selectNamesByPrimaryIds(tableName, ids) {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(", ");
  const [rows] = await getPool().query(
    `SELECT id, name FROM \`${tableName}\` WHERE id IN (${placeholders})`,
    ids,
  );
  const rowsById = new Map(rows.map((row) => [Number(row.id), row]));
  return ids.flatMap((id) => {
    const row = rowsById.get(Number(id));
    return row ? [{ id: Number(row.id), name: row.name }] : [];
  });
}

export async function selectLatestPlanAbstract() {
  const [rows] = await getPool().query(
    `SELECT p.id, p.item_id, p.training_date, p.title, p.duration_minutes,
            p.pre_workout_content_ids, p.post_workout_stretch_content_ids,
            d.document_url, d.document_token
       FROM training_plans p
       LEFT JOIN source_documents d ON d.item_id = p.item_id
      ORDER BY p.imported_at DESC, p.id DESC
      LIMIT 1`,
  );
  if (rows.length === 0) return null;
  const plan = rows[0];
  const preWorkoutContentIds = jsonIdList(plan.pre_workout_content_ids).map(Number);
  const postWorkoutStretchContentIds = jsonIdList(plan.post_workout_stretch_content_ids).map(Number);
  const [preWorkoutContents, postWorkoutStretchContents] = await Promise.all([
    selectNamesByPrimaryIds("pre_workout_items", preWorkoutContentIds),
    selectNamesByPrimaryIds("post_workout_stretch_items", postWorkoutStretchContentIds),
  ]);
  return {
    id: Number(plan.id),
    item_id: plan.item_id,
    training_date: plan.training_date,
    title: plan.title,
    duration_minutes: plan.duration_minutes,
    document_url: plan.document_url,
    document_token: plan.document_token,
    pre_workout_content_ids: preWorkoutContentIds,
    post_workout_stretch_content_ids: postWorkoutStretchContentIds,
    pre_workout_contents: preWorkoutContents,
    post_workout_stretch_contents: postWorkoutStretchContents,
  };
}

async function selectPlanContentItems(itemId, planColumn, tableName) {
  const [plans] = await getPool().execute(
    `SELECT \`${planColumn}\` AS content_ids FROM training_plans WHERE item_id = ? LIMIT 1`,
    [itemId],
  );
  if (plans.length === 0) return null;
  const contentIds = jsonIdList(plans[0].content_ids).map(Number);
  if (contentIds.length === 0) return [];
  const placeholders = contentIds.map(() => "?").join(", ");
  const [rows] = await getPool().query(
    `SELECT id, name, sequence_no, duration_text, duration_minutes, instructions
       FROM \`${tableName}\`
      WHERE item_id = ? AND id IN (${placeholders})
      ORDER BY sequence_no, id`,
    [itemId, ...contentIds],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    sequence_no: row.sequence_no,
    duration_text: row.duration_text,
    duration_minutes: row.duration_minutes == null ? null : Number(row.duration_minutes),
    instructions: row.instructions,
  }));
}

export function selectPreWorkoutItems(itemId) {
  return selectPlanContentItems(itemId, "pre_workout_content_ids", "pre_workout_items");
}

export function selectPostWorkoutStretchItems(itemId) {
  return selectPlanContentItems(itemId, "post_workout_stretch_content_ids", "post_workout_stretch_items");
}

export async function selectTrainingItem(itemId, sequenceNumber) {
  const [rows] = await getPool().execute(
    `SELECT id, item_id, sequence_no, category, duration_text, duration_minutes,
            name, set_count, repetitions_per_set, rest_seconds, rest_text, training_weight,
            preparation, movement_trajectory, notes
       FROM training_items
      WHERE item_id = ? AND sequence_no = ?
      LIMIT 1`,
    [itemId, sequenceNumber],
  );
  if (rows.length === 0) return null;
  const item = rows[0];
  return {
    ...item,
    id: Number(item.id),
    duration_minutes: item.duration_minutes == null ? null : Number(item.duration_minutes),
  };
}

export async function selectRecentTrainingPlans(requestedLimit) {
  const limit = Math.min(Math.max(Number(requestedLimit) || 1, 1), 100);
  const [plans] = await getPool().query(
    `SELECT p.item_id, p.training_date, p.title, p.duration_minutes,
            p.pre_workout_content_ids, p.post_workout_stretch_content_ids, p.raw_content,
            p.imported_at, d.document_url, d.document_type, d.document_token
       FROM training_plans p
       JOIN source_documents d ON d.item_id = p.item_id
      ORDER BY p.imported_at DESC, p.id DESC
      LIMIT ${limit}`,
  );
  if (plans.length === 0) return [];

  const itemIds = plans.map((plan) => plan.item_id);
  const placeholders = itemIds.map(() => "?").join(", ");
  const [items] = await getPool().query(
    `SELECT item_id, sequence_no, category, duration_text, name, set_count,
            repetitions_per_set, rest_seconds, rest_text, training_weight,
            preparation, movement_trajectory, notes
       FROM training_items
      WHERE item_id IN (${placeholders})
      ORDER BY item_id, sequence_no`,
    itemIds,
  );
  const [preWorkoutItems] = await getPool().query(
    `SELECT id, item_id, sequence_no, name, duration_text, instructions
       FROM pre_workout_items
      WHERE item_id IN (${placeholders})
      ORDER BY item_id, sequence_no`,
    itemIds,
  );
  const [postWorkoutItems] = await getPool().query(
    `SELECT id, item_id, sequence_no, name, duration_text, instructions
       FROM post_workout_stretch_items
      WHERE item_id IN (${placeholders})
      ORDER BY item_id, sequence_no`,
    itemIds,
  );
  const [protectiveGearItems] = await getPool().query(
    `SELECT id, item_id, sequence_no, name, usage_instructions, precautions
       FROM protective_gear_items
      WHERE item_id IN (${placeholders})
      ORDER BY item_id, sequence_no`,
    itemIds,
  );
  const itemsByPlan = groupByItemId(items);
  const preWorkoutByPlan = groupByItemId(preWorkoutItems);
  const postWorkoutByPlan = groupByItemId(postWorkoutItems);
  const protectiveGearByPlan = groupByItemId(protectiveGearItems);

  return plans.map((plan) => ({
    itemid: plan.item_id,
    time: plan.training_date,
    title: plan.title,
    duration_minutes: plan.duration_minutes,
    pre_workout_content_ids: jsonIdList(plan.pre_workout_content_ids),
    post_workout_stretch_content_ids: jsonIdList(plan.post_workout_stretch_content_ids),
    raw_content: plan.raw_content,
    source_url: plan.document_url,
    document_type: plan.document_type,
    document_token: plan.document_token,
    imported_at: `${String(plan.imported_at).replace(" ", "T").replace(/Z$/, "")}Z`,
    pre_workout: (preWorkoutByPlan.get(plan.item_id) || []).map(mapContentItem),
    items: (itemsByPlan.get(plan.item_id) || []).map(mapItem),
    post_workout_stretches: (postWorkoutByPlan.get(plan.item_id) || []).map(mapContentItem),
    protective_gear: (protectiveGearByPlan.get(plan.item_id) || []).map(mapProtectiveGear),
  }));
}
