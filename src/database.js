import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const schemaPath = fileURLToPath(new URL("../database/schema.sql", import.meta.url));
let pool;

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
}

export async function closeDatabase() {
  if (!pool) return;
  await pool.end();
  pool = undefined;
}

export async function insertTrainingPlan(plan) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO training_plans
        (item_id, training_date, title, duration_minutes, raw_content, imported_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [plan.itemid, plan.time, plan.title, plan.duration_minutes, plan.raw_content, new Date(plan.imported_at)],
    );
    await connection.execute(
      `INSERT INTO source_documents
        (item_id, document_url, document_type, document_token)
       VALUES (?, ?, ?, ?)`,
      [plan.itemid, plan.source_url, plan.document_type, plan.document_token],
    );
    for (const item of plan.items) {
      await connection.execute(
        `INSERT INTO training_items
          (item_id, sequence_no, category, duration_text, duration_minutes, name,
           set_count, repetitions_per_set, rest_seconds, training_weight, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          plan.itemid,
          item.sequence,
          item.category,
          item.time,
          item.duration_minutes,
          item.name,
          item.sets,
          item.repetitions_per_set,
          item.rest_seconds,
          item.training_weight,
          item.notes,
        ],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function mapItem(row) {
  return {
    time: row.duration_text,
    name: row.name,
    category: row.category,
    sets: row.set_count,
    repetitions_per_set: row.repetitions_per_set,
    rest_seconds: row.rest_seconds,
    training_weight: row.training_weight,
    notes: row.notes,
  };
}

export async function selectRecentTrainingPlans(requestedLimit) {
  const limit = Math.min(Math.max(Number(requestedLimit) || 1, 1), 100);
  const [plans] = await getPool().query(
    `SELECT p.item_id, p.training_date, p.title, p.duration_minutes, p.raw_content,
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
            repetitions_per_set, rest_seconds, training_weight, notes
       FROM training_items
      WHERE item_id IN (${placeholders})
      ORDER BY item_id, sequence_no`,
    itemIds,
  );
  const itemsByPlan = new Map();
  for (const item of items) {
    const groupedItems = itemsByPlan.get(item.item_id) || [];
    groupedItems.push(item);
    itemsByPlan.set(item.item_id, groupedItems);
  }

  return plans.map((plan) => ({
    itemid: plan.item_id,
    time: plan.training_date,
    title: plan.title,
    duration_minutes: plan.duration_minutes,
    raw_content: plan.raw_content,
    source_url: plan.document_url,
    document_type: plan.document_type,
    document_token: plan.document_token,
    imported_at: `${String(plan.imported_at).replace(" ", "T").replace(/Z$/, "")}Z`,
    items: (itemsByPlan.get(plan.item_id) || []).map(mapItem),
  }));
}
