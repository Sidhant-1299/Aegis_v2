import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { createHandler, bundle } from "./http.mjs";
import { dynamo } from "./store.mjs";
const ssm = new SSMClient({ maxAttempts: 2 });
export const handler = createHandler({
  assets: bundle(process.env.LAMBDA_TASK_ROOT || "dist"),
  store: dynamo(new DynamoDBClient({ maxAttempts: 2 }), process.env.TABLE),
  load: async () => {
    const result = await ssm.send(
      new GetParameterCommand({
        Name: process.env.PARAMETER,
        WithDecryption: true,
      }),
    );
    if (result.Parameter.Type !== "SecureString") throw Error("Invalid secret");
    return JSON.parse(result.Parameter.Value);
  },
});
