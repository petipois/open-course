import type { APIRoute } from "astro";
import { requireInstructor } from "@/lib/auth";
import { deleteLesson, getLessonbyID } from "@/lib/appwrite";
import { parseVideoRef } from "@/lib/video";
import { deleteVideo } from "@/lib/appwrite-videos";
import { jsonError, isNotFound } from "@/lib/http";

export const POST: APIRoute = async ({ request, url, locals }) => {
    const auth = await requireInstructor(locals);
    if (!auth.ok) return auth.response;

    try {
        const formData = await request.formData();
        const lessonID = (formData.get("lessonID") as string | null)?.trim();

        if (!lessonID) {
            return jsonError(400, "missing_id", "No lesson selected");
        }

        // Appwrite videos belong to this app's project, so remove them with the lesson.
        // (Mux assets are left in the Mux dashboard, as before.)
        const lesson = await getLessonbyID(lessonID);
        const video = parseVideoRef(lesson?.videoID as string | undefined);

        try {
            await deleteLesson(lessonID);
        } catch (err) {
            // Already gone (e.g. deleted in another tab): the outcome is what was asked for.
            if (!isNotFound(err)) throw err;
        }

        if (video?.provider === "appwrite") await deleteVideo(video.id);

        const redirectUrl = new URL(`/instructor/lessons/`, url.origin);
        return Response.redirect(redirectUrl.toString(), 303); // back to the lessons list
    } catch (err) {
        console.error("Error deleting lesson:", err);
        return jsonError(500, "server_error", "Could not delete the lesson; please try again");
    }
};
