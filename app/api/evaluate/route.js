import { cases } from "../../../src/cases.mjs";
import { verify } from "../../../src/verify.mjs";
export async function POST(req) {
  try {
    const { id, response } = await req.json();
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
