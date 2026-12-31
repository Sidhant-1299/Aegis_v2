import { useEffect, useRef } from "react";
// A release drawn from its own record. Every visible trait is one stored value:
//   flutes    one per counted CI job; a dark flute is a job that did not pass
//   eclipses  one per open blocker
//   surface   clear glass when approved, dots when no approval is on record, hatching when refused
//   shadow    rises from the bottom as the evidence ages, and covers at least half the tile past the limit
//   colour    the decision the policy requires
// Where the light sits and which flute is dark are arbitrary and only tell tiles apart.
const inks = {
  SHIP: ["#010706", "#063b34", "#17806a", "#86d9a4", "#f4ffdc"],
  HOLD: ["#09040f", "#4b0a22", "#dc2413", "#ff7a2c", "#ffe3b8"],
  REVIEW: ["#04041a", "#23168a", "#6a45ff", "#c39cff", "#ffeaf6"],
};
const ramps = Object.fromEntries(
  Object.entries(inks).map(([k, list]) => {
    const stops = list.map((h) =>
      [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)),
    );
    const out = new Float32Array(257 * 3);
    for (let i = 0; i <= 256; i++) {
      const t = (i / 256) * (stops.length - 1),
        a = Math.min(stops.length - 2, Math.floor(t)),
        f = t - a;
      for (let c = 0; c < 3; c++)
        out[i * 3 + c] = stops[a][c] * (1 - f) + stops[a + 1][c] * f;
    }
    return [k, out];
  }),
);
function dice(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const PER_ROW = 40;
const lifted = (t) => (t > 0.45 ? t : 0.2 + 0.25 * Math.exp((t - 0.45) / 0.25));

export function paint(canvas, row, width, height, scale) {
  const w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = w;
  canvas.height = h;
  const { passed, total, critical, qa, age } = row.evidence,
    ramp = ramps[row.expected] ?? ramps.REVIEW,
    roll = dice(row.id + (row.name ?? ""));
  const jobs = Math.max(1, Math.min(2000, total || 1)),
    decks = Math.ceil(jobs / PER_ROW);
  const first = Array.from({ length: decks + 1 }, (_, i) =>
    Math.round((i * jobs) / decks),
  );
  const lx = 0.2 + roll() * 0.6,
    ly = 0.12 + roll() * 0.45,
    p1 = roll() * 6.3,
    p2 = roll() * 6.3,
    p3 = roll() * 6.3,
    fall = 0.85 + roll() * 0.6,
    aspect = w / h;
  // Light passing behind the glass: one source, bent by slow waves.
  const source = (x, y) => {
    const wx = x + 0.13 * Math.sin(3.4 * y + p1),
      wy = y + 0.11 * Math.sin(4.1 * x + p2);
    const dx = (wx - lx) * Math.min(1.5, aspect),
      dy = wy - ly;
    return (
      1.04 -
      fall * Math.sqrt(dx * dx + dy * dy) +
      0.17 * Math.sin(5.2 * wx - 3.1 * wy + p3) +
      0.1 * Math.sin(9 * wy + 2 * wx + p1)
    );
  };
  // The light is smooth, so it is worked out once on a small sheet and looked up through the glass.
  const SW = 420,
    SH = 180,
    sheet = new Float32Array(SW * SH);
  for (let y = 0; y < SH; y++)
    for (let x = 0; x < SW; x++)
      // Some light everywhere, so that only age can darken the bottom.
      sheet[y * SW + x] = lifted(source((x / SW) * 1.6 - 0.3, y / SH));
  const light = (x, y) => {
    const a = Math.max(0, Math.min(SW - 1, Math.round(((x + 0.3) / 1.6) * SW))),
      b = Math.max(0, Math.min(SH - 1, Math.round(y * SH)));
    return sheet[b * SW + a];
  };
  const reach =
    age <= 24 ? (0.32 * age) / 24 : 0.5 + 0.18 * Math.min(1, (age - 24) / 144);
  const shade = (y) =>
    reach ? 1 - 0.94 * smooth(1 - reach - 0.16, 1 - reach + 0.2, y) : 1;
  // Eclipses keep clear of each other, or two blockers could pass for one.
  const holes = [],
    size = (critical > 3 ? 0.1 : 0.19) * Math.min(w, h);
  for (let n = 0; n < Math.min(12, critical || 0); n++) {
    let spot;
    for (let go = 0; go < 60; go++) {
      const wide = critical > 1 ? 0.8 : 0.52,
        tall = critical > 1 ? 0.62 : 0.3;
      spot = [
        (0.5 + (roll() - 0.5) * wide) * w,
        (0.42 + (roll() - 0.5) * tall) * h,
        size,
      ];
      if (
        holes.every(
          (o) => Math.hypot(o[0] - spot[0], o[1] - spot[1]) > size * 2.3,
        )
      )
        break;
    }
    holes.push(spot);
  }
  // A failed job must stay visible, so its flute avoids the shadow and the eclipses where it can.
  const dark = new Uint8Array(jobs),
    failed = Math.max(0, Math.min(jobs, jobs - passed));
  const hidden = (i) => {
    const deck = first.findLastIndex((f) => f <= i),
      n = first[deck + 1] - first[deck],
      x = ((i - first[deck] + 0.5) / n) * w,
      y = ((deck + 0.2) / decks) * h;
    return (
      (decks > 1 && y > h * (0.98 - reach)) ||
      holes.some(
        (o) =>
          Math.abs(o[0] - x) < o[2] * 1.3 && Math.abs(o[1] - y) < h / decks,
      )
    );
  };
  for (let left = failed, tries = 0; left > 0; tries++) {
    const i = Math.floor(roll() * jobs);
    if (dark[i] || (tries < 400 && hidden(i))) continue;
    dark[i] = 1;
    left--;
  }
  const dots = qa === null,
    refused = qa === false,
    cell = Math.max(3, 3.9 * scale);
  // Brightness of the lit glass at a point, before colour. Red and blue bend a little differently.
  const lit = [0, 0, 0];
  const glass = (px, py) => {
    const y = py / h,
      deck = Math.min(decks - 1, Math.max(0, Math.floor(y * decks))),
      n = first[deck + 1] - first[deck],
      f = Math.min(0.99999, Math.max(0, px / w)) * n,
      i = Math.floor(f),
      c = 2 * (f - i) - 1,
      wide = w / n;
    // A flute is a lens: it shows a wide, squeezed slice of what is behind it.
    const round = Math.sqrt(1 - c * c),
      bend = c * (0.07 + 0.2 / Math.sqrt(Math.max(1, n / 5))),
      lift = y + 0.03 * Math.sin(i * 1.7 + p2) * c;
    const seam = Math.max(0.05, Math.min(0.5, (1.7 * scale) / wide));
    let shape = 0.55 + 0.47 * round;
    if (c < seam - 1) shape *= 0.45;
    const top = (y * decks - deck) * (h / decks);
    if (decks > 1 && top < 1.3 * scale) shape *= 0.3;
    const glint = 0.2 * Math.exp(-((c + 0.62) ** 2) / 0.02),
      fall = shade(y);
    if (dark[first[deck] + i]) {
      const t = (0.012 + glint * 0.35) * fall;
      return (lit[0] = lit[1] = lit[2] = t);
    }
    const u = px / w;
    for (let k = 0; k < 3; k++) {
      const t = light(u + bend * (1 + (k - 1) * 0.16), lift);
      lit[k] = (t * shape + glint * Math.max(0, t)) * fall;
    }
    return lit[1];
  };
  const image = ctx.createImageData(w, h),
    d = image.data;
  const cos = Math.cos(0.38),
    sin = Math.sin(0.38),
    clip = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let k = 1,
        lift = 0;
      if (dots) {
        // A turned lattice, as in print. Each dot grows with the light behind it.
        const a = (Math.floor((x * cos + y * sin) / cell) + 0.5) * cell,
          b = (Math.floor((y * cos - x * sin) / cell) + 0.5) * cell,
          cx = a * cos - b * sin,
          cy = a * sin + b * cos;
        const t = glass(cx, cy),
          size = 0.6 * cell * Math.sqrt(clip(t * 1.15)),
          far = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        k = clip(size - far + 0.5);
        lift = 0.12;
      } else {
        glass(x, y);
        if (refused && (x + y) % Math.round(9 * scale) < 3.2 * scale) k = 0.2;
      }
      let halo = 0;
      for (const [hx, hy, hr] of holes) {
        const far = Math.hypot(x - hx, y - hy) / hr;
        if (far < 1) {
          k *= smooth(0.965, 1, far);
          if (far > 0.93) halo = Math.max(halo, (far - 0.93) * 11);
        } else if (far < 1.7)
          halo = Math.max(halo, 0.77 * ((1.7 - far) / 0.7) ** 3);
      }
      const o = (y * w + x) * 4,
        mid = clip(lit[1]);
      // Two draws give the noise a natural, centre-heavy spread.
      const grain =
        (Math.random() + Math.random() - 1) *
        (5 + 36 * mid * (1.15 - mid) * (0.25 + 0.75 * k));
      for (let c = 0; c < 3; c++) {
        const base =
          ramp[Math.round(clip(lit[c] + lift) * 256) * 3 + c] * k +
          (1 - k) * ramp[c];
        d[o + c] = base + (ramp[200 * 3 + c] * 1.1 - base) * halo * 0.9 + grain;
      }
      d[o + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
}

// One tile per frame, nearest to the reader first, so a full wall never blocks the page.
const queue = new Map();
let busy = false;
const distance = (el) => {
  const r = el.getBoundingClientRect();
  return Math.max(0, r.top - innerHeight, -r.bottom);
};
function next() {
  if (!queue.size) return void (busy = false);
  let best = null,
    least = Infinity;
  for (const canvas of queue.keys()) {
    const d = distance(canvas);
    if (d < least) [best, least] = [canvas, d];
  }
  const job = queue.get(best);
  queue.delete(best);
  job();
  requestAnimationFrame(next);
}
const later = (canvas, job) => {
  queue.set(canvas, job);
  if (!busy) {
    busy = true;
    requestAnimationFrame(next);
  }
};

export function Texture({ row, className = "", soft = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    let size = "";
    const draw = () => {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      // Enough for sharp glass on dense screens, and light enough to draw between frames.
      const scale = soft ? 0.12 : 1.5;
      if (size === [w, h, scale].join()) return;
      size = [w, h, scale].join();
      paint(canvas, row, w, h, scale);
    };
    // Observing also reports the first size, which draws the tile.
    const sized = new ResizeObserver(() => later(canvas, draw));
    sized.observe(canvas);
    return () => {
      sized.disconnect();
      queue.delete(canvas);
    };
  }, [row, soft]);
  return (
    <canvas
      ref={ref}
      className={"texture " + row.expected + " " + className}
      aria-hidden="true"
    />
  );
}

const many = (n, one, more = one + "s") =>
  `${n === 0 ? "no" : n} ${n === 1 ? one : more}`;
// The same reading in words, for people who do not see the picture.
export function reading(row) {
  const { passed, total, critical, qa, age } = row.evidence;
  return (
    `${passed} of ${total} CI jobs passed, ${many(critical, "open blocker")}, ` +
    `${qa === null ? "no approval on record" : qa ? "approved" : "changes requested"}, ` +
    `evidence ${age} ${age === 1 ? "hour" : "hours"} old`
  );
}

const sample = (id, expected, evidence) => ({
  id,
  name: "",
  expected,
  evidence: { passed: 8, total: 8, critical: 0, qa: true, age: 0, ...evidence },
});
const lessons = [
  [
    "One flute per CI job",
    "A dark flute is a job that did not pass.",
    sample("k1", "SHIP", { passed: 9, total: 10 }),
  ],
  [
    "One eclipse per blocker",
    "Issues open when the release was published. Twelve at most are drawn.",
    sample("k22", "HOLD", { critical: 1 }),
  ],
  [
    "Dots: no approval found",
    "Clear glass is approved. Hatching is changes requested.",
    sample("k3", "REVIEW", { qa: null }),
  ],
  [
    "Shadow is age",
    "It rises with the hours. Past 24 it covers at least half.",
    sample("k14", "REVIEW", { age: 60 }),
  ],
];
export function Legend({ folded = false }) {
  const Box = folded ? "details" : "div";
  return (
    <Box className="legend">
      {folded && <summary>How to read a tile</summary>}
      <ul>
        {lessons.map(([name, text, row]) => (
          <li key={name}>
            <Texture row={row} />
            <div>
              <b>{name}</b>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="hues">
        <span className="hue SHIP">Policy says ship</span>
        <span className="hue HOLD">Hold</span>
        <span className="hue REVIEW">Review</span>
        <span className="soft">
          Where the light falls and which flute is dark are arbitrary.
        </span>
      </p>
    </Box>
  );
}
