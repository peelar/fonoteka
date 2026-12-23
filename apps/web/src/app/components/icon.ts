import type { Html } from "effect/ui/html";

const STROKES = {
  back: ["M19 12H5M11 6l-6 6 6 6"],
  calendar: [
    "M4 10h16M8.5 3.5v4M15.5 3.5v4",
    "M6 5.5h12a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2z",
  ],
  caret: ["M6.5 9.5l5.5 5.5 5.5-5.5"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  close: ["M6 6l12 12M18 6L6 18"],
  link: [
    "M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1",
    "M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1",
  ],
  lock: [
    "M8 10.5V8a4 4 0 0 1 8 0v2.5",
    "M7 10.5h10a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5.5a2 2 0 0 1 2-2z",
  ],
  mic: [
    "M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21",
    "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z",
  ],
  pencil: [
    "M14.5 5.5l4 4M4 20l1-4.5L15.8 4.7a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L8.5 19z",
  ],
  plus: ["M12 5v14M5 12h14"],
  refresh: ["M19.5 12a7.5 7.5 0 1 1-2.2-5.3", "M19.5 4.5v4h-4"],
  search: ["M16 16l4.5 4.5", "M11 4.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z"],
  tag: [
    "M4 12.6V5.5A1.5 1.5 0 0 1 5.5 4h7.1a1.5 1.5 0 0 1 1.06.44l6 6a1.5 1.5 0 0 1 0 2.12l-7.1 7.1a1.5 1.5 0 0 1-2.12 0l-6-6A1.5 1.5 0 0 1 4 12.6z",
    "M8.5 7.2a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6z",
  ],
  trash: [
    "M4.5 6.5h15M9.5 6.5v-2h5v2M6.5 6.5l.8 13h9.4l.8-13M10 10.5V16M14 10.5V16",
  ],
  users: [
    "M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5",
    "M17.2 13.6c2.1.4 3.4 1.9 3.8 4.4",
    "M9 5.8a3.2 3.2 0 1 1 0 6.4 3.2 3.2 0 0 1 0-6.4z",
    "M16.8 5.7a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z",
  ],
} as const;

const FILLS = {
  pause: [
    "M7.5 5h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
    "M14.5 5h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  ],
  play: [
    "M8.5 5.2v13.6a.6.6 0 0 0 .9.5l11-6.8a.6.6 0 0 0 0-1l-11-6.8a.6.6 0 0 0-.9.5z",
  ],
} as const;

export type IconName = keyof typeof STROKES | keyof typeof FILLS;

const isFilled = (name: IconName): name is keyof typeof FILLS => name in FILLS;

export const icon = <M>(h: Html.H<M>, name: IconName, size = 20) =>
  h.svg
    .class(`icon icon-${name}`)
    .attrs({
      "aria-hidden": "true",
      fill: isFilled(name) ? "currentColor" : "none",
      height: String(size),
      stroke: isFilled(name) ? "none" : "currentColor",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "stroke-width": "1.5",
      viewBox: "0 0 24 24",
      width: String(size),
    })
    .children(
      (isFilled(name) ? FILLS[name] : STROKES[name]).map((d) =>
        h.path.attr("d", d)
      )
    );
