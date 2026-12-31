import { judges, outcome, overall } from "./facts.mjs";
import { caseAt } from "./route.js";
import { problems, remark } from "./words.mjs";
import { decision } from "./Releases.jsx";
import { Texture } from "./Texture.jsx";
import { Mark, Quote, Record, markOf, prose } from "./parts.jsx";

const stories = {
  missed: (j) => `${j} accepted this answer. The label says it is wrong.`,
  alarm: (j) => `${j} rejected this answer. The label says it is right.`,
  silent: () => "This answer has no judge verdict. The label says it is wrong.",
  caught: (j) => `${j} rejected this answer, and the label agrees.`,
};
const doubt = (row, who) =>
  judges(row) === "disagree"
    ? "The two judges disagree about this explanation."
    : judges(row) === "agree"
      ? "Both judges questioned this explanation."
      : `${who.judge ?? "A judge"} questioned this explanation.`;
// One answer followed through every step, on a line that turns red where a verdict and the label part.
export function Example({ lead, who, base, isReal, compact = false }) {
  const { row, i, kind } = lead,
    judge = isReal ? who[i].judge : "The rules";
  const H = compact ? "h3" : "h2",
    Sub = compact ? "h4" : "h3";
  return (
    <section className={"example" + (compact ? " compact" : "")}>
      <H>
        {compact
          ? `${row.id} ${row.name}: ${row.kind.toLowerCase()}`
          : isReal
            ? row.valid === null
              ? doubt(row, who[i])
              : stories[kind](judge)
            : "This answer passed every rule. Its explanation is wrong."}
      </H>
      <Texture row={row} />
      <div className="facing">
        <div>
          <Sub className="label">
            {isReal ? who[i].model : "Invented answer"} on {row.name}
          </Sub>
          <p className="decision">{decision(row)}</p>
          <Quote>{prose(row)}</Quote>
        </div>
        <div>
          <Sub className="label">The record it was given</Sub>
          <Record row={row} />
        </div>
      </div>
      <Line {...{ Sub, row, kind, who: who[i], isReal }} />
      <p>
        <a href={caseAt(base, row)}>Open case {row.id}</a>
      </p>
    </section>
  );
}
const said = (v) => (v === null ? "none" : v ? "yes" : "no");
function Line({ Sub, row, kind, who, isReal }) {
  const off = ["missed", "alarm"].includes(
    isReal && row.secondJudgment ? outcome(row, "second") : kind,
  );
  const steps = [
    {
      name: "Rules",
      mark: row.accepted === null ? "none" : row.accepted ? "yes" : "no",
      word:
        row.accepted === null
          ? "No answer"
          : row.accepted
            ? "Accept"
            : "Reject",
      text:
        row.accepted === null
          ? "There was no answer to check."
          : row.accepted
            ? "The decision and reported fields match the record. Rules cannot read the explanation."
            : problems(row, row.problems).join(" "),
    },
    isReal && {
      name: who.judge ? who.judge + " as judge" : "Judge",
      mark: row.valid === null ? said(row.judge) : markOf[kind],
      word:
        row.judge === null ? "No verdict" : row.judge ? "Accepts" : "Rejects",
      text: remark(row),
    },
    isReal &&
      row.secondJudgment && {
        name: (who.second ?? "Another model") + ", independent judge",
        mark:
          row.valid === null
            ? said(overall(row.secondJudgment))
            : markOf[outcome(row, "second")],
        word: { yes: "Accepts", no: "Rejects", none: "No verdict" }[
          said(overall(row.secondJudgment))
        ],
        text: remark(row, row.secondJudgment),
      },
    {
      name: isReal ? "Person’s label" : "Reference label",
      mark: row.valid === null ? "none" : row.valid ? "yes" : "no",
      word: row.valid === null ? "No label" : row.valid ? "Right" : "Wrong",
      text: row.note,
    },
  ].filter(Boolean);
  if (!isReal && ["missed", "alarm"].includes(kind))
    steps[0].mark = markOf[kind];
  return (
    <ol className="line">
      {steps.map((s, n) => (
        <li
          key={s.name}
          className={off && n === steps.length - 2 ? "parts" : ""}
        >
          <Mark is={s.mark} />
          <div>
            <Sub className="label">{s.name}</Sub>
            <p className="word">{s.word}</p>
            {s.text && <p className="soft clip">{s.text}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
