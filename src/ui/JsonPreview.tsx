import { Fragment } from "react";

export function JsonPreview({ fileName, lines }: { fileName: string; lines: readonly string[] }) {
  return (
    <figure className="overflow-hidden rounded-xl bg-zinc-900 text-zinc-100">
      <figcaption className="flex items-baseline gap-3 px-4 pt-3 text-xs">
        <span className="font-medium">プレビュー</span>
        <span className="text-zinc-400">{fileName}</span>
      </figcaption>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-5">
        <code className="grid w-max grid-cols-[auto_1fr] gap-x-4">
          {lines.map((line, index) => (
            <Fragment key={index}>
              <span className="text-right text-zinc-500 select-none" aria-hidden>
                {index + 1}
              </span>
              <span>{line}</span>
            </Fragment>
          ))}
        </code>
      </pre>
    </figure>
  );
}
