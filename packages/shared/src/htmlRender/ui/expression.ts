/**
 * The small expression language of UI kit pages: literals, lists, own-property access, operators
 * and the functions below. Agents write these expressions, so nothing here can reach a global,
 * a prototype or a function that is not listed.
 */
export type UiValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | ReadonlyArray<UiValue>
  | { readonly [key: string]: UiValue };

export type UiLookup = (name: string) => UiValue;

export interface UiExpression {
  readonly names: ReadonlySet<string>;
  readonly evaluate: (lookup: UiLookup) => UiValue;
}

type Evaluate = (lookup: UiLookup) => UiValue;

// oxlint-disable effecttsgo/global-random -- games and simulations run in the page, outside Effect.
const MAX_LIST = 2000;
/** Items one expression may visit, so nested lists cannot freeze the page. */
const MAX_WORK = 1_000_000;
let work = 0;

function spend(items: number) {
  work += items;
  if (work > MAX_WORK) throw new RangeError("Too much to work out at once");
}

const number = (value: UiValue): number =>
  typeof value === "number" ? value : typeof value === "boolean" ? Number(value) : toNumber(value);

function toNumber(value: UiValue): number {
  if (typeof value !== "string" || value.trim() === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const isList = (value: UiValue): value is ReadonlyArray<UiValue> => Array.isArray(value);
const list = (value: UiValue): ReadonlyArray<UiValue> => (isList(value) ? value : []);

export function uiText(value: UiValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "–";
  if (isList(value)) return value.map(uiText).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function member(target: UiValue, key: UiValue): UiValue {
  if (target === null || target === undefined) return undefined;
  if (key === "length" && (typeof target === "string" || isList(target))) return target.length;
  if (typeof target === "string") return typeof key === "number" ? target[key] : undefined;
  if (typeof target !== "object") return undefined;
  const name = String(key);
  return Object.hasOwn(target, name) ? (target as Record<string, UiValue>)[name] : undefined;
}

const pick = (values: ReadonlyArray<UiValue>, key: UiValue) =>
  key === undefined ? values : values.map((value) => member(value, key));

function format(value: UiValue, style: UiValue): string {
  const amount = number(value);
  if (!Number.isFinite(amount)) return "–";
  if (typeof style === "string" && /^[A-Z]{3}$/.test(style)) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: style,
        maximumFractionDigits: Number.isInteger(amount) ? 0 : undefined,
      }).format(amount);
    } catch {
      return String(amount);
    }
  }
  if (style === "bytes") {
    const unit = Math.min(
      6,
      Math.max(0, Math.floor(Math.log(Math.abs(amount) || 1) / Math.log(1024))),
    );
    const size = amount / 1024 ** unit;
    return `${format(size, size < 10 && unit > 0 ? 1 : 0)} ${["B", "KB", "MB", "GB", "TB", "PB", "EB"][unit]}`;
  }
  if (style === "compact") {
    return new Intl.NumberFormat(undefined, {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(amount);
  }
  const digits = style === undefined ? 2 : Math.min(10, Math.max(0, Math.trunc(number(style))));
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: style === undefined ? 0 : digits,
  }).format(amount);
}

function range(args: ReadonlyArray<UiValue>): ReadonlyArray<number> {
  const [from, to] = args.length > 1 ? [number(args[0]), number(args[1])] : [0, number(args[0])];
  const step = args[2] === undefined ? 1 : Math.abs(number(args[2]));
  if (!(step > 0)) return [];
  const count = Math.min(MAX_LIST, Math.max(0, Math.ceil((to - from) / step)));
  return Array.from({ length: count }, (_, index) => from + index * step);
}

const FUNCTIONS: Readonly<Record<string, (...args: ReadonlyArray<UiValue>) => UiValue>> = {
  abs: (value) => Math.abs(number(value)),
  avg: (value, key) => {
    const values = pick(list(value), key);
    return values.length === 0
      ? 0
      : values.reduce<number>((a, b) => a + number(b), 0) / values.length;
  },
  atan: (value) => Math.atan(number(value)),
  ceil: (value) => Math.ceil(number(value)),
  clamp: (value, low, high) => Math.min(number(high), Math.max(number(low), number(value))),
  cos: (value) => Math.cos(number(value)),
  exp: (value) => Math.exp(number(value)),
  floor: (value) => Math.floor(number(value)),
  fmt: format,
  has: (value, entry) =>
    isList(value)
      ? value.includes(entry)
      : typeof value === "string" && value.includes(uiText(entry)),
  join: (value, separator) =>
    list(value)
      .map(uiText)
      .join(separator === undefined ? ", " : uiText(separator)),
  len: (value) => (typeof value === "string" ? value.length : list(value).length),
  log: (value) => Math.log(number(value)),
  log10: (value) => Math.log10(number(value)),
  log2: (value) => Math.log2(number(value)),
  lower: (value) => uiText(value).toLowerCase(),
  max: (...args) => Math.max(...(isList(args[0]) ? pick(args[0], args[1]) : args).map(number)),
  min: (...args) => Math.min(...(isList(args[0]) ? pick(args[0], args[1]) : args).map(number)),
  pct: (value, digits) => `${format(number(value) * 100, digits ?? 0)}%`,
  pow: (base, exponent) => number(base) ** number(exponent),
  // The list with one entry replaced, or with two of them exchanged.
  put: (value, index, entry) => list(value).map((old, at) => (at === index ? entry : old)),
  random: (low, high) =>
    low === undefined
      ? Math.random()
      : number(low) + Math.floor(Math.random() * (number(high) - number(low) + 1)),
  range: (...args) => range(args),
  round: (value, digits) => {
    const scale = 10 ** Math.min(10, Math.max(0, number(digits)));
    return Math.round(number(value) * scale) / scale;
  },
  sign: (value) => Math.sign(number(value)),
  sin: (value) => Math.sin(number(value)),
  slice: (value, from, to) => {
    const end = to === undefined ? undefined : number(to);
    return typeof value === "string"
      ? value.slice(number(from), end)
      : list(value).slice(number(from), end);
  },
  sort: (value, key, order) => {
    const direction = order === "desc" ? -1 : 1;
    const by = (entry: UiValue) => (key === undefined ? entry : member(entry, key));
    return [...list(value)].sort((left, right) => direction * compare(by(left), by(right)));
  },
  sqrt: (value) => Math.sqrt(number(value)),
  sum: (value, key) => pick(list(value), key).reduce<number>((a, b) => a + number(b), 0),
  swap: (value, left, right) =>
    list(value).map((entry, at, all) =>
      at === left ? all[number(right)] : at === right ? all[number(left)] : entry,
    ),
  tan: (value) => Math.tan(number(value)),
  upper: (value) => uiText(value).toUpperCase(),
  where: (value, key, expected) => list(value).filter((entry) => member(entry, key) === expected),
};

/** Functions that take `item => expression`. The arrow exists only here, never as a value. */
const LIST_FUNCTIONS: Readonly<
  Record<string, (items: ReadonlyArray<UiValue>, test: (...args: UiValue[]) => UiValue) => UiValue>
> = {
  count: (items, test) =>
    items.reduce<number>((sum, item, at) => sum + (test(item, at) ? 1 : 0), 0),
  filter: (items, test) => items.filter((item, at) => test(item, at)),
  find: (items, test) => items.find((item, at) => test(item, at)),
  map: (items, change) => items.map((item, at) => change(item, at)),
};

export const UI_FUNCTIONS: ReadonlyArray<string> = [
  ...Object.keys(FUNCTIONS),
  ...Object.keys(LIST_FUNCTIONS),
  "fold",
];

const compare = (left: UiValue, right: UiValue) =>
  typeof left === "number" && typeof right === "number"
    ? left - right
    : uiText(left).localeCompare(uiText(right), undefined, { numeric: true });

const looseEqual = (left: UiValue, right: UiValue) =>
  typeof left === typeof right || left === null || right === null
    ? (left ?? null) === (right ?? null)
    : uiText(left) === uiText(right);

const BINARY: Readonly<
  Record<string, readonly [precedence: number, apply: (left: UiValue, right: UiValue) => UiValue]>
> = {
  "==": [3, looseEqual],
  "===": [3, looseEqual],
  "!=": [3, (left, right) => !looseEqual(left, right)],
  "!==": [3, (left, right) => !looseEqual(left, right)],
  "<": [4, (left, right) => compare(left, right) < 0],
  "<=": [4, (left, right) => compare(left, right) <= 0],
  ">": [4, (left, right) => compare(left, right) > 0],
  ">=": [4, (left, right) => compare(left, right) >= 0],
  "+": [
    5,
    (left, right) =>
      isList(left)
        ? [...left, ...(isList(right) ? right : [right])].slice(0, MAX_LIST)
        : typeof left === "string" || typeof right === "string"
          ? (uiText(left) + uiText(right)).slice(0, 100_000)
          : number(left) + number(right),
  ],
  "-": [
    5,
    (left, right) =>
      isList(left)
        ? left.filter((entry) => !(isList(right) ? right.includes(entry) : entry === right))
        : number(left) - number(right),
  ],
  "*": [6, (left, right) => number(left) * number(right)],
  "/": [6, (left, right) => number(left) / number(right)],
  "%": [6, (left, right) => number(left) % number(right)],
};

const TOKEN =
  /\s*(?:(\d+(?:\.\d+)?|\.\d+)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|([A-Za-z_$][\w$]*)|(===|!==|==|=>|!=|<=|>=|&&|\|\||\?\?|[-+*/%<>!?:.,()[\]{}]))/y;

type Token =
  | { readonly kind: "value"; readonly value: string | number }
  | { readonly kind: "name" | "mark"; readonly value: string };

function tokenize(source: string): ReadonlyArray<Token> {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  const end = source.trimEnd().length;
  while (TOKEN.lastIndex < end) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (match === null)
      throw new SyntaxError(`Unexpected "${source.slice(at).trim().slice(0, 12)}"`);
    const [, digits, quoted, name, mark] = match;
    if (digits !== undefined) tokens.push({ kind: "value", value: Number(digits) });
    else if (quoted !== undefined)
      tokens.push({
        kind: "value",
        value: quoted
          .slice(1, -1)
          .replace(/\\(.)/gs, (_, next: string) => (next === "n" ? "\n" : next)),
      });
    else if (name !== undefined) tokens.push({ kind: "name", value: name });
    else tokens.push({ kind: "mark", value: mark! });
  }
  return tokens;
}

const CONSTANTS: Readonly<Record<string, UiValue>> = {
  true: true,
  false: false,
  null: null,
  pi: Math.PI,
};

/** Compiles an expression, or throws a SyntaxError that names what is wrong. */
export function compileUiExpression(source: string): UiExpression {
  // Text takes `{expression}`, so writers brace a whole attribute too. An object starts with a key.
  const braced = /^\s*\{([\s\S]+)\}\s*$/.exec(source)?.[1];
  if (braced !== undefined && !/^\s*(?:\w+|"[^"]*"|'[^']*')\s*:/.test(braced)) {
    return compileUiExpression(braced);
  }
  const tokens = tokenize(source);
  const names = new Set<string>();
  /** Names of the arrows around the text being read, which are not names of the page. */
  const parameters: string[] = [];
  let at = 0;
  const peek = (value: string) => tokens[at]?.kind === "mark" && tokens[at]!.value === value;
  const take = (value: string) => peek(value) && ++at > 0;
  const expect = (value: string) => {
    if (!take(value))
      throw new SyntaxError(`Expected "${value}" in "${source.trim().slice(0, 60)}"`);
  };
  const listOf = (close: string): Evaluate[] => {
    const entries: Evaluate[] = [];
    while (!take(close)) {
      entries.push(ternary());
      if (!peek(close)) expect(",");
    }
    return entries;
  };

  /** `item => …` or `(item, index) => …`. */
  function arrow(): (lookup: UiLookup, args: ReadonlyArray<UiValue>) => UiValue {
    const own: string[] = [];
    const parameter = () => {
      const token = tokens[at++];
      if (token?.kind !== "name") throw new SyntaxError('Expected "item => expression"');
      own.push(token.value);
    };
    if (take("(")) {
      parameter();
      while (take(",")) parameter();
      expect(")");
    } else parameter();
    expect("=>");
    parameters.push(...own);
    const body = ternary();
    parameters.length -= own.length;
    return (lookup, args) => {
      spend(1);
      return body((name) => {
        const position = own.indexOf(name);
        return position === -1 ? lookup(name) : args[position];
      });
    };
  }

  function primary(): Evaluate {
    const token = tokens[at++];
    if (token === undefined) throw new SyntaxError(`"${source.trim().slice(0, 60)}" is incomplete`);
    if (token.kind === "value") return () => token.value;
    if (token.kind === "name") {
      const name = token.value;
      if (Object.hasOwn(CONSTANTS, name)) return () => CONSTANTS[name];
      if (take("(")) {
        const each = Object.hasOwn(LIST_FUNCTIONS, name) ? LIST_FUNCTIONS[name] : undefined;
        if (each !== undefined || name === "fold") {
          const items = ternary();
          expect(",");
          const start = each === undefined ? ternary() : undefined;
          if (start !== undefined) expect(",");
          const step = arrow();
          expect(")");
          if (each !== undefined)
            return (lookup) => each(list(items(lookup)), (...args) => step(lookup, args));
          return (lookup) =>
            list(items(lookup)).reduce<UiValue>(
              (total, item, index) => step(lookup, [total, item, index]),
              start!(lookup),
            );
        }
        const call = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
        if (call === undefined) throw new SyntaxError(`Unknown function ${name}()`);
        const args = listOf(")");
        return (lookup) => {
          const values = args.map((arg) => arg(lookup));
          for (const value of values) if (isList(value)) spend(value.length);
          const result = call(...values);
          if (isList(result)) spend(result.length);
          return result;
        };
      }
      if (!parameters.includes(name)) names.add(name);
      return (lookup) => lookup(name);
    }
    if (token.value === "(") {
      const inner = ternary();
      expect(")");
      return inner;
    }
    if (token.value === "[") {
      const entries = listOf("]");
      return (lookup) => entries.map((entry) => entry(lookup));
    }
    if (token.value === "{") {
      const entries: Array<readonly [string, Evaluate]> = [];
      while (!take("}")) {
        const key = tokens[at++];
        if (key === undefined || key.kind === "mark") throw new SyntaxError("Expected a key");
        expect(":");
        entries.push([String(key.value), ternary()]);
        if (!peek("}")) expect(",");
      }
      return (lookup) => Object.fromEntries(entries.map(([key, value]) => [key, value(lookup)]));
    }
    throw new SyntaxError(`Unexpected "${token.value}" in "${source.trim().slice(0, 60)}"`);
  }

  function postfix(): Evaluate {
    let target = primary();
    for (;;) {
      const inner = target;
      if (take(".")) {
        const key = tokens[at++];
        if (key?.kind !== "name") throw new SyntaxError('Expected a name after "."');
        target = (lookup) => member(inner(lookup), key.value);
      } else if (take("[")) {
        const key = ternary();
        expect("]");
        target = (lookup) => member(inner(lookup), key(lookup));
      } else return target;
    }
  }

  function unary(): Evaluate {
    if (take("!")) {
      const inner = unary();
      return (lookup) => !inner(lookup);
    }
    if (take("-")) {
      const inner = unary();
      return (lookup) => -number(inner(lookup));
    }
    return postfix();
  }

  function binary(minimum: number): Evaluate {
    let left = unary();
    for (;;) {
      const token = tokens[at];
      if (token?.kind !== "mark") return left;
      const first = left;
      if (token.value === "&&" || token.value === "||" || token.value === "??") {
        const precedence = token.value === "&&" ? 2 : 1;
        if (precedence < minimum) return left;
        at += 1;
        const right = binary(precedence + 1);
        left =
          token.value === "&&"
            ? (lookup) => first(lookup) && right(lookup)
            : token.value === "||"
              ? (lookup) => first(lookup) || right(lookup)
              : (lookup) => first(lookup) ?? right(lookup);
        continue;
      }
      const operator = Object.hasOwn(BINARY, token.value) ? BINARY[token.value] : undefined;
      if (operator === undefined || operator[0] < minimum) return left;
      at += 1;
      const right = binary(operator[0] + 1);
      left = (lookup) => operator[1](first(lookup), right(lookup));
    }
  }

  function ternary(): Evaluate {
    const test = binary(1);
    if (!take("?")) return test;
    const yes = ternary();
    expect(":");
    const no = ternary();
    return (lookup) => (test(lookup) ? yes(lookup) : no(lookup));
  }

  const evaluate = ternary();
  if (at < tokens.length) {
    throw new SyntaxError(`Unexpected "${tokens[at]!.value}" in "${source.trim().slice(0, 60)}"`);
  }
  return { names, evaluate };
}

export type UiTemplatePart = string | { readonly source: string };

/** Splits `Hello {name}` into text and expressions. Braces inside quotes or objects stay whole. */
export function splitUiTemplate(text: string): ReadonlyArray<UiTemplatePart> {
  const parts: UiTemplatePart[] = [];
  let start = 0;
  let from = 0;
  for (;;) {
    const open = text.indexOf("{", from);
    if (open === -1) break;
    let depth = 0;
    let quote = "";
    let close = -1;
    for (let index = open; index < text.length; index++) {
      const char = text[index]!;
      if (quote !== "") {
        if (char === "\\") index += 1;
        else if (char === quote) quote = "";
      } else if (depth > 0 && (char === '"' || char === "'")) quote = char;
      else if (char === "{") depth += 1;
      else if (char === "}" && --depth === 0) {
        close = index;
        break;
      }
    }
    if (close === -1) {
      from = open + 1;
      continue;
    }
    if (open > start) parts.push(text.slice(start, open));
    parts.push({ source: text.slice(open + 1, close) });
    start = from = close + 1;
  }
  if (start < text.length) parts.push(text.slice(start));
  return parts;
}
