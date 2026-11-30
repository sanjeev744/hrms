"use client";

import { useCallback, useId, useRef, useState, type DragEvent, type ChangeEvent } from "react";
import { ImagePlus, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const ACCEPT = "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp";
const ACCEPT_MIME = ["image/png", "image/jpeg", "image/webp", "image/jpg"];

function isImageFile(file: File) {
  if (ACCEPT_MIME.includes(file.type)) return true;
  return /\.(png|jpe?g|webp)$/i.test(file.name);
}

export function ImageDropzone({
  label,
  hint,
  previewUrl,
  onFile,
  onClear,
  rounded = "md",
  className,
}: {
  label: string;
  hint?: string;
  previewUrl?: string | null;
  onFile: (file: File) => void;
  onClear?: () => void;
  rounded?: "md" | "full";
  className?: string;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const applyFile = useCallback(
    (file: File | null | undefined) => {
      setLocalError(null);
      if (!file) return;
      if (!isImageFile(file)) {
        setLocalError("Use PNG, JPG, or WEBP image only");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setLocalError("Image must be under 5 MB");
        return;
      }
      onFile(file);
    },
    [onFile]
  );

  function onInputChange(e: ChangeEvent<HTMLInputElement>) {
    applyFile(e.target.files?.[0]);
    e.target.value = "";
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    applyFile(e.dataTransfer.files?.[0]);
  }

  function onDragOver(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(true);
  }

  function onDragLeave(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="text-sm font-medium text-slate-700">{label}</div>
      <label
        htmlFor={inputId}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        className={cn(
          "relative flex min-h-[140px] cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed px-3 py-4 text-center transition-colors",
          rounded === "full" ? "rounded-2xl" : "rounded-xl",
          dragging
            ? "border-teal-600 bg-teal-50"
            : "border-slate-300 bg-white hover:border-teal-500 hover:bg-slate-50"
        )}
      >
        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={onInputChange}
        />

        {previewUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt={label}
              className={cn(
                "max-h-24 w-auto max-w-full object-contain",
                rounded === "full" ? "h-24 w-24 rounded-full border border-slate-200 bg-white p-1" : ""
              )}
            />
            <span className="text-xs text-slate-500">Drop a new image to replace, or click to browse</span>
          </>
        ) : (
          <>
            <span
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-full",
                dragging ? "bg-teal-100 text-teal-700" : "bg-slate-100 text-slate-500"
              )}
            >
              {dragging ? <Upload className="h-5 w-5" /> : <ImagePlus className="h-5 w-5" />}
            </span>
            <span className="text-sm font-medium text-slate-700">
              {dragging ? "Drop image here" : "Drag & drop image here"}
            </span>
            <span className="text-xs text-slate-500">
              {hint || "PNG, JPG, or WEBP · click to browse"}
            </span>
          </>
        )}
      </label>

      {localError ? <p className="text-xs text-rose-600">{localError}</p> : null}

      {previewUrl && onClear ? (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setLocalError(null);
            onClear();
            if (inputRef.current) inputRef.current.value = "";
          }}
        >
          <Trash2 className="mr-1 h-3.5 w-3.5" />
          Remove
        </Button>
      ) : null}
    </div>
  );
}
