import type { APIRoute } from "astro";
import { requireInstructor } from "@/lib/auth";
import { updateLesson } from "@/lib/appwrite";
import { jsonError, isNotFound } from "@/lib/http";

export const POST: APIRoute = async ({ request, url, locals }) => {
    const auth = await requireInstructor(locals);
    if (!auth.ok) return auth.response;

    try {
        const formData = await request.formData();
        const lessonID = (formData.get("lessonID") as string | null)?.trim();
        const title = (formData.get("lesson_title") as string | null)?.trim();
        const description = (formData.get("lesson_description") as string | null)?.trim() ?? "";
        const order = parseInt((formData.get("lesson_number") as string | null) || "", 10);

        if (!lessonID) {
            return jsonError(400, "missing_id", "No lesson selected");
        }
        if (!title) {
            return jsonError(400, "missing_fields", "Lesson title is required");
        }
        if (isNaN(order) || order < 1) {
            return jsonError(400, "invalid_order", "Lesson number must be 1 or more");
        }

        try {
            await updateLesson(lessonID, { title, description, order });
        } catch (err) {
            if (isNotFound(err)) {
                return jsonError(404, "not_found", "This lesson no longer exists; it may have been deleted");
            }
            throw err;
        }

        const redirectUrl = new URL(`/instructor/lessons/`, url.origin);
        return Response.redirect(redirectUrl.toString(), 303); // back to the lessons list
    } catch (error) {
        console.error("Error updating lesson:", error);
        return jsonError(500, "server_error", "Could not update the lesson; please try again");
    }
};
