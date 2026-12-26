import type { LayoutShape } from "@t3tools/client-runtime/layouts";

/** A thumbnail of which parts of the window a layout opens. */
export function LayoutSchematic({ layout }: { readonly layout: LayoutShape }) {
  const left = layout.sidebar ? 6 : 1;
  const right = layout.rightPanel === null ? 21 : 14;
  const bottom = layout.statusBar ? 12 : 15;
  return (
    <svg
      aria-hidden
      viewBox="0 0 22 16"
      fill="none"
      className="h-4 w-[1.375rem] shrink-0 stroke-current"
    >
      <rect x="0.5" y="0.5" width="21" height="15" rx="2" />
      {layout.sidebar ? <path d="M6 1V15" /> : null}
      {layout.rightPanel === null ? null : <path d="M14 1V15" />}
      {layout.terminal ? <path d={`M${left} ${bottom - 4}H${Math.min(right, 14)}`} /> : null}
      {layout.statusBar ? <path d={`M${left} 12.5H${Math.min(right, 14)}`} /> : null}
    </svg>
  );
}
