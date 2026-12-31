import { Fragment, useState } from "react";
import {
  hasSecond,
  judges,
  names,
  outcome,
  overall,
  projectOf,
  select,
} from "./facts.mjs";
import { caseAt, to } from "./route.js";
import { evidence, problems, remark, sources } from "./words.mjs";
import {
  Label,
  Mark,
  Out,
  Quote,
  Said,
  Verdict,
  claims,
  download,
  proof,
  prose,
  real,
  why,
} from "./parts.jsx";
import { Texture, reading } from "./Texture.jsx";
import { Recheck } from "./Recheck.jsx";
import { decision } from "./Releases.jsx";

const clean = (kind) => ["missed", "alarm"].includes(kind);
function story(row, who, kind) {
  const name = who.judge ?? "The judge";
  if (row.accepted === null)
    return `${who.model} gave no answer${row.status === "timeout" ? " in time" : ""}.`;
  return {
    missed: `${name} accepted ${who.model}’s answer, but it is labelled wrong.`,
    alarm: `${name} rejected ${who.model}’s answer, but it is labelled right.`,
    caught: `${name} rejected ${who.model}’s answer, and it is labelled wrong.`,
    agreed: `${name} accepted ${who.model}’s answer, and it is labelled right.`,
    silent: `${row.judgment?.status === "uncertain" ? `${name} was unsure about ${who.model}’s answer` : `${who.model}’s answer has no judge verdict`}. It is labelled ${row.valid ? "right" : "wrong"}.`,
    unlabelled: `${row.judge === null ? `${name} gave no verdict on` : row.judge ? `${name} accepted` : `${name} rejected`} ${who.model}’s answer. No person has reviewed it.`,
  }[kind];
}

export function Case({ entries, entry, reports, base, query, api }) {
  const who = names(reports),
    synthetic = reports[0].meta.source === "Synthetic";
  const list = select(entries, query),
    here = list.findIndex((e) => e.key === entry.key);
  const around = here < 0 ? entries : list,
    at = around.findIndex((e) => e.key === entry.key);
  const tail = to([], query).slice(2),
    link = (e) => caseAt(base, e) + tail;
  const [open, edit] = useState(null);
  const shown = entry.cells
    .map((row, i) => ({ row, i, who: who[i], meta: reports[i].meta }))
    .filter((x) => x.row);
  const project = entry.name.startsWith(projectOf(entry) + " ")
    ? projectOf(entry)
    : null;
  const isReal = real(entry),
    links = isReal ? entry.releases.map(proof) : [];
  const [blockers, jobs, review, age] = evidence(entry, entry.checks);
  const cells = (f) =>
    shown.map((x) => (
      <div role="cell" className={"said-by m" + x.i} key={x.i}>
        <span className="who">{synthetic ? "Answer" : x.who.model}</span>
        <div>{f(x)}</div>
      </div>
    ));
  const claim = (key) => (x) => {
    if (x.row.accepted === null) return <Said is="none">No answer</Said>;
    const c = claims(x.row, x.row.response)[key];
    return (
      <Said is={c.ok ? "yes" : "no"}>
        <code>{c.said}</code>
        {!c.ok && <small>Does not match</small>}
      </Said>
    );
  };
  const where = (kind, text) =>
    links.some((l) => l[kind]) && (
      <small className="refs">
        {links.map((l, i) =>
          l[kind] ? (
            <Out key={i} href={l[kind]}>
              {text}
              {links.length > 1 ? " " + entry.releases[i].tag : ""}
            </Out>
          ) : null,
        )}
      </small>
    );
  const fact = (key, [name, value, need, state], refs) => (
    <div role="row" className="claim" key={name}>
      <div role="rowheader">{name}</div>
      <div role="cell" className="rec">
        <b className="value">{value}</b>
        <small>{need}</small>
        {state !== "pass" && (
          <small className="strong">
            {state === "fail" ? "Requires HOLD" : "Requires at least REVIEW"}
          </small>
        )}
        {refs}
      </div>
      {key
        ? cells(claim(key))
        : cells(() => <span className="soft">Not part of an answer</span>)}
    </div>
  );
  return (
    <>
      <nav className="crumbs" aria-label="Case">
        <a href={to(base, query)}>
          {synthetic ? "All invented answers" : "All releases"}
          {around === list && list.length < entries.length
            ? " in this filter"
            : ""}
        </a>
        <span>
          {at + 1} of {around.length}
        </span>
        {at > 0 ? (
          <a href={link(around[at - 1])}>Previous</a>
        ) : (
          <span className="soft">Previous</span>
        )}
        {at < around.length - 1 ? (
          <a href={link(around[at + 1])}>Next</a>
        ) : (
          <span className="soft">Next</span>
        )}
      </nav>
      <section className={"banner " + entry.expected}>
        <Texture row={entry} />
        <p className="sr">The picture shows: {reading(entry)}.</p>
        <div>
          <p className="kicker">
            {entry.id}
            {entry.trial > 1 ? ", trial " + entry.trial : ""}
            {synthetic ? ", synthetic: " + entry.kind.toLowerCase() : ""}
          </p>
          <h1 tabIndex="-1">
            {project && <span>{project} </span>}
            {project ? entry.name.slice(project.length + 1) : entry.name}
          </h1>
          <div className="lead">
            {synthetic ? (
              <p>
                {entry.cells[0].accepted
                  ? "The rules accept this answer. "
                  : "The rules reject this answer. "}
                {entry.valid === null
                  ? "It has no reference label."
                  : `It was written to be ${entry.valid ? "right" : "wrong"}.`}
              </p>
            ) : (
              shown.map((x) => (
                <p key={x.i}>
                  {story(x.row, x.who, outcome(x.row))}
                  {judges(x.row) &&
                    ` ${x.who.second ?? "The independent judge"}, the independent judge, ${judges(x.row) === "agree" ? "agrees" : "disagrees"} with ${x.who.judge} about the explanation.`}
                </p>
              ))
            )}
          </div>
          {isReal && (
            <p className="tags">
              {entry.releases.length > 1
                ? `${entry.releases.length} releases share this evidence:`
                : "Release page:"}{" "}
              {sources(entry).map((s) => (
                <Out key={s.name} href={s.url}>
                  {s.name}
                </Out>
              ))}
            </p>
          )}
        </div>
      </section>
      <div
        className={"collate of" + shown.length}
        role="table"
        aria-label="Claims beside the record"
      >
        <div role="row" className="heads">
          <div role="columnheader">
            <span className="sr">Item</span>
          </div>
          <div role="columnheader" className="rec">
            The record
          </div>
          {shown.map((x) => (
            <div role="columnheader" className={"said-by m" + x.i} key={x.i}>
              {synthetic ? "Invented answer" : x.who.model}
              {x.meta.model && <small>{x.meta.model}</small>}
            </div>
          ))}
        </div>
        <div role="row" className="claim first">
          <div role="rowheader">Decision</div>
          <div role="cell" className="rec">
            <b className="value">{entry.expected}</b>
            <small>Required by the policy. {why(entry)}</small>
          </div>
          {cells(claim("decision"))}
        </div>
        {fact("critical", blockers, where("issues", "Issues"))}
        {fact("rate", jobs, where("checks", "CI jobs"))}
        {fact("qa", review)}
        {fact(null, age)}
        <div role="row" className="long prose">
          <div role="rowheader">Explanation</div>
          <div role="cell" className="rec soft">
            No rule reads this text. Compare it with the record above.
          </div>
          {cells((x) => (
            <Quote>{prose(x.row)}</Quote>
          ))}
        </div>
        <div role="row" className="long">
          <div role="rowheader">Rules</div>
          <div role="cell" className="rec soft">
            Fixed code compares the decision and the reported pass rate,
            blockers and approval.
          </div>
          {cells((x) =>
            x.row.accepted === null ? (
              <Said is="none">No answer to check</Said>
            ) : (
              <>
                <Said
                  is={
                    synthetic && clean(outcome(x.row, "accepted"))
                      ? outcome(x.row, "accepted")
                      : x.row.accepted
                        ? "yes"
                        : "no"
                  }
                >
                  <b>{x.row.accepted ? "Accept" : "Reject"}</b>
                </Said>
                {x.row.problems.length > 0 && (
                  <p>{problems(x.row, x.row.problems).join(" ")}</p>
                )}
              </>
            ),
          )}
        </div>
        {!synthetic && (
          <div role="row" className="long">
            <div role="rowheader">Judge</div>
            <div role="cell" className="rec soft">
              The other model reads the record and the answer. It is not told
              who wrote it.
            </div>
            {cells((x) => (
              <Judge {...x} />
            ))}
          </div>
        )}
        {hasSecond(reports) && (
          <div role="row" className="long">
            <div role="rowheader">Independent judge</div>
            <div role="cell" className="rec soft">
              A third model that wrote none of the answers. It reads the same
              record and answer.
            </div>
            {cells((x) => (
              <>
                <Judge
                  row={{
                    ...x.row,
                    judgment: x.row.secondJudgment,
                    judge: overall(x.row.secondJudgment),
                  }}
                  who={{ judge: x.who.second }}
                />
                {judges(x.row) && (
                  <Said is={judges(x.row) === "agree" ? "yes" : "split"}>
                    {judges(x.row) === "agree"
                      ? "The judges agree about the explanation"
                      : "The judges disagree about the explanation"}
                  </Said>
                )}
              </>
            ))}
          </div>
        )}
        <div role="row" className="long">
          <div role="rowheader">{synthetic ? "Reference label" : "Label"}</div>
          <div role="cell" className="rec soft">
            {synthetic
              ? "Set when the answer was invented."
              : "Set by a person who read the answer."}
          </div>
          {cells((x) => (
            <>
              <b>
                <Label row={x.row} />
              </b>
              {x.row.note && <p>{x.row.note}</p>}
            </>
          ))}
        </div>
        <div role="row" className="long acts">
          <div role="rowheader">
            <span className="sr">Actions</span>
          </div>
          <div role="cell" className="rec soft">
            Change an answer and run the rules again. Nothing is saved.
          </div>
          {cells((x) => (
            <span className="buttons">
              <button
                className="button"
                id={"edit-" + x.i}
                aria-expanded={open === x.i}
                onClick={() => edit(open === x.i ? null : x.i)}
              >
                Edit and re-check
                {!synthetic && (
                  <span className="sr"> {x.who.model}’s answer</span>
                )}
              </button>
              <button
                className="link"
                onClick={() =>
                  download(
                    {
                      meta: x.meta,
                      ...x.row,
                      temporary: false,
                    },
                    x.meta.id + "-" + x.row.id,
                  )
                }
              >
                Download JSON
                {!synthetic && (
                  <span className="sr"> of {x.who.model}’s answer</span>
                )}
              </button>
            </span>
          ))}
        </div>
      </div>
      {shown
        .filter((x) => x.i === open)
        .map((x) => (
          <Recheck
            key={x.i}
            {...x}
            api={api}
            name={synthetic ? "this answer" : x.who.model + "’s answer"}
            close={() => {
              edit(null);
              document.getElementById("edit-" + x.i)?.focus();
            }}
          />
        ))}
      {isReal && entry.fields && (
        <section className="block">
          <div className="head">
            <h2>
              <span>Public data,</span> standing in for release evidence
            </h2>
            <p>
              Each number is a proxy taken from GitHub. These are the
              definitions used.
            </p>
          </div>
          <dl className="defs">
            {[
              ["Open blocker issues", "critical"],
              ["CI jobs passed", "passed"],
              ["CI jobs counted", "total"],
              ["Code review", "qa"],
              ["Evidence age", "age"],
            ].map(([t, k]) => (
              <div key={k}>
                <dt>{t}</dt>
                <dd>{entry.fields[k] ?? "No definition stored."}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}

const reply = (v) => (v === true ? "Yes" : v === false ? "No" : "Unsure");
function Judge({ row, who }) {
  const j = row.judgment;
  if (!["ok", "uncertain"].includes(j?.status))
    return (
      <>
        <Said is="none">No verdict</Said>
        <p>{remark(row)}</p>
      </>
    );
  return (
    <>
      <b>
        <Verdict
          value={row.judge}
          kind={outcome(row)}
          words={[who.judge + " accepts", who.judge + " rejects"]}
        />
      </b>
      <dl className="pairs">
        <div>
          <dt>Answer correct?</dt>
          <dd>{reply(j.correct)}</dd>
        </div>
        <div>
          <dt>Explanation supported?</dt>
          <dd>{reply(j.supported)}</dd>
        </div>
      </dl>
      <Quote label="comment">{j.reason}</Quote>
    </>
  );
}
