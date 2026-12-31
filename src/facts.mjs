// What the interface claims, computed from scored runs. Nothing here is a stored finding.
import { brand } from "./words.mjs";

// A verdict (true accepts, false objects, null abstains) measured against the person's label.
export function outcome(row, key = "judge") {
  if (!row) return "absent";
  const said = key === "second" ? overall(row.secondJudgment) : row[key];
  if (row.valid === null) return "unlabelled";
  if (said === null) return "silent";
  if (row.valid) return said ? "agreed" : "alarm";
  return said ? "missed" : "caught";
}

// The independent judge's verdict, read the way run.mjs reads the first judge's.
export const overall = (j) =>
  j?.status === "ok" &&
  typeof j.correct === "boolean" &&
  typeof j.supported === "boolean"
    ? j.correct && j.supported
    : null;
// Whether a judge found the explanation supported. This is what the two judges are compared on.
export const support = (j) =>
  ["ok", "uncertain"].includes(j?.status) && typeof j.supported === "boolean"
    ? j.supported
    : null;
export function judges(row) {
  const a = support(row?.judgment),
    b = support(row?.secondJudgment);
  if (a === null || b === null) return null;
  return a === b ? "agree" : "disagree";
}
export const questioned = (row) =>
  support(row?.judgment) === false || support(row?.secondJudgment) === false;
export const hasSecond = (reports) =>
  reports.some(
    (r) => r.meta.secondJudgeModel || r.rows.some((x) => x.secondJudgment),
  );
export const hasLabels = (reports) =>
  reports.some((r) => r.rows.some((x) => x.valid !== null));

export const keyOf = (row) => row.id + "#" + row.trial;
export const repoOf = (row) => row?.releases?.[0]?.repo ?? null;
export const projectOf = (row) => repoOf(row)?.split("/").pop() ?? null;

export function tally(report, key = "judge") {
  const { rows } = report,
    n = (f) => rows.filter(f).length,
    kinds = rows.map((x) => outcome(x, key)),
    k = (s) => kinds.filter((x) => x === s).length;
  const wrong = rows.filter((x) => x.valid === false);
  return {
    total: rows.length,
    unanswered: n((x) => x.accepted === null),
    malformed: n((x) => x.accepted !== null && !x.schema),
    policy: n((x) => x.policy === true),
    fields: n((x) => x.accepted === true),
    answered: n((x) => x.accepted !== null),
    labelled: n((x) => x.valid !== null),
    right: n((x) => x.valid === true),
    wrong: wrong.length,
    wrongPassed: wrong.filter((x) => x.accepted === true).length,
    // Whether this check ran at all, which is not the same as giving a verdict.
    ran:
      !["judge", "hybrid"].includes(key) ||
      rows.some((x) => x.judgment && x.judgment.status !== "skipped"),
    judged: n((x) => x[key] !== null),
    caught: k("caught"),
    missed: k("missed"),
    alarm: k("alarm"),
    silentWrong: wrong.filter((x) => x[key] === null).length,
  };
}

const snapshot = (x) =>
  JSON.stringify([
    x.evidence.passed,
    x.evidence.total,
    x.evidence.critical,
    x.evidence.qa,
    x.evidence.age,
  ]);

// The newest real run, and the run where the two models swapped roles on the same data.
export function choosePair(metas) {
  const real = metas
    .filter((m) => m.source !== "Synthetic")
    .sort((a, b) => b.time.localeCompare(a.time) || a.id.localeCompare(b.id));
  for (const a of real) {
    const b = real.find(
      (x) =>
        x.id !== a.id &&
        x.dataset === a.dataset &&
        x.model === a.judgeModel &&
        x.judgeModel === a.model &&
        x.prompt === a.prompt,
    );
    if (a.model && b)
      return [a, b].sort((x, y) => x.id.localeCompare(y.id)).map((m) => m.id);
  }
  return real.slice(0, 1).map((m) => m.id);
}

// One entry per case and trial, with a cell for each run. Runs whose evidence differs are not comparable.
export function align(reports) {
  const out = new Map();
  reports.forEach((report, i) =>
    report.rows.forEach((row) => {
      const key = keyOf(row);
      if (!out.has(key))
        out.set(key, { ...row, key, cells: reports.map(() => null) });
      const entry = out.get(key);
      if (snapshot(entry) !== snapshot(row))
        throw Error("These runs did not see the same evidence.");
      entry.cells[i] = row;
    }),
  );
  return [...out.values()];
}

// Short names for the models in a study. Falls back to full model ids when brands would clash.
export function names(reports) {
  const short = reports.map(({ meta }) => brand(meta.model) ?? meta.model);
  const clash = new Set(short).size < short.length;
  return reports.map(({ meta }, i) => ({
    model: (clash ? meta.model : short[i]) ?? "Written by hand",
    judge: meta.judgeModel
      ? clash
        ? meta.judgeModel
        : (brand(meta.judgeModel) ?? meta.judgeModel)
      : null,
    second: meta.secondJudgeModel
      ? (brand(meta.secondJudgeModel) ?? meta.secondJudgeModel)
      : null,
  }));
}

const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
const allOf = (n) => (n === 1 ? "it" : n === 2 ? "both" : "all " + n);
const sum = (xs, k) => xs.reduce((a, x) => a + x[k], 0);

const rejectedRight = (t) => `${t.alarm || "none"} of ${t.right} right`;
function judged(t, { model, judge }) {
  if (!judge || !t.ran) return `No judge read the answers from ${model}.`;
  if (!t.judged)
    return `${judge}, as judge, gave no verdict on any answer from ${model}.`;
  if (!t.wrong)
    return (
      `No answer from ${model} is labelled wrong, so nothing here shows whether ${judge} would reject one.` +
      (t.right ? ` It rejected ${rejectedRight(t)} ones.` : "")
    );
  const got =
    t.caught === t.wrong
      ? t.wrong === 1
        ? `the 1 wrong answer from ${model}`
        : `${allOf(t.wrong)} wrong answers from ${model}`
      : `${t.caught || "none"} of ${plural(t.wrong, "wrong answer")} from ${model}`;
  return (
    `${judge}, as judge, rejected ${got}` +
    (t.right ? ` and ${rejectedRight(t)} ones` : "") +
    (t.silentWrong
      ? `, and gave no verdict on ${t.silentWrong} of the wrong ones`
      : "") +
    "."
  );
}

function synthetic(report) {
  const t = tally(report),
    [format, decision, fields] = report.summary;
  const passed = t.wrongPassed;
  return {
    question: "What do fixed rules miss in an AI’s release advice?",
    answer: [
      !t.wrong
        ? "Nothing to report. No answer here is wrong."
        : passed
          ? `${passed} of ${t.wrong} wrong answers pass every rule. Their decision and fields are right. Only the explanation is wrong, and no rule reads it.`
          : `The rules reject ${t.wrong === 1 ? "the wrong answer" : `${allOf(t.wrong)} wrong answers`}.`,
    ],
    context: [
      `These ${t.total} answers were invented to test the rules, and ${t.wrong} are wrong on purpose. No model was tested.`,
      ...(t.wrong
        ? [
            `Checking only the format accepts ${format.falseAccepts} of the ${t.wrong}. Checking the decision too accepts ${decision.falseAccepts}. Checking the reported fields too accepts ${fields.falseAccepts}.`,
          ]
        : []),
    ],
    caution: null,
  };
}

function coverage(reports, who) {
  const ids = reports.map((r) => new Set(r.rows.map((x) => x.id))),
    [a, b] = ids,
    advice = "advised SHIP, HOLD or REVIEW on";
  const cases = (set) => plural(set.size, "release case");
  let said = `${who[0].model} ${advice} ${cases(a)}.`;
  if (b) {
    const shared = [...a].filter((x) => b.has(x)).length;
    said =
      shared === a.size && shared === b.size
        ? `${who[0].model} and ${who[1].model} each ${advice} the same ${cases(a)}.`
        : `${said.slice(0, -1)} and ${who[1].model} on ${b.size}. ${shared} ${shared === 1 ? "is" : "are"} in both.`;
  }
  if (reports.some((r) => r.rows.some((x) => x.trial > 1)))
    said +=
      " Some cases were answered more than once, so the counts are answers, not cases.";
  return said;
}

const joined = (xs) => xs.filter(Boolean).join(" and ");
// How far the independent judge and the first judge agree, per analyst.
function independent(reports, who) {
  const name = who.find((w) => w.second)?.second;
  if (!name) return null;
  const parts = reports.map((r, i) => {
    const both = r.rows.map(judges).filter(Boolean);
    return both.length
      ? `with ${who[i].judge} on ${both.filter((x) => x === "agree").length} of ${both.length} explanations from ${who[i].model}`
      : null;
  });
  return parts.some(Boolean)
    ? `${name}, the independent judge, agreed ${joined(parts)}.`
    : `${name}, the independent judge, has no verdict to compare.`;
}
const doubted = (r, key) => {
  const said = r.rows.map((x) => support(x[key])).filter((x) => x !== null);
  return said.length
    ? `${said.filter((x) => !x).length} of ${said.length}`
    : null;
};
// The main state while no person has reviewed anything: what each check said, and no error rates.
function unreviewed(reports, t, who) {
  const answer = reports.map((r, i) => {
    const n = doubted(r, "judgment");
    return n && who[i].judge
      ? `${who[i].judge} questioned ${n} explanations from ${who[i].model}.`
      : `No judge gave a verdict on the answers from ${who[i].model}.`;
  });
  const second = joined(
    reports.map((r, i) => {
      const n = doubted(r, "secondJudgment");
      return n && `${n} from ${who[i].model}`;
    }),
  );
  if (second)
    answer.push(
      `${who.find((w) => w.second)?.second ?? "The independent judge"} questioned ${second}.`,
    );
  return {
    answer: [answer.join(" "), independent(reports, who)].filter(Boolean),
    rules: `The code checks passed ${joined(t.map((x, i) => `${x.fields} of ${plural(x.answered, "answer")} from ${who[i].model}`))}. They compare the decision and three reported fields, not the explanation.`,
    unknown:
      "No person has reviewed these answers, so error rates and catch rates are unknown.",
  };
}

// The opening paragraph: the answer to the question first, then what it rests on.
// A sentence appears only when the data supports it.
export function finding(reports) {
  if (reports[0].meta.source === "Synthetic") return synthetic(reports[0]);
  const t = reports.map((r) => tally(r)),
    who = names(reports),
    two = reports.length > 1;
  const wrong = sum(t, "wrong"),
    passed = sum(t, "wrongPassed"),
    labelled = sum(t, "labelled"),
    open = sum(t, "answered") - labelled;
  const followed = t.every((x) => x.policy === x.total)
    ? `${two ? "Both" : "It"} followed the policy every time.`
    : t
        .map((x, i) => {
          const gaps = [
            x.unanswered && `no answer ${x.unanswered}`,
            x.malformed && `an unreadable answer ${x.malformed}`,
          ].filter(Boolean);
          return (
            `${who[i].model} followed the policy in ${x.policy} of ${plural(x.answered, "answer")}` +
            (gaps.length
              ? ` and gave ${gaps.map((g) => g + (g.endsWith(" 1") ? " time" : " times")).join(" and ")}`
              : "") +
            "."
          );
        })
        .join(" ");
  const context = [coverage(reports, who) + " " + followed];
  let answer;
  if (!labelled) {
    const { answer, rules, unknown } = unreviewed(reports, t, who);
    return {
      question: "Can a second AI spot unsupported release claims?",
      answer,
      context: [context[0], rules],
      unknown,
      caution: null,
    };
  } else if (!wrong) {
    answer = [
      "These results cannot show it. No answer is labelled wrong, so there was nothing for a judge to catch.",
      ...t
        .map((x, i) =>
          who[i].judge && x.judged
            ? `${who[i].judge}, as judge, rejected ${rejectedRight(x)} answers from ${who[i].model}.`
            : null,
        )
        .filter(Boolean),
    ];
    context.push(
      open
        ? `A person has labelled ${plural(labelled, "answer")}. ${open} ${open === 1 ? "has" : "have"} no label yet.`
        : "A person labelled every answer right.",
    );
  } else {
    answer = t.map((x, i) => judged(x, who[i]));
    context.push(
      `A person labelled ${plural(wrong, "answer")} wrong${open ? ` and has not labelled ${open} yet` : ""}. The rules compare the decision and three reported fields, not the explanation, and had passed ${passed === wrong ? allOf(wrong) : (passed || "none") + " of them"}.`,
    );
  }
  const more = independent(reports, who);
  if (more) context.push(more);
  return {
    question: "Can a second AI spot unsupported release claims?",
    answer,
    context,
    caution:
      wrong && wrong < 20
        ? `${plural(wrong, "wrong answer")} ${wrong === 1 ? "is" : "are"} too few to ${two ? "rank the judges" : "say how good a judge is"}. Read the cases, not the totals.`
        : null,
  };
}

const weight = { missed: 0, alarm: 1, silent: 2, caught: 3 };
// Answers worth reading, the most telling first: accepted but wrong, rejected but right, no verdict, rejected and wrong.
export function notable(entries, key = "judge") {
  return entries
    .flatMap((entry) =>
      entry.cells.map((row, i) => ({ entry, row, i, kind: outcome(row, key) })),
    )
    .filter(
      (x) =>
        x.kind in weight && !(x.kind === "silent" && x.row.valid !== false),
    )
    .sort(
      (a, b) =>
        weight[a.kind] - weight[b.kind] ||
        // An answer that passed the rules shows most clearly what they cannot see.
        (b.row.accepted === true) - (a.row.accepted === true),
    );
}

// Without labels the answers worth reading are those a judge questioned, disagreements first.
export const doubts = (entries) =>
  entries
    .flatMap((entry) =>
      entry.cells.map((row, i) => ({ entry, row, i, kind: "unlabelled" })),
    )
    .filter((x) => questioned(x.row))
    .sort(
      (a, b) => (judges(b.row) === "disagree") - (judges(a.row) === "disagree"),
    );

const valid = (x) => (x?.schema ? x.response.decision : null);
export const filters = {
  all: ["All", () => true],
  disagree: [
    "Judge and label disagree",
    (e) => e.cells.some((x) => ["missed", "alarm"].includes(outcome(x))),
  ],
  split: [
    "Judges disagree",
    (e) => e.cells.some((x) => judges(x) === "disagree"),
  ],
  doubted: ["Questioned by a judge", (e) => e.cells.some(questioned)],
  wrong: ["Labelled wrong", (e) => e.cells.some((x) => x?.valid === false)],
  differ: [
    "Different decisions",
    (e) => {
      const said = e.cells.map(valid);
      return said.length > 1 && said.every(Boolean) && new Set(said).size > 1;
    },
  ],
  failed: ["Failed a rule", (e) => e.cells.some((x) => x?.accepted === false)],
  open: [
    "Answer, verdict or label missing",
    (e) => e.cells.some((x) => !x || x.judge === null || x.valid === null),
  ],
};
export function select(entries, { show = "all", project = "", q = "" }) {
  const test = (Object.hasOwn(filters, show) ? filters[show] : filters.all)[1],
    words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (!test(e) || (project && projectOf(e) !== project)) return false;
    const text = [
      e.id,
      e.name,
      e.kind,
      ...(e.releases ?? []).map((r) => r.repo + " " + r.tag),
      ...e.cells.flatMap((x) => [
        x?.response?.decision,
        x?.response?.reason,
        x?.judgment?.reason,
        x?.secondJudgment?.reason,
        x?.note,
      ]),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
