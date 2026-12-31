import { useSyncExternalStore } from "react";
// Hash routes: every view, filter and case has its own address and the back button works.
const listen = (f) => {
  window.addEventListener("hashchange", f);
  return () => window.removeEventListener("hashchange", f);
};
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
export function parse(hash) {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  return {
    path: path.split("/").filter(Boolean).map(decode),
    query: Object.fromEntries(new URLSearchParams(query)),
  };
}
export function to(path, query = {}) {
  const q = new URLSearchParams(
    Object.entries(query).filter(([, v]) => v),
  ).toString();
  return "#/" + path.map(encodeURIComponent).join("/") + (q ? "?" + q : "");
}
export const caseAt = (base, row) =>
  to([...base, row.id, ...(row.trial > 1 ? [String(row.trial)] : [])]);
export const useHash = () =>
  useSyncExternalStore(
    listen,
    () => window.location.hash,
    () => "",
  );
