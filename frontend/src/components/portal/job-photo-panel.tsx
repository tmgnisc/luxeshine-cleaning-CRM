"use client";

import { http, ApiError } from "@/lib/api";
import type { JobPhoto, JobPhotoType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ImagePlus, Loader2, X } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";

const MAX_BYTES = 10 * 1024 * 1024; // keep in step with the API's 10 MB limit

/**
 * Before/after photo grid for a job. Staff pick one or more images; they upload
 * straight to the API (stored on the server's public disk) and the parent is
 * asked to refresh. Uploading and removing are disabled once the job is final.
 */
export function JobPhotoPanel({
  bookingId,
  type,
  photos,
  disabled = false,
  onChanged,
}: {
  bookingId: number;
  type: JobPhotoType;
  photos: JobPhoto[];
  disabled?: boolean;
  onChanged: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const label = type === "before" ? "Before photos" : "After photos";

  const onPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const chosen = Array.from(files);

    for (const file of chosen) {
      if (!file.type.startsWith("image/")) {
        toast.error("Please choose image files only.");
        return;
      }
      if (file.size > MAX_BYTES) {
        toast.error(`"${file.name}" is larger than 10 MB.`);
        return;
      }
    }

    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("type", type);
      for (const file of chosen) fd.append("photos[]", file);
      await http.post(`cleaner/jobs/${bookingId}/photos`, fd);
      toast.success(chosen.length > 1 ? "Photos uploaded." : "Photo uploaded.");
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not upload the photos.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async (photo: JobPhoto) => {
    setBusy(true);
    try {
      await http.delete(`cleaner/jobs/${bookingId}/photos/${photo.id}`);
      toast.success("Photo removed.");
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not remove the photo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{label}</p>
        <span className="text-xs text-muted-foreground">{photos.length} photo{photos.length === 1 ? "" : "s"}</span>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {photos.map((photo) => (
          <div key={photo.id} className="group relative aspect-square overflow-hidden rounded-xl border bg-muted">
            <Image src={photo.url} alt={photo.original_name ?? label} fill sizes="120px" className="object-cover" unoptimized />
            {!disabled ? (
              <button
                type="button"
                onClick={() => remove(photo)}
                disabled={busy}
                aria-label="Remove photo"
                className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ))}

        {!disabled ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className={cn(
              "flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed text-muted-foreground transition-colors hover:border-primary hover:text-primary",
              busy && "opacity-60",
            )}
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
            <span className="text-[11px]">Add</span>
          </button>
        ) : null}
      </div>

      {disabled && photos.length === 0 ? (
        <p className="text-xs text-muted-foreground">No {type} photos.</p>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => onPick(e.target.files)}
      />
    </div>
  );
}
