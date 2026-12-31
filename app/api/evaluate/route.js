import { cases } from "../../../src/cases.mjs";
import { repeated } from "../../../src/json.mjs";
import { verify } from "../../../src/verify.mjs";
export async function POST(req) {
  try {
    const text = await req.text();
    const { id, response } = JSON.parse(text);
    if (repeated(text) !== null)
      return Response.json(
        { error: "Each JSON key may appear only once" },
        { status: 400 },
      );
    const sample = cases.find((c) => c.id === id);
    if (!sample)
      return Response.json({ error: "Unknown case" }, { status: 404 });
    return Response.json(verify(sample.evidence, response));
  } catch {
    return Response.json(
      { error: "Expected JSON with id and response" },
      { status: 400 },
    );
  }
}
