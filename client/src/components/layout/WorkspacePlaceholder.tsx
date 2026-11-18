import type { ReactNode } from "react";

type Props = {
  title: string;
  description: string;
  children: ReactNode;
  assistant?: boolean;
};

export function WorkspacePlaceholder({
  title,
  description,
  children,
  assistant = false,
}: Props) {
  return (
    <section
      aria-label={title}
      className={`flex h-full min-h-0 flex-col ${assistant ? "bg-panel p-[18px]" : "bg-white"}`}
    >
      <header
        className={`shrink-0 ${assistant ? "" : "border-b border-line px-5 py-[18px]"}`}
      >
        <h1
          className={`${title === "Smart indbakke" ? "text-[24px] leading-[31px]" : "text-[21px] leading-[29px]"} font-semibold`}
        >
          {title}
        </h1>
        <p className="mt-[10px] text-[11px] leading-4 text-muted">
          {description}
        </p>
      </header>
      <div className={`shrink-0 ${assistant ? "mt-5" : "p-5"}`}>
        <div className="rounded-[14px] border border-dashed border-line bg-panel p-5 text-[12px] leading-5 text-muted">
          {children}
        </div>
      </div>
    </section>
  );
}
