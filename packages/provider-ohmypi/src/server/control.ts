import {
  AcpRegistryOperationError,
  type AcpRegistryListExtensionsResult,
} from "@t3tools/contracts/acpRegistry";
import type * as OmpControl from "@t3tools/contracts/ompControl";
import type { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import type { ProviderAgentControl } from "@t3tools/provider-core/server/driver";
import { fromYaml } from "@t3tools/shared/schemaYaml";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { stripAnsi } from "./ansi.ts";
import { OHMYPI_DRIVER_KIND } from "./kind.ts";
import { spawnOmp, type OmpSpawn } from "./process.ts";
import { ompUsageToAccounts, unreadSince, withCredentialIds } from "./usageAccounts.ts";

const MAX_OUTPUT = 8_388_608;
const MAX_STDERR = 8_192;
const MAX_MESSAGE = 1_024;
const MAX_AGENT_FILE = 32_768;
const MAX_AGENT_FILES = 200;
const QUICK = Duration.seconds(30);
const SLOW = Duration.seconds(60);
const INSTALL = Duration.minutes(3);
// After an invalidation omp reads a provider's accounts one at a time.
const FRESH_USAGE = Duration.minutes(2);
// Machines that share one omp host are refreshed one after another; the second takes this reading.
const JUST_READ_MS = 20_000;

// Keys that hold a credential are never sent, whatever omp prints for them. A bare "token" word
// matches, but not a count such as `thresholdTokens`.
const CREDENTIAL_KEY = /api[-_.]?key|secret|password|(^|[._-])token$|[a-z]Token$/i;
// A change to these alters which models omp offers, so the provider's model list is read again.
const MODEL_SETTING =
  /^(modelRoles?|modelRoleStorage|enabledModels|disabledProviders|modelProviders?|providers?|models?)(\.|$)/;

const SETTING_TYPES = ["boolean", "string", "number", "enum", "array", "record"] as const;

const RawSetting = Schema.Struct({
  value: Schema.optional(Schema.Unknown),
  redacted: Schema.optional(Schema.Boolean),
  type: Schema.Literals(SETTING_TYPES),
  description: Schema.optional(Schema.String),
});
type RawSetting = typeof RawSetting.Type;
const decodeSettingEntry = Schema.decodeUnknownOption(RawSetting);
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const decodeRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

export interface OmpSettingMeta {
  readonly group: string;
  readonly options: ReadonlyArray<string> | undefined;
}

const SECTION_LINE = /^\[(.+)\]$/;
const SETTING_LINE = /^ {2}(\S+) = .* \(([^()]*)\)$/;

/**
 * `omp config list` groups settings under `[section]` headings and prints an enum's accepted values
 * as `(a|b|c)`; the JSON listing has neither.
 */
export function parseOmpSettingsText(text: string): ReadonlyMap<string, OmpSettingMeta> {
  const meta = new Map<string, OmpSettingMeta>();
  let group = "";
  for (const raw of stripAnsi(text).split("\n")) {
    const line = raw.trimEnd();
    const section = SECTION_LINE.exec(line);
    if (section !== null) {
      group = section[1]!;
      continue;
    }
    const setting = SETTING_LINE.exec(line);
    if (setting === null) continue;
    const display = setting[2]!;
    const options = display.includes("|") ? display.split("|") : undefined;
    meta.set(setting[1]!, { group, options });
  }
  return meta;
}

/** `omp config list --json` → settings, with sections and enum options from the text listing. */
export function buildOmpSettings(
  json: unknown,
  meta: ReadonlyMap<string, OmpSettingMeta>,
  modifiedKeys: ReadonlySet<string>,
): ReadonlyArray<OmpControl.OmpSetting> {
  const entries = Option.getOrUndefined(decodeRecord(json));
  if (entries === undefined) return [];
  const settings: Array<OmpControl.OmpSetting> = [];
  for (const [key, entry] of Object.entries(entries)) {
    const decoded = Option.getOrUndefined(decodeSettingEntry(entry));
    if (decoded === undefined || !/^[A-Za-z][A-Za-z0-9._-]*$/.test(key) || key.length > 128) {
      continue;
    }
    const known = meta.get(key);
    const redacted = decoded.redacted === true || CREDENTIAL_KEY.test(key);
    const options =
      decoded.type === "enum"
        ? known?.options?.slice(0, 64).map((option) => option.slice(0, 128))
        : undefined;
    settings.push({
      key,
      type: decoded.type,
      group: (known?.group || key.split(".")[0] || key).slice(0, 64),
      description: (decoded.description ?? "").slice(0, 2_048),
      modified: modifiedKeys.has(key),
      ...(redacted || !("value" in decoded) ? {} : { value: decoded.value }),
      ...(redacted ? { redacted: true } : {}),
      ...(options === undefined || options.length === 0 ? {} : { options }),
    });
    if (settings.length === 2_000) break;
  }
  return settings;
}

/** The argv text `omp config set` parses back into `value`: JSON for everything but numbers and booleans. */
export function encodeOmpSettingValue(value: unknown): string | undefined {
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string" || (typeof value === "object" && value !== null)) {
    return JSON.stringify(value);
  }
  return undefined;
}

const PluginEntry = Schema.Struct({
  name: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String),
  version: Schema.optional(Schema.String),
  enabled: Schema.optional(Schema.Boolean),
  manifest: Schema.optional(Schema.Struct({ description: Schema.optional(Schema.String) })),
  entries: Schema.optional(
    Schema.Array(
      Schema.Struct({
        version: Schema.optional(Schema.String),
        enabled: Schema.optional(Schema.Boolean),
      }),
    ),
  ),
});
const PluginList = Schema.Struct({
  npm: Schema.optional(Schema.Array(Schema.Unknown)),
  marketplace: Schema.optional(Schema.Array(Schema.Unknown)),
});
const decodePluginList = Schema.decodeUnknownOption(PluginList);
const decodePluginEntry = Schema.decodeUnknownOption(PluginEntry);

/** `omp plugin list --json` → npm and marketplace plugins. */
export function parseOmpPlugins(json: unknown): ReadonlyArray<OmpControl.OmpPlugin> {
  const list = Option.getOrUndefined(decodePluginList(json));
  if (list === undefined) return [];
  const plugins: Array<OmpControl.OmpPlugin> = [];
  const add = (raw: unknown, source: OmpControl.OmpPlugin["source"]) => {
    const entry = Option.getOrUndefined(decodePluginEntry(raw));
    const name = (source === "npm" ? entry?.name : entry?.id)?.trim();
    if (entry === undefined || !name || name.length > 256) return;
    const marketplace = entry.entries?.[0];
    const description = entry.manifest?.description?.trim().slice(0, 1_024);
    plugins.push({
      name,
      version: (source === "npm" ? entry.version : marketplace?.version)?.slice(0, 64) ?? "",
      ...(description ? { description } : {}),
      enabled: source === "npm" ? entry.enabled !== false : marketplace?.enabled !== false,
      source,
    });
  };
  for (const raw of list.npm ?? []) add(raw, "npm");
  for (const raw of list.marketplace ?? []) add(raw, "marketplace");
  return plugins.slice(0, 500);
}

const SkillHit = Schema.Struct({
  scope: Schema.String,
  name: Schema.String,
  version: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  weeklyDownloads: Schema.optional(Schema.Number),
});
const SkillSearch = Schema.Struct({ hits: Schema.Array(Schema.Unknown) });
const decodeSkillSearch = Schema.decodeUnknownOption(SkillSearch);
const decodeSkillHit = Schema.decodeUnknownOption(SkillHit);

/** `omp skill search --json` → registry skills named `@scope/name`. */
export function parseOmpSkillSearch(json: unknown): ReadonlyArray<OmpControl.OmpRegistrySkill> {
  const search = Option.getOrUndefined(decodeSkillSearch(json));
  const skills: Array<OmpControl.OmpRegistrySkill> = [];
  for (const raw of search?.hits ?? []) {
    const hit = Option.getOrUndefined(decodeSkillHit(raw));
    if (hit === undefined || hit.scope === "" || hit.name === "") continue;
    const name = `@${hit.scope}/${hit.name}`;
    if (name.length > 256) continue;
    const downloads = hit.weeklyDownloads;
    skills.push({
      name,
      description: (hit.description ?? "").slice(0, 2_048),
      ...(hit.version ? { version: hit.version.slice(0, 64) } : {}),
      ...(downloads !== undefined && Number.isSafeInteger(downloads) && downloads >= 0
        ? { downloads }
        : {}),
    });
    if (skills.length === 200) break;
  }
  return skills;
}

const ModelList = Schema.Struct({ models: Schema.Array(Schema.Unknown) });
const ModelEntry = Schema.Struct({
  provider: Schema.String,
  id: Schema.String,
  selector: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  contextWindow: Schema.optional(Schema.NullOr(Schema.Number)),
});
const decodeModelList = Schema.decodeUnknownOption(ModelList);
const decodeModelEntry = Schema.decodeUnknownOption(ModelEntry);

/** `omp models --json` → models keyed by their `provider/model-id` selector. */
export function parseOmpModels(json: unknown): ReadonlyArray<OmpControl.OmpModel> {
  const list = Option.getOrUndefined(decodeModelList(json));
  const models: Array<OmpControl.OmpModel> = [];
  for (const raw of list?.models ?? []) {
    const entry = Option.getOrUndefined(decodeModelEntry(raw));
    if (entry === undefined || entry.provider === "" || entry.id === "") continue;
    const window = entry.contextWindow;
    models.push({
      selector: (entry.selector || `${entry.provider}/${entry.id}`).slice(0, 256),
      name: (entry.name || entry.id).slice(0, 256),
      providerId: entry.provider.slice(0, 128),
      contextWindow:
        window !== undefined && window !== null && Number.isSafeInteger(window) && window >= 0
          ? window
          : null,
    });
    if (models.length === 2_000) break;
  }
  return models;
}

const AgentFrontmatter = Schema.Struct({
  name: Schema.String,
  description: Schema.optional(Schema.String),
  model: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
});
const decodeAgentFrontmatter = Schema.decodeUnknownOption(fromYaml(AgentFrontmatter));

export interface OmpAgentDefinition {
  readonly name: string;
  readonly description: string;
  readonly model: string | undefined;
}

/** The frontmatter of an agent's markdown definition. */
export function parseOmpAgentDefinition(markdown: string): OmpAgentDefinition | undefined {
  const head = markdown.slice(0, MAX_AGENT_FILE).replace(/\r\n/g, "\n");
  if (!head.startsWith("---\n")) return undefined;
  const end = head.indexOf("\n---", 4);
  if (end < 0) return undefined;
  const parsed = Option.getOrUndefined(decodeAgentFrontmatter(head.slice(4, end)));
  const name = parsed?.name.trim();
  if (parsed === undefined || !name || name.length > 256) return undefined;
  const model = typeof parsed.model === "string" ? parsed.model : parsed.model?.join(", ");
  return {
    name,
    description: (parsed.description ?? "").trim().slice(0, 4_096),
    model: model?.trim() || undefined,
  };
}

const stringList = (value: unknown): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

const overrideModel = (value: unknown): string | undefined => {
  if (typeof value === "string") return value.trim() || undefined;
  const list = stringList(value);
  return list.length === 0 ? undefined : list.join(", ");
};

export interface OmpControlOptions {
  /** Where omp runs; `undefined` is a neutral directory outside any project. */
  readonly resolveSpawn: (
    cwd: string | undefined,
  ) => Effect.Effect<OmpSpawn, AcpRegistryOperationError>;
  readonly agentDir: string | undefined;
  readonly version: Effect.Effect<string | undefined>;
  readonly listExtensions: (
    cwd: string | undefined,
  ) => Effect.Effect<AcpRegistryListExtensionsResult, AcpRegistryOperationError>;
  /** omp's stored sign-ins per model provider; empty when they cannot be read. */
  readonly loginProviders: Effect.Effect<
    ReadonlyArray<{
      readonly providerId: string;
      readonly accounts?: ReadonlyArray<{
        readonly credentialId: number;
        readonly email?: string | undefined;
        readonly label?: string | undefined;
      }>;
    }>
  >;
  /** Puts usage on the published snapshot and returns the accounts as published. */
  readonly publishUsage: (
    accounts: ReadonlyArray<ServerProviderUsageAccount>,
  ) => Effect.Effect<ReadonlyArray<ServerProviderUsageAccount>>;
  /** Reads models, skills and commands again after a change that affects them, without waiting. */
  readonly reprobe: Effect.Effect<void>;
}

export type OmpControlService = Omit<ProviderAgentControl, "recheckAccounts"> & {
  /** Reads every account's usage through `omp usage --json`. */
  readonly readUsage: Effect.Effect<
    ReadonlyArray<ServerProviderUsageAccount>,
    AcpRegistryOperationError
  >;
  /** Runs an omp command and returns its output, for account operations. */
  readonly runOmp: (
    args: ReadonlyArray<string>,
    timeout: Duration.Duration,
  ) => Effect.Effect<
    { readonly stdout: string; readonly stderr: string; readonly exitCode: number },
    AcpRegistryOperationError
  >;
};

const failure = (message: string, cause?: unknown) =>
  new AcpRegistryOperationError({
    reason: "control_failed",
    message: message.slice(0, MAX_MESSAGE),
    ...(cause === undefined ? {} : { cause }),
  });

const collect = (stream: Stream.Stream<string>, max: number) =>
  stream.pipe(
    Stream.runFold(
      () => "",
      (all, chunk) => (all.length < max ? all + chunk : all),
    ),
  );

export const makeOmpControl = Effect.fn("makeOmpControl")(function* (options: OmpControlOptions) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Section names and enum options only change with omp's version.
  const settingMeta = yield* Ref.make<
    { readonly version: string; readonly meta: ReadonlyMap<string, OmpSettingMeta> } | undefined
  >(undefined);
  const bundledAgents = yield* Ref.make<
    { readonly version: string; readonly agents: ReadonlyArray<OmpAgentDefinition> } | undefined
  >(undefined);
  const writeSemaphore = yield* Semaphore.make(1);
  const usageSemaphore = yield* Semaphore.make(1);

  const run = Effect.fn("OmpControl.run")(function* (
    args: ReadonlyArray<string>,
    timeout: Duration.Duration,
    cwd?: string,
  ): Effect.fn.Return<
    { readonly stdout: string; readonly stderr: string; readonly exitCode: number },
    AcpRegistryOperationError,
    never
  > {
    const spawn = yield* options.resolveSpawn(cwd);
    return yield* Effect.gen(function* () {
      const child = yield* spawnOmp(spawn, args).pipe(
        Effect.mapError((cause) => failure(cause.detail, cause)),
      );
      const [stdout, stderr] = yield* Effect.all(
        [collect(child.stdout, MAX_OUTPUT), collect(child.stderr, MAX_STDERR)],
        { concurrency: "unbounded" },
      );
      return { stdout, stderr, exitCode: yield* child.exitCode };
    }).pipe(
      Effect.scoped,
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.timeoutOrElse({
        duration: timeout,
        orElse: () => Effect.fail(failure("Oh My Pi took too long to answer.")),
      }),
    );
  });

  const messageOf = (
    ran: { readonly stdout: string; readonly stderr: string; readonly exitCode: number },
    secret?: string,
  ) => {
    const text = stripAnsi(ran.stderr.trim() === "" ? ran.stdout : ran.stderr)
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .join("\n");
    const redacted = secret === undefined || secret === "" ? text : text.replaceAll(secret, "…");
    return redacted === "" ? `Oh My Pi exited with code ${ran.exitCode}.` : redacted;
  };

  /** Runs omp, failing with omp's own words when it exits non-zero. */
  const runChecked = Effect.fn("OmpControl.runChecked")(function* (
    args: ReadonlyArray<string>,
    timeout: Duration.Duration,
    extra?: { readonly cwd?: string; readonly secret?: string },
  ) {
    const ran = yield* run(args, timeout, extra?.cwd);
    if (ran.exitCode !== 0) return yield* failure(messageOf(ran, extra?.secret));
    return ran;
  });

  const readJson = Effect.fn("OmpControl.readJson")(function* (
    args: ReadonlyArray<string>,
    timeout: Duration.Duration,
    cwd?: string,
  ) {
    const { stdout } = yield* runChecked(args, timeout, cwd === undefined ? undefined : { cwd });
    const parsed = decodeJson(stdout.trim());
    if (Option.isSome(parsed)) return parsed.value;
    // Extensions can print a line before the document.
    const start = stdout.indexOf("{");
    const retry = start < 0 ? Option.none() : decodeJson(stdout.slice(start).trim());
    if (Option.isSome(retry)) return retry.value;
    return yield* failure("Oh My Pi returned output that could not be read.");
  });

  const firstLine = (stdout: string, fallback: string) =>
    stripAnsi(stdout)
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "")
      ?.slice(0, 2_048) ?? fallback;

  const readSettingMeta = Effect.fn("OmpControl.readSettingMeta")(function* (
    cwd: string | undefined,
  ) {
    const version = yield* options.version;
    const cached = yield* Ref.get(settingMeta);
    if (cached !== undefined && version !== undefined && cached.version === version) {
      return cached.meta;
    }
    const { stdout } = yield* runChecked(
      ["config", "list"],
      QUICK,
      cwd === undefined ? undefined : { cwd },
    );
    const meta = parseOmpSettingsText(stdout);
    if (version !== undefined) yield* Ref.set(settingMeta, { version, meta });
    return meta;
  });

  const listSettings = Effect.fn("OmpControl.listSettings")(function* (cwd: string | undefined) {
    const [json, meta, globalLayer] = yield* Effect.all(
      [
        readJson(["config", "list", "--json"], QUICK, cwd),
        readSettingMeta(cwd),
        // The keys the user's own config.yml sets; the rest show omp's defaults.
        readJson(["config", "list", "--scope", "global", "--json"], QUICK),
      ],
      { concurrency: "unbounded" },
    );
    const modified = new Set(Object.keys(Option.getOrUndefined(decodeRecord(globalLayer)) ?? {}));
    return { settings: buildOmpSettings(json, meta, modified) };
  });

  /** Writes one setting to omp's global config and returns what omp now reports for it. */
  const writeSetting = Effect.fn("OmpControl.writeSetting")(function* (
    key: string,
    value: unknown,
    reset: boolean,
  ) {
    if (reset) {
      yield* runChecked(["config", "reset", "--json", "--", key], QUICK);
    } else {
      const encoded = encodeOmpSettingValue(value);
      if (encoded === undefined) {
        return yield* failure("That value cannot be saved as a setting. Reset it instead.");
      }
      // The values go after `--` so a negative number or leading dash is not read as a flag.
      yield* runChecked(["config", "set", "--json", "--", key, encoded], QUICK, {
        secret: typeof value === "string" ? value : encoded,
      });
    }
    const { settings } = yield* listSettings(undefined);
    const fresh = settings.find((setting) => setting.key === key);
    if (fresh === undefined) return yield* failure(`Oh My Pi no longer lists the setting ${key}.`);
    if (MODEL_SETTING.test(key)) yield* options.reprobe;
    return fresh;
  });

  const setSetting: ProviderAgentControl["setSetting"] = ({ key, value }) =>
    writeSemaphore.withPermit(writeSetting(key, value, value === undefined));

  const listItems: ProviderAgentControl["listItems"] = (cwd) =>
    options.listExtensions(cwd).pipe(Effect.map(({ extensions }) => ({ items: extensions })));

  const setItemEnabled: ProviderAgentControl["setItemEnabled"] = ({ itemId, enabled }) =>
    writeSemaphore.withPermit(
      Effect.gen(function* () {
        // Only the global layer is edited, so project entries are not copied into it.
        const layer = yield* readJson(["config", "list", "--scope", "global", "--json"], QUICK);
        const entry = Option.getOrUndefined(decodeRecord(layer))?.disabledExtensions;
        const current = stringList(Option.getOrUndefined(decodeRecord(entry))?.value);
        if (current.includes(itemId) === enabled) {
          const next = enabled ? current.filter((id) => id !== itemId) : [...current, itemId];
          yield* runChecked(
            [
              "config",
              "set",
              "--json",
              "--",
              "disabledExtensions",
              encodeOmpSettingValue(next) ?? "[]",
            ],
            QUICK,
          );
        }
        yield* options.reprobe;
        return { message: enabled ? "Enabled." : "Disabled." };
      }),
    );

  const listPlugins = readJson(["plugin", "list", "--json"], SLOW).pipe(
    Effect.map((json) => ({ plugins: parseOmpPlugins(json) })),
  );

  const changePlugin = Effect.fn("OmpControl.changePlugin")(function* (
    action: string,
    name: string,
    done: string,
  ) {
    const { stdout } = yield* runChecked(
      ["plugin", action, "--", name],
      action === "install" || action === "upgrade" ? INSTALL : SLOW,
    );
    yield* options.reprobe;
    return { message: firstLine(stdout, done) };
  });

  const changeSkill = Effect.fn("OmpControl.changeSkill")(function* (
    args: ReadonlyArray<string>,
    name: string,
    done: string,
  ) {
    const { stdout } = yield* runChecked(["skill", ...args, "--", name], INSTALL);
    yield* options.reprobe;
    return { message: firstLine(stdout, done) };
  });

  const searchSkills: ProviderAgentControl["searchSkills"] = (query) =>
    query.trim() === ""
      ? Effect.succeed({ skills: [] })
      : readJson(["skill", "search", "--json", "--", query.trim()], QUICK).pipe(
          Effect.map((json) => ({ skills: parseOmpSkillSearch(json) })),
        );

  const listBundledAgents = Effect.fn("OmpControl.listBundledAgents")(function* () {
    const version = yield* options.version;
    const cached = yield* Ref.get(bundledAgents);
    if (cached !== undefined && version !== undefined && cached.version === version) {
      return cached.agents;
    }
    // omp lists no agents itself, but `agents unpack` writes its bundled definitions out.
    const agents = yield* Effect.gen(function* () {
      const dir = yield* fileSystem
        .makeTempDirectoryScoped({ prefix: "omp-agents-" })
        .pipe(
          Effect.mapError((cause) => failure("Could not prepare a directory for Oh My Pi.", cause)),
        );
      yield* runChecked(["agents", "unpack", "--json", "--dir", dir], QUICK);
      return yield* readAgentDirectory(dir);
    }).pipe(Effect.scoped);
    if (version !== undefined) yield* Ref.set(bundledAgents, { version, agents });
    return agents;
  });

  const readAgentDirectory = (dir: string) =>
    fileSystem.readDirectory(dir).pipe(
      Effect.flatMap((names) =>
        Effect.forEach(
          names
            .filter((name) => name.endsWith(".md"))
            .toSorted()
            .slice(0, MAX_AGENT_FILES),
          (name) =>
            fileSystem.readFileString(path.join(dir, name)).pipe(
              Effect.map(parseOmpAgentDefinition),
              Effect.orElseSucceed(() => undefined),
            ),
          { concurrency: 8 },
        ),
      ),
      Effect.map((found) => found.filter((agent) => agent !== undefined)),
      Effect.orElseSucceed(() => [] as ReadonlyArray<OmpAgentDefinition>),
    );

  /** The nearest `.omp/agents` directory at or above `cwd`, which is where omp reads project agents. */
  const projectAgentDirectory = Effect.fn("OmpControl.projectAgentDirectory")(function* (
    cwd: string,
  ) {
    let dir = path.resolve(cwd);
    while (true) {
      const candidate = path.join(dir, ".omp", "agents");
      if (yield* fileSystem.exists(candidate).pipe(Effect.orElseSucceed(() => false))) {
        return candidate;
      }
      const parent = path.dirname(dir);
      if (parent === dir) return undefined;
      dir = parent;
    }
  });

  const listAgents: ProviderAgentControl["listAgents"] = Effect.fn("OmpControl.listAgents")(
    function* (cwd: string | undefined) {
      const projectDir = cwd === undefined ? undefined : yield* projectAgentDirectory(cwd);
      const [bundled, user, project, rawSettings] = yield* Effect.all(
        [
          listBundledAgents(),
          options.agentDir === undefined
            ? Effect.succeed([] as ReadonlyArray<OmpAgentDefinition>)
            : readAgentDirectory(path.join(options.agentDir, "agents")),
          projectDir === undefined
            ? Effect.succeed([] as ReadonlyArray<OmpAgentDefinition>)
            : readAgentDirectory(projectDir),
          readJson(["config", "list", "--json"], QUICK, cwd),
        ],
        { concurrency: "unbounded" },
      );
      const settings = Option.getOrUndefined(decodeRecord(rawSettings));
      const valueOf = (key: string) => Option.getOrUndefined(decodeRecord(settings?.[key]))?.value;
      const disabled = new Set(stringList(valueOf("task.disabledAgents")));
      const overrides = Option.getOrUndefined(decodeRecord(valueOf("task.agentModelOverrides")));
      // The first definition of a name wins: project, then user, then bundled.
      const seen = new Set<string>();
      const agents: Array<OmpControl.OmpTaskAgent> = [];
      const sources = [
        ["project", project],
        ["user", user],
        ["bundled", bundled],
      ] as const;
      for (const [source, definitions] of sources) {
        for (const definition of definitions) {
          if (seen.has(definition.name)) continue;
          seen.add(definition.name);
          const override = overrideModel(overrides?.[definition.name]);
          const model = (override ?? definition.model)?.slice(0, 256);
          agents.push({
            name: definition.name,
            description: definition.description,
            source,
            enabled: !disabled.has(definition.name),
            ...(model ? { model } : {}),
            overridden: override !== undefined,
          });
        }
      }
      return { agents: agents.slice(0, 200) };
    },
  );

  const listModels = readJson(["models", "--json"], SLOW).pipe(
    Effect.map((json) => ({ models: parseOmpModels(json) })),
  );

  const readUsageWithin = Effect.fn("OmpControl.readUsage")(function* (timeout: Duration.Duration) {
    const json = yield* readJson(["usage", "--json"], timeout);
    const now = yield* DateTime.now;
    const providers = yield* options.loginProviders;
    return withCredentialIds(ompUsageToAccounts(json, OHMYPI_DRIVER_KIND, now), providers).slice(
      0,
      256,
    );
  });
  const readUsage = readUsageWithin(SLOW);

  /**
   * `omp usage` answers from a cache omp keeps for minutes, so a user's refresh drops that first.
   * While a provider rate-limits these reads omp keeps its cache; `unread` names what stayed old.
   */
  const refreshUsageFresh = Effect.fn("OmpControl.refreshUsageFresh")(function* (
    requested: string | undefined,
  ) {
    const since = (yield* Clock.currentTimeMillis) - JUST_READ_MS;
    const cached = yield* readUsage;
    // A sign-in variant's id is not one omp keeps usage under; then every provider is asked again.
    const provider = cached.some((account) => account.nativeProvider === requested)
      ? requested
      : undefined;
    const readings = cached.filter(
      (account) =>
        (provider === undefined || account.nativeProvider === provider) &&
        account.usageLimits.windows.length > 0,
    );
    let accounts = cached;
    if (
      readings.length === 0 ||
      readings.some((account) => Date.parse(account.usageLimits.checkedAt) < since)
    ) {
      yield* runChecked(
        ["usage", "invalidate", ...(provider === undefined ? [] : [`--provider=${provider}`])],
        QUICK,
      );
      accounts = yield* readUsageWithin(FRESH_USAGE);
    }
    const published = yield* options.publishUsage(accounts);
    return { accounts: published, unread: unreadSince(published, provider, since) };
  });

  const refreshUsage: ProviderAgentControl["refreshUsage"] = (input) =>
    input?.fresh === true
      ? usageSemaphore.withPermit(refreshUsageFresh(input.provider))
      : readUsage.pipe(
          Effect.flatMap(options.publishUsage),
          Effect.map((accounts) => ({ accounts })),
        );

  return {
    listSettings,
    setSetting,
    listItems,
    setItemEnabled,
    listPlugins,
    installPlugin: (source) => changePlugin("install", source, "Installed."),
    setPluginEnabled: ({ name, enabled }) =>
      changePlugin(enabled ? "enable" : "disable", name, enabled ? "Enabled." : "Disabled."),
    uninstallPlugin: (name) => changePlugin("uninstall", name, "Uninstalled."),
    upgradePlugin: (name) => changePlugin("upgrade", name, "Upgraded."),
    searchSkills,
    installSkill: (name) => changeSkill(["install", "-g", "-y"], name, "Installed."),
    uninstallSkill: (name) => changeSkill(["uninstall", "-g"], name, "Uninstalled."),
    listAgents,
    listModels,
    refreshUsage,
    readUsage,
    runOmp: (args, timeout) => run(args, timeout),
  } satisfies OmpControlService;
});
