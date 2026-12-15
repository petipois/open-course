import type { APIRoute } from "astro";
import { markLessonComplete, getLessonbyID, studentHasPaid } from "@/lib/appwrite";
import { requireUser } from "@/lib/auth";

export const POST: APIRoute = async ({ request, url, locals }) => {
    try {
        const auth = await requireUser(locals);
        if (!auth.ok) return auth.response;

        // Progress is always recorded for the signed-in user; a userID in the form is ignored.
        const user_id = auth.user.id;
        if (!auth.isInstructor && !(await studentHasPaid(user_id))) {
            return new Response(JSON.stringify({ error: "Course not purchased" }), { status: 403 });
        }

        const data = await request.formData();
        const course_id = data.get("courseID") as string;
        const lesson_id = data.get("lessonID") as string;
        if (!lesson_id || !course_id) {
            return new Response(JSON.stringify({ error: "Missing lessonID or courseID" }), { status: 400 });
        }

        const lesson = await getLessonbyID(lesson_id);
        if (!lesson) {
            return new Response(JSON.stringify({ error: "Lesson not found" }), { status: 404 });
        }

        await markLessonComplete(user_id, course_id, lesson_id);
        // Construct absolute URL using the request's origin
        const redirectUrl = new URL(`/course`, url.origin);

        return Response.redirect(redirectUrl.toString(), 303); //reload the lessons page
    } catch (error) {
        console.error(error);
        return new Response(JSON.stringify({ success: false, error: "Failed to mark complete" }), {
            status: 500,
        });
    }
};
