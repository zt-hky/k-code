/**
 * Where the permissions chip shows, which blocks overflow, and which control answers the
 * composer.mode shortcut. Blocks are ordered [mode, omp, options]; the last block overflows first. The
 * model picker's footer always holds Permissions, so the chip only shows while the mode differs
 * from the default. The rule: composer.mode has one target.
 */
export function resolveComposerControlsOwnership(input: {
  /** Permissions hide while the mode is the default, or while the new-thread strip names it. */
  readonly matchesDefault: boolean;
  /** The options block (plan, loop, …), always last; it overflows first and always has content. */
  readonly hasOptions?: boolean;
  /** The Oh My Pi button, present only while an Oh My Pi model is selected. */
  readonly hasOmp?: boolean;
  readonly collapsed: boolean;
  /** How many trailing blocks the width measurement moved into the overflow menu. */
  readonly measuredHiddenBlockCount: number;
}) {
  const accessDisplay = input.matchesDefault
    ? ("hidden" as const)
    : input.collapsed
      ? ("icon" as const)
      : ("label" as const);
  const showModeBlock = accessDisplay !== "hidden";
  const blockIds = [
    ...(showModeBlock ? ["mode" as const] : []),
    ...(input.hasOmp === true ? ["omp" as const] : []),
    ...(input.hasOptions === true ? ["options" as const] : []),
  ];
  const hiddenBlockCount = Math.min(input.measuredHiddenBlockCount, blockIds.length);
  const hiddenBlockIds = blockIds.slice(blockIds.length - hiddenBlockCount);
  const modeHidden = hiddenBlockIds.includes("mode");
  // An overflowed chip needs a home for Permissions.
  const overflowShowsPermissions = modeHidden;
  return {
    accessDisplay,
    showModeBlock,
    hiddenBlockCount: hiddenBlockIds.length,
    hiddenBlockIds,
    overflowShowsPermissions,
    /** Without a visible chip or an overflow menu holding it, the model picker answers composer.mode. */
    pickerOwnsModeShortcut: !overflowShowsPermissions && (accessDisplay === "hidden" || modeHidden),
  };
}
