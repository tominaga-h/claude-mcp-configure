import { Fragment } from "react";
import { jsonTokens, type JsonToken } from "@/core/view";

/** 背景はライトでもダークでも暗いので、色は外観によらず固定にする。 */
const TOKEN_COLOR: Record<JsonToken["kind"], string> = {
  key: "text-sky-300",
  string: "text-lime-300",
  literal: "text-amber-300",
  punctuation: "text-zinc-300",
};

export function JsonPreview({ fileName, lines }: { fileName: string; lines: readonly string[] }) {
  return (
    <figure className="overflow-hidden rounded-2xl bg-[#1c212d] text-zinc-100 dark:ring-1 dark:ring-white/10">
      <figcaption className="flex items-baseline gap-3 px-4 pt-3.5 text-[13px]">
        <span className="font-medium">プレビュー</span>
        <span className="text-zinc-400">{fileName}</span>
      </figcaption>
      <pre className="overflow-x-auto px-4 pt-2 pb-4 font-mono text-[13px] leading-6">
        <code className="grid w-max grid-cols-[auto_1fr] gap-x-3">
          {lines.map((line, index) => (
            <Fragment key={index}>
              <span className="border-r border-white/10 pr-3 text-right text-zinc-500 select-none" aria-hidden>
                {index + 1}
              </span>
              <span>
                {jsonTokens(line).map((token, at) => (
                  <span key={at} className={TOKEN_COLOR[token.kind]}>
                    {token.text}
                  </span>
                ))}
              </span>
            </Fragment>
          ))}
        </code>
      </pre>
    </figure>
  );
}
