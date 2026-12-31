import { useEffect, useRef, useState } from "react";
import { repeated } from "./json.mjs";
import { verify } from "./verify.mjs";
import { evidence, problems } from "./words.mjs";
import { Mark, Said, download, pretty } from "./parts.jsx";

const read = (text) => {
  try {
    const x = JSON.parse(text);
    return x && typeof x === "object" && !Array.isArray(x) && !repeated(text)
      ? x
      : null;
  } catch {
    return null;
  }
};
const steps = (v) => [
  ["Format", v.schema],
  ["Decision", v.schema ? v.policy : null],
  [
    "Reported fields",
    v.schema ? !v.problems.some((p) => p.includes("differs")) : null,
  ],
];

export function Recheck({ row, meta, api, name, close }) {
  const saved = pretty(row.response ?? {}),
    box = useRef(null);
  const [draft, write] = useState(saved),
    [result, show] = useState(null),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    box.current.focus({ preventScroll: true });
    box.current.closest("section").scrollIntoView({ block: "nearest" });
  }, []);
  // An edit made while the server is still checking makes that check worthless.
  const turn = useRef(0);
  useEffect(() => () => void turn.current++, []);
  const change = (text) => {
    turn.current++;
    wait(false);
    write(text);
    show(null);
    warn("");
  };
  const now = read(draft);
  async function check(e) {
    e.preventDefault();
    const mine = ++turn.current;
    wait(true);
    warn("");
    try {
      let input;
      try {
        input = JSON.parse(draft);
      } catch {
        throw Error("Invalid JSON. Check the quotes and commas.");
      }
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw Error("Enter one JSON object.");
      const twice = repeated(draft);
      if (twice !== null)
        throw Error(`"${twice}" appears more than once. Keep one.`);
      const local = verify(row.evidence, input);
      if (api) {
        const res = await fetch("/api/evaluate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: row.id,
            trial: row.trial,
            runId: meta.id,
            response: input,
          }),
        }).catch(() => null);
        if (
          !res?.ok ||
          JSON.stringify(await res.json()) !== JSON.stringify(local)
        )
          throw Error("The server check failed. Try again.");
      }
      if (mine === turn.current) show({ input, ...local });
    } catch (e) {
      if (mine === turn.current) {
        show(null);
        warn(e.message);
      }
    } finally {
      if (mine === turn.current) wait(false);
    }
  }
  const before = verify(row.evidence, row.response),
    onlyText =
      result &&
      row.response &&
      result.input.reason !== row.response.reason &&
      ["decision", "rate", "critical", "qa"].every(
        (k) => result.input[k] === row.response[k],
      );
  return (
    <section className="recheck" aria-labelledby="recheck">
      <div className="head">
        <h2 id="recheck">Edit {name}</h2>
        <button className="link" onClick={close}>
          Close
        </button>
      </div>
      <form onSubmit={check}>
        <fieldset disabled={!now}>
          <legend>Decision</legend>
          {["SHIP", "HOLD", "REVIEW"].map((d) => (
            <label key={d}>
              <input
                type="radio"
                name="decision"
                checked={now?.decision === d}
                onChange={() => change(pretty({ ...now, decision: d }))}
              />
              {d}
            </label>
          ))}
        </fieldset>
        <label>
          Answer as JSON
          <textarea
            ref={box}
            value={draft}
            maxLength={10000}
            spellCheck="false"
            rows={9}
            aria-describedby="recheck-error"
            aria-invalid={!!error}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <p id="recheck-error" role="alert">
          {error}
        </p>
        <div className="buttons">
          <button className="button solid" disabled={busy}>
            {busy ? "Checking…" : "Run the rules"}
          </button>
          <button
            type="button"
            className="link"
            disabled={draft === saved && !result}
            onClick={() => change(saved)}
          >
            Restore the saved answer
          </button>
        </div>
      </form>
      <div className="outcome" aria-live="polite">
        <h3>
          {result
            ? "Your edited answer"
            : row.accepted === null
              ? "No saved answer"
              : "The saved answer"}
        </h3>
        {result || row.accepted !== null ? (
          <Outcome v={result ?? before} row={row} />
        ) : (
          <p>
            The model gave no answer here. Write one to see what the rules say.
          </p>
        )}
        {onlyText && result.accepted === before.accepted && (
          <p>
            Only the explanation changed, so the result did not. The rules do
            not read it.
          </p>
        )}
        {result && (
          <button
            className="link"
            onClick={() =>
              download(
                {
                  meta,
                  id: row.id,
                  trial: row.trial,
                  evidence: row.evidence,
                  response: result.input,
                  result: verify(row.evidence, result.input),
                  temporary: true,
                },
                meta.id + "-" + row.id + "-edited",
              )
            }
          >
            Download this edit
          </button>
        )}
        <p className="soft small">
          Edits are temporary. They never change the stored run.
        </p>
      </div>
    </section>
  );
}
function Outcome({ v, row }) {
  return (
    <>
      <p className="word">
        <Mark is={v.accepted ? "yes" : "no"} />
        {v.accepted ? "The rules accept it" : "The rules reject it"}
      </p>
      <ul className="steps">
        {steps(v).map(([name, ok]) => (
          <li key={name}>
            <span>{name}</span>
            <Said is={ok === null ? "none" : ok ? "yes" : "no"}>
              {ok === null ? "Skipped" : ok ? "Pass" : "Fail"}
            </Said>
          </li>
        ))}
      </ul>
      <p>
        {problems(row, v.problems).join(" ") ||
          "The decision and reported fields match the record. The explanation was not checked."}
      </p>
    </>
  );
}
