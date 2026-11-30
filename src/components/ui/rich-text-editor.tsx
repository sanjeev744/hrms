"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import "react-quill/dist/quill.snow.css";

const ReactQuill = dynamic(() => import("react-quill"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-[240px] items-center justify-center rounded-lg border border-slate-200 bg-white">
      <Spinner />
    </div>
  ),
});

const TOOLBAR = [
  [{ header: [1, 2, 3, false] }],
  ["bold", "italic", "underline", "strike"],
  [{ align: [] }],
  [{ list: "ordered" }, { list: "bullet" }],
  [{ indent: "-1" }, { indent: "+1" }],
  ["blockquote"],
  [{ color: [] }, { background: [] }],
  ["link"],
  ["clean"],
];

export function RichTextEditor({
  value,
  onChange,
  placeholder,
  disabled,
  className,
  minHeight = 280,
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  minHeight?: number;
}) {
  const modules = useMemo(
    () => ({
      toolbar: disabled ? false : TOOLBAR,
      clipboard: { matchVisual: false },
    }),
    [disabled]
  );

  const formats = useMemo(
    () => [
      "header",
      "bold",
      "italic",
      "underline",
      "strike",
      "align",
      "list",
      "bullet",
      "indent",
      "blockquote",
      "color",
      "background",
      "link",
    ],
    []
  );

  return (
    <div
      className={cn(
        "rich-text-editor overflow-hidden rounded-lg border border-slate-200 bg-white",
        disabled && "opacity-70",
        className
      )}
      style={{ ["--rte-min-height" as string]: `${minHeight}px` }}
    >
      <ReactQuill
        theme="snow"
        value={value}
        onChange={(html) => onChange(html)}
        modules={modules}
        formats={formats}
        placeholder={placeholder || "Write document content…"}
        readOnly={disabled}
      />
    </div>
  );
}
