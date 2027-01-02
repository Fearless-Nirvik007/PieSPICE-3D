const icons: Record<string, string> = {
  save: "M4 3h13l4 4v14H3V3h1 M7 3v6h9V3M7 21v-8h10v8",
  direction: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M7 12h10l-4-4m4 4-4 4",
  rotate: "M3 4v6h6M3 10a9 9 0 1 1 2 9",
  rename: "M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4M13 21h8",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  eye: "M2 12Q12-3 22 12Q12 27 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  hidden: "M3 3l18 18M8 6q8-3 14 6l-3 4M5 8l-3 4q6 9 14 6",
  hand: "M6 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-12 5l-4-6q-1-3 2-2l2 2z",
  minus: "M5 12h14",
  reset: "M4 5v6h6M4 11a8 8 0 1 1 2 7",
  grid: "M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18",
  origin: "M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 1v6m0 10v6M1 12h6m10 0h6M11 12h2",
  left: "M3 4h18v16H3z M9 4v16",
  right: "M3 4h18v16H3z M15 4v16",
  bottom: "M3 4h18v16H3z M3 14h18",
  undo: "M4 5v7h7M4 12c4-8 16-8 16 5",
  redo: "M20 5v7h-7M20 12C16 4 4 4 4 17",
  pointer: "M4 3l16 9-8 1-3 8z",
  move: "M12 2v20M2 12h20M9 5l3-3 3 3M5 9l-3 3 3 3M19 9l3 3-3 3M9 19l3 3 3-3",
  junction: "M3 12h6m6 0h6M12 3v6m0 6v6M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  wire: "M2 16h4v4H2zM18 4h4v4h-4zM6 18h6V6h6",
  via: "M12 5v14M6 5a6 2.5 0 1 0 12 0 6 2.5 0 1 0-12 0M6 19a6 2.5 0 1 0 12 0 6 2.5 0 1 0-12 0",
  probe: "M3 21l6-6M7 13l9-9 4 4-9 9zM6 12l6 6M18 6l4-4",
  focus: "M3 9V3h6M15 3h6v6M3 15v6h6M21 15v6h-6M9 12h6M12 9v6",
  expand: "M3 9V3h6M15 3h6v6M3 15v6h6M21 15v6h-6",
  check: "M4 12l5 5L20 6",
  play: "M6 3l14 9-14 9z",
  stack: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  plus: "M12 5v14M5 12h14",
  parts: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  search: "M16 16l5 5M3 10.5a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0",
  capacitor: "M1 12h8M9 4v16M15 4v16M15 12h8",
  inductor: "M1 14h3a2 4 0 0 1 4 0a2 4 0 0 1 4 0a2 4 0 0 1 4 0a2 4 0 0 1 4 0h3",
  resistor: "M1 12h3l2-5 4 10 4-10 4 10 2-5h3",
  source: "M12 1v3m0 16v3M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M10 9h4m-2-2v4m-2 4h4",
  ground: "M12 3v10M3 13h18M6 17h12M9 21h6",
  connection: "M4 3h6v6H4zM14 15h6v6h-6zM7 9v9h7",
  cube: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10",
  plane: "M3 5h18v14H3z",
  book: "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
  keys: "M2 5h20v14H2zM6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M9 15h6",
  wave: "M1 12h5l4-9 4 18 4-9h5",
  code: "M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18",
  log: "M3 4h18v16H3zM6 9l3 3-3 3M12 15h5",
  sliders: "M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z",
  settings: "M7 3h10l5 9-5 9H7l-5-9zM8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0",
  monitor: "M2 4h20v13H2zM12 17v4M7 21h10",
  close: "M5 5l14 14M5 19 19 5",
};

export function renderIcons(root: ParentNode = document) {
  for (const node of root.querySelectorAll<HTMLElement>("[data-icon]")) {
    if (node.querySelector(":scope > .icon")) continue;
    const path = icons[node.dataset.icon!];
    if (!path) throw new Error("Unknown icon " + node.dataset.icon);
    node.insertAdjacentHTML("afterbegin", `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`);
  }
}
