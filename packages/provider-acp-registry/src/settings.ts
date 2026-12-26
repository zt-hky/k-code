import { TrimmedString } from "@t3tools/contracts/baseSchemas";
import { CustomModelSetting } from "@t3tools/contracts/model";
import { makeProviderSettingsSchema } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const instructionToggle = (title: string, description: string) =>
  Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(true)),
    Schema.annotateKey({ title, description, providerSettingsForm: { control: "switch" } }),
  );

export const AcpRegistryDistributionPreference = Schema.Literals(["auto", "binary", "npx", "uvx"]);
export type AcpRegistryDistributionPreference = typeof AcpRegistryDistributionPreference.Type;

export const AcpRegistrySettings = makeProviderSettingsSchema(
  {
    source: Schema.Literals(["registry", "local"]).pipe(
      Schema.withDecodingDefault(Effect.succeed("registry")),
      Schema.annotateKey({
        title: "Agent source",
        providerSettingsForm: {
          control: "select",
          options: [
            { value: "registry", label: "ACP Registry" },
            { value: "local", label: "Local command" },
          ],
        },
      }),
    ),
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    agentId: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Agent ID",
        description: "From the ACP Registry, such as devin.",
        providerSettingsForm: { placeholder: "devin", clearWhenEmpty: "persist" },
      }),
    ),
    commandPath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Command",
        description: "Runs instead of the registry's program.",
        providerSettingsForm: { placeholder: "Registry default", clearWhenEmpty: "omit" },
      }),
    ),
    commandArgs: Schema.Array(Schema.String).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    authMethodId: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Sign-in method",
        description: "ID of a sign-in method the agent offers.",
        providerSettingsForm: { signIn: true, placeholder: "Automatic", clearWhenEmpty: "omit" },
      }),
    ),
    distribution: AcpRegistryDistributionPreference.pipe(
      Schema.withDecodingDefault(Effect.succeed("auto")),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    customModels: Schema.Array(CustomModelSetting).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    instructionInteractionMode: instructionToggle(
      "Interaction mode instructions",
      "Tells the agent whether K-code is in Default or Plan mode. Agents without a native plan mode rely on it.",
    ),
    instructionT3Tools: instructionToggle(
      "K-code tool instructions",
      "Explains when to use K-code tools such as delegation, browser preview, and visuals. The tools stay available when this is off.",
    ),
    instructionRuntimeInfo: instructionToggle(
      "Runtime info",
      "Tells the agent which harness and model it runs as.",
    ),
    instructionPullRequestLinking: instructionToggle(
      "Pull request linking",
      "Asks the agent to link pull requests it creates or pushes to this thread.",
    ),
  },
  {
    order: ["source", "agentId", "commandPath", "authMethodId"],
  },
);
export type AcpRegistrySettings = typeof AcpRegistrySettings.Type;
