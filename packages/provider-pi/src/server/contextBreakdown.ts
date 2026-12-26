import type { ContextWindowBreakdownEntry } from "@t3tools/contracts/providerRuntime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** Where Pi compacts and what every request carries, as the extension reports for the current model. */
export interface PiContextBreakdown {
  readonly model: string | undefined;
  readonly fixed: ReadonlyArray<ContextWindowBreakdownEntry>;
  readonly compactionTokens: number | undefined;
}

const MAX_FIXED_ENTRIES = 16;

const PiContextBreakdownStatus = Schema.Struct({
  model: Schema.optional(Schema.String),
  fixed: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      tokens: Schema.Finite,
    }),
  ),
  compactionTokens: Schema.optional(Schema.Finite),
});

const decodeStatus = Schema.decodeUnknownOption(Schema.fromJsonString(PiContextBreakdownStatus));

/** Decodes the extension's status text; malformed reports are dropped rather than shown wrong. */
export function parsePiContextBreakdownStatus(text: string): PiContextBreakdown | undefined {
  const decoded = decodeStatus(text);
  if (Option.isNone(decoded)) return undefined;
  const { model, fixed, compactionTokens } = decoded.value;
  const entries = fixed
    .flatMap((entry) => {
      const id = entry.id.trim();
      const label = entry.label.trim();
      const tokens = Math.trunc(entry.tokens);
      return id === "" || label === "" || tokens <= 0 ? [] : [{ id, label, tokens }];
    })
    .slice(0, MAX_FIXED_ENTRIES);
  return {
    model,
    fixed: entries,
    compactionTokens:
      compactionTokens === undefined || compactionTokens < 1
        ? undefined
        : Math.trunc(compactionTokens),
  };
}
