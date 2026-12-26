import type { AutoRoute, ModelRoutingSettings, TaskKind } from "@t3tools/contracts/modelRouting";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import { mSource, msg, type M, type Msg } from "gt-i18n";

const TASK_KIND_LABELS: Record<
  TaskKind,
  { readonly name: string | Msg; readonly detail: string | Msg }
> = {
  quick: {
    name: msg("Quick question"),
    detail: msg("Short questions and small edits such as renames and typos."),
  },
  coding: {
    name: msg("Everyday coding"),
    detail: msg("Clear features, tests, known fixes and explaining code."),
  },
  hard: {
    name: msg("Hard problem"),
    detail: msg("Unknown bugs, design, security, concurrency and migrations."),
  },
  writing: {
    name: msg("Writing"),
    detail: msg("Documentation, messages, summaries and translation."),
  },
};

export function taskKindLabel(kind: TaskKind, resolve: M = mSource) {
  const label = TASK_KIND_LABELS[kind];
  return { name: resolve(label.name), detail: resolve(label.detail) };
}

/**
 * Whether a thread is on Auto: its last message from the user was sent with it. Read from the
 * thread, so every device shows the same choice.
 */
export function threadUsesAuto(
  messages: ReadonlyArray<{
    readonly role: string;
    readonly createdBy: string;
    readonly context?: { readonly autoRoute?: AutoRoute | undefined } | undefined;
  }>,
): boolean {
  const last = messages.findLast(
    (message) => message.role === "user" && message.createdBy === "user",
  );
  return last?.context?.autoRoute !== undefined;
}

/** "Claude Haiku · Quick question", for a message that was sent with Auto. */
export function autoRouteLabel(
  route: AutoRoute,
  providers: ReadonlyArray<ServerProvider>,
  resolve: M = mSource,
): string {
  const model =
    providers
      .find((provider) => provider.instanceId === route.instanceId)
      ?.models.find((candidate) => candidate.slug === route.model)?.name ?? route.model;
  return route.kind === undefined ? model : `${model} · ${taskKindLabel(route.kind, resolve).name}`;
}

/** Words in a model's slug that mark what it is good for. */
const SUGGESTED_MODEL_WORDS = {
  quick: ["haiku", "luna", "mini", "flash", "nano", "lite"],
  coding: ["sonnet", "terra", "codex"],
  hard: ["opus", "sol", "pro", "max"],
} as const;

/**
 * A starting setup from the models of one provider, so Auto can still choose inside a thread.
 * `preferred` is the environment's default model; null when no provider can run.
 */
export function suggestModelRouting(
  providers: ReadonlyArray<ServerProvider>,
  preferred: ModelSelection | null,
): ModelRoutingSettings | null {
  const usable = providers.filter(
    (provider) =>
      provider.enabled &&
      provider.installed &&
      isProviderAvailable(provider) &&
      provider.auth.status !== "unauthenticated" &&
      provider.status !== "error" &&
      provider.models.length > 0,
  );
  const provider =
    usable.find((candidate) => candidate.instanceId === preferred?.instanceId) ?? usable[0];
  if (provider === undefined) return null;
  const select = (model: string) => ({ instanceId: provider.instanceId, model });
  const fallback =
    preferred?.instanceId === provider.instanceId
      ? preferred
      : select((provider.models.find((model) => model.isDefault) ?? provider.models[0]!).slug);
  const routing: { -readonly [K in keyof ModelRoutingSettings]: ModelRoutingSettings[K] } = {
    fallback,
  };
  for (const kind of ["quick", "coding", "hard"] as const) {
    for (const word of SUGGESTED_MODEL_WORDS[kind]) {
      // Whole words, so "gemini" does not count as a "mini" model.
      const matches = provider.models.filter((model) =>
        model.slug
          .toLowerCase()
          .split(/[^a-z]+/)
          .includes(word),
      );
      if (matches.length === 0) continue;
      // Providers also list older models; the highest version number is the newest.
      const match = matches.reduce((newest, model) =>
        newest.slug.localeCompare(model.slug, "en", { numeric: true }) < 0 ? model : newest,
      );
      routing[kind] = select(match.slug);
      break;
    }
  }
  return routing;
}
