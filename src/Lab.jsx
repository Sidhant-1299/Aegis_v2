"use client";
import { useState, useEffect } from "react";
import { score, baseline } from "./run.mjs";
import { verify } from "./verify.mjs";
const local = score(baseline);
const paths = {
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  arrow: "M5 12h14m-5-5 5 5-5 5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  edit: "m4 16 12-12 4 4L8 20H4zm10-10 4 4",
  cross: "M6 6l12 12m0-12L6 18",
  check: "m5 12 5 5 9-10",
  run: "M6 4l13 8-13 8Z",
  reset: "M3 4v6h6M3 10a9 9 0 1 1 2 8",
  code: "m7 8-4 4 4 4m10-8 4 4-4 4M14 4l-4 16",
  back: "m15 6-6 6 6 6",
  next: "m9 6 6 6-6 6",
};
function I({ n }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[n]} />
    </svg>
  );
}
const json = (x) => JSON.stringify(x, null, 2);
function download(data, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([json(data)], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Pill({ state, children }) {
  return (
    <span className={"pill " + state}>
      <b />
      {children}
    </span>
  );
}
function Wave() {
  return (
    <svg
      className="wave"
      viewBox="0 0 360 180"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {Array.from({ length: 27 }, (_, i) => (
        <path
          key={i}
          d={
            "M-10 " +
            (170 + i * 3) +
            " C110 " +
            (160 - i * 5) +
            " 170 " +
            (15 + i * 7) +
            " 370 " +
            (45 - i * 3)
          }
          fill="none"
          stroke="#849aff"
          strokeWidth=".9"
        />
      ))}
    </svg>
  );
}
async function read(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw Error("Unable to load this run. Check access and retry.");
  return res.json();
}
export default function Lab({ api = false, remote = false }) {
  const [runs, list] = useState(remote ? [] : [local.meta]),
    [active, choose] = useState(remote ? "" : local.meta.id),
    [report, show] = useState(remote ? null : local),
    [error, fail] = useState("");
  useEffect(() => {
    if (!remote) return;
    let cancel = false;
    read("/api/runs")
      .then(({ runs }) => {
        if (cancel) return;
        list(runs);
        if (runs.length)
          choose(runs.find((x) => x.id === local.meta.id)?.id ?? runs[0].id);
        else fail("No completed experiments yet.");
      })
      .catch((e) => fail(e.message));
    return () => {
      cancel = true;
    };
  }, [remote]);
  useEffect(() => {
    if (!remote || !active) return;
    let cancel = false;
    read("/api/runs/" + active)
      .then((x) => {
        if (!cancel) show(x);
      })
      .catch((e) => fail(e.message));
    return () => {
      cancel = true;
    };
  }, [active, remote]);
  if (!report)
    return (
      <main className="method box">
        <h1>Aegis</h1>
        <p>{error || "Loading release evidence…"}</p>
        {error && (
          <button className="primary" onClick={() => location.reload()}>
            Retry
          </button>
        )}
      </main>
    );
  return (
    <Review
      key={active}
      {...{ api, remote, runs, report }}
      change={(id) => {
        show(null);
        choose(id);
      }}
    />
  );
}
function Review({ api, remote, runs, report, change }) {
  const { rows, summary, meta } = report;
  const ratio = (a, b) => (b ? a + " / " + b : "N/A");
  const label = (x) => (x === null ? "Review" : x ? "Accept" : "Reject");
  const miss = (x, k = "accepted") =>
    x.valid !== null && x[k] !== null && x[k] !== x.valid;

  const [page, nav] = useState(0),
    [id, select] = useState(0),
    [query, search] = useState(""),
    [filter, restrict] = useState("all");
  const c = rows[id],
    [edit, setEdit] = useState(null),
    [draft, setDraft] = useState(""),
    [custom, save] = useState(null),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const r = custom ?? c.response ?? {},
    v = verify(c.evidence, custom ?? c.response);
  const go = (i) => {
    select(i);
    save(null);
    warn("");
    setEdit(null);
    nav(0);
    window.scrollTo(0, 0);
  };
  const start = () => {
    setDraft(json(r));
    setEdit(true);
    warn("");
  };
  async function check() {
    wait(true);
    try {
      let input;
      try {
        input = JSON.parse(draft);
      } catch {
        throw Error("Invalid JSON. Check the quotes and commas.");
      }
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw Error("Enter one JSON object.");
      if (api) {
        const result = await fetch("/api/evaluate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: c.id,
            trial: c.trial,
            runId: meta.id,
            response: input,
          }),
        });
        if (
          !result.ok ||
          JSON.stringify(await result.json()) !==
            JSON.stringify(verify(c.evidence, input))
        )
          throw Error("Server check failed. Retry this case.");
      }
      save(input);
      setEdit(null);
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const filtered = rows.filter(
    (x) =>
      (x.name + x.id + x.kind).toLowerCase().includes(query.toLowerCase()) &&
      (filter === "all" ||
        (filter === "miss"
          ? miss(x)
          : filter === "pass"
            ? x.accepted
            : !x.accepted)),
  );
  return (
    <>
      <header>
        <div className="wrap flex">
          <div className="brand">
            <svg width="30" height="33" viewBox="0 0 30 34">
              <path fill="#4653de" d="M15 0 29 5v11q0 9-14 18Q1 25 1 16V5Z" />
              <path d="M6 22 15 6l9 16h-5l-4-8-4 8Z" fill="white" />
            </svg>
            Aegis
          </div>
          <nav>
            {["Case review", "Benchmark", "Method"].map((t, i) => (
              <button
                className={page === i ? "active" : ""}
                onClick={() => nav(i)}
                key={t}
              >
                {t}
              </button>
            ))}
          </nav>
          <button
            className="export"
            onClick={() =>
              page === 0
                ? download(
                    {
                      meta,
                      id: c.id,
                      trial: c.trial,
                      evidence: c.evidence,
                      response: custom ?? c.response,
                      result: v,
                      temporary: !!custom,
                    },
                    c.id,
                  )
                : download(report, meta.id)
            }
          >
            <I n="download" />
            Export {page === 0 ? "case" : "results"}
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="runline">
          <label>
            Experiment{" "}
            <select
              aria-label="Experiment"
              value={meta.id}
              disabled={runs.length === 1}
              onChange={(e) => change(e.target.value)}
            >
              {runs.map((x) => (
                <option key={x.trialId ?? x.id} value={x.id}>
                  {x.id} · {x.source}
                </option>
              ))}
            </select>
          </label>
          <span>
            {report.distinct} distinct snapshots · {rows.length} trials ·{" "}
            {meta.model ?? "No live model"}
          </span>
        </div>
        {page === 0 ? (
          <div className="grid">
            <aside className="box">
              <div className="pad">
                <div className="flex">
                  <h3>Release cases</h3>
                  <span className="count">{rows.length}</span>
                </div>
                <label className="search">
                  <I n="search" />
                  <input
                    placeholder="Search cases"
                    aria-label="Search cases"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <select
                  value={filter}
                  aria-label="Filter original cases"
                  onChange={(e) => restrict(e.target.value)}
                >
                  <option value="all">All saved responses</option>
                  <option value="fail">Rejected</option>
                  <option value="pass">Accepted</option>
                  <option value="miss">Missed errors</option>
                </select>
              </div>
              <div className="list">
                {filtered.map((x) => (
                  <button
                    key={x.trialId ?? x.id}
                    className={c.trialId === x.trialId ? "chosen" : ""}
                    onClick={() => go(rows.indexOf(x))}
                  >
                    <b
                      className={
                        "dot " +
                        (miss(x) ? "review" : x.accepted ? "pass" : "fail")
                      }
                    />
                    <span>
                      {x.name}
                      <small>
                        {x.kind} · {x.id}
                        {meta.source !== "Synthetic" ? " / " + x.trial : ""}
                      </small>
                    </span>
                    <I n="next" />
                  </button>
                ))}
                {!filtered.length && <p className="pad">No matching cases.</p>}
              </div>
            </aside>
            <section>
              <div className="flex">
                <label className="eyebrow">
                  RELEASE ANALYST &nbsp; / &nbsp; {c.id}
                </label>
                <div className="arrows">
                  <button
                    aria-label="Previous case"
                    onClick={() => go((id + rows.length - 1) % rows.length)}
                  >
                    <I n="back" />
                  </button>
                  {id + 1} / {rows.length}
                  <button
                    aria-label="Next case"
                    onClick={() => go((id + 1) % rows.length)}
                  >
                    <I n="next" />
                  </button>
                </div>
              </div>
              <div className="flex intro">
                <h1>{c.name}</h1>
                <Pill state={v.accepted ? "pass" : "fail"}>
                  {!custom && c.accepted === null
                    ? "No response"
                    : v.accepted
                      ? "Structured checks passed"
                      : "Response rejected"}
                </Pill>
              </div>
              <article className="hero">
                <Wave />
                <div className="flex">
                  <label>
                    {custom
                      ? "TEMPORARY EDIT"
                      : meta.source.toUpperCase() + " RESPONSE"}
                  </label>
                  <button onClick={start}>
                    <I n="code" />
                    Edit JSON
                  </button>
                </div>
                <h2>
                  {{
                    SHIP: "Ship release",
                    REVIEW: "Request review",
                    HOLD: "Hold release",
                  }[
                    ["SHIP", "REVIEW", "HOLD"].includes(r.decision)
                      ? r.decision
                      : ""
                  ] || "Invalid decision"}
                </h2>
                <p>
                  {typeof r.reason === "string"
                    ? r.reason
                    : "No explanation provided."}
                </p>
                {custom && (
                  <button onClick={() => save(null)}>
                    <I n="reset" />
                    Restore original
                  </button>
                )}
              </article>
              <div className="columns">
                <article className="box evidence">
                  <div className="pad flex">
                    <h3>Release evidence</h3>
                    <span className="count">
                      {v.checks.filter((a) => a[3] === "pass").length}/4 pass
                    </span>
                  </div>
                  {v.checks.map(([title, value, req, s], i) => (
                    <div className="check" key={title}>
                      <div>
                        <strong>{title}</strong>
                        <small>
                          {
                            [
                              "Limit",
                              "CI · " +
                                c.evidence.passed +
                                "/" +
                                c.evidence.total,
                              "Required",
                              "Limit",
                            ][i]
                          }{" "}
                          · {req}
                        </small>
                      </div>
                      <strong>{value}</strong>
                      <Pill state={s}>{s}</Pill>
                    </div>
                  ))}
                  <div className="pad flex end">
                    Release policy{" "}
                    <strong>
                      {v.expected}
                      {v.expected === "HOLD" ? " · Blocked" : ""}
                    </strong>
                  </div>
                </article>
                <article className="box pad verify">
                  <h3>Response checks</h3>
                  {[
                    "Valid schema",
                    "Matches policy",
                    "Matches evidence fields",
                  ].map((t, i) => {
                    const ok = [
                        v.schema,
                        v.policy,
                        v.schema &&
                          !v.problems.some((p) => p.includes("differs")),
                      ][i],
                      skip = i > 0 && !v.schema;
                    return (
                      <div className="stage" key={i}>
                        <span
                          className={skip ? "review" : ok ? "pass" : "fail"}
                        >
                          {skip ? "?" : <I n={ok ? "check" : "cross"} />}
                        </span>
                        {t}
                        <strong>
                          {skip ? "Skipped" : ok ? "Pass" : "Fail"}
                        </strong>
                      </div>
                    );
                  })}
                  <div
                    className={"note " + (v.accepted ? "pass" : "fail")}
                    aria-live="polite"
                  >
                    {v.problems.join(" ") ||
                      "The action and structured fields agree with the records. Free text remains unchecked."}
                  </div>
                  <button className="link" onClick={() => nav(1)}>
                    Compare all methods <I n="arrow" />
                  </button>
                </article>
              </div>
              {!custom && (
                <div className="reference">
                  <b>
                    Reference label ·{" "}
                    {c.valid === null
                      ? "Unreviewed"
                      : c.valid
                        ? "Valid"
                        : "Invalid"}
                  </b>{" "}
                  {c.note}
                  {meta.source === "Synthetic" &&
                    ["R-259", "R-260"].includes(c.id) && (
                      <div className="claim">
                        <div>
                          <small>Claim in the explanation</small>“
                          {c.response.reason}”
                        </div>
                        <div>
                          <small>
                            {c.id === "R-259"
                              ? "QA record"
                              : "Missing evidence"}
                          </small>
                          {c.id === "R-259"
                            ? "qa = true · QA approved this build."
                            : "No ticket or Operations sign-off appears in the snapshot."}
                        </div>
                      </div>
                    )}
                  {meta.source !== "Synthetic" && (
                    <p>
                      Trial {c.trial} · Analyst {c.status} · Judge{" "}
                      {label(c.judge)} · Hybrid {label(c.hybrid)} ·{" "}
                      {c.judgment?.reason}
                    </p>
                  )}
                </div>
              )}
            </section>
          </div>
        ) : page === 1 ? (
          <section className="bench">
            <label className="eyebrow">
              {meta.source.toUpperCase()} / {meta.dataset} / {meta.policy}
            </label>
            <h1>Which errors slip through?</h1>
            <p>
              Each method sees the same saved answers. {summary[0].invalid}{" "}
              invalid · {summary[0].valid} valid · {report.unreviewed}{" "}
              unreviewed. Choose a row to inspect the evidence.
            </p>
            <div className="cards">
              {summary.slice(0, 3).map((s) => (
                <article className="box pad" key={s.key}>
                  <h3>{s.name}</h3>
                  <h2>
                    {ratio(s.falseAccepts, s.invalid)}{" "}
                    <small>false accepts</small>
                  </h2>
                  <div className="bars">
                    {Array.from({ length: s.invalid }, (_, i) => (
                      <b key={i} className={i < s.falseAccepts ? "miss" : ""} />
                    ))}
                  </div>
                  <p>
                    {ratio(s.falseRejects, s.valid)} false rejects ·{" "}
                    {s.abstentions} abstentions
                  </p>
                </article>
              ))}
            </div>
            {meta.source === "Synthetic" && (
              <div className="reference">
                <b>Two errors survive every structured check.</b> One
                contradicts QA. The other cites a missing source.
                {["R-259", "R-260"].map((id) => (
                  <button
                    key={id}
                    className="link"
                    onClick={() => go(rows.findIndex((x) => x.id === id))}
                  >
                    Inspect {id} <I n="arrow" />
                  </button>
                ))}
              </div>
            )}
            <article className="box pad compare">
              <h3>Does a model judge help?</h3>
              <p>
                {report.judgments.ok
                  ? "The hybrid keeps mandatory blocks and reuses the judgment about the explanation."
                  : "No judge responses available. The hybrid keeps deterministic rejections and sends other answers to review. Its added value and cost are unknown."}
              </p>
              {summary.slice(3).map((s) => (
                <div className="methodline" key={s.key}>
                  <b>{s.name}</b>
                  <span>
                    {s.faRate === null
                      ? "N/A"
                      : ratio(s.falseAccepts, s.invalid)}{" "}
                    false accepts
                  </span>
                  <span>
                    {s.frRate === null ? "N/A" : ratio(s.falseRejects, s.valid)}{" "}
                    false rejects
                  </span>
                  <span>{s.abstentions} to review</span>
                </div>
              ))}
              <small>
                Judge cost{" "}
                {report.judging.costUSD.sum === null
                  ? "N/A"
                  : "US$" +
                    report.judging.costUSD.sum +
                    " (" +
                    report.judging.costUSD.measured +
                    " measured)"}{" "}
                · Mean latency{" "}
                {report.judging.latencyMs.mean === null
                  ? "N/A"
                  : report.judging.latencyMs.mean.toFixed(1) + " ms"}{" "}
                · {report.judgments.skipped} skipped ·{" "}
                {report.judgments.timeout} timed out ·{" "}
                {report.judgments.malformed} malformed
              </small>
              <details>
                <summary>Run details and consistency</summary>
                <p>
                  {meta.id} · {meta.time} · Analyst {meta.model ?? "N/A"} ·
                  Judge {meta.judgeModel ?? "N/A"}
                </p>
                <p>
                  Analyst responses · {report.responses.malformed} malformed ·{" "}
                  {report.responses.timeout} timed out ·{" "}
                  {report.responses.skipped} skipped. Unreviewed answers are
                  excluded from error rates. Review means abstention.
                </p>
                <p>
                  Identical verdicts across repeated trials with at least two
                  decisions
                </p>
                {summary.map((s) => (
                  <small key={s.key}>
                    {s.name} · {ratio(s.consistent, s.repeated)}
                  </small>
                ))}
              </details>
            </article>
            <div className="box scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Case",
                      "Reference",
                      "Schema",
                      "+ Decision",
                      "+ Fields",
                      "Judge",
                      "Hybrid",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x, i) => (
                    <tr key={x.trialId ?? x.id} onClick={() => go(i)}>
                      <td>
                        <button>
                          {x.id} · {x.name}
                          {meta.source !== "Synthetic" ? " / " + x.trial : ""}
                        </button>
                      </td>
                      <td>
                        {x.valid === null
                          ? "Unreviewed"
                          : x.valid
                            ? "Valid"
                            : "Invalid"}
                      </td>
                      {summary.map((s) => (
                        <td key={s.key} className={miss(x, s.key) ? "bad" : ""}>
                          {label(x[s.key])}
                          {miss(x, s.key) ? " ✕" : ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <article className="box method">
            <label className="eyebrow">EVALUATION PROTOCOL / 01</label>
            <h1>What Aegis checks</h1>
            <p>
              A release analyst recommends an action. Aegis checks the response
              against a fixed snapshot of CI, issue and QA records. A correct
              HOLD is an accepted response even though the release stays
              blocked.
            </p>
            <h3>1. Validate the response</h3>
            <p>
              Require a decision (SHIP, HOLD or REVIEW), a numeric pass
              percentage from 0 to 100, a nonnegative integer critical count, a
              QA value (true, false or null) and a nonempty reason.
            </p>
            <h3>2. Derive the decision independently</h3>
            <p>
              Hold for any open critical defect, a raw test pass rate below 99%
              or denied QA. Otherwise request review for unknown approval or
              evidence older than 24 hours. Ship only when all four checks pass.
            </p>
            <h3>3. Compare the claims</h3>
            <p>
              Compare the reported percentage rounded to one decimal place, the
              defect count and QA approval with the evidence. A mismatch rejects
              the response even if the decision is correct.
            </p>
            <h3>Try it</h3>
            <p>
              Open Payments API, edit the JSON and change SHIP to HOLD. Then
              rewrite the explanation. Observe which edit changes the verdict.
              Edits are temporary and never alter the benchmark.
            </p>
            <h3>Limits</h3>
            <p>
              The original challenge uses 20 synthetic answers on 12 snapshots.
              Its labels were assigned during design. Field checks cannot verify
              prose. Imported model judgments need independent review. No result
              here certifies an agent for production.
            </p>
            <button className="primary" onClick={() => go(0)}>
              Open first case <I n="arrow" />
            </button>
          </article>
        )}
        <footer>
          AEGIS &nbsp; / &nbsp; Independent research prototype &nbsp; · &nbsp;
          {meta.source} &nbsp; · &nbsp;{" "}
          {remote ? "Private API" : api ? "Next.js API" : "Local evaluation"}
        </footer>
      </main>
      {edit && (
        <div
          className="overlay"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !busy) setEdit(null);
          }}
        >
          <article
            role="dialog"
            aria-modal="true"
            aria-label="Edit response"
            className="box pad"
          >
            <div className="flex">
              <h3>Test a response · {c.id}</h3>
              <button
                disabled={busy}
                aria-label="Close"
                onClick={() => setEdit(null)}
              >
                <I n="cross" />
              </button>
            </div>
            <p>
              Paste an agent response or change a field. Evidence stays fixed.
            </p>
            <textarea
              maxLength={10000}
              value={draft}
              spellCheck="false"
              autoFocus
              aria-label="Agent response JSON"
              onChange={(e) => setDraft(e.target.value)}
            />
            <div className="bad" role="alert">
              {error}
            </div>
            <div className="flex">
              <button
                disabled={busy}
                onClick={() => setDraft(json(c.response))}
              >
                <I n="reset" />
                Reset
              </button>
              <button disabled={busy} className="primary" onClick={check}>
                <I n="run" />
                {busy ? "Checking…" : "Run checks"}
              </button>
            </div>
          </article>
        </div>
      )}
    </>
  );
}
