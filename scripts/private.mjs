import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { bundle, createHandler } from "../server/http.mjs";
import { disk } from "../server/store.mjs";
const handler = createHandler({
  assets: bundle("dist"),
  store: disk(".local/runs"),
  load: async () => JSON.parse(await readFile(".local/reviewers.json", "utf8")),
});
createServer(async (req, res) => {
  let body = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 22000) break;
  }
  const result = await handler({
    rawPath: req.url.split("?")[0],
    headers: req.headers,
    body,
    requestContext: { http: { method: req.method } },
  });
  const headers = result.cookies
    ? { ...result.headers, "set-cookie": result.cookies }
    : result.headers;
  res
    .writeHead(result.statusCode, headers)
    .end(
      result.isBase64Encoded ? Buffer.from(result.body, "base64") : result.body,
    );
}).listen(4173, "127.0.0.1", () =>
  console.log("Private simulator on http://127.0.0.1:4173"),
);
