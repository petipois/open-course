import type { APIRoute } from "astro";
import { requireInstructor } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { videoProvider } from "@/lib/video";
import { VIDEO_CHUNK_SIZE, VideoError, isValidId, uploadVideoChunk } from "@/lib/appwrite-videos";

// Receives one chunk of a lesson video (VIDEO_PROVIDER=appwrite) and stores it in the
// private video bucket. The body is the raw chunk; headers say where it belongs:
//   X-Upload-Start  byte offset of this chunk (a multiple of 5 MB)
//   X-Upload-Total  size of the whole file in bytes
//   X-Upload-Name   the file's name
//   X-Upload-File   the file ID the first chunk returned (every chunk after the first)
export const POST: APIRoute = async ({ request, locals }) => {
  const auth = await requireInstructor(locals);
  if (!auth.ok) return auth.response;

  if (videoProvider() !== "appwrite") {
    return jsonError(404, "not_enabled", "Appwrite video uploads are not enabled (VIDEO_PROVIDER is not appwrite)");
  }

  const start = Number(request.headers.get("x-upload-start"));
  const total = Number(request.headers.get("x-upload-total"));
  const fileId = request.headers.get("x-upload-file")?.trim() || null;
  const name = (decodeURIComponent(request.headers.get("x-upload-name") ?? "") || "lesson-video")
    .replace(/[\\/\u0000-\u001f]/g, "_")
    .slice(0, 200);

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(total) || start < 0 || total <= 0 || start >= total) {
    return jsonError(400, "bad_chunk", "Invalid upload range");
  }
  if (start % VIDEO_CHUNK_SIZE !== 0) {
    return jsonError(400, "bad_chunk", "Chunks must start on a 5 MB boundary");
  }
  if ((start === 0) !== (fileId === null)) {
    return jsonError(400, "bad_chunk", start === 0 ? "The first chunk starts a new file" : "Missing file ID for this chunk");
  }
  if (fileId !== null && !isValidId(fileId)) {
    return jsonError(400, "bad_chunk", "Invalid file ID");
  }

  let chunk: ArrayBuffer;
  try {
    chunk = await request.arrayBuffer();
  } catch {
    return jsonError(400, "bad_chunk", "Could not read the uploaded chunk");
  }
  const expected = Math.min(VIDEO_CHUNK_SIZE, total - start);
  if (chunk.byteLength !== expected) {
    return jsonError(400, "bad_chunk", `Expected ${expected} bytes in this chunk, got ${chunk.byteLength}`);
  }

  try {
    const result = await uploadVideoChunk({ fileId, name, start, total, chunk });
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    if (err instanceof VideoError) return jsonError(err.status, err.code, err.message);
    console.error("Appwrite video upload failed:", err);
    return jsonError(500, "server_error", "Could not upload the video; please try again");
  }
};
