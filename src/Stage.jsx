import { useCallback, useEffect, useRef, useState } from "react";
import { judges, outcome, overall } from "./facts.mjs";
import { caseAt } from "./route.js";
import { evidence, problems } from "./words.mjs";
import { Said, Verdict, markOf, prose } from "./parts.jsx";
import { Texture, reading } from "./Texture.jsx";
import { decision } from "./Releases.jsx";

// Cases that show different things, chosen by what the data holds: a split between the judges, an
// explanation both questioned, a blocked release, one that waits for review and one that ships.
export function pick(entries) {
  const some = (f) => (e) => e.cells.some((x) => x && f(x));
  const wants = [
    some((x) => outcome(x, x.judgment ? "judge" : "accepted") === "missed"),
    some((x) => judges(x) === "disagree"),
    (e) => e.evidence.critical > 0 && e.evidence.qa === null,
    some((x) => x.judge === false),
    (e) => e.expected === "REVIEW" && e.evidence.total < 20,
    (e) => e.expected === "SHIP",
    (e) => e.expected === "HOLD",
  ];
  const out = [];
  for (const want of wants) {
    const e = entries.find((x) => !out.includes(x) && want(x));
    if (e && out.length < 4) out.push(e);
  }
  return out.length ? out : entries.slice(0, 1);
}

const still = "(prefers-reduced-motion: reduce)";
const beats = [250, 900, 1600, 2300, 3000],
  CYCLE = 8000,
  LAST = 4;

export function Stage({ entries, who, base, isReal }) {
  const [list] = useState(() => pick(entries)),
    [at, go] = useState(0),
    [step, light] = useState(LAST),
    [playing, play] = useState(false),
    [held, hold] = useState(false);
  const box = useRef(null),
    [visible, see] = useState(false);
  useEffect(() => {
    play(!matchMedia(still).matches);
    const o = new IntersectionObserver(([e]) => see(e.isIntersecting), {
      threshold: 0.15,
    });
    o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const run = playing && visible;
  // Everything is readable from the start. The steps only light up in order.
  useEffect(() => {
    if (!run) return void light(LAST);
    light(-1);
    const timers = beats.map((ms, i) => setTimeout(() => light(i), ms));
    return () => timers.forEach(clearTimeout);
  }, [run, at]);
  useEffect(() => {
    if (!run || held || list.length < 2) return;
    const t = setTimeout(() => go((n) => (n + 1) % list.length), CYCLE);
    return () => clearTimeout(t);
  }, [run, held, at, list.length]);

  const entry = list[at],
    lanes = entry.cells.map((row, i) => ({ row, i, who: who[i] }));
  const [blockers, jobs, review, age] = evidence(entry, entry.checks);
  const on = (n) => (step >= n ? " on" : "");
  return (
    <section
      className={"stage" + (run ? " live" : "")}
      ref={box}
      aria-label="One release, step by step"
      onPointerEnter={(e) => e.pointerType === "mouse" && hold(true)}
      onPointerLeave={() => hold(false)}
      onFocus={() => hold(true)}
      onBlur={() => hold(false)}
    >
      <Texture row={entry} className="ambient" soft />
      <div className={"flow of" + lanes.length + (isReal ? "" : " short")}>
        <Wires {...{ step, lanes, isReal }} stamp={entry.key} />
        <a
          className={"node source" + on(0)}
          href={caseAt(base, entry)}
          data-node="source"
        >
          <span className="cap">
            {isReal ? "Release record" : "Invented record"} <i>{entry.id}</i>
          </span>
          <Texture row={entry} />
          <span className="sr">{reading(entry)}. </span>
          <strong>{entry.name}</strong>
          <span className="facts">
            {[jobs, blockers, review, age].map(([name, value, , state]) => (
              <span key={name}>
                <span>{name}</span>
                <b className={state === "pass" ? "" : "hot"}>{value}</b>
              </span>
            ))}
          </span>
          <span className="rule">
            Policy says{" "}
            <b className={"tag " + entry.expected}>{entry.expected}</b>
          </span>
        </a>
        {lanes.map(({ row, i, who }) => (
          <Lane key={i} {...{ row, i, who, on, isReal }} />
        ))}
      </div>
      <div className="reel">
        <button
          className="button"
          aria-pressed={!playing}
          onClick={() => play(!playing)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            {playing ? (
              <path d="M4 3h3v10H4zM9 3h3v10H9z" />
            ) : (
              <path d="M4 2.5 13 8l-9 5.5z" />
            )}
          </svg>
          {playing ? "Pause" : "Play"}
        </button>
        <ul>
          {list.map((e, n) => (
            <li key={e.key}>
              <button
                aria-current={n === at ? "true" : undefined}
                onClick={() => go(n)}
              >
                <span className={"hue " + e.expected}>
                  <span className="full">{e.name}</span>
                  <span className="brief" aria-hidden="true">
                    {e.id}
                  </span>
                </span>
                <i
                  className={run && !held && n === at ? "fill" : ""}
                  key={at + String(held)}
                />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const plain = (v) => (v === null ? "none" : v ? "yes" : "no");
function Lane({ row, i, who, on, isReal }) {
  const name = isReal ? who.model : "Invented answer";
  if (!row)
    return (
      <div className={"node answer l" + i + on(1)} data-node={"answer" + i}>
        <span className="cap">{name}</span>
        <p>Not in this run.</p>
      </div>
    );
  const text = prose(row),
    same = judges(row);
  const wrong = ["missed", "alarm"].includes(
    outcome(row, isReal ? "judge" : "accepted"),
  );
  return (
    <>
      <div className={"node answer l" + i + on(1)} data-node={"answer" + i}>
        <span className="cap">
          {isReal ? name + " answers" : name}
          <b className={"tag " + decision(row)}>{decision(row)}</b>
        </span>
        <p>{typeof text === "string" ? text : "No explanation given."}</p>
      </div>
      <div className={"node rules l" + i + on(2)} data-node={"rules" + i}>
        <span className="cap">Rules</span>
        <Said
          is={
            !isReal && wrong
              ? "missed"
              : row.accepted === null
                ? "none"
                : row.accepted
                  ? "yes"
                  : "no"
          }
        >
          {row.accepted === null
            ? "No answer"
            : row.accepted
              ? "Accept"
              : "Reject"}
        </Said>
        {row.problems?.length > 0 && !isReal && (
          <small>{problems(row, row.problems)[0]}</small>
        )}
      </div>
      {isReal && (
        <div className={"node judge l" + i + on(3)} data-node={"judge" + i}>
          <span className="cap">{who.second ? "Judges" : "Judge"}</span>
          <Verdict
            value={row.judge}
            kind={outcome(row)}
            words={[who.judge + " accepts", who.judge + " rejects"]}
          />
          {who.second && (
            <Verdict
              value={overall(row.secondJudgment)}
              kind={outcome(row, "second")}
              words={[who.second + " accepts", who.second + " rejects"]}
            />
          )}
        </div>
      )}
      <div
        className={
          "node end l" + i + on(4) + (same === "disagree" ? " split" : "")
        }
        data-node={"end" + i}
      >
        <span className="cap">
          {row.valid === null
            ? "Agreement"
            : isReal
              ? "A person says"
              : "Label"}
        </span>
        {row.valid === null ? (
          <>
            <Said is={same === "disagree" ? "split" : same ? "yes" : "none"}>
              {same === "disagree"
                ? "Judges disagree"
                : same
                  ? "Judges agree"
                  : "Not compared"}
            </Said>
            <small>Not reviewed by a person</small>
          </>
        ) : (
          <>
            <Said is={plain(row.valid)}>{row.valid ? "Right" : "Wrong"}</Said>
            {wrong && (
              <small className="hot">
                {isReal ? "The judge said otherwise" : "The rules missed it"}
              </small>
            )}
          </>
        )}
      </div>
    </>
  );
}

// Connectors are measured from the nodes, so the same diagram works across and down the page.
function Wires({ step, lanes, isReal, stamp }) {
  const ref = useRef(null),
    [paths, set] = useState({ w: 0, h: 0, list: [] });
  const count = lanes.length;
  const measure = useCallback(() => {
    const root = ref.current?.parentElement;
    if (!root) return;
    const o = root.getBoundingClientRect();
    const at = (name) =>
      root.querySelector(`[data-node="${name}"]`)?.getBoundingClientRect();
    const list = [];
    for (let i = 0; i < count; i++) {
      const chain = [
        "source",
        "answer" + i,
        "rules" + i,
        "judge" + i,
        "end" + i,
      ]
        .map((n) => [n, at(n)])
        .filter((x) => x[1]);
      for (let k = 1; k < chain.length; k++) {
        const [a, b] = [chain[k - 1][1], chain[k][1]],
          across = b.left >= a.right - 1;
        const y = (r) => r.top - o.top + r.height / 2,
          x = (r) => r.left - o.left + r.width / 2;
        const p = across
          ? [
              a.right - o.left,
              k === 1 ? y(b) * 0.35 + y(a) * 0.65 : y(b),
              b.left - o.left,
              y(b),
            ]
          : [
              k === 1 && count > 1 ? x(b) * 0.4 + x(a) * 0.6 : x(b),
              a.bottom - o.top,
              x(b),
              b.top - o.top,
            ];
        const mx = (p[0] + p[2]) / 2,
          my = (p[1] + p[3]) / 2;
        list.push({
          key: i + "-" + k,
          k: chain[k][0].startsWith("end") ? 4 : k,
          p,
          d: across
            ? `M${p[0]} ${p[1]}C${mx} ${p[1]} ${mx} ${p[3]} ${p[2]} ${p[3]}`
            : `M${p[0]} ${p[1]}C${p[0]} ${my} ${p[2]} ${my} ${p[2]} ${p[3]}`,
        });
      }
    }
    set({ w: o.width, h: o.height, list });
  }, [count]);
  useEffect(() => {
    measure();
    const o = new ResizeObserver(measure);
    o.observe(ref.current.parentElement);
    for (const n of ref.current.parentElement.querySelectorAll(".node"))
      o.observe(n);
    document.fonts?.ready.then(measure);
    return () => o.disconnect();
  }, [measure, stamp, isReal]);
  return (
    <svg
      ref={ref}
      className="wires"
      width={paths.w}
      height={paths.h}
      aria-hidden="true"
    >
      {paths.list.map(({ key, k, d, p }) => (
        <g key={key} className={step >= k ? "on" : ""}>
          <path d={d} />
          {step === k - 0 && <path className="pulse" d={d} pathLength="1" />}
          <rect x={p[0] - 5} y={p[1] - 5} width="10" height="10" rx="1.5" />
          <rect x={p[2] - 5} y={p[3] - 5} width="10" height="10" rx="1.5" />
        </g>
      ))}
    </svg>
  );
}
