# AGENTS.md

Guidance for AI coding agents (Claude Code, Cursor, Codex and others) working on OpenCourse. People should start with [README.md](README.md), which has the full setup guide. This file is the short version, plus the rules that keep the app secure.

## What this is

OpenCourse is a self-hosted Astro app for selling **one video course** with **one instructor**.

- The instructor is the Clerk account whose email matches `INSTRUCTOR_EMAIL`.
- Everyone else who signs in is a student.
- Students pay through Stripe Checkout. Once Stripe confirms the payment, they're marked as paid, and that unlocks every lesson.

| Layer | Technology |
|---|---|
| Framework | Astro 5, server-rendered (`output: "server"`), `@astrojs/node` standalone |
| Styles | Tailwind CSS 4, Starwind UI components in `src/components/starwind/` |
| Login | Clerk (`@clerk/astro`) |
| Database and storage | Appwrite, server SDK only (`node-appwrite`) |
| Video | Mux (default) or Appwrite Videos, picked by `VIDEO_PROVIDER` |
| Payments | Stripe |

## Commands

```bash
npm install
npm run dev                      # http://localhost:3000
npm run build                    # output in dist/
npm run preview                  # serve the build
node dist/server/entry.mjs       # production; PORT and HOST override the port
```

**Type check.** `@astrojs/check` is not a dependency. Install it without saving, so `package.json` doesn't change:

```bash
npm i --no-save @astrojs/check typescript
npx astro check
```

If `astro check` fails with `convertToTsx is not a function`, copy the missing `@emnapi/runtime` into place and run it again:

```bash
mkdir -p node_modules/@napi-rs/wasm-runtime/node_modules/@emnapi
cp -r node_modules/@astrojs/astro2tsx/node_modules/@emnapi/runtime node_modules/@napi-rs/wasm-runtime/node_modules/@emnapi/
```

There is no test suite. Run `npm run build` and `npx astro check` after a change. For changes to pages, load them in a browser as well.

## Setting up a new install

When a user asks you to set OpenCourse up:

1. **Environment variables.**
   - Copy the `.env` block from the README into `.env`.
   - Ask the user for each key. Never invent values, and never write real keys anywhere except `.env`.
   - `import.meta.env` values are fixed at build time, so rebuild after changing `.env`.
2. **Appwrite.**
   - Create one database.
   - Create the tables `courses`, `lessons`, `students`, `creators` and `progress`. Their columns are listed under "Appwrite Tables" in the README. Table IDs must match exactly.
   - Create a bucket for thumbnails.
   - Create an API key with `rows.read`, `rows.write`, `files.read` and `files.write`.
   - Give the `Any` and `Users` roles **no** create, update or delete permissions on the tables or buckets.
3. **Appwrite Videos** (only when `VIDEO_PROVIDER=appwrite`).
   - Create a second bucket for videos, with no role permissions.
   - Create at least one encoding profile in the Console.
   - Add `videos.read`, `videos.write` and `project.videos.profiles.read` to the API key.
4. **Stripe.**
   - Create a webhook pointing at `<site>/api/stripe-webhook`, with the `checkout.session.completed` event.
   - Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
   - To test locally: `stripe listen --forward-to localhost:3000/api/stripe-webhook`.
5. **Check it works.**
   - Sign in as the instructor and create the course at `/instructor`.
   - Add a lesson at `/instructor/lessons`.
   - Preview the course at `/course`.

## Where things are

```
src/middleware.ts          Clerk; sends signed-out users on /instructor and /profile to sign in
src/lib/appwrite.ts        Appwrite server client and all data helpers
src/lib/auth.ts            requireUser / requireInstructor for API routes
src/lib/helper.ts          instructor check, user email, ensureStudent
src/lib/payments.ts        Stripe client; records payments and checks them with Stripe
src/lib/http.ts            jsonError(status, code, message), isNotFound
src/lib/video.ts           VIDEO_PROVIDER, lesson video references, Appwrite stream URLs
src/lib/appwrite-videos.ts chunked upload, encoding and delete for Appwrite Videos
src/pages/api/*.ts         POST routes (the full list is in the README)
src/pages/instructor/      create the course, and list, add, edit and delete lessons
src/pages/course.astro     the course player, for paid students and the instructor
src/components/LessonPlayer.astro  Mux Player or hls.js, loaded on demand
```

## Rules

### Security
- **Every API route except `stripe-webhook` must start with `requireUser` or `requireInstructor`** from `src/lib/auth.ts`, and return `auth.response` when `!auth.ok`. Instructor-only actions use `requireInstructor`.
- **Take user IDs and emails from the session**, never from form fields or query strings.
- **The Appwrite API key stays on the server.**
  - Never import `node-appwrite` or `src/lib/appwrite.ts` into client-side scripts.
  - Never give an env var holding a secret a `PUBLIC_` prefix.
- **Course access depends on `students.transaction_id`, which is set only when Stripe confirms a payment.**
  - It's written in two ways, both through `recordPayment` in `src/lib/payments.ts`: by the signed webhook, or by asking Stripe's API directly (the Checkout Session the student came back from, or an earlier paid session found before charging again). Both check `payment_status === "paid"` and that the session's `metadata.userID` is the signed-in user.
  - Don't add another way to mark a student as paid.
  - The webhook must keep verifying the Stripe signature, and must return an error when saving fails, so Stripe retries. Never acknowledge an event it couldn't record.
- **Don't open up Appwrite table or bucket permissions to fix an error.** Send the request through the server instead.
- **Never commit `.env`**, or any file holding keys. `.gitignore` already covers `.env`.

### Conventions
- **API errors that pages read** use `jsonError(status, code, message)`.
  - `code` is machine-readable; `message` is shown to the user.
  - Appwrite 404s are mapped with `isNotFound` to a 404 `not_found`.
- **Successful form posts** redirect with `303`.
- **Lesson video IDs:**
  - Mux lessons store the playback ID.
  - Appwrite lessons store `appwrite:<videoId>`.
  - Use `parseVideoRef` and `appwriteVideoRef` from `src/lib/video.ts`; don't parse these by hand.
- **Money:**
  - Prices are stored in cents (`cost: 999` is 9.99).
  - Currency comes from `COURSE_CURRENCY`, default `eur`, and must be a two-decimal currency.
- **Lesson order** is the `order` column, which starts at 1.
- **Keep the app single-course and single-instructor.** That is a design choice; don't add multi-course or multi-instructor features unless the user asks.
- **Use Starwind components and Tailwind classes** for new UI, to match the existing pages.

### Documentation
- **Update `README.md`** when you change env vars, tables, API routes or setup steps.
- **Update this file** too if what an agent needs to know changes.
