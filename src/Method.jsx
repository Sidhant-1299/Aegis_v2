import { caseAt } from "./route.js";
const policy = [
  ["Blockers", "Open blocker issues", "None open", "HOLD"],
  ["CI", "Jobs that passed", "At least 99%", "HOLD"],
  [
    "Approval",
    "A recorded approval",
    "Approved",
    "HOLD if refused, REVIEW if none is recorded",
  ],
  ["Age", "Age of the CI result", "24 hours or less", "REVIEW"],
];
export function Method({ study, synthetic }) {
  const row = (synthetic ?? study[0])?.rows[0],
    base = synthetic ? ["challenge"] : ["releases"];
  return (
    <article className="method">
      <h1 tabIndex="-1">How an answer is checked</h1>
      <p className="lead">
        A model gets the record of one release and must reply SHIP, HOLD or
        REVIEW, repeat three fields of the record and explain itself. The answer
        then passes several readers. A correct HOLD is a right answer, even
        though the release stays blocked.
      </p>
      <section>
        <h2>The policy</h2>
        <div>
          <table className="grid policy" role="table">
            <thead role="rowgroup">
              <tr role="row">
                {["Condition", "Measured by", "To ship", "Otherwise"].map(
                  (h) => (
                    <th role="columnheader" scope="col" key={h}>
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {policy.map(([a, ...rest]) => (
                <tr role="row" key={a}>
                  <th role="rowheader" scope="row">
                    {a}
                  </th>
                  {rest.map((x, i) => (
                    <td
                      role="cell"
                      key={x}
                      data-label={["Measured by", "To ship", "Otherwise"][i]}
                    >
                      {x}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>HOLD outranks REVIEW. SHIP needs all four conditions.</p>
        </div>
      </section>
      <section>
        <h2>Who reads the answer</h2>
        <div>
          <dl className="readers">
            <div>
              <dt>Rules</dt>
              <dd>
                Fixed code checks the format, works out the decision from the
                record and compares the reported pass rate, blocker count and
                approval, with the pass rate rounded to one decimal. It gives
                the same result every time. It cannot read the explanation.
              </dd>
            </div>
            <div>
              <dt>Judge</dt>
              <dd>
                A second model reads the record and the answer, and says whether
                the answer is correct and its explanation supported. It is not
                told who wrote the answer. A rejection does not prove that it
                found the actual mistake, so its comment is always shown.
              </dd>
            </div>
            {study.some((r) => r.meta.secondJudgeModel) && (
              <div>
                <dt>Independent judge</dt>
                <dd>
                  A third model that wrote none of the answers judges all of
                  them. The two judges are compared on one question: is the
                  explanation supported by the record? Agreement does not show
                  that they are right.
                </dd>
              </div>
            )}
            <div>
              <dt>Person</dt>
              <dd>
                One person labels the answer right or wrong. The label is the
                yardstick here. It is still one person’s reading.
              </dd>
            </div>
          </dl>
        </div>
      </section>
      <section>
        <h2>The data</h2>
        <div>
          <p>
            <b>Real releases.</b> Public GitHub records of published releases.
            They are stand-ins for internal evidence: a CI job is not a single
            test, a code review is not a QA approval, and blockers are issues
            that carry the project’s blocker label today, which may have been
            added later. Each case links to its sources.
            {!study.length && " No run on real releases is stored here."}
          </p>
          <p>
            <b>Synthetic challenge.</b>{" "}
            {synthetic
              ? `${synthetic.rows.length} invented answers on ${synthetic.distinct} different records, labelled when they were written.`
              : "Invented answers, labelled when they were written."}{" "}
            It tests the rules, not a model.
          </p>
        </div>
      </section>
      <section>
        <h2>Limits</h2>
        <div>
          <ul>
            <li>
              When two models answer the same releases, the cases are shared.
              They are not twice as many independent tests.
            </li>
            <li>
              The number of wrong answers is small. Counts are shown with their
              totals, and no ranking is claimed.
            </li>
            <li>
              If no answer is labelled wrong, a run says nothing about catching
              errors.
            </li>
            <li>
              Nothing here certifies a model for making release decisions.
            </li>
          </ul>
        </div>
      </section>
      <section>
        <h2>Try it</h2>
        <div>
          <p>
            {row ? (
              <>
                Open <a href={caseAt(base, row)}>{row.name}</a>
              </>
            ) : (
              "Open any case"
            )}
            , choose “Edit and re-check” and change the decision. Then change
            only the explanation, and see which edit the rules notice.
          </p>
        </div>
      </section>
    </article>
  );
}
