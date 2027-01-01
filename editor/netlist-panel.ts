import type { ConnectionContext } from "./connectivity";
import { generateNetlist } from "./netlist";

export function installNetlist() {
  const panel = document.querySelector<HTMLElement>('[aria-labelledby="netlist"]')!;
  const summary = document.getElementById("netlist-summary")!;
  const preview = document.getElementById("netlist-text")!;
  const review = document.getElementById("netlist-review")!;
  const download = document.querySelector<HTMLButtonElement>("#netlist-download")!;
  let latest: ConnectionContext;
  let cached: ReturnType<typeof generateNetlist> | undefined;

  function current() {
    return cached ??= generateNetlist(latest);
  }

  function open() {
    const { text, devices, warnings, errors } = current();
    const count = (n: number, label: string) => n + " " + label + (n === 1 ? "" : "s");
    summary.dataset.state = errors ? "error" : warnings ? "warning" : "ready";
    summary.textContent = errors ? "No netlist generated · " + count(errors, "wiring error") :
      count(devices, "device") + (warnings ? " · " + count(warnings, "warning") : "");
    review.hidden = !errors && !warnings;
    download.disabled = !text;
    download.title = text ? "Download the displayed circuit" : "Resolve wiring errors before exporting";
    preview.hidden = !text;
    if (preview.textContent !== text) preview.textContent = text;
  }

  return {
    open,
    refresh(context: ConnectionContext) {
      latest = context;
      cached = undefined;
      if (!panel.hidden) open();
    },
    actions(show: (tab: string) => void, notify: (text: string) => void) {
      review.onclick = () => show("checks");
      function run() {
        show("netlist");
        const { text } = current();
        if (!text) return;
        try {
          const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = document.getElementById("project-name")!.textContent + ".cir";
          try { link.click(); }
          finally { window.setTimeout(() => URL.revokeObjectURL(url), 60000); }
          notify("Netlist requested · Check downloads");
        } catch {
          notify("Export failed · Copy the netlist from the preview");
        }
      }
      download.onclick = run;
      return { label: "Export netlist", run, disabled: () => !current().text };
    },
  };
}
