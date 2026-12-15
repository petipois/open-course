import type { APIRoute } from "astro";
import { requireInstructor } from "@/lib/auth";
import { addLesson } from "@/lib/appwrite";
import { jsonError } from "@/lib/http";
import Mux from '@mux/mux-node';
import { appwriteVideoRef, videoProvider } from "@/lib/video";
import { VideoError, isValidId, prepareVideo } from "@/lib/appwrite-videos";

const mux = new Mux({
    tokenId: import.meta.env.MUX_TOKEN_ID,
    tokenSecret: import.meta.env.MUX_TOKEN_SECRET,
});
// Errors are JSON with a `code` the lessons page uses to decide what to do:
// "processing" means the video isn't ready yet (Mux hasn't created the asset, or
// Appwrite is still encoding it) and the save can be retried.
export const POST: APIRoute = async ({ request, url, locals }) => {
    const auth = await requireInstructor(locals);
    if (!auth.ok) return auth.response;

    try {
        const formData = await request.formData();
        const orderValue = parseInt(formData.get("lesson_number") as string || "0", 10);
        const lessonData = {
            title: formData.get('lesson_title') as string,
            description: formData.get('lesson_description') as string,
            courseID: formData.get('course_id') as string,
            order: isNaN(orderValue) ? 0 : orderValue
        };

        const video_asset_id = formData.get('video_asset_id') as string;

        if (!lessonData.title || !lessonData.courseID) {
            return jsonError(400, 'missing_fields', 'Lesson title and course are required');
        }
        if (!video_asset_id) {
            return jsonError(400, 'missing_video', 'Upload a video before saving the lesson');
        }

        if (videoProvider() === 'appwrite') {
            // The form sends the Appwrite Storage file ID; the video gets the same ID.
            if (!isValidId(video_asset_id)) {
                return jsonError(400, 'unknown_upload', 'Video upload not found; please upload the video again');
            }
            let video;
            try {
                video = await prepareVideo(video_asset_id);
            } catch (err) {
                if (err instanceof VideoError) return jsonError(err.status, err.code, err.message);
                throw err;
            }
            if (video.state === 'failed') {
                return jsonError(422, 'video_failed', `Appwrite could not encode this video${video.reason ? `: ${video.reason}` : ''}; please upload a different file`);
            }
            if (video.state === 'processing') {
                return new Response(JSON.stringify({ success: false, code: 'processing', error: 'Video is still processing', progress: video.progress }), {
                    status: 409,
                    headers: { 'Content-Type': 'application/json' },
                });
            }

            await addLesson({ ...lessonData, videoID: appwriteVideoRef(video_asset_id) });
            return Response.redirect(new URL(`/instructor/lessons/`, url.origin).toString(), 303);
        }

        // The form sends the Mux *upload* ID; the asset exists once Mux has received the file.
        let upload;
        try {
            upload = await mux.video.uploads.retrieve(video_asset_id);
        } catch (err: any) {
            if (err?.status === 404) {
                return jsonError(400, 'unknown_upload', 'Video upload not found; please upload the video again');
            }
            throw err;
        }

        if (upload.status === 'errored' || upload.status === 'cancelled' || upload.status === 'timed_out') {
            return jsonError(422, 'upload_failed', `Video upload ${upload.status.replace('_', ' ')}; please upload the video again`);
        }
        if (!upload.asset_id) {
            return jsonError(409, 'processing', 'Video is still processing');
        }

        const asset = await mux.video.assets.retrieve(upload.asset_id);
        if (asset.status === 'errored') {
            const reason = asset.errors?.messages?.join('; ');
            return jsonError(422, 'video_failed', `Mux could not process this video${reason ? `: ${reason}` : ''}; please upload a different file`);
        }

        // A playback ID is assigned when the asset is created, before encoding finishes.
        const playbackId = asset.playback_ids?.[0]?.id;
        if (!playbackId) {
            return jsonError(409, 'processing', 'Video is still processing');
        }

        await addLesson({
            ...lessonData,
            videoID: playbackId
        })

        const redirectUrl = new URL(`/instructor/lessons/`, url.origin);
        return Response.redirect(redirectUrl.toString(), 303); //reload the lessons page


    } catch (error: any) {
        console.error('Error:', error);

        return jsonError(500, 'server_error', 'Could not save the lesson; please try again');
    }
};