import { readFile, mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { SSMClient, PutParameterCommand } from "@aws-sdk/client-ssm";
import { safe, baseline } from "../src/run.mjs";
import { digest } from "../server/http.mjs";
import { dynamo, disk } from "../server/store.mjs";
const [action, arg, account] = process.argv.slice(2);
const region = "ca-central-1",
  file = ".local/reviewers.json";
await mkdir(".local", { mode: 0o700, recursive: true });
async function users() {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
}
if (["add", "revoke"].includes(action)) {
  if (!safe(arg)) throw Error("Specify a reviewer alias");
  const map = await users();
  if (action === "add") {
    if (Object.hasOwn(map, arg)) throw Error("Alias exists");
    const token = randomBytes(32).toString("base64url");
    await writeFile(".local/" + arg + ".secret", token, {
      flag: "wx",
      mode: 0o600,
    });
    map[arg] = digest(token);
  } else delete map[arg];
  await writeFile(file, JSON.stringify(map), { mode: 0o600 });
} else if (action === "local") {
  await disk(".local/runs").put(
    arg ? JSON.parse(await readFile(arg, "utf8")) : baseline,
  );
} else if (action === "publish" || action === "access") {
  if (
    !process.env.AWS_PROFILE ||
    !/^\d{12}$/.test(account) ||
    process.env.AWS_REGION !== region
  )
    throw Error("Set personal AWS_PROFILE, AWS_REGION and expected account");
  const who = await new STSClient({ region }).send(
    new GetCallerIdentityCommand({}),
  );
  if (who.Account !== account) throw Error("Account mismatch");
  if (action === "access") {
    if (arg !== "confirm") throw Error("Expected confirm");
    await new SSMClient({ region }).send(
      new PutParameterCommand({
        Name: "/aegis-v2/reviewers",
        Value: JSON.stringify(await users()),
        Type: "SecureString",
        Tier: "Standard",
        Overwrite: true,
      }),
    );
  } else {
    await dynamo(new DynamoDBClient({ region }), "aegis-v2").put(
      arg === "baseline" ? baseline : JSON.parse(await readFile(arg, "utf8")),
    );
  }
} else throw Error("Unknown owner command");
