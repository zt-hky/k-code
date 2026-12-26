import type { OmpSetting } from "@t3tools/contracts/ompControl";
import { useGT } from "gt-react";
import { BracesIcon, ListIcon, PlusIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { useState, type ChangeEvent, type KeyboardEvent } from "react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import type { OmpSettingValue } from "./useOmpSettings";
import {
  asRecord,
  asStringList,
  parseJsonRecord,
  parseNumberInput,
  settingLabel,
  settingUnit,
  withListItem,
} from "./ompSettings.logic";
import { OmpIconButton, OmpRow } from "./ompUi";

type Change = (value: OmpSettingValue) => void;

function CommittedInput(props: {
  readonly setting: OmpSetting;
  readonly numeric: boolean;
  readonly onChange: Change;
}) {
  const { setting } = props;
  const gt = useGT();
  const unit = settingUnit(setting.key);
  // omp reads 0 as no limit for a task's runtime.
  const unlimited = setting.key === "task.maxRuntimeMs";
  const current =
    setting.value === undefined || (unlimited && setting.value === 0) ? "" : String(setting.value);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? current;
  const invalid = props.numeric && text.trim() !== "" && parseNumberInput(text) === null;
  const commit = () => {
    setDraft(null);
    if (text === current) return;
    if (props.numeric) {
      const parsed = parseNumberInput(text);
      if (parsed !== null) props.onChange(parsed);
      return;
    }
    props.onChange(text);
  };
  const field = {
    size: "sm",
    value: text,
    inputMode: props.numeric ? "decimal" : undefined,
    placeholder: unlimited ? gt`No limit` : undefined,
    "aria-label": settingLabel(setting.key),
    "aria-invalid": invalid || undefined,
    spellCheck: false,
    autoComplete: "off",
    onChange: (event: ChangeEvent<HTMLInputElement>) => setDraft(event.target.value),
    onBlur: commit,
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") event.currentTarget.blur();
      if (event.key === "Escape") setDraft(null);
    },
  } as const;
  if (unit === null) return <Input {...field} className={props.numeric ? "w-24" : "w-44"} />;
  return (
    <div className="w-32">
      <InputGroup>
        <InputGroupInput {...field} />
        <InputGroupAddon align="inline-end">{unit}</InputGroupAddon>
      </InputGroup>
    </div>
  );
}

function SecretField(props: { readonly setting: OmpSetting; readonly onChange: Change }) {
  const gt = useGT();
  const [draft, setDraft] = useState("");
  return (
    <span className="flex items-center gap-2">
      {props.setting.redacted === true ? <Badge variant="secondary">{gt`Hidden`}</Badge> : null}
      <Input
        size="sm"
        type="password"
        className="w-36"
        value={draft}
        placeholder={props.setting.redacted === true ? gt`Replace` : gt`Not set`}
        aria-label={settingLabel(props.setting.key)}
        autoComplete="off"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== "") props.onChange(draft);
          setDraft("");
        }}
      />
    </span>
  );
}

function ListEditor(props: { readonly setting: OmpSetting; readonly onChange: Change }) {
  const gt = useGT();
  const items = asStringList(props.setting.value);
  const [draft, setDraft] = useState("");
  const add = () => {
    const item = draft.trim();
    if (item === "" || items.includes(item)) return;
    props.onChange([...withListItem(items, item, true)]);
    setDraft("");
  };
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            size="xs"
            variant="outline"
            aria-label={gt`Edit ${{ name: settingLabel(props.setting.key) }}`}
          />
        }
      >
        <ListIcon />
        {items.length}
      </PopoverTrigger>
      <PopoverPopup width="md" align="end">
        <div className="grid gap-2">
          {items.length === 0 ? (
            <p className="text-xs text-muted-foreground">{gt`Empty`}</p>
          ) : (
            <ul className="grid max-h-56 gap-0.5 overflow-y-auto">
              {items.map((item) => (
                <li key={item} className="flex min-w-0 items-center gap-1">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{item}</span>
                  <OmpIconButton
                    label={gt`Remove ${{ item }}`}
                    icon={XIcon}
                    onClick={() => props.onChange([...withListItem(items, item, false)])}
                  />
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            <Input
              size="sm"
              value={draft}
              aria-label={gt`New item`}
              placeholder={gt`Add item`}
              spellCheck={false}
              onChange={(event) => setDraft(event.target.value)}
            />
            <OmpIconButton
              type="submit"
              label={gt`Add item`}
              icon={PlusIcon}
              disabled={draft.trim() === ""}
            />
          </form>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function JsonEditor(props: { readonly setting: OmpSetting; readonly onChange: Change }) {
  const gt = useGT();
  const isList = props.setting.type === "array";
  const current = JSON.stringify(props.setting.value ?? (isList ? [] : {}), null, 2);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? current;
  const parsed = isList ? parseListJson(text) : parseJsonRecord(text);
  const count = isList
    ? asStringList(props.setting.value).length
    : Object.keys(asRecord(props.setting.value)).length;
  return (
    <Popover onOpenChange={() => setDraft(null)}>
      <PopoverTrigger
        render={
          <Button
            size="xs"
            variant="outline"
            aria-label={gt`Edit ${{ name: settingLabel(props.setting.key) }}`}
          />
        }
      >
        <BracesIcon />
        {count}
      </PopoverTrigger>
      <PopoverPopup width="lg" align="end">
        <div className="grid gap-2">
          <Textarea
            size="sm"
            rows={10}
            spellCheck={false}
            aria-label="JSON"
            aria-invalid={!parsed.ok || undefined}
            value={text}
            onChange={(event) => setDraft(event.target.value)}
          />
          {parsed.ok ? null : (
            <p className="text-xs text-destructive-foreground">{parsed.reason}</p>
          )}
          <div className="flex justify-end">
            <Button
              size="xs"
              disabled={!parsed.ok || draft === null}
              onClick={() => {
                if (parsed.ok) {
                  props.onChange(parsed.value as OmpSettingValue);
                  setDraft(null);
                }
              }}
            >
              {gt`Save`}
            </Button>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function parseListJson(text: string) {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value)
      ? ({ ok: true, value } as const)
      : ({ ok: false, reason: "Must be a JSON array." } as const);
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Not valid JSON.",
    } as const;
  }
}

/** The control that fits a setting's type. Writes go through `onChange`; undefined resets. */
function OmpSettingControl(props: { readonly setting: OmpSetting; readonly onChange: Change }) {
  const gt = useGT();
  const { setting, onChange } = props;
  if (setting.redacted === true) return <SecretField setting={setting} onChange={onChange} />;
  switch (setting.type) {
    case "boolean":
      return (
        <Switch
          size="sm"
          aria-label={settingLabel(setting.key)}
          checked={setting.value === true}
          onCheckedChange={(checked) => onChange(checked)}
        />
      );
    case "enum":
      return (
        <Select
          value={typeof setting.value === "string" ? setting.value : ""}
          onValueChange={(next) => {
            if (typeof next === "string") onChange(next);
          }}
        >
          <SelectTrigger size="sm" aria-label={settingLabel(setting.key)} className="w-44">
            <SelectValue>
              {typeof setting.value === "string" ? setting.value : gt`Not set`}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {(setting.options ?? []).map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      );
    case "number":
      return <CommittedInput setting={setting} numeric onChange={onChange} />;
    case "string":
      return <CommittedInput setting={setting} numeric={false} onChange={onChange} />;
    case "array":
      return Array.isArray(setting.value) && setting.value.every((i) => typeof i === "string") ? (
        <ListEditor setting={setting} onChange={onChange} />
      ) : (
        <JsonEditor setting={setting} onChange={onChange} />
      );
    case "record":
      return <JsonEditor setting={setting} onChange={onChange} />;
  }
}

/** A settings row: name, info icon, control, and a reset icon while the value differs from omp's default. */
export function OmpSettingRow(props: {
  readonly setting: OmpSetting;
  readonly onChange: Change;
  readonly dimmed?: boolean;
}) {
  const gt = useGT();
  const { setting } = props;
  return (
    <OmpRow
      label={
        <>
          {settingLabel(setting.key)}
          {setting.modified === true ? (
            <span
              aria-label={gt`Modified`}
              role="img"
              className="ms-1.5 inline-block size-1.5 rounded-full bg-primary align-middle"
            />
          ) : null}
        </>
      }
      info={
        <>
          {setting.description}
          <span className="mt-1 block font-mono text-2xs opacity-70">{setting.key}</span>
        </>
      }
      dimmed={props.dimmed ?? false}
      control={
        <>
          {setting.modified === true ? (
            <OmpIconButton
              label={gt`Reset to default`}
              icon={RotateCcwIcon}
              onClick={() => props.onChange(undefined)}
            />
          ) : null}
          <OmpSettingControl setting={setting} onChange={props.onChange} />
        </>
      }
    />
  );
}
