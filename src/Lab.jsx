"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { baseline, score } from "./run.mjs";
import { align, choosePair } from "./facts.mjs";
import { parse, to, useHash } from "./route.js";
import { runName } from "./words.mjs";
import { Results } from "./Results.jsx";
import { Releases } from "./Releases.jsx";
import { Case } from "./Case.jsx";
import { Challenge } from "./Challenge.jsx";
import { Method } from "./Method.jsx";

const local = score(baseline);

async function read(path) {
  const res = await fetch(path, { cache: "no-store" }).catch(() => null);
  if (res?.status === 401)
    throw Object.assign(Error("Your session has ended. Sign in again."), {
      ended: true,
    });
  if (!res?.ok) throw Error("The stored results could not be loaded.");
  return res.json();
}

function useRuns(remote) {
  const [runs, list] = useState(remote ? null : [local.meta]),
    [reports, store] = useState(remote ? {} : { [local.meta.id]: local }),
    [failed, blame] = useState({}),
    [error, fail] = useState(null);
  const fetchRun = useCallback(async (id) => {
    const report = await read("/api/runs/" + encodeURIComponent(id));
    store((all) => ({ ...all, [id]: report }));
    return report;
  }, []);
  const load = useCallback(async () => {
    fail(null);
    blame({});
    try {
      const { runs } = await read("/api/runs");
      const synthetic = runs.filter((x) => x.source === "Synthetic");
      const first =
        synthetic.find((x) => x.id === local.meta.id) ?? synthetic[0];
      const ids = [...choosePair(runs), first?.id].filter(Boolean);
      const bad = {};
      await Promise.all(
        ids.map((id) => fetchRun(id).catch((e) => (bad[id] = e))),
      );
      const errors = Object.values(bad);
      if (
        errors.length &&
        (errors.length === ids.length || errors.some((e) => e.ended))
      )
        throw errors.find((e) => e.ended) ?? errors[0];
      blame(bad);
      list(runs);
    } catch (e) {
      fail(e);
    }
  }, [fetchRun]);
  useEffect(() => {
    if (remote) load();
  }, [remote, load]);
  return { runs, reports, failed, error, load, fetchRun, blame };
}

// New pages start at the top with focus on their heading. Going back or forward returns to the
// same scroll position and link. Each history entry carries a number that names its spot.
const spots = new Map();
let here = null,
  next = Date.now();
function usePlace(place, ready) {
  useEffect(() => {
    history.scrollRestoration = "manual";
    const spot = () => spots.get(here) ?? {};
    const moved = () => spots.set(here, { ...spot(), y: window.scrollY });
    const focused = (e) =>
      spots.set(here, { ...spot(), link: e.target.getAttribute?.("href") });
    window.addEventListener("scroll", moved, { passive: true });
    window.addEventListener("focusin", focused);
    return () => {
      window.removeEventListener("scroll", moved);
      window.removeEventListener("focusin", focused);
    };
  }, []);
  const seen = useRef(null);
  useLayoutEffect(() => {
    if (!ready) return;
    const entry = history.state?.aegis,
      before = seen.current,
      fresh = before !== place;
    if (entry !== undefined && entry === here && !fresh) return;
    here = entry ?? ++next;
    if (entry === undefined)
      history.replaceState({ ...history.state, aegis: here }, "");
    seen.current = place;
    const title = document.querySelector("main h1");
    document.title = (title?.textContent ?? "Aegis") + " | Aegis";
    const old = entry === undefined ? null : spots.get(entry);
    if (old) {
      window.scrollTo(0, old.y ?? 0);
      const link =
        old.link &&
        document.querySelector(`main a[href="${CSS.escape(old.link)}"]`);
      (link || (fresh && title))?.focus?.({ preventScroll: true });
    } else if (fresh) {
      window.scrollTo(0, 0);
      if (before !== null) title?.focus({ preventScroll: true });
    }
  });
}

export default function Lab({ api = false, remote = false }) {
  const data = useRuns(remote),
    { runs, reports, failed, error, load, fetchRun } = data;
  const { path, query } = parse(useHash());
  const [area = "", id, trial = "1"] = path;

  const picked = useMemo(() => {
    const synthetic = (runs ?? []).filter((x) => x.source === "Synthetic");
    const first = synthetic.find((x) => x.id === local.meta.id) ?? synthetic[0];
    let study = choosePair(runs ?? [])
      .map((x) => reports[x])
      .filter(Boolean);
    let apart = null;
    try {
      align(study);
    } catch {
      apart = study[1].meta;
      study = study.slice(0, 1);
    }
    return { study, apart, synthetic: reports[first?.id] ?? null };
  }, [runs, reports]);
  const { study, apart, synthetic } = picked;

  const other =
      area === "run" && Object.hasOwn(reports, id ?? "") ? reports[id] : null,
    stored = !!runs?.some((x) => x.id === id),
    [lostRun, lose] = useState(null);
  useEffect(() => {
    if (area !== "run" || !stored || other || lostRun?.id === id) return;
    fetchRun(id).catch((e) => lose({ id, message: e.message }));
  }, [area, id, stored, other, lostRun, fetchRun]);

  const ready = !!runs || !!error;
  usePlace(path.join("/") + (other ? "!" : "") + (error ? "?" : ""), ready);

  let view;
  if (error)
    view = (
      <Notice title="The results did not load">
        <p>{error.message}</p>
        {error.ended ? (
          <a className="button solid" href={"/login" + location.hash}>
            Sign in
          </a>
        ) : (
          <button className="button solid" onClick={load}>
            Try again
          </button>
        )}
      </Notice>
    );
  else if (!runs)
    view = (
      <p className="loading" role="status">
        Loading the stored results…
      </p>
    );
  else if (!study.length && !synthetic && area !== "method")
    view = (
      <Notice title="No finished runs yet">
        <p>Results appear here once a run is stored.</p>
      </Notice>
    );
  else {
    const show = (list, base, at, trial, title) => {
      const entries = align(list),
        invented = list[0].meta.source === "Synthetic";
      if (!at)
        return invented ? (
          <Challenge {...{ entries, base }} report={list[0]} />
        ) : (
          <Releases {...{ entries, base, query, title }} reports={list} />
        );
      const entry = entries.find(
        (e) => e.id === at && String(e.trial) === trial,
      );
      return entry ? (
        <Case
          key={list.map((x) => x.meta.id).join() + entry.key}
          {...{ entries, entry, base, query, api }}
          reports={list}
        />
      ) : (
        <Missing />
      );
    };
    if (!area)
      view = <Results {...{ runs, reports, fetchRun, study, synthetic }} />;
    else if (area === "releases" && study.length)
      view = show(
        study,
        ["releases"],
        id,
        trial,
        "Release cases, side by side",
      );
    else if (area === "challenge" && synthetic)
      view = show([synthetic], ["challenge"], id, trial);
    else if (area === "method")
      view = <Method study={study} synthetic={synthetic} />;
    else if (other)
      view = show(
        [other],
        ["run", id],
        path[2],
        path[3] ?? "1",
        runName(other.meta),
      );
    else if (area === "run" && stored && lostRun?.id === id)
      view = (
        <Notice title="This run did not load">
          <p>{lostRun.message}</p>
          <button className="button solid" onClick={() => lose(null)}>
            Try again
          </button>
        </Notice>
      );
    else if (area === "run" && stored)
      view = (
        <p className="loading" role="status">
          Loading this run…
        </p>
      );
    else view = <Missing />;
  }

  const links = [
    ["", "Results", true],
    ["releases", "Releases", study.length > 0],
    ["challenge", "Synthetic challenge", !!synthetic],
    ["method", "Method", true],
  ].filter((x) => x[2]);
  const lost = Object.keys(failed).filter((x) => !reports[x]);
  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.querySelector("main").focus();
        }}
      >
        Skip to content
      </a>
      <header className="bar">
        <a className="name" href={to([])}>
          <Logo />
          Aegis
        </a>
        <nav aria-label="Main">
          {links.map(([key, name]) => (
            <a
              key={key}
              href={to(key ? [key] : [])}
              aria-current={area === key ? "page" : undefined}
            >
              {name === "Synthetic challenge" ? (
                <>
                  <span className="wide">Synthetic </span>
                  <span className="lift">challenge</span>
                </>
              ) : (
                name
              )}
            </a>
          ))}
        </nav>
        {remote && (
          <form method="post" action="/logout">
            <button className="button">Sign out</button>
          </form>
        )}
      </header>
      <main id="main" tabIndex="-1">
        {!error && lost.length > 0 && (
          <div className="warning" role="alert">
            <p>
              Part of the results did not load:{" "}
              {lost
                .map((x) => runName(runs.find((r) => r.id === x) ?? { id: x }))
                .join(", ")}
              . What you see is incomplete.
            </p>
            <button className="button" onClick={load}>
              Try again
            </button>
          </div>
        )}
        {!error && apart && !area && (
          <p className="warning">
            {runName(apart)} is not compared here, because it did not use the
            same evidence. It is listed under runs.
          </p>
        )}
        {view}
      </main>
      <Foot />
    </>
  );
}

const Notice = ({ title, children }) => (
  <section className="notice">
    <h1 tabIndex="-1">{title}</h1>
    {children}
  </section>
);
const Missing = () => (
  <Notice title="Nothing at this address">
    <p>The run or case may not be stored here.</p>
    <a className="button" href={to([])}>
      Go to the results
    </a>
  </Notice>
);

const Foot = () => (
  <footer>
    <Logo />
    <p>
      An independent research prototype. It reviews release advice and never
      deploys anything.
    </p>
  </footer>
);
// Two readings of one record: the parts that overlap are what they agree on.
const Logo = () => (
  <svg className="logo" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 21V9a6 6 0 0 1 6-6h12v12a6 6 0 0 1-6 6Z" />
    <path className="in" d="M8 16V8h8v8Z" />
  </svg>
);
