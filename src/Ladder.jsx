import { Mark } from "./parts.jsx";
const steps = [
  ["schema", "Check the format"],
  ["policy", "Also check the decision"],
  ["accepted", "Also check the reported fields"],
];
// One square per wrong answer. It stays red for as long as the checks still accept it.
export function Ladder({ report }) {
  const wrong = report.rows
    .filter((x) => x.valid === false)
    .sort(
      (a, b) =>
        steps.filter(([k]) => b[k]).length - steps.filter(([k]) => a[k]).length,
    );
  if (!wrong.length) return <p>This run has no answers labelled wrong.</p>;
  return (
    <ol className="ladder">
      {steps.map(([key, name]) => {
        const n = wrong.filter((x) => x[key]).length;
        return (
          <li key={key}>
            <span>{name}</span>
            <span className="cells" aria-hidden="true">
              {wrong.map((x) => (
                <Mark key={x.trialId ?? x.id} is={x[key] ? "missed" : "no"} />
              ))}
            </span>
            <span>
              <b>
                {n} of {wrong.length}
              </b>{" "}
              wrong answers accepted
            </span>
          </li>
        );
      })}
    </ol>
  );
}
