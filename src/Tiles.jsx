import { judges, projectOf } from "./facts.mjs";
import { evidence } from "./words.mjs";
import { Mark } from "./parts.jsx";
import { Texture, reading } from "./Texture.jsx";
import { decision } from "./Releases.jsx";

const split = (e) => e.cells.some((x) => judges(x) === "disagree");
const names = (e) => {
  const project = projectOf(e);
  return project && e.name.startsWith(project + " ")
    ? [project, e.name.slice(project.length + 1)]
    : [null, e.name];
};

// A tile is the release's texture first. Its readings appear on hover and focus, and are always in the link text.
export function Tile({ entry, href, who, card = false, idle = false }) {
  const [project, version] = names(entry);
  const said = entry.cells
    .map((row, i) => row && who[i].model + " " + decision(row))
    .filter(Boolean);
  // The policy's decision stands alone when every answer gave the same one.
  const same = entry.cells.every((x) => x && decision(x) === entry.expected);
  const body = (
    <>
      <span className="pane">
        <Texture row={entry} />
        {!idle && (
          <span className="readings" aria-hidden="true">
            {evidence(entry, entry.checks).map(([name, value, , state]) => (
              <span key={name}>
                <span>{name}</span>
                <b className={state === "pass" ? "" : "hot"}>{value}</b>
              </span>
            ))}
          </span>
        )}
      </span>
      <span className="what">
        <strong>{version}</strong>
        <span className="sub">
          {project && <span>{project}</span>}
          <span>{entry.id + (entry.trial > 1 ? "." + entry.trial : "")}</span>
        </span>
        {card && (
          <span className="chips">
            <span className={"tag " + entry.expected}>{entry.expected}</span>
            {same ? (
              <span className="chip">
                {who.length > 1 ? "Both answers match" : "The answer matches"}
              </span>
            ) : (
              said.map((x) => (
                <span className="chip" key={x}>
                  {x}
                </span>
              ))
            )}
            {split(entry) && (
              <span className="chip loud">
                <Mark is="split" /> Judges disagree
              </span>
            )}
          </span>
        )}
      </span>
      {!idle && <span className="sr">. {reading(entry)}.</span>}
    </>
  );
  return idle ? (
    <div className="tile" aria-hidden="true">
      {body}
    </div>
  ) : (
    <a className={"tile " + entry.expected + (card ? " card" : "")} href={href}>
      {body}
    </a>
  );
}

// Staggered columns that run off both edges. The outer two are scenery; every release is on the next page.
const heights = [
  ["m", "l"],
  ["s", "l", "m"],
  ["l", "s", "m"],
  ["s", "m", "l"],
  ["l", "m", "s"],
  ["m", "s", "l"],
  ["l", "m"],
];
export function Wall({ entries, who, link }) {
  // Neighbours should look different, so the list is dealt out in strides.
  const step = [11, 7, 5, 3, 2, 1].find((n) => entries.length % n) ?? 1;
  const dealt = entries.map((_, i) => entries[(i * step) % entries.length]);
  let n = 0;
  return (
    <div className="wall">
      {heights.map((column, c) => {
        const edge = c === 0 || c === heights.length - 1;
        return (
          <div key={c}>
            {column.map((size, r) => {
              const entry = dealt[n++ % dealt.length];
              return (
                <div className={"slot " + size} key={r}>
                  <Tile
                    {...{ entry, who }}
                    href={link(entry)}
                    idle={edge || n > dealt.length}
                  />
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
