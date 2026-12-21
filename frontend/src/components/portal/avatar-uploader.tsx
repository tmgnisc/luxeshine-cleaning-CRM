"use client";

import { PersonAvatar } from "@/components/shared/person-avatar";
import { http, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { Camera, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

const MAX_BYTES = 2 * 1024 * 1024; // keep in step with the API's 2 MB avatar limit

/**
 * Click-to-change profile photo. Uploads the chosen image straight away to
 * `auth/me` (stored on the server's public disk, URL kept in the DB) and
 * refreshes the signed-in user so the new picture shows everywhere.
 */
export function AvatarUploader({ className }: { className?: string }) {
  const { user, refresh } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const onPick = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("That image is larger than 2 MB. Please pick a smaller one.");
      return;
    }

    const localUrl = URL.createObjectURL(file);
    setPreview(localUrl);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("_method", "PUT");
      fd.append("name", user?.name ?? "");
      if (user?.phone) fd.append("phone", user.phone);
      fd.append("avatar", file);
      await http.post("auth/me", fd);
      await refresh();
      toast.success("Profile photo updated.");
    } catch (e) {
      setPreview(null);
      toast.error(e instanceof ApiError ? e.message : "Could not upload the photo.");
    } finally {
      setUploading(false);
      URL.revokeObjectURL(localUrl);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <button
      type="button"
      onClick={() => inputRef.current?.click()}
      disabled={uploading}
      aria-label="Change profile photo"
      className={cn("group relative shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary", className)}
    >
      <PersonAvatar name={user?.name} src={preview ?? user?.avatar_url} className="h-16 w-16 text-xl" />
      <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
        {uploading ? <Loader2 className="h-5 w-5 animate-spin text-white" /> : <Camera className="h-5 w-5 text-white" />}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
      />
    </button>
  );
}
