import { useEffect, useRef, useState } from "react";
import {
  filters,
  hasLabels,
  hasSecond,
  judges,
  names,
  outcome,
  overall,
  projectOf,
  questioned,
  select,
} from "./facts.mjs";
import { caseAt, to } from "./route.js";
import { evidence } from "./words.mjs";
import { Key, Label, Said, Verdict } from "./parts.jsx";
import { Tile } from "./Tiles.jsx";
import { Legend } from "./Texture.jsx";

export function Releases({ entries, reports, base, query, title }) {
  const who = names(reports),
    labels = hasLabels(reports),
    second = hasSecond(reports),
    { show = "all", project = "", q = "", view = "" } = query;
  const go = (change) => to(base, { show, project, q, view, ...change });
  const list = select(entries, query),
    projects = [...new Set(entries.map(projectOf).filter(Boolean))];
  const [text, type] = useState(q),
    mine = useRef(q);
  // Typing updates the address without filling the history; the back button updates the box.
  useEffect(() => {
    if (q !== mine.current) {
      mine.current = q;
      type(q);
    }
  }, [q]);
  const search = (value) => {
    type(value);
    mine.current = value;
    history.replaceState(history.state, "", go({ q: value }));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const table = view === "table";
  const narrowed = show !== "all" || project || q;
  return (
    <>
      <section className="top">
        <h1 tabIndex="-1">{title}</h1>
        <p className="lead">
          {who.length > 1
            ? `Each ${table ? "row" : "tile"} is one release case. ${who[0].model} and ${who[1].model} saw the same record; each was judged by the other${second ? ` and by ${who[0].second ?? "an independent judge"}, which wrote none of the answers` : ""}.`
            : `Each ${table ? "row" : "tile"} is one release case, answered by ${who[0].model}${who[0].judge ? " and judged by " + who[0].judge : ""}.`}
        </p>
      </section>
      <div className="tools">
        <nav aria-label="Filter cases">
          <ul className="tabs">
            {Object.entries(filters).map(([k, [name]]) => {
              const n = select(entries, { project, q, show: k }).length;
              if (k === "differ" && who.length < 2) return null;
              if (k === "split" && !second) return null;
              if (k === "doubted" && labels) return null;
              if (["disagree", "wrong", "open"].includes(k) && !labels)
                return null;
              if (!n && ["failed", "open"].includes(k) && show !== k)
                return null;
              return (
                <li key={k}>
                  <a
                    href={go({ show: k === "all" ? "" : k })}
                    aria-current={show === k ? "true" : undefined}
                  >
                    {name} <span className="n">{n}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="fields">
          <div className="switch" role="group" aria-label="View">
            <a
              href={go({ view: "" })}
              aria-current={table ? undefined : "true"}
            >
              Tiles
            </a>
            <a
              href={go({ view: "table" })}
              aria-current={table ? "true" : undefined}
            >
              Table
            </a>
          </div>
          {projects.length > 1 && (
            <label>
              Project
              <select
                value={project}
                onChange={(e) =>
                  (location.hash = go({ project: e.target.value }))
                }
              >
                <option value="">All projects</option>
                {projects.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Search
            <input
              type="search"
              value={text}
              placeholder="Release, id or words in an answer"
              onChange={(e) => search(e.target.value)}
            />
          </label>
        </div>
      </div>
      <div className="status">
        <p role="status">
          Showing {list.length} of {entries.length} cases.{" "}
          {narrowed && <a href={to(base, { view })}>Show all</a>}
        </p>
        {labels ? (
          <Key />
        ) : (
          <p>
            <b>No person has reviewed these answers.</b> A judge’s verdict is an
            opinion.
          </p>
        )}
      </div>
      {!table && <Legend folded />}
      {list.length && !table ? (
        <ul className="tiles">
          {list.map((e) => (
            <li key={e.key}>
              <Tile
                {...{ entry: e, who }}
                card
                href={caseAt(base, e) + to([], query).slice(2)}
              />
            </li>
          ))}
        </ul>
      ) : list.length ? (
        <Table {...{ list, who, base, query, labels, second }} />
      ) : (
        <p className="empty">
          No case matches.{" "}
          {show === "differ" && !q && !project
            ? "Both models gave the same decision on every case."
            : show === "wrong" && !q && !project
              ? "No answer has been labelled wrong."
              : ""}
        </p>
      )}
    </>
  );
}

function Table({ list, who, base, query, labels, second }) {
  const at = (e) => {
    const link = caseAt(base, e),
      q = to([], query).slice(2);
    return link + q;
  };
  return (
    <table
      className={
        "grid cases of" +
        who.length +
        (second ? " two" : "") +
        (labels ? "" : " open")
      }
      role="table"
    >
      <caption className="sr">
        Release cases with the record, each answer, its checks and its label
      </caption>
      <thead role="rowgroup">
        <tr role="row" className="over">
          <th role="columnheader" scope="col" rowSpan="2">
            Release
          </th>
          <th role="columnheader" scope="colgroup" colSpan="5">
            Record
          </th>
          {who.map((w) => (
            <th
              role="columnheader"
              scope="colgroup"
              colSpan={labels ? 4 : 3}
              key={w.model + w.judge}
              className="edge"
            >
              {w.model}’s answer
            </th>
          ))}
        </tr>
        <tr role="row">
          {["CI jobs", "Blockers", "Review", "Age", "Policy"].map((h) => (
            <th role="columnheader" scope="col" key={h}>
              {h}
            </th>
          ))}
          {who.flatMap((w, i) =>
            [
              "Decision",
              "Rules",
              second ? "Judges" : (w.judge ?? "No") + " judge",
              labels && "Label",
            ]
              .filter(Boolean)
              .map((h, n) => (
                <th
                  role="columnheader"
                  scope="col"
                  key={i + h}
                  className={n ? "" : "edge"}
                >
                  {h}
                </th>
              )),
          )}
        </tr>
      </thead>
      {list.map((e) => {
        const [blockers, jobs, review, age] = evidence(e, e.checks);
        const notes = e.cells
          .map((row, i) => ({ row, i, kind: outcome(row) }))
          .filter(
            (x) =>
              x.row &&
              (["missed", "alarm", "caught"].includes(x.kind) ||
                questioned(x.row) ||
                x.row.accepted === false),
          );
        return (
          <tbody role="rowgroup" key={e.key}>
            <tr role="row" className="main">
              <th role="rowheader" scope="row">
                <a href={at(e)}>{e.name}</a>
                <small>
                  {e.id}
                  {e.trial > 1 ? ", trial " + e.trial : ""}
                </small>
              </th>
              <td role="cell" data-label="CI jobs" className={"num " + jobs[3]}>
                {e.evidence.passed}/{e.evidence.total}
              </td>
              <td
                role="cell"
                data-label="Blockers"
                className={"num " + blockers[3]}
              >
                {blockers[1]}
              </td>
              <td role="cell" data-label="Review" className={review[3]}>
                {review[1]}
              </td>
              <td role="cell" data-label="Age" className={"num " + age[3]}>
                {age[1]}
              </td>
              <td role="cell" data-label="Policy">
                <code>{e.expected}</code>
              </td>
              {e.cells.map((row, i) => (
                <Cells key={i} {...{ row, labels, second }} who={who[i]} />
              ))}
            </tr>
            {notes.map(({ row, i }) => (
              <tr role="row" className="more" key={i}>
                <td role="cell" colSpan={6 + (labels ? 4 : 3) * who.length}>
                  <p>
                    <b>{who[i].model}</b> {short(row.response?.reason)}
                  </p>
                  {row.judgment?.reason && (
                    <p>
                      <b>{who[i].judge ?? "Judge"} as judge</b>{" "}
                      {short(row.judgment.reason)}
                    </p>
                  )}
                  {row.secondJudgment?.reason && (
                    <p>
                      <b>{who[i].second}, independent judge</b>{" "}
                      {short(row.secondJudgment.reason)}
                    </p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        );
      })}
    </table>
  );
}
const short = (s) =>
  typeof s !== "string" || !s.trim()
    ? "gave no explanation."
    : s.length > 260
      ? s.slice(0, 260).trimEnd() + "…"
      : s;

// The independent judge's verdict, with a plain marker when the two judges part.
export function Second({ row, who }) {
  const v = overall(row.secondJudgment);
  return (
    <>
      <Verdict
        value={v}
        kind={outcome(row, "second")}
        words={[who.second + " accepts", who.second + " rejects"]}
      />
      {judges(row) === "disagree" && <Said is="split">Judges disagree</Said>}
    </>
  );
}
function Cells({ row, who, labels, second }) {
  if (!row)
    return (
      <td
        role="cell"
        colSpan={labels ? 4 : 3}
        className="edge soft"
        data-label={who.model}
      >
        Not in this run
      </td>
    );
  const kind = outcome(row);
  return (
    <>
      <td role="cell" className="edge" data-label={who.model}>
        <code>{decision(row)}</code>
      </td>
      <td role="cell" data-label="Rules">
        {row.accepted === null ? (
          <Said is="none">None</Said>
        ) : (
          <Said is={row.accepted ? "yes" : "no"}>
            {row.accepted ? "Pass" : "Fail"}
          </Said>
        )}
      </td>
      <td
        role="cell"
        data-label={second ? "Judges" : (who.judge ?? "No") + " judge"}
        className={second ? "both" : ""}
      >
        <Verdict
          value={row.judge}
          kind={kind}
          words={
            second
              ? [who.judge + " accepts", who.judge + " rejects"]
              : undefined
          }
        />
        {second && <Second row={row} who={who} />}
      </td>
      {labels && (
        <td role="cell" data-label="Label">
          <Label row={row} />
        </td>
      )}
    </>
  );
}
export const decision = (row) =>
  row.accepted === null
    ? "No answer"
    : ["SHIP", "HOLD", "REVIEW"].includes(row.response?.decision)
      ? row.response.decision
      : "Invalid";
