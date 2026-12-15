import type { APIRoute } from "astro";
import Mux from "@mux/mux-node";
import { requireInstructor } from "@/lib/auth";

const mux = new Mux({
  tokenId: import.meta.env.MUX_TOKEN_ID,
  tokenSecret: import.meta.env.MUX_TOKEN_SECRET,
});

// Creates a Mux direct-upload URL on demand, when the instructor picks a video,
// rather than on every load of the lessons page.
export const POST: APIRoute = async ({ url, locals }) => {
  const auth = await requireInstructor(locals);
  if (!auth.ok) return auth.response;

  try {
    const upload = await mux.video.uploads.create({
      new_asset_settings: {
        playback_policy: ["public"],
        video_quality: "basic",
      },
      // Only this site's pages may PUT the file to the upload URL.
      cors_origin: url.origin,
    });

    return new Response(JSON.stringify({ id: upload.id, url: upload.url }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("Mux upload creation failed:", err);
    return new Response(JSON.stringify({ error: "Could not start video upload" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
