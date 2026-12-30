import { score, profile, safe, baseline } from "../src/run.mjs";
import {
  readFile,
  writeFile,
  link,
  unlink,
  mkdir,
  readdir,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  GetItemCommand,
  PutItemCommand,
  QueryCommand,
  TransactWriteItemsCommand,
} from "@aws-sdk/client-dynamodb";
const summary = ({ meta, rows, summary }) => ({
  ...meta,
  count: rows.length,
  summary,
});
function validate(run) {
  if (
    Buffer.byteLength(JSON.stringify(run)) > 1800000 ||
    run.items.some((x) => Buffer.byteLength(JSON.stringify(x)) > 16000)
  )
    throw Error("Run too large");
  if (
    run.meta.id === baseline.meta.id &&
    JSON.stringify(run) !== JSON.stringify(baseline)
  )
    throw Error("Reserved run");
  return score(run);
}
export function disk(dir) {
  async function get(id) {
    if (!safe(id)) return null;
    try {
      return score(
        JSON.parse(await readFile(dir + "/" + id + ".json", "utf8")),
      );
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  }
  return {
    get,
    profile: async () => profile,
    async list() {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
      return (
        await Promise.all(
          files.map(async (f) => summary(await get(f.slice(0, -5)))),
        )
      ).sort((a, b) => b.time.localeCompare(a.time));
    },
    async put(run) {
      validate(run);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const tmp = dir + "/" + randomUUID();
      await writeFile(tmp, JSON.stringify(run), { flag: "wx", mode: 0o600 });
      try {
        await link(tmp, dir + "/" + run.meta.id + ".json");
      } finally {
        await unlink(tmp);
      }
    },
  };
}
const agent = "AGENT#" + profile.id;
const keys = (pk, sk) => ({ pk: { S: pk }, sk: { S: sk } });
export function dynamo(client, TableName) {
  const send = (T, input) => client.send(new T({ TableName, ...input }));
  const put = (pk, sk, data) => ({
    TableName,
    Item: { ...keys(pk, sk), data: { S: JSON.stringify(data) } },
    ConditionExpression: "attribute_not_exists(pk)",
  });
  async function get(pk, sk) {
    const { Item } = await send(GetItemCommand, {
      Key: keys(pk, sk),
      ConsistentRead: true,
    });
    return Item ? JSON.parse(Item.data.S) : null;
  }
  async function query(pk, prefix) {
    const out = [];
    let cursor;
    do {
      const page = await send(QueryCommand, {
        KeyConditionExpression: "pk = :p AND begins_with(sk, :s)",
        ExpressionAttributeValues: { ":p": { S: pk }, ":s": { S: prefix } },
        ConsistentRead: true,
        ScanIndexForward: pk !== agent,
        ExclusiveStartKey: cursor,
      });
      out.push(...page.Items.map((x) => JSON.parse(x.data.S)));
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return out;
  }
  return {
    profile: () => get(agent, "PROFILE"),
    list: () => query(agent, "RUN#"),
    async get(id, caseId) {
      if (!safe(id) || (caseId && !safe(caseId))) return null;
      const pk = "RUN#" + id,
        header = await get(pk, "COMPLETE");
      if (!header) return null;
      const items = await query(pk, "CASE#" + (caseId ? caseId + "#" : ""));
      if (!caseId && items.length !== header.count)
        throw Error("Incomplete read");
      return items.length ? score({ meta: header.meta, items }) : null;
    },
    async put(run) {
      const report = validate(run),
        { meta, items } = run,
        pk = "RUN#" + meta.id;
      await send(PutItemCommand, put(pk, "LOCK", { time: meta.time }));
      try {
        await send(PutItemCommand, put(agent, "PROFILE", profile));
      } catch (e) {
        if (e.name !== "ConditionalCheckFailedException") throw e;
      }
      for (const item of items)
        await send(
          PutItemCommand,
          put(
            pk,
            "CASE#" + item.id + "#TRIAL#" + String(item.trial).padStart(4, "0"),
            item,
          ),
        );
      await client.send(
        new TransactWriteItemsCommand({
          TransactItems: [
            { Put: put(pk, "COMPLETE", { meta, count: items.length }) },
            {
              Put: put(
                agent,
                "RUN#" + meta.time + "#" + meta.id,
                summary(report),
              ),
            },
          ],
        }),
      );
    },
  };
}
