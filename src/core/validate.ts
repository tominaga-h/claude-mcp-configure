import { isRemoteForm, type FormConfig, type KeyValueRow } from "./form";

/** フィールドごとのエラー（F-24）。無いフィールドは問題なし。 */
export type FieldErrors = {
  name?: string;
  command?: string;
  url?: string;
  /** env / headers の行ごとのキーのエラー。添字は行の位置。 */
  keys?: Readonly<Record<number, string>>;
};

/**
 * 保存を止める入力チェック（F-24）。otherNames は、同じファイル・同じスコープにあるほかのサーバーの名前。
 * 空白だけの値は空として扱う。
 */
export function validateServer(
  name: string,
  config: FormConfig,
  otherNames: ReadonlySet<string>,
): FieldErrors {
  const errors: FieldErrors = {};
  const nameError = validateName(name, otherNames);
  if (nameError) errors.name = nameError;
  return { ...errors, ...validateConfig(config) };
}

/** 名前の入力チェック。otherNames は、同じ場所にあるほかのサーバーの名前。問題が無ければ undefined。 */
export function validateName(name: string, otherNames: ReadonlySet<string>): string | undefined {
  if (isBlank(name)) return "名前を入力してください";
  if (otherNames.has(name)) return "同じ名前のサーバーがあります";
  return undefined;
}

/** 名前を除いた、設定本体の入力チェック。 */
export function validateConfig(config: FormConfig): FieldErrors {
  const errors: FieldErrors = {};
  let rows: readonly KeyValueRow[] | undefined;
  if (isRemoteForm(config)) {
    if (isBlank(config.url)) errors.url = "url を入力してください";
    else if (!isHttpUrl(config.url)) errors.url = "http:// か https:// で始まる URL を入力してください";
    rows = config.headers;
  } else {
    if (isBlank(config.command)) errors.command = "command を入力してください";
    rows = config.env;
  }
  const keys = keyErrors(rows ?? []);
  if (Object.keys(keys).length > 0) errors.keys = keys;
  return errors;
}

export function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** 空のキーと、前の行と同じキーにエラーを付ける。 */
function keyErrors(rows: readonly KeyValueRow[]): Record<number, string> {
  const errors: Record<number, string> = {};
  const seen = new Set<string>();
  rows.forEach(({ key }, index) => {
    if (isBlank(key)) errors[index] = "キーを入力してください";
    else if (seen.has(key)) errors[index] = "同じキーがあります";
    seen.add(key);
  });
  return errors;
}

function isHttpUrl(text: string): boolean {
  if (!/^https?:\/\//i.test(text)) return false;
  try {
    new URL(text);
    return true;
  } catch {
    return false;
  }
}

function isBlank(text: string): boolean {
  return text.trim() === "";
}
