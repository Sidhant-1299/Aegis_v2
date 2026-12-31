import { useState } from "react";
import {
  align,
  doubts,
  hasLabels,
  hasSecond,
  judges,
  finding,
  keyOf,
  names,
  notable,
  overall,
  projectOf,
  tally,
} from "./facts.mjs";
import { caseAt, to } from "./route.js";
import { remark, runName } from "./words.mjs";
import { Key, Label, Said, download, markOf } from "./parts.jsx";
import { Stage } from "./Stage.jsx";
import { Wall } from "./Tiles.jsx";
import { Legend } from "./Texture.jsx";
import { Second, decision } from "./Releases.jsx";
import { Ladder } from "./Ladder.jsx";

// Counts carry the finding, so they are set brighter than the words around them.
const strong = (s) =>
  s
    .split(/(\b\d+ of \d+\b|\b(?:both|all) (?:\d+|wrong answers)\b|\b\d+\b)/)
    .map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x));

export function Results({ study, synthetic, runs, reports, fetchRun }) {
  const main = study.length ? study : [synthetic],
    isReal = !!study.length;
  const entries = align(main),
    who = names(main),
    said = finding(main);
  const base = isReal ? ["releases"] : ["challenge"];
  const labels = hasLabels(main),
    second = hasSecond(main),
    found = isReal && !labels ? doubts(entries) : notable(entries);
  const count = new Set(entries.map((e) => e.id)).size,
    repos = new Set(entries.map(projectOf).filter(Boolean)),
    tags = new Set(
      entries.flatMap((e) => (e.releases ?? []).map((r) => r.repo + r.tag)),
    );
  const open = isReal && !labels;
  return (
    <>
      <section className="hero">
        <h1 tabIndex="-1">
          <span>Can you trust an AI</span> to approve a release?
        </h1>
        <p>
          {open ? (
            <>
              Across <b>{count}</b> release cases, judges questioned{" "}
              <b>{found.length}</b> of {entries.length * who.length}{" "}
              explanations. No human review is recorded.
            </>
          ) : (
            strong(said.answer.join(" "))
          )}
        </p>
        <a className="button accent" href={to(base)}>
          {isReal ? "Explore the releases" : "Explore the answers"}
        </a>
      </section>
      <Stage {...{ entries, who, base, isReal }} key={main[0].meta.id} />
      <section className="bleed" aria-labelledby="wall">
        <Wall {...{ entries, who }} link={(e) => caseAt(base, e)} />
        <div className="under">
          <h2 id="wall">
            <span>{isReal ? "Every release," : "Every record,"}</span> drawn
            from its own evidence
          </h2>
          <div>
            <p>
              {isReal
                ? `${tags.size} published releases from ${repos.size} projects. Releases with identical evidence share one of the ${count} cases.`
                : `${count} invented records, written to test the rules.`}
            </p>
            <a className="button solid" href={to(base)}>
              Open all {count} cases
            </a>
          </div>
        </div>
      </section>
      <Legend />
      {open ? (
        <Checks {...{ main, entries, who, said, second }} />
      ) : (
        <section className="block">
          <div className="head">
            <h2>
              <span>What the counts say,</span> and what they do not
            </h2>
          </div>
          <div className="finding">
            {[...said.answer, ...said.context].map((x) => (
              <p key={x}>{strong(x)}</p>
            ))}
            {said.caution && <p className="note">{said.caution}</p>}
          </div>
        </section>
      )}
      {isReal && found.length > 0 && (
        <Notable {...{ found, who, base, labels, second }} />
      )}
      {isReal && labels && <Methods {...{ main, who }} />}
      {synthetic && (
        <section className="block">
          <div className="head">
            <h2>
              <span>Fixed rules catch the numbers.</span> They cannot read the
              story.
            </h2>
            <p>
              In the synthetic challenge, the answers were written to test the
              rules. {finding([synthetic]).answer.join(" ")}
            </p>
            <a className="button" href={to(["challenge"])}>
              Open the synthetic challenge
            </a>
          </div>
          <Ladder report={synthetic} />
        </section>
      )}
      <Runs {...{ runs, reports, fetchRun, study, synthetic }} />
    </>
  );
}

// One square per answer, in case order, so the same column is the same release throughout.
function Row({ name, cells, n }) {
  return (
    <div className="meter">
      <p>
        <span>{name}</span>
        <b>
          {n} of {cells.filter((x) => x !== "none").length}
        </b>
      </p>
      <span className="pips" aria-hidden="true">
        {cells.map((c, i) => (
          <i className={c} key={i} />
        ))}
      </span>
    </div>
  );
}
function Checks({ main, entries, who, said, second }) {
  const row = (name, i, f) => {
    const cells = entries.map((e) => (e.cells[i] ? f(e.cells[i]) : "none"));
    return (
      <Row
        key={name}
        name={name}
        cells={cells}
        n={cells.filter((x) => x === "hit").length}
      />
    );
  };
  const mark = (v, hit) => (v === null ? "none" : v === hit ? "hit" : "off");
  return (
    <section className="block">
      <div className="head">
        <h2>
          <span>The same answers,</span> read by rules and by models
        </h2>
        <p>One square per case. A lit square is an answer that was counted.</p>
      </div>
      <div className={second ? "panels four" : "panels"}>
        <article>
          <h3>Passed the rules</h3>
          {main.map((r, i) =>
            row(who[i].model + "’s answers", i, (x) => mark(x.accepted, true)),
          )}
          <p>
            Fixed code compares the decision and three reported fields. It does
            not read the explanation.
          </p>
        </article>
        <article>
          <h3>
            {second ? "Accepted by the other model" : "Accepted by the judge"}
          </h3>
          {main.map((r, i) =>
            row(`${who[i].judge} on ${who[i].model}`, i, (x) =>
              mark(overall(x.judgment), true),
            ),
          )}
          <p>
            The judge said the answer is right and the record supports its
            explanation. A dark square is one it rejected.
          </p>
        </article>
        {second && (
          <article>
            <h3>Accepted by {who[0].second}</h3>
            {main.map((r, i) =>
              row(`${who[i].second} on ${who[i].model}`, i, (x) =>
                mark(overall(x.secondJudgment), true),
              ),
            )}
            <p>
              The same question, asked of an independent model that wrote none
              of the answers.
            </p>
          </article>
        )}
        {second && (
          <article>
            <h3>Judges agree</h3>
            {main.map((r, i) =>
              row(
                `${who[i].judge} and ${who[i].second} on ${who[i].model}`,
                i,
                (x) =>
                  ({ agree: "hit", disagree: "split" })[judges(x)] ?? "none",
              ),
            )}
            <p>
              Both gave the same verdict on the explanation. Agreement does not
              show that either judge is right.
            </p>
          </article>
        )}
      </div>
      <p className="note">
        <b>{said.unknown}</b> {said.context[0]}
      </p>
    </section>
  );
}

const plainMark = (v) => (v === null ? "none" : v ? "yes" : "no");
function Notable({ found, who, base, labels, second }) {
  return (
    <section className="block">
      <div className="head">
        <h2>
          <span>
            {found.length} {found.length === 1 ? "answer" : "answers"}
          </span>{" "}
          {labels ? "worth reading" : "a judge questioned"}
        </h2>
        <p>
          {labels
            ? "Labelled wrong, or rejected by the judge although labelled right."
            : "A judge said the explanation is not supported by the record. That is an opinion, not a proven error."}
        </p>
        {labels && <Key />}
      </div>
      <table className="grid notable" role="table">
        <thead role="rowgroup">
          <tr role="row">
            {[
              "Case",
              "Answer by",
              "Judge",
              second && "Independent judge",
              labels && "Label",
              "Judge’s comment",
            ]
              .filter(Boolean)
              .map((h) => (
                <th role="columnheader" scope="col" key={h}>
                  {h}
                </th>
              ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {found.map(({ row, i, kind }) => (
            <tr role="row" key={row.trialId ?? keyOf(row) + i}>
              <th role="rowheader" scope="row">
                <a href={caseAt(base, row)}>
                  {row.name}
                  {row.trial > 1 ? ", trial " + row.trial : ""}
                </a>
              </th>
              <td role="cell">
                {who[i].model} <code>{decision(row)}</code>
              </td>
              <td role="cell">
                <Said is={labels ? markOf[kind] : plainMark(row.judge)}>
                  {who[i].judge ?? "No judge"}{" "}
                  {row.judge === null
                    ? who[i].judge
                      ? "gave no verdict"
                      : ""
                    : row.judge
                      ? "accepts"
                      : "rejects"}
                </Said>
              </td>
              {second && (
                <td role="cell">
                  <Second row={row} who={who[i]} />
                </td>
              )}
              {labels && (
                <td role="cell">
                  <Label row={row} />
                </td>
              )}
              <td role="cell" className="soft comment">
                {row.secondJudgment && who[i].judge + ": "}
                {remark(row)}
                {row.secondJudgment && (
                  <p>
                    {who[i].second}: {remark(row, row.secondJudgment)}
                  </p>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const plain = {
  schema: ["Format", "The answer has the required fields"],
  policy: [
    "Format and decision",
    "The decision is the one the policy requires",
  ],
  accepted: [
    "Format, decision and fields",
    "The reported pass rate, blocker count and approval match the record",
  ],
  judge: [
    "Model judge",
    "The other model finds the answer correct and supported",
  ],
  hybrid: [
    "Rules, then judge",
    "Rejects if a rule fails, else follows the judge on support",
  ],
};
// Counts per method, always against their denominator.
export function Methods({ main, who }) {
  const of = (n, d) => (d ? `${n} of ${d}` : "None to test");
  return (
    <section className="block">
      <div className="head">
        <h2>
          <span>Each check</span> against the label
        </h2>
        <p>
          The rules are fixed code. The judge is a model that saw the record and
          the answer, but not who wrote it.
        </p>
      </div>
      <table className="grid methods" role="table">
        <thead role="rowgroup">
          <tr role="row" className="over">
            <th role="columnheader" scope="col" rowSpan="2">
              Check
            </th>
            {main.map((r, i) => (
              <th
                role="columnheader"
                scope="colgroup"
                colSpan="3"
                key={r.meta.id}
                className="edge"
              >
                {who[i].model}’s answers
              </th>
            ))}
          </tr>
          <tr role="row">
            {main.flatMap((r, i) =>
              ["Wrong ones accepted", "Right ones rejected", "No verdict"].map(
                (h, n) => (
                  <th
                    role="columnheader"
                    scope="col"
                    key={i + h}
                    className={n ? "" : "edge"}
                  >
                    {h}
                  </th>
                ),
              ),
            )}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {main[0].summary.map((s, n) => (
            <tr role="row" key={s.key}>
              <th role="rowheader" scope="row">
                {plain[s.key][0]}
                <small>{plain[s.key][1]}</small>
              </th>
              {main.flatMap((r, i) => {
                const x = r.summary[n],
                  t = tally(r, s.key),
                  quiet = !t.ran;
                const cells = [
                  [
                    "wrong accepted",
                    quiet ? "Not run" : of(x.falseAccepts, x.invalid),
                  ],
                  [
                    "right rejected",
                    quiet ? "Not run" : of(x.falseRejects, x.valid),
                  ],
                  ["no verdict", String(x.abstentions)],
                ];
                return cells.map(([l, v], c) => (
                  <td
                    role="cell"
                    key={i + l}
                    className={c ? "" : "edge"}
                    data-label={who[i].model + ", " + l}
                  >
                    {v}
                  </td>
                ));
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const day = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "UTC" });
function Runs({ runs, reports, fetchRun, study, synthetic }) {
  const home = (id) =>
    study.some((r) => r.meta.id === id)
      ? to(["releases"])
      : id === synthetic?.meta.id
        ? to(["challenge"])
        : to(["run", id]);
  const [problem, warn] = useState("");
  const save = async (id) => {
    warn("");
    try {
      download(reports[id] ?? (await fetchRun(id)), id);
    } catch (e) {
      warn(e.message);
    }
  };
  return (
    <section className="block">
      <div className="head">
        <h2>
          <span>Take the data.</span> Every run is a file
        </h2>
        <p>Every stored answer, check and label, as JSON.</p>
        <p role="alert">{problem}</p>
      </div>
      <table className="grid runs" role="table">
        <thead role="rowgroup">
          <tr role="row">
            {["Run", "Data", "Answers", "Models", "Date (UTC)", "File"].map(
              (h) => (
                <th role="columnheader" scope="col" key={h}>
                  {h}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {runs.map((m) => (
            <tr role="row" key={m.id}>
              <th role="rowheader" scope="row">
                <a href={home(m.id)}>{runName(m)}</a>
              </th>
              <td role="cell" data-label="Data" className="set">
                {m.source === "Synthetic" ? "Synthetic" : m.dataset}
              </td>
              <td role="cell" data-label="Answers">
                {m.count ?? reports[m.id]?.rows.length ?? "Unknown"}
              </td>
              <td role="cell" data-label="Models">
                {m.model ? (
                  <span className="roles">
                    {[
                      ["Answers", m.model],
                      ["Judge", m.judgeModel],
                      ["Independent judge", m.secondJudgeModel],
                    ].map(
                      ([role, name]) =>
                        name && (
                          <span key={role}>
                            {role} <code>{name}</code>
                          </span>
                        ),
                    )}
                  </span>
                ) : (
                  "None"
                )}
              </td>
              <td role="cell" data-label="Date">
                <time dateTime={m.time}>{day(m.time)}</time>
              </td>
              <td role="cell">
                <button
                  className="link"
                  aria-label={"Download " + m.id}
                  onClick={() => save(m.id)}
                >
                  Download
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
