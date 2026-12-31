import { useState } from "react";
import { approval, evidence, proof, real } from "./words.mjs";

const shapes = {
  yes: <path d="M3 8.6 6.4 12 13 4.4" />,
  no: <path d="M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4" />,
  none: <circle cx="8" cy="8" r="3.6" />,
  missed: (
    <>
      <rect className="fill" x="1" y="1" width="14" height="14" />
      <path className="cut" d="M4.2 8.4 7 11.2l4.9-6" />
    </>
  ),
  split: (
    <>
      <rect x="2" y="2" width="12" height="12" />
      <path className="fill" d="M2 2h12L2 14Z" />
    </>
  ),
  alarm: <path d="M8 2.2 14.4 13.6H1.6Z" />,
};
// Shapes carry the meaning and are always next to a word. Red is reserved for a disagreement with the label.
export function Mark({ is }) {
  return (
    <svg className={"mark " + is} viewBox="0 0 16 16" aria-hidden="true">
      {shapes[is]}
    </svg>
  );
}
export const markOf = {
  agreed: "yes",
  caught: "no",
  missed: "missed",
  alarm: "alarm",
  silent: "none",
  unlabelled: "none",
  absent: "none",
};
export function Said({ is, children }) {
  return (
    <span className={"said " + is}>
      <Mark is={is} />
      <span>{children}</span>
    </span>
  );
}
// What a verdict said, drawn red when the person's label says otherwise.
export function Verdict({ value, kind, words = ["Accepts", "Rejects"] }) {
  if (value === null) return <Said is="none">No verdict</Said>;
  return (
    <Said is={["missed", "alarm"].includes(kind) ? kind : value ? "yes" : "no"}>
      {words[value ? 0 : 1]}
    </Said>
  );
}
export function Label({ row }) {
  if (!row || row.valid === null) return <Said is="none">No label</Said>;
  return (
    <Said is={row.valid ? "yes" : "no"}>{row.valid ? "Right" : "Wrong"}</Said>
  );
}
export function Key({ synthetic = false }) {
  const by = synthetic ? "Check" : "Judge";
  return (
    <ul className="key" aria-label="Key">
      <li>
        <Mark is="missed" />
        {by} accepted an answer labelled wrong
      </li>
      <li>
        <Mark is="alarm" />
        {by} rejected an answer labelled right
      </li>
      <li className="soft">
        Red means a disagreement with the label, nothing else.
      </li>
    </ul>
  );
}

const LONG = 700;
export function Quote({ children, label = "explanation" }) {
  const [open, show] = useState(false);
  if (typeof children !== "string" || !children.trim())
    return <p className="quote soft">No {label} given.</p>;
  const long = children.length > LONG;
  return (
    <div className="quote">
      <p>
        {long && !open ? children.slice(0, LONG).trimEnd() + "…" : children}
      </p>
      {long && (
        <button
          className="link"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          {open
            ? "Show less"
            : `Show all ${children.length.toLocaleString("en")} characters`}
        </button>
      )}
    </div>
  );
}

export function Out({ href, children }) {
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span className="sr"> (GitHub, new tab)</span>
    </a>
  ) : (
    <span>{children}</span>
  );
}

// The record as four short lines, used beside a quoted explanation.
export function Record({ row }) {
  return (
    <dl className="record">
      {evidence(row, row.checks).map(([name, value, need, state]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            <b>{value}</b>
            <small>{need}</small>
            {state !== "pass" && (
              <small className="strong">
                {state === "fail" ? "Blocks the release" : "Needs review"}
              </small>
            )}
          </dd>
        </div>
      ))}
      <div className="sum">
        <dt>Policy says</dt>
        <dd>
          <b>{row.expected}</b>
        </dd>
      </div>
    </dl>
  );
}

// An answer that is not even an object still said something, so its raw text is shown.
export const prose = ({ response: r }) =>
  r && typeof r === "object" ? r.reason : r == null ? null : String(r);
const shown = (x) => (x === undefined ? "Missing" : JSON.stringify(x));
// Each claim an answer makes, compared with the value the record holds. Order follows verify().
export function claims(row, response, expected = row.expected) {
  const r = response && typeof response === "object" ? response : {},
    e = row.evidence;
  const rate = row.checks[1][1];
  return {
    decision: {
      said: ["SHIP", "HOLD", "REVIEW"].includes(r.decision)
        ? r.decision
        : shown(r.decision),
      ok: r.decision === expected,
    },
    critical: { said: shown(r.critical), ok: r.critical === e.critical },
    rate: {
      said: Number.isFinite(r.rate) ? r.rate + "%" : shown(r.rate),
      ok: Number.isFinite(r.rate) && r.rate + "%" === rate,
    },
    qa: {
      said: [true, false, null].includes(r.qa)
        ? approval(row, r.qa)
        : shown(r.qa),
      ok: r.qa === e.qa,
    },
  };
}
export const why = (row) => {
  const off = evidence(row, row.checks).filter((x) => x[3] !== "pass");
  return off.length
    ? off.map((x) => x[0] + ": " + x[1]).join(". ") + "."
    : "All four conditions are met.";
};
export { proof, real };

export const pretty = (x) => JSON.stringify(x, null, 2);
export function download(data, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([pretty(data)], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
