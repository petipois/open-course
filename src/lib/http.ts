// JSON error responses for API routes called from the instructor pages.
// `code` is machine-readable so the page can decide what to do; `error` is shown to the user.
export function jsonError(status: number, code: string, error: string) {
    return new Response(JSON.stringify({ success: false, code, error }), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

/** True for Appwrite "not found" errors (row deleted or wrong ID). */
export function isNotFound(err: any) {
    return err?.code === 404;
}
