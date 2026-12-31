import { outcome, notable } from "./facts.mjs";
import { caseAt } from "./route.js";
import { Key, Label, Verdict } from "./parts.jsx";
import { Example } from "./Example.jsx";
import { Ladder } from "./Ladder.jsx";
import { decision } from "./Releases.jsx";

const columns = [
  ["schema", "Format"],
  ["policy", "+ Decision"],
  ["accepted", "+ Fields"],
];
export function Challenge({ entries, report, base }) {
  const rows = report.rows,
    wrong = rows.filter((x) => x.valid === false).length;
  const through = notable(entries, "accepted").filter(
    (x) => x.kind === "missed",
  );
  const who = [{ model: "Invented answer", judge: null }];
  return (
    <>
      <section className="top">
        <p className="kicker">
          Synthetic data. No model wrote or judged these.
        </p>
        <h1 tabIndex="-1">
          <span>{rows.length} invented answers,</span> {wrong} of them wrong on
          purpose
        </h1>
        <p className="lead">
          They test the rules themselves. Each row below adds a check and shows
          which wrong answers it still accepts.
        </p>
      </section>
      <Ladder report={report} />
      {through.length > 0 && (
        <section className="block through">
          <div className="head">
            <h2>
              {through.length === 1
                ? "One answer passes"
                : `${through.length} answers pass`}{" "}
              every rule and {through.length === 1 ? "is" : "are"} still wrong
            </h2>
            <p>
              Every field is right. The explanation is not, and rules cannot
              read it.
            </p>
          </div>
          <div className="pair">
            {through.map((lead) => (
              <Example key={lead.entry.key} {...{ lead, who, base }} compact />
            ))}
          </div>
        </section>
      )}
      <section className="block">
        <div className="head">
          <h2>All {rows.length} answers</h2>
          <Key synthetic />
        </div>
        <table className="grid cases synthetic" role="table">
          <thead role="rowgroup">
            <tr role="row">
              {[
                "Case",
                "Policy",
                "Answer",
                ...columns.map((c) => c[1]),
                "Label",
              ].map((h) => (
                <th role="columnheader" scope="col" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((row) => (
              <tr role="row" className="main" key={row.trialId ?? row.id}>
                <th role="rowheader" scope="row">
                  <a href={caseAt(base, row)}>{row.name}</a>
                  <small>
                    {row.id}, {row.kind.toLowerCase()}
                  </small>
                </th>
                <td role="cell" data-label="Policy">
                  <code>{row.expected}</code>
                </td>
                <td role="cell" data-label="Answer">
                  <code>{decision(row)}</code>
                </td>
                {columns.map(([key, name]) => (
                  <td role="cell" key={key} data-label={name}>
                    <Verdict value={row[key]} kind={outcome(row, key)} />
                  </td>
                ))}
                <td role="cell" data-label="Label">
                  <Label row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
