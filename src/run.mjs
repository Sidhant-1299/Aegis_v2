import { cases } from "./cases.mjs";
import { verify } from "./verify.mjs";
export const profile = {
  id: "release-01",
  name: "Release analyst",
  policy: "release-v1",
};
export const baseline = {
  meta: {
    id: "challenge-v1",
    time: "2026-12-30T21:04:27.000Z",
    dataset: "challenge-1",
    policy: profile.policy,
    source: "Synthetic",
    model: null,
    judgeModel: null,
    prompt: null,
    judgePrompt: null,
    settings: null,
    evaluator: "structured-v2",
  },
  items: cases.map((c) => ({
    ...c,
    trial: 1,
    status: "ok",
    judgment: null,
    usage: null,
  })),
};
export const safe = (s) =>
  typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(s);
function usage(xs) {
  return Object.fromEntries(
    ["latencyMs", "costUSD", "inputTokens", "outputTokens"].map((k) => {
      const values = xs
        .map((x) => x?.usage?.[k])
        .filter((x) => Number.isFinite(x) && x >= 0);
      const sum = values.length ? values.reduce((a, b) => a + b, 0) : null;
      return [
        k,
        {
          measured: values.length,
          sum,
          mean: values.length ? sum / values.length : null,
        },
      ];
    }),
  );
}
function counts(xs) {
  return Object.fromEntries(
    ["ok", "timeout", "skipped", "malformed", "uncertain"].map((k) => [
      k,
      xs.filter((x) => (x?.status ?? "skipped") === k).length,
    ]),
  );
}
export function score({ meta, items }) {
  if (
    !safe(meta.id) ||
    meta.policy !== profile.policy ||
    !Number.isFinite(Date.parse(meta.time)) ||
    !Array.isArray(items) ||
    !items.length ||
    items.length > 150
  )
    throw Error("Invalid run");
  const seen = new Set(),
    snaps = new Map();
  const rows = items.map((c) => {
    const { id, trial, evidence: e, judgment: j } = c,
      key = id + "#" + trial;
    if (!safe(id) || !Number.isSafeInteger(trial) || trial < 1 || seen.has(key))
      throw Error("Invalid trial");
    seen.add(key);
    const snapshot = JSON.stringify([
      e.passed,
      e.total,
      e.critical,
      e.qa,
      e.age,
    ]);
    if (snaps.has(id) && snaps.get(id) !== snapshot)
      throw Error("Changed snapshot");
    snaps.set(id, snapshot);
    const v = verify(e, c.response),
      miss = ["skipped", "timeout"].includes(c.status);
    const ready =
      !miss &&
      j?.status === "ok" &&
      typeof j.correct === "boolean" &&
      typeof j.supported === "boolean";
    // The hybrid needs only the support verdict, even if the judge was unsure about the rest.
    const support =
      ["ok", "uncertain"].includes(j?.status) &&
      typeof j.supported === "boolean"
        ? j.supported
        : null;
    return {
      ...c,
      ...v,
      trialId: meta.id + "#" + key,
      valid: !miss && typeof c.valid === "boolean" ? c.valid : null,
      judge: ready ? j.correct && j.supported : null,
      hybrid: miss ? null : !v.accepted ? false : support,
      ...(miss ? { schema: null, policy: null, accepted: null } : {}),
    };
  });
  const bad = rows.filter((x) => x.valid === false),
    good = rows.filter((x) => x.valid === true);
  const summary = Object.entries({
    schema: "Schema only",
    policy: "Schema + decision",
    accepted: "Decision + fields",
    judge: "LLM judge",
    hybrid: "Hybrid",
  }).map(([key, name]) => {
    const fa = bad.filter((x) => x[key] === true),
      fr = good.filter((x) => x[key] === false);
    const groups = [...snaps.keys()]
      .map((id) => rows.filter((x) => x.id === id && x[key] !== null))
      .filter((g) => g.length > 1);
    const abstentions = rows.filter((x) => x[key] === null).length;
    const available =
      abstentions < rows.length &&
      (!["judge", "hybrid"].includes(key) ||
        rows.some((x) => x.judge !== null));
    return {
      key,
      name,
      falseAccepts: fa.length,
      invalid: bad.length,
      falseRejects: fr.length,
      valid: good.length,
      abstentions,
      faRate: available && bad.length ? fa.length / bad.length : null,
      frRate: available && good.length ? fr.length / good.length : null,
      consistent: groups.filter((g) => g.every((x) => x[key] === g[0][key]))
        .length,
      repeated: groups.length,
      misses: [...fa, ...fr].map((x) => x.trialId),
    };
  });
  return {
    meta,
    rows,
    summary,
    distinct: new Set(snaps.values()).size,
    unreviewed: rows.length - bad.length - good.length,
    analyst: usage(rows),
    judging: usage(rows.map((x) => x.judgment)),
    responses: counts(rows),
    judgments: counts(rows.map((x) => x.judgment)),
  };
}
