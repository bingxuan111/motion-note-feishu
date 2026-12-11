import http from "node:http";
import * as Lark from "@larksuiteoapi/node-sdk";
import {
  closeDatabase,
  initializeDatabase,
  selectLatestPlanAbstract,
  selectPostWorkoutStretchItems,
  selectPreWorkoutItems,
  selectRecentTrainingPlans,
  selectTrainingItem,
} from "./src/database.js";
import { writeTrainingData } from "./src/training-plan-service.js";
import { formatImportFailure, formatImportReply } from "./src/feishu-import-message.js";

const port = Number(process.env.PORT || 3000);
const appId = process.env.FEISHU_APP_ID;
const appSecret = process.env.FEISHU_APP_SECRET;
const syncSecret = process.env.APP_SYNC_SECRET;
const maximumBodyBytes = Number(process.env.MAX_REQUEST_BODY_BYTES || 2 * 1024 * 1024);

if (!appId || !appSecret) {
  console.error("Missing FEISHU_APP_ID or FEISHU_APP_SECRET");
  process.exit(1);
}

function sendJSON(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function isAuthorized(request) {
  return Boolean(syncSecret) && request.headers["x-motionnote-key"] === syncSecret;
}

async function readJSONBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maximumBodyBytes) {
      const error = new Error("request body too large");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("invalid JSON body");
    error.statusCode = 400;
    throw error;
  }
}

function extractDocumentReference(text) {
  if (typeof text !== "string") return null;
  const match = text.match(/(?:docx|docs|wiki)\/([A-Za-z0-9_-]+)/i);
  if (!match) return null;
  const urlMatch = text.match(/https?:\/\/[^\s<>"']+/i);
  const sourceURL = (urlMatch?.[0] || text.trim()).replace(/[),，。；;]+$/, "");
  return { type: match[0].split("/")[0].toLowerCase(), token: match[1], sourceURL };
}

function itemIdFrom(url) {
  const itemId = url.searchParams.get("itemid")?.trim() || "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(itemId)
    ? itemId
    : null;
}

async function handleRequest(request, response) {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  if (request.method === "GET" && url.pathname === "/health") {
    sendJSON(response, 200, { ok: true, service: "motion-note-feishu", storage: "mysql" });
    return;
  }

  const protectedEndpoint = url.pathname.startsWith("/api/latest-plan/") ||
    ["/api/recent-plans", "/api/write-data"].includes(url.pathname);
  if (protectedEndpoint && !isAuthorized(request)) {
    sendJSON(response, 401, { error: "unauthorized" });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/write-data") {
    try {
      const body = await readJSONBody(request);
      const reference = extractDocumentReference(body.source_url);
      const plan = await writeTrainingData({
        rawContent: body.raw_content,
        sourceURL: body.source_url,
        documentType: body.document_type || reference?.type || null,
        documentToken: body.document_token || reference?.token || null,
      });
      sendJSON(response, 201, { plan });
    } catch (error) {
      if (error instanceof TypeError || error.statusCode) {
        sendJSON(response, error.statusCode || 400, { error: "invalid_request", message: error.message });
      } else {
        console.error("Motion Note failed to write training data", error);
        sendJSON(response, 500, { error: "database_write_failed" });
      }
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/latest-plan/abstract") {
    try {
      sendJSON(response, 200, await selectLatestPlanAbstract());
    } catch (error) {
      console.error("Motion Note failed to load the latest plan abstract", error);
      sendJSON(response, 500, { error: "database_read_failed" });
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/latest-plan/pre_workout") {
    const itemId = itemIdFrom(url);
    if (!itemId) {
      sendJSON(response, 400, { error: "invalid_itemid", message: "itemid must be a UUID" });
      return;
    }
    try {
      const items = await selectPreWorkoutItems(itemId);
      if (items === null) sendJSON(response, 404, { error: "plan_not_found" });
      else sendJSON(response, 200, items);
    } catch (error) {
      console.error("Motion Note failed to load pre-workout items", error);
      sendJSON(response, 500, { error: "database_read_failed" });
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/latest-plan/post_workout_stretch") {
    const itemId = itemIdFrom(url);
    if (!itemId) {
      sendJSON(response, 400, { error: "invalid_itemid", message: "itemid must be a UUID" });
      return;
    }
    try {
      const items = await selectPostWorkoutStretchItems(itemId);
      if (items === null) sendJSON(response, 404, { error: "plan_not_found" });
      else sendJSON(response, 200, items);
    } catch (error) {
      console.error("Motion Note failed to load post-workout stretch items", error);
      sendJSON(response, 500, { error: "database_read_failed" });
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/latest-plan/train_item") {
    const itemId = itemIdFrom(url);
    const sequenceText = url.searchParams.get("seqn") || "";
    if (!itemId) {
      sendJSON(response, 400, { error: "invalid_itemid", message: "itemid must be a UUID" });
      return;
    }
    if (!/^\d+$/.test(sequenceText) || Number(sequenceText) < 1 || Number(sequenceText) > 65535) {
      sendJSON(response, 400, { error: "invalid_seqn", message: "seqn must be an integer between 1 and 65535" });
      return;
    }
    try {
      const item = await selectTrainingItem(itemId, Number(sequenceText));
      if (item === null) sendJSON(response, 404, { error: "training_item_not_found" });
      else sendJSON(response, 200, item);
    } catch (error) {
      console.error("Motion Note failed to load the training item", error);
      sendJSON(response, 500, { error: "database_read_failed" });
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/recent-plans") {
    const rawLimit = url.searchParams.get("limit") || "10";
    if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100) {
      sendJSON(response, 400, { error: "invalid_limit", message: "limit must be an integer between 1 and 100" });
      return;
    }
    try {
      const plans = await selectRecentTrainingPlans(Number(rawLimit));
      sendJSON(response, 200, { plans, count: plans.length });
    } catch (error) {
      console.error("Motion Note failed to load recent plans", error);
      sendJSON(response, 500, { error: "database_read_failed" });
    }
    return;
  }

  sendJSON(response, 404, { error: "not_found" });
}

const server = http.createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    console.error("Unhandled HTTP request error", error);
    if (!response.headersSent) sendJSON(response, 500, { error: "internal_server_error" });
    else response.end();
  });
});

const baseConfig = { appId, appSecret };
const client = new Lark.Client(baseConfig);

async function getTenantAccessToken() {
  const response = await fetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
  });
  const result = await response.json();
  if (!response.ok || result.code !== 0 || !result.tenant_access_token) {
    throw new Error(`tenant token failed: ${result.msg || response.status}`);
  }
  return result.tenant_access_token;
}

async function resolveDocumentId(reference) {
  if (reference.type !== "wiki") return reference.token;
  const token = await getTenantAccessToken();
  const response = await fetch(
    `https://open.feishu.cn/open-apis/wiki/v2/spaces/get_node?token=${encodeURIComponent(reference.token)}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  const result = await response.json();
  const node = result.data?.node;
  if (!response.ok || result.code !== 0 || node?.obj_type !== "docx" || !node?.obj_token) {
    throw new Error(`wiki resolve failed: ${result.msg || response.status}`);
  }
  return node.obj_token;
}

async function readDocument(documentId) {
  const token = await getTenantAccessToken();
  const response = await fetch(
    `https://open.feishu.cn/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/raw_content`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  const result = await response.json();
  if (!response.ok || result.code !== 0) throw new Error(`document read failed: ${result.msg || response.status}`);
  return String(result.data?.content || "").trim();
}

async function reply(messageId, text) {
  const result = await client.im.v1.message.reply({
    path: { message_id: messageId },
    data: { msg_type: "text", content: JSON.stringify({ text }) },
  });
  if (result?.code) throw new Error("Feishu reply failed, code " + result.code);
}

const dispatcher = new Lark.EventDispatcher({}).register({
  "im.message.receive_v1": async (data) => {
    const message = data?.message;
    if (!message) return;
    let stage = "message";
    let feedback;
    try {
      const rawMessage = message.content || "{}";
      const text = message.message_type === "text" ? (JSON.parse(rawMessage).text || "") : rawMessage;
      const reference = extractDocumentReference(text);
      if (!reference) {
        await reply(message.message_id, "请把私教课飞书文档链接直接发给我，我会读取原计划并同步到 Motion Note。 ");
        return;
      }

      await reply(message.message_id, "已识别到训练文档，正在读取并分析训练项目…")
        .catch(error => console.error("Motion Note progress reply failed", error.message));
      stage = "document";
      const documentId = await resolveDocumentId(reference);
      const rawContent = await readDocument(documentId);
      if (!rawContent) {
        feedback = formatImportFailure("empty");
      } else {
        stage = "database";
        const plan = await writeTrainingData({
          rawContent,
          sourceURL: reference.sourceURL,
          documentType: reference.type,
          documentToken: reference.token,
        });
        feedback = formatImportReply(plan);
      }
    } catch (error) {
      console.error("Motion Note document import failed", error);
      feedback = formatImportFailure(stage === "database" && error instanceof TypeError ? "data" : stage);
    }
    await reply(message.message_id, feedback)
      .catch(error => console.error("Motion Note result reply failed", error.message));
  },
});

const wsClient = new Lark.WSClient({ ...baseConfig, loggerLevel: Lark.LoggerLevel.info });

async function shutdown(signal) {
  console.log(`Received ${signal}; shutting down`);
  server.close();
  await closeDatabase();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await initializeDatabase();
  server.listen(port, () => console.log(`Motion Note listener running on :${port} with MySQL storage`));
  wsClient.start({ eventDispatcher: dispatcher });
} catch (error) {
  console.error("Motion Note failed to start", error);
  await closeDatabase();
  process.exit(1);
}
