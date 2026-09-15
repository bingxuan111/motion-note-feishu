# Motion Note · Feishu Import Service

通过飞书长连接接收机器人消息，读取飞书文档，解析训练计划并保存到 MySQL。iOS App 可读取最近一次或最近 N 次训练数据。

## 环境变量

复制 `.env.example` 为 `.env.local`，填写：

- `FEISHU_APP_ID`、`FEISHU_APP_SECRET`：飞书企业自建应用凭证。
- `APP_SYNC_SECRET`：App 调用接口时放在 `x-motionnote-key` 请求头中的共享密钥。
- `MYSQL_URL`：MySQL 连接地址，如 `mysql://user:password@127.0.0.1:3306/motionNote`。

Railway 使用相同名称的 Variables。服务启动时会自动执行 `database/schema.sql`，创建缺少的数据表。

## 本地运行

```bash
npm install
node --env-file=.env.local server.js
```

测试：

```bash
npm test
node --env-file=.env.local scripts/check-database.js
node --env-file=.env.local scripts/check-http.js
```

数据库检查会写入一条测试数据、验证三张表的关系查询，再自动删除该测试数据。

## 接口

除健康检查外，以下接口都必须携带：

```http
x-motionnote-key: <APP_SYNC_SECRET>
```

### `POST /api/write-data`

分析训练文档并通过事务写入 MySQL。飞书 WebSocket 导入与该接口复用相同的分析和写入服务。

```json
{
  "raw_content": "训练文档正文",
  "source_url": "https://example.feishu.cn/wiki/xxxx",
  "document_type": "wiki",
  "document_token": "xxxx"
}
```

`document_type` 和 `document_token` 可省略，飞书 URL 能识别时会自动提取。成功返回 HTTP 201。

### `GET /api/latest-plan`

从 MySQL 查询最新一条计划，返回 `{ "plan": null }` 或 `{ "plan": { ... } }`。URL 保持不变，以兼容现有 App；不再读取 `latest-plan.json`。

### `GET /api/recent-plans?limit=N`

按导入时间倒序查询最近 N 条计划。`limit` 必须是 1–100 的整数，默认值为 10。

### `GET /health`

Railway 健康检查，不需要鉴权。

## 数据库表

- `training_plans`：计划主表，保存自动生成的 `item_id`、训练日期、标题、总时长、运动前内容 ID 集合、运动后拉伸内容 ID 集合、原文和导入时间。
- `source_documents`：文档来源表，保存 URL、文档类型和 Token，通过 `item_id` 关联主表。
- `training_items`：主训练项目明细表，保存项目类别、时间/时长、名称、组数、每组次数、组间休息、训练重量、做前准备、动作轨迹和要点。
- `pre_workout_items`：整个计划的运动前准备内容，每条内容有独立 ID。
- `post_workout_stretch_items`：整个计划结束后的拉伸内容，每条内容有独立 ID。
- `protective_gear_items`：护具内容，每个护具单独保存使用方式和注意事项。

各表通过 `item_id` 关联。建表定义见 `database/schema.sql`；服务启动会给旧表自动补列。删除主表记录时，所有关联内容通过外键级联删除。

## 飞书配置

在飞书开放平台启用机器人，选择“使用长连接接收事件/回调”，订阅 `im.message.receive_v1`，并给应用开通消息回复、文档和知识库读取权限。飞书文档也必须对机器人或应用可见。
