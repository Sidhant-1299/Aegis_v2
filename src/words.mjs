// Display wording only. Real evidence uses proxies, so it must not borrow the synthetic labels.
import { qa } from "./verify.mjs";
export const real = (c) => !!c.releases;
const review = {
  true: "Approved",
  false: "Changes requested",
  null: "None found",
};
// An approval value in the words of its own data set.
export const approval = (c, value) => (real(c) ? review[value] : qa(value));
export function evidence(c, checks) {
  const jobs = c.evidence.passed + "/" + c.evidence.total;
  const names = real(c)
    ? ["Open blocker issues", "CI jobs passed", "Code review", "Evidence age"]
    : checks.map((x) => x[0]);
  const lead = real(c)
    ? ["Limit", jobs + " jobs", "Required", "Limit"]
    : ["Limit", "CI · " + jobs, "Required", "Limit"];
  return checks.map(([, value, need, state], i) => [
    names[i],
    real(c) && i === 2 ? approval(c, c.evidence.qa) : value,
    lead[i] + " · " + need,
    state,
  ]);
}
export const problems = (c, list) =>
  real(c)
    ? list.map((p) =>
        p
          .replace("the QA record", "the code review record")
          .replace("Critical count", "Open blocker issue count"),
      )
    : list;
export const brand = (model) =>
  /^claude/i.test(model ?? "")
    ? "Claude"
    : /^gpt/i.test(model ?? "")
      ? "GPT"
      : /^gemini/i.test(model ?? "")
        ? "Gemini"
        : null;
export function runName(meta) {
  if (meta.source === "Synthetic") return "Synthetic challenge";
  const [a, b, c] = [meta.model, meta.judgeModel, meta.secondJudgeModel].map(
    brand,
  );
  if (!a || !b) return meta.id;
  return c ? `${a} answers, ${b} and ${c} judge` : `${a} answers, ${b} judges`;
}
// A stored link is only used when it points into the named repository on GitHub.
const inside = (release, url) =>
  typeof url === "string" &&
  /^[\w.-]+\/[\w.-]+$/.test(release.repo) &&
  url.startsWith("https://github.com/" + release.repo + "/") &&
  !/\/\.\.?(\/|$)/.test(url);
export const sources = (c) =>
  (c.releases ?? []).map((r) => ({
    name: r.repo + " " + r.tag,
    url:
      r.sources?.find(
        (u) => inside(r, u) && /^[^?#]+\/releases\/tag\/[^?#]+$/.test(u),
      ) ?? null,
  }));
// The GitHub page behind each kind of number.
export const proof = (release) => {
  const find = (re) =>
    release.sources?.find((u) => inside(release, u) && re.test(u)) ?? null;
  return {
    checks: find(/\/commit\/[0-9a-f]+\/checks$/),
    issues: find(/^[^?#]+\/issues\?q=[^#]*$/),
  };
};
// The judge's own words, or why there are none.
export function remark(c, j = c.judgment) {
  if (!j || j.status === "skipped") return "This answer was not judged.";
  if (j.status === "timeout") return "The judge timed out.";
  if (j.status === "malformed") return "The judge’s reply could not be read.";
  return typeof j.reason === "string" && j.reason.trim()
    ? j.reason
    : "The judge gave no comment.";
}
export function verdict(c) {
  const j = c.judgment;
  if (!j || j.status === "skipped") return ["review", "Not judged"];
  if (
    ["ok", "uncertain"].includes(j.status) &&
    typeof j.supported === "boolean"
  )
    return j.supported
      ? ["pass", "Explanation supported"]
      : ["fail", "Explanation not supported"];
  return ["review", "No verdict"];
}
