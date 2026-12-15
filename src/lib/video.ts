// Which service hosts lesson videos, and how a lesson's `videoID` says which one it uses.
//
// VIDEO_PROVIDER=mux (default) uploads new lessons to Mux; `videoID` is the Mux playback ID.
// VIDEO_PROVIDER=appwrite uploads them to Appwrite Videos; `videoID` is "appwrite:<video ID>".
// The prefix lets one course mix both, so switching providers never breaks older lessons.
// Mux playback IDs never contain a colon.

export type VideoProvider = "mux" | "appwrite";

const APPWRITE_PREFIX = "appwrite:";

/** The provider new lesson videos are uploaded to. Anything but "appwrite" means Mux. */
export function videoProvider(): VideoProvider {
  const value = (import.meta.env.VIDEO_PROVIDER ?? "").trim().toLowerCase();
  return value === "appwrite" ? "appwrite" : "mux";
}

/** The value stored in a lesson's `videoID` for an Appwrite video. */
export function appwriteVideoRef(videoId: string) {
  return `${APPWRITE_PREFIX}${videoId}`;
}

/** Splits a lesson's stored `videoID` into its provider and that provider's ID. */
export function parseVideoRef(videoID: string | null | undefined): { provider: VideoProvider; id: string } | null {
  const value = (videoID ?? "").trim();
  if (!value) return null;
  if (value.startsWith(APPWRITE_PREFIX)) {
    const id = value.slice(APPWRITE_PREFIX.length);
    return id ? { provider: "appwrite", id } : null;
  }
  return { provider: "mux", id: value };
}

/**
 * The CMAF HLS master manifest for an Appwrite video. Players take it as is: the project ID
 * travels in the URL because players cannot send Appwrite headers.
 */
export function appwriteManifestUrl(videoId: string) {
  const endpoint = (import.meta.env.APPWRITE_ENDPOINT ?? "").replace(/\/+$/, "");
  const project = encodeURIComponent(import.meta.env.APPWRITE_PROJECT_ID ?? "");
  return `${endpoint}/videos/${encodeURIComponent(videoId)}/outputs/cmaf/master.m3u8?project=${project}`;
}
