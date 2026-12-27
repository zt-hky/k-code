/** Who stands for a subagent beside Inky. In each row: at rest, a step, and two of it at work. */
type Friend = {
  /** At rest, and lifted in a step. */
  readonly legs: readonly [string, string];
  readonly left: readonly [pivot: string, drawing: string];
  readonly right: readonly [pivot: string, drawing: string];
  readonly body: string;
};

const crab =
  '<svg x="0" width="64" height="64"><g transform="translate(32 61) scale(.88) translate(-32 -60)"><g transform="translate(0 0) rotate(0 32 60)"><g stroke="#e8663f" stroke-width="4" fill="none"><path d="M18 48l-7 9M25 51l-3 8M39 51l3 8M46 48l7 9"/></g><g transform="rotate(0 14 38)"><path d="M14 38Q4 34 7 24l6 5 3-7q8 8 0 16z" fill="#ff8a5c"/></g><g transform="rotate(0 50 38)"><path d="M50 38q10-4 7-14l-6 5-3-7q-8 8 0 16z" fill="#ff8a5c"/></g><path d="M10 42Q12 26 32 26T54 42Q52 54 32 54T10 42Z" fill="#ff8a5c"/><circle cx="25" cy="38" r="3.6" fill="#10243a"/><circle cx="39" cy="38" r="3.6" fill="#10243a"/><circle cx="26.2" cy="36.8" r="1.2" fill="#fff"/><circle cx="40.2" cy="36.8" r="1.2" fill="#fff"/><path d="M27.5 45q4.5 4 9 0" stroke="#10243a" stroke-width="2.6" fill="none"/></g></g></svg><svg x="64" width="64" height="64"><g transform="translate(32 61) scale(.88) translate(-32 -60)"><g transform="translate(0 -4) rotate(-4 32 60)"><g stroke="#e8663f" stroke-width="4" fill="none"><path d="M18 48l-11 9M25 51l1 8M39 51l-1 8M46 48l11 9"/></g><g transform="rotate(-13 14 38)"><path d="M14 38Q4 34 7 24l6 5 3-7q8 8 0 16z" fill="#ff8a5c"/></g><g transform="rotate(13 50 38)"><path d="M50 38q10-4 7-14l-6 5-3-7q-8 8 0 16z" fill="#ff8a5c"/></g><path d="M10 42Q12 26 32 26T54 42Q52 54 32 54T10 42Z" fill="#ff8a5c"/><circle cx="25" cy="38" r="3.6" fill="#10243a"/><circle cx="39" cy="38" r="3.6" fill="#10243a"/><circle cx="26.2" cy="36.8" r="1.2" fill="#fff"/><circle cx="40.2" cy="36.8" r="1.2" fill="#fff"/><path d="M27.5 45q4.5 4 9 0" stroke="#10243a" stroke-width="2.6" fill="none"/></g></g></svg><svg x="128" width="64" height="64"><g transform="translate(32 61) scale(.88) translate(-32 -60)"><g transform="translate(0 1) rotate(4 32 60)"><g stroke="#e8663f" stroke-width="4" fill="none"><path d="M18 48l-7 9M25 51l-3 8M39 51l3 8M46 48l7 9"/></g><g transform="rotate(-29 14 38)"><path d="M14 38Q4 34 7 24l6 5 3-7q8 8 0 16z" fill="#ff8a5c"/></g><g transform="rotate(7 50 38)"><path d="M50 38q10-4 7-14l-6 5-3-7q-8 8 0 16z" fill="#ff8a5c"/></g><path d="M10 42Q12 26 32 26T54 42Q52 54 32 54T10 42Z" fill="#ff8a5c"/><circle cx="25" cy="38" r="3.6" fill="#10243a"/><circle cx="39" cy="38" r="3.6" fill="#10243a"/><circle cx="26.2" cy="36.8" r="1.2" fill="#fff"/><circle cx="40.2" cy="36.8" r="1.2" fill="#fff"/><path d="M27.5 45q4.5 4 9 0" stroke="#10243a" stroke-width="2.6" fill="none"/></g><g transform="translate(45 50)"><g transform="rotate(8)" stroke="#10243a" stroke-width="1"><path d="M-7-9H5L8-6V9H-7Z" fill="#fffdf6"/><path d="M-4-3H4M-4 1H2M-4 5H3" stroke="#9db2d6" stroke-width="1.4"/></g></g></g></svg><svg x="192" width="64" height="64"><g transform="translate(32 61) scale(.88) translate(-32 -60)"><g transform="translate(0 0) rotate(-4 32 60)"><g stroke="#e8663f" stroke-width="4" fill="none"><path d="M18 48l-7 9M25 51l-3 8M39 51l3 8M46 48l7 9"/></g><g transform="rotate(-7 14 38)"><path d="M14 38Q4 34 7 24l6 5 3-7q8 8 0 16z" fill="#ff8a5c"/></g><g transform="rotate(29 50 38)"><path d="M50 38q10-4 7-14l-6 5-3-7q-8 8 0 16z" fill="#ff8a5c"/></g><path d="M10 42Q12 26 32 26T54 42Q52 54 32 54T10 42Z" fill="#ff8a5c"/><circle cx="25" cy="38" r="3.6" fill="#10243a"/><circle cx="39" cy="38" r="3.6" fill="#10243a"/><circle cx="26.2" cy="36.8" r="1.2" fill="#fff"/><circle cx="40.2" cy="36.8" r="1.2" fill="#fff"/><path d="M27.5 45q4.5 4 9 0" stroke="#10243a" stroke-width="2.6" fill="none"/></g><g transform="translate(19 50)"><g transform="rotate(-8)" stroke="#10243a" stroke-width="1"><path d="M-7-9H5L8-6V9H-7Z" fill="#fffdf6"/><path d="M-4-3H4M-4 1H4M-4 5H3" stroke="#9db2d6" stroke-width="1.4"/></g></g></g></svg>';

const eyes = (y: number) =>
  `<circle cx="25" cy="${y}" r="3.6" fill="#10243a"/><circle cx="39" cy="${y}" r="3.6" fill="#10243a"/><circle cx="26.2" cy="${y - 1.2}" r="1.2" fill="#fff"/><circle cx="40.2" cy="${y - 1.2}" r="1.2" fill="#fff"/><path d="M27.5 ${y + 7}q4.5 4 9 0" stroke="#10243a" stroke-width="2.6" fill="none"/>`;

const shrimp: Friend = {
  legs: [
    '<path d="M23 49l-4 8M31 51l-1 7M39 49l2 8" stroke="#e0567f" stroke-width="4" fill="none"/>',
    '<path d="M23 49l-8 8M31 51l2 7M39 49l-1 8" stroke="#e0567f" stroke-width="4" fill="none"/>',
  ],
  left: [
    "17 42",
    '<path d="M17 42Q9 43 8 35" stroke="#e0567f" stroke-width="4" fill="none"/><circle cx="8" cy="34" r="4" fill="#ff85a8"/>',
  ],
  right: [
    "47 42",
    '<path d="M47 42q8 1 9-7" stroke="#e0567f" stroke-width="4" fill="none"/><circle cx="56" cy="34" r="4" fill="#ff85a8"/>',
  ],
  body:
    '<path d="M23 21Q15 3 5 16M41 21Q49 3 59 16" stroke="#e0567f" stroke-width="2.6" fill="none"/>' +
    '<path d="M13 32Q13 15 32 15T51 32Q51 43 41 47Q47 50 52 45L63 43L59 50L63 57L52 55Q44 60 30 54Q13 47 13 32Z" fill="#ff85a8"/>' +
    '<path d="M41 49l1 7M48 49l4 6" stroke="#e0567f" stroke-width="2.6" fill="none"/>' +
    '<path d="M18 22q5-5 12-5" stroke="#ffc1d3" stroke-width="3.5" fill="none"/>' +
    eyes(31),
};

const jellyfish: Friend = {
  legs: [
    '<path d="M21 40q-5 8 0 17M32 41q5 8 0 17M43 40q5 8 0 17" stroke="#8b6fe0" stroke-width="4" fill="none"/>',
    '<path d="M21 40q-1 9-8 15M32 41q-5 8 0 17M43 40q1 9 8 15" stroke="#8b6fe0" stroke-width="4" fill="none"/>',
  ],
  left: ["13 37", '<path d="M13 37Q4 40 6 28" stroke="#b49cff" stroke-width="4" fill="none"/>'],
  right: ["51 37", '<path d="M51 37q9 3 7-9" stroke="#b49cff" stroke-width="4" fill="none"/>'],
  body:
    '<path d="M10 37Q10 11 32 11T54 37Q54 45 47 43Q43 48 37 44Q32 48 27 44Q21 48 17 43Q10 45 10 37Z" fill="#b49cff"/>' +
    '<path d="M18 24q3-7 11-8" stroke="#ddd0ff" stroke-width="3.5" fill="none"/>' +
    eyes(30),
};

/** The step, the lean and the sheet of paper are the crab's. */
const POSES = [
  { move: "translate(0 0) rotate(0 32 60)", step: 0, left: 0, right: 0, paper: "" },
  { move: "translate(0 -4) rotate(-4 32 60)", step: 1, left: -13, right: 13, paper: "" },
  {
    move: "translate(0 1) rotate(4 32 60)",
    step: 0,
    left: -29,
    right: 7,
    paper:
      '<g transform="translate(45 50)"><g transform="rotate(8)" stroke="#10243a" stroke-width="1"><path d="M-7-9H5L8-6V9H-7Z" fill="#fffdf6"/><path d="M-4-3H4M-4 1H2M-4 5H3" stroke="#9db2d6" stroke-width="1.4"/></g></g>',
  },
  {
    move: "translate(0 0) rotate(-4 32 60)",
    step: 0,
    left: -7,
    right: 29,
    paper:
      '<g transform="translate(19 50)"><g transform="rotate(-8)" stroke="#10243a" stroke-width="1"><path d="M-7-9H5L8-6V9H-7Z" fill="#fffdf6"/><path d="M-4-3H4M-4 1H4M-4 5H3" stroke="#9db2d6" stroke-width="1.4"/></g></g>',
  },
] as const;

const frames = ({ legs, left, right, body }: Friend) =>
  POSES.map(
    (pose, frame) =>
      `<svg x="${frame * 64}" width="64" height="64"><g transform="translate(32 61) scale(.88) translate(-32 -60)"><g transform="${pose.move}">${legs[pose.step]}<g transform="rotate(${pose.left} ${left[0]})">${left[1]}</g><g transform="rotate(${pose.right} ${right[0]})">${right[1]}</g>${body}${pose.paper}</g></g></svg>`,
  ).join("");

const rows = [crab, frames(shrimp), frames(jellyfish)].map(
  (row, index) => `<svg y="${index * 64}" width="256" height="64">${row}</svg>`,
);

export const petHelper = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="192" viewBox="0 0 256 192" stroke="none" stroke-width="0" stroke-linecap="round" stroke-linejoin="round">${rows.join("")}</svg>`;
