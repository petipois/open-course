// Appwrite Videos: lesson video uploads and encoding, used when VIDEO_PROVIDER=appwrite.
// Server-only, like src/lib/appwrite.ts: everything goes through the API key.
//
// Flow: the instructor's browser sends the file to /api/video-upload in 5 MB chunks, which
// this module forwards to a private Storage bucket. When the lesson is saved, the video is
// created from that file (with the same ID) and encoded once per encoding profile. The
// lesson is saved once at least one rendition can stream.
import { AppwriteException, ID, Permission, Project, Query, Role, Videos, VideoOutput } from "node-appwrite";
import { client, storage } from "@/lib/appwrite";

const ENDPOINT = (import.meta.env.APPWRITE_ENDPOINT ?? "").replace(/\/+$/, "");
const PROJECT_ID = import.meta.env.APPWRITE_PROJECT_ID ?? "";
const VIDEO_BUCKET = import.meta.env.APPWRITE_VIDEO_BUCKET_ID ?? "";

const videos = new Videos(client);
const project = new Project(client);

/** Appwrite's chunk size: every chunk but the last must be exactly this long. */
export const VIDEO_CHUNK_SIZE = 5 * 1024 * 1024;

/** Storage file IDs and video IDs: up to 36 of a-z, A-Z, 0-9, ".", "-", "_", not starting with a symbol. */
export function isValidId(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(value);
}

/** An error the lessons page can show as is. `code` matches the ones /api/add-lesson returns. */
export class VideoError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

function requireBucket() {
  if (!VIDEO_BUCKET) {
    throw new VideoError(500, "not_configured", "Video uploads are not set up: APPWRITE_VIDEO_BUCKET_ID is missing");
  }
}

/** Turns Appwrite's rate-limit error into one the page explains; rethrows anything else. */
function rethrow(err: unknown): never {
  if (err instanceof AppwriteException && (err.code === 429 || err.type === "general_rate_limit_exceeded")) {
    throw new VideoError(
      429,
      "rate_limited",
      "Appwrite's hourly limit for new videos was reached; try again in an hour",
    );
  }
  throw err;
}

/**
 * Stores one chunk of a lesson video in the private video bucket. The first chunk
 * (start 0) creates the file and returns its new ID; later chunks pass that ID back.
 */
export async function uploadVideoChunk(opts: {
  fileId: string | null;
  name: string;
  start: number;
  total: number;
  chunk: ArrayBuffer;
}): Promise<{ fileId: string; done: boolean }> {
  requireBucket();
  const fileId = opts.fileId ?? ID.unique();
  const end = opts.start + opts.chunk.byteLength - 1;

  const form = new FormData();
  form.append("fileId", fileId);
  form.append("file", new File([opts.chunk], opts.name));

  const headers: Record<string, string> = {
    "X-Appwrite-Project": PROJECT_ID,
    "X-Appwrite-Key": import.meta.env.APPWRITE_API_KEY ?? "",
  };
  // A file that fits in one chunk is a plain upload, as the Appwrite SDKs send it.
  if (!(opts.start === 0 && opts.chunk.byteLength === opts.total)) {
    headers["Content-Range"] = `bytes ${opts.start}-${end}/${opts.total}`;
  }
  if (opts.start > 0) headers["X-Appwrite-ID"] = fileId;

  const res = await fetch(`${ENDPOINT}/storage/buckets/${encodeURIComponent(VIDEO_BUCKET)}/files`, {
    method: "POST",
    headers,
    body: form,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Bucket limits (size, extension) come back as 400 with a readable message.
    const message = data?.message || `Upload failed (error ${res.status})`;
    if (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 403) {
      throw new VideoError(res.status === 404 ? 400 : res.status, "upload_rejected", message);
    }
    throw new AppwriteException(message, res.status, data?.type ?? "", JSON.stringify(data));
  }

  const chunksTotal = typeof data.chunksTotal === "number" ? data.chunksTotal : 1;
  const chunksUploaded = typeof data.chunksUploaded === "number" ? data.chunksUploaded : chunksTotal;
  return { fileId: data.$id ?? fileId, done: chunksUploaded >= chunksTotal };
}

/** Encoding profiles to encode with: APPWRITE_VIDEO_PROFILE_IDS, or every profile in the project. */
async function profileIds(): Promise<string[]> {
  const configured = (import.meta.env.APPWRITE_VIDEO_PROFILE_IDS ?? "")
    .split(",")
    .map((id: string) => id.trim())
    .filter(Boolean);
  if (configured.length > 0) return configured;

  const result = await project.listVideoProfiles({ queries: [Query.limit(100)] });
  // Lowest first, so the first rendition that is ready is the quickest one to encode.
  return result.profiles
    .slice()
    .sort((a, b) => a.height - b.height || a.videoBitRate - b.videoBitRate)
    .map((p) => p.$id);
}

export type VideoState =
  | { state: "ready" }
  | { state: "processing"; progress: number }
  | { state: "failed"; reason: string };

/**
 * Creates the video for an uploaded file and starts encoding it, the first time it is
 * called; afterwards only reports progress. Safe to call on every save attempt: it never
 * repeats a create, which counts against Appwrite's hourly limits.
 */
export async function prepareVideo(fileId: string): Promise<VideoState> {
  requireBucket();
  const videoId = fileId;

  try {
    try {
      await videos.get({ videoId });
    } catch (err) {
      if (!(err instanceof AppwriteException) || err.code !== 404) throw err;
      try {
        await videos.create({
          videoId,
          bucketId: VIDEO_BUCKET,
          fileId,
          // Anyone with the stream URL can watch, as with the public Mux playback IDs this
          // app uses. The URL is only shown to paying students.
          permissions: [Permission.read(Role.any())],
        });
      } catch (createErr) {
        if (createErr instanceof AppwriteException) {
          if (createErr.code === 409) {
            // Created by a parallel request; carry on.
          } else if (createErr.code === 404) {
            throw new VideoError(400, "unknown_upload", "Video upload not found; please upload the video again");
          } else if (createErr.type === "video_not_valid") {
            throw new VideoError(422, "video_failed", "This file is not a video Appwrite can stream; please upload a different file");
          } else {
            throw createErr;
          }
        } else {
          throw createErr;
        }
      }
    }

    let renditions = (
      await videos.listRenditions({
        videoId,
        queries: [Query.equal("output", [VideoOutput.Cmaf]), Query.limit(100)],
      })
    ).renditions;

    if (renditions.length === 0) {
      const profiles = await profileIds();
      if (profiles.length === 0) {
        throw new VideoError(
          500,
          "not_configured",
          "No encoding profiles: create one in the Appwrite Console under Videos > Encoding profiles",
        );
      }
      for (const profileId of profiles) {
        try {
          await videos.createRendition({ videoId, profileId, output: VideoOutput.Cmaf });
        } catch (err) {
          if (!(err instanceof AppwriteException) || err.code !== 409) throw err;
        }
      }
      return { state: "processing", progress: 0 };
    }

    if (renditions.some((r) => r.status === "ready")) return { state: "ready" };

    const active = renditions.filter((r) => ["pending", "started", "ended"].includes(r.status));
    if (active.length > 0) {
      const progress = Math.max(0, ...active.map((r) => r.progress ?? 0));
      return { state: "processing", progress: Math.round(progress) };
    }

    const reasons = [...new Set(renditions.map((r) => r.error).filter(Boolean))];
    return { state: "failed", reason: reasons.join("; ") };
  } catch (err) {
    rethrow(err);
  }
}

/**
 * Removes a lesson's video and its source file. Best effort: a video whose encoding is still
 * running cannot be deleted yet, so it is left (and logged) rather than failing the lesson delete.
 */
export async function deleteVideo(videoId: string) {
  let fileId = videoId;
  let bucketId = VIDEO_BUCKET;
  try {
    const video = await videos.get({ videoId });
    fileId = video.fileId;
    bucketId = video.bucketId;
    await videos.delete({ videoId });
  } catch (err) {
    if (err instanceof AppwriteException && err.code === 404) {
      // Already gone; still try the source file below.
    } else {
      console.error(`Could not delete Appwrite video ${videoId}; delete it in the Console:`, err);
      return;
    }
  }
  if (!bucketId) return;
  try {
    await storage.deleteFile({ bucketId, fileId });
  } catch (err) {
    if (!(err instanceof AppwriteException && err.code === 404)) {
      console.error(`Could not delete the source file of video ${videoId}:`, err);
    }
  }
}
