export type Command = {
  label: string;
  key?: string;
  run: () => void;
  checked?: () => boolean;
  disabled?: () => boolean;
};

// A string represents a planned, unavailable command.
export function installMenus(groups: Record<string, (Command | string)[]>) {
  const nav = document.querySelector("nav")!;
  const triggers: HTMLButtonElement[] = [];
  let active: HTMLButtonElement | undefined;

  function close(restoreFocus = false) {
    if (!active) return;
    const trigger = active;
    active = undefined;
    trigger.setAttribute("aria-expanded", "false");
    (trigger.nextElementSibling as HTMLElement).hidden = true;
    if (restoreFocus) trigger.focus();
  }

  for (const [name, commands] of Object.entries(groups)) {
    const group = document.createElement("div");
    const trigger = document.createElement("button");
    const list = document.createElement("div");
    triggers.push(trigger);
    trigger.textContent = name;
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "false");
    list.hidden = true;
    list.setAttribute("role", "menu");
    list.setAttribute("aria-label", name);
    group.append(trigger, list);
    nav.append(group);

    const items = commands.map(command => {
      const item = document.createElement("button");
      item.tabIndex = -1;
      item.setAttribute("role", "menuitem");
      if (typeof command === "string") {
        item.textContent = command;
        item.setAttribute("aria-disabled", "true");
        item.title = "Unavailable in this build";
      } else {
        item.textContent = command.label;
        if (command.checked) item.setAttribute("role", "menuitemcheckbox");
        if (command.key) {
          const key = document.createElement("kbd");
          key.textContent = command.key;
          item.append(key);
        }
        item.onclick = () => {
          if (command.disabled?.()) return;
          close(true);
          command.run();
        };
      }
      list.append(item);
      return item;
    });

    function open(last = false) {
      close();
      active = trigger;
      trigger.setAttribute("aria-expanded", "true");
      commands.forEach((command, i) => {
        if (typeof command !== "string" && command.disabled) {
          items[i].setAttribute("aria-disabled", String(command.disabled()));
        }
        if (typeof command !== "string" && command.checked) {
          items[i].setAttribute("aria-checked", String(command.checked()));
        }
      });
      list.hidden = false;
      list.style.left = "0";
      const overflow = list.getBoundingClientRect().right - document.documentElement.clientWidth + 6;
      if (overflow > 0) list.style.left = -overflow + "px";
      items[last ? items.length - 1 : 0].focus();
    }
    trigger.onclick = () => active === trigger ? close(true) : open();
    group.onkeydown = event => {
      const key = event.key;
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const current = triggers.indexOf(trigger);
      if (key === "ArrowLeft" || key === "ArrowRight") {
        const next = triggers[(current + (key === "ArrowLeft" ? -1 : 1) + triggers.length) % triggers.length];
        if (active) next.click();
        else next.focus();
      } else if (key === "ArrowDown" || key === "ArrowUp") {
        if (index < 0) open(key === "ArrowUp");
        else items[(index + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
      } else if (active && (key === "Home" || key === "End")) {
        items[key === "Home" ? 0 : items.length - 1].focus();
      } else if (key === "Escape" && active) {
        close(true);
      } else if (key === "Tab") {
        close(true);
        return;
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
  }
  document.addEventListener("pointerdown", event => {
    if (!nav.contains(event.target as Node)) close();
  });
  window.addEventListener("resize", () => close(true));
  return close;
}
