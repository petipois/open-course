# OpenCourse – Self-Hosted Single-Course Platform

**OpenCourse** is a lightweight, open-source platform that lets content creators **build, host, and sell a single course**. Optimized for hackathons or small creators, it provides a minimal, self-hosted alternative to platforms like Teachable.

**Tagline:** Build, host, and sell your own course.

---

## Features

### Instructor
- Login via **Clerk**; the account whose email matches `INSTRUCTOR_EMAIL` is the instructor
- Create the course: title, description, thumbnail, price
- Add lessons with a title, description, lesson number and a video, hosted on **Mux** (default) or **Appwrite Videos** (see [Video hosting](#video-hosting-mux-or-appwrite-videos))
- Edit or delete lessons; lessons are shown in lesson-number order
- Preview the course as a student sees it at `/course` (no payment needed)

### Student
- Login via **Clerk**
- Pay for the course via **Stripe Checkout**
- Access all lessons once Stripe confirms the payment (by webhook, or checked with Stripe when they come back)
- Track progress:
  - Mark lessons complete ✅ (completed lessons are highlighted in the sidebar)
  - Progress bar and lesson checklist on `/profile`

### Self-Hosted & Open-Source
- Single-course deployment → simple & easy to demo
- Minimal setup: Astro (server-rendered, Node), Appwrite DB, Clerk auth, Mux or Appwrite Videos, Stripe payments

---

## Tech Stack

| Layer              | Technology                                  |
|--------------------|---------------------------------------------|
| Frontend / server  | Astro (SSR, Node standalone) + Tailwind CSS |
| Authentication     | Clerk                                       |
| Database / Storage | Appwrite (server SDK, `node-appwrite`)      |
| Video Hosting      | Mux (default) or Appwrite Videos            |
| Payments           | Stripe                                      |

---

## Getting Started

### 1. Clone and install

```bash
git clone https://github.com/petipois/open-course.git
cd open-course
npm install
```

### 2. Environment variables

Create a `.env` file in the project root (it is git-ignored):

```bash
# Clerk
PUBLIC_CLERK_PUBLISHABLE_KEY=<your_clerk_publishable_key>
CLERK_SECRET_KEY=<your_clerk_secret_key>

# Appwrite (server-side only; the API key is never sent to the browser)
APPWRITE_ENDPOINT=https://cloud.appwrite.io/v1
APPWRITE_PROJECT_ID=<your_appwrite_project_id>
APPWRITE_API_KEY=<your_appwrite_api_key>
APPWRITE_DATABASE=<your_database_id>
APPWRITE_BUCKET_ID=<your_storage_bucket_id>

# Stripe
STRIPE_SECRET_KEY=<your_stripe_secret_key>
STRIPE_WEBHOOK_SECRET=<your_webhook_signing_secret>
COURSE_CURRENCY=eur            # optional, default "eur"; use a 2-decimal currency (eur, usd, gbp…)

# Video hosting: "mux" (default) or "appwrite"
VIDEO_PROVIDER=mux

# Mux (when VIDEO_PROVIDER=mux)
MUX_TOKEN_ID=<your_mux_token_id>
MUX_TOKEN_SECRET=<your_mux_token_secret>

# Appwrite Videos (when VIDEO_PROVIDER=appwrite)
APPWRITE_VIDEO_BUCKET_ID=<your_video_bucket_id>
APPWRITE_VIDEO_PROFILE_IDS=                 # optional, comma-separated; default: every encoding profile in the project

# App
INSTRUCTOR_EMAIL=<your_email@example.com>   # this Clerk account becomes the instructor (case-insensitive)
PUBLIC_BASE_URL=http://localhost:3000       # optional; used for Stripe return URLs, defaults to the request origin
```

### 3. Appwrite setup

1. Create a database and note its ID (`APPWRITE_DATABASE`).
2. Create the tables below (IDs must match exactly: `courses`, `lessons`, `students`, `progress`).
3. Create a storage bucket for course thumbnails (`APPWRITE_BUCKET_ID`).
4. Create an **API key** with `rows.read`, `rows.write`, `files.read` and `files.write` scopes (`APPWRITE_API_KEY`).
5. **Do not** give the `Any` / `Users` roles create, update or delete permissions on the tables or the bucket. All access goes through the server with the API key. Uploaded thumbnails are given public read on the file itself, so they display without opening the bucket.

To host videos on Appwrite as well, see [Video hosting](#video-hosting-mux-or-appwrite-videos).

### Video hosting: Mux or Appwrite Videos

`VIDEO_PROVIDER` picks where **new** lesson videos go. Each lesson remembers its own provider, so you can switch at any time and older lessons keep playing. (A lesson's `videoID` is the Mux playback ID, or `appwrite:<video ID>` for Appwrite.)

| | Mux (`VIDEO_PROVIDER=mux`, default) | Appwrite Videos (`VIDEO_PROVIDER=appwrite`) |
|---|---|---|
| Accounts | Appwrite + Mux | Appwrite only |
| Upload | Straight from the browser to Mux | Through this server to a private Appwrite bucket, in 5 MB chunks |
| Lesson saved when | Mux has created the asset (seconds) | The first rendition has finished encoding (usually seconds to a few minutes; the form waits up to 5 minutes, then asks you to click Save again) |
| Player | Mux Player | `<video>` with hls.js (native HLS on Safari) |
| Deleting a lesson | Leaves the asset in Mux | Also deletes the Appwrite video and its source file |
| Who can watch | Anyone with the playback ID | Anyone with the stream URL |

In both cases the video's ID is only shown on the course page, which needs a paid account, but the stream itself is not locked to a user.

**Setting up Appwrite Videos**

Appwrite Videos is new. It needs an Appwrite version that has Videos: Appwrite Cloud, or a self-hosted release that includes it.

1. Create a second storage bucket for lesson videos (`APPWRITE_VIDEO_BUCKET_ID`). Give it no role permissions, set its maximum file size to your largest lesson, and allow video extensions (`mp4`, `mov`, `webm`, `mkv`) or leave extensions open. Plan limits on Cloud can cap the file size.
2. In the Console, open **Videos > Encoding profiles** and create at least one profile. The presets are fine; for lectures and screen recordings, 360p and 720p are plenty. New projects have no profiles. Every profile is used unless you list the ones you want in `APPWRITE_VIDEO_PROFILE_IDS`.
3. Add these scopes to the API key: `videos.read`, `videos.write` and `project.videos.profiles.read`. You don't need the profiles scope if you set `APPWRITE_VIDEO_PROFILE_IDS`.
4. Set `VIDEO_PROVIDER=appwrite` and restart.

Limits to know about: Appwrite allows 10 new videos per project per hour, and 10 rendition creates per video per hour. When you hit the limit, the lessons page says to try again later. Videos are encoded as H.264 CMAF, and lessons have no poster image.

### 4. Stripe setup

Point a webhook at `<your-site>/api/stripe-webhook` and subscribe it to at least `checkout.session.completed`. Put its signing secret in `STRIPE_WEBHOOK_SECRET`. For local testing:

```bash
stripe listen --forward-to localhost:3000/api/stripe-webhook
```

**If the webhook is late or never arrives**, students aren't locked out:
- Stripe sends the student back to `/course?session_id=…`. If they aren't marked as paid yet, the server looks that session up with Stripe and unlocks the course if it's paid and belongs to them.
- Before showing the checkout page or creating a new payment, the server asks Stripe for any earlier paid session for this student, so nobody is charged twice.
- If saving a payment fails, the webhook returns an error, so Stripe retries it (for up to 3 days in live mode).

### 5. Run

```bash
npm run dev        # http://localhost:3000
npm run build && npm run preview
```

The server listens on port 3000 on all interfaces (`server` in `astro.config.mjs`). In production run the built server with `node dist/server/entry.mjs`; set `PORT`/`HOST` to override.

---

## Appwrite Tables

**courses**

| Column          | Type         | Notes                    |
|-----------------|--------------|--------------------------|
| title           | string       |                          |
| description     | string       |                          |
| lessons[]       | relationship |                          |
| students[]      | relationship |                          |
| cost            | integer      | in cents (999 = 9.99)    |
| thumbnail       | string       | public file URL          |
| creatorID       | string       | Clerk user ID            |
| stripeProductId | string       |                          |
| stripePriceId   | string       |                          |

**lessons**

| Column      | Type         | Notes                  |
|-------------|--------------|------------------------|
| title       | string       |                        |
| description | string       |                        |
| courseID    | relationship |                        |
| order       | integer      | lesson number          |
| videoID     | string       | Mux playback ID, or `appwrite:<video ID>` |
| creatorID   | string       |                        |

**students**

| Column         | Type         | Notes                                        |
|----------------|--------------|----------------------------------------------|
| email          | string       |                                              |
| name           | string       |                                              |
| courses[]      | relationship |                                              |
| transaction_id | string       | Stripe PaymentIntent ID; set = has paid      |
| userID         | string       | Clerk user ID                                |
| paymentDate    | datetime     |                                              |

**creators**

| Column      | Type    |
|-------------|---------|
| email       | string  |
| credits     | integer |
| creatorName | string  |

**progress** (one row per completed lesson per user)

| Column             | Type     |
|--------------------|----------|
| userID             | string   |
| lessonID           | string   |
| courseID           | string   |
| completed          | boolean  |
| completedAt        | datetime |
| progressPercentage | double   |

---

## API Routes

All routes are `POST` and live in `src/pages/api/`. Every route except the Stripe webhook requires a signed-in Clerk user; user IDs are always taken from the session, never from the form.

| Route                  | Who            | Purpose                                                              |
|------------------------|----------------|----------------------------------------------------------------------|
| `/api/create-course`   | Instructor     | Create the course plus its Stripe product and price                  |
| `/api/upload`          | Instructor     | Upload the course thumbnail to Appwrite storage                      |
| `/api/mux-upload`      | Instructor     | Get a one-time Mux direct-upload URL for a lesson video              |
| `/api/video-upload`    | Instructor     | Store one 5 MB chunk of a lesson video in Appwrite (`VIDEO_PROVIDER=appwrite`) |
| `/api/add-lesson`      | Instructor     | Add a lesson once its video is ready (Mux asset created / Appwrite rendition encoded) |
| `/api/update-lesson`   | Instructor     | Update a lesson's title, description and number                      |
| `/api/delete-lesson`   | Instructor     | Delete a lesson (and its Appwrite video, if it has one)              |
| `/api/mark-complete`   | Paid student / instructor | Mark a lesson complete for the signed-in user            |
| `/api/stripe-checkout` | Signed-in user | Create a Stripe Checkout session and redirect to it                  |
| `/api/stripe-webhook`  | Stripe         | Verify the signature; on `checkout.session.completed` mark the student as paid (returns an error if saving fails, so Stripe retries) |

---

## User Flow

```
                 +------------------+
                 |  Login via Clerk |
                 +------------------+
                          |
                          v
             +---------------------------+
             | Email = INSTRUCTOR_EMAIL? |
             +---------------------------+
              | Yes                    | No
              v                        v
  +----------------------+   +----------------------+
  | Instructor dashboard |   | /course              |
  | - Create course      |   | - Registered as a    |
  | - Add/edit lessons   |   |   student            |
  | - Preview /course    |   | - Paid?              |
  +----------------------+   +----------------------+
                               | No           | Yes
                               v              v
                      +---------------+  +-----------------------+
                      | /checkout     |  | All lessons unlocked  |
                      | Stripe pays → |  | - Mark complete       |
                      | webhook marks |  | - Completed lessons   |
                      | student paid  |  |   highlighted         |
                      +---------------+  | - Progress on /profile|
                                         +-----------------------+
```

---

## Project Structure

```
astro.config.mjs        # SSR, Node adapter, dev server on :3000
src/
  middleware.ts         # Clerk; redirects to sign-in on /instructor and /profile
  lib/
    appwrite.ts         # Appwrite server client + data helpers
    auth.ts             # requireUser / requireInstructor guards for API routes
    helper.ts           # instructor check, user email, ensureStudent
    payments.ts         # Stripe client; records payments and checks them with Stripe
    video.ts            # VIDEO_PROVIDER, lesson video IDs, Appwrite stream URLs
    appwrite-videos.ts  # Appwrite Videos: chunked upload, encoding, delete
  pages/
    index.astro         # landing page (Hero, HowItWorks, Features)
    login.astro         # Clerk sign-in
    course.astro        # course player (paid students + instructor)
    checkout.astro      # buy the course
    profile.astro       # student progress
    instructor/
      index.astro       # create the course
      lessons.astro     # list + add lessons (Mux or Appwrite upload)
      [id].astro        # edit / delete a lesson
    api/                # see "API Routes"
  components/
    Hero.astro, HowItWorks.astro, Features.astro, FeatureCard.astro, StepCard.astro
    Navbar.astro, Footer.astro
    LessonList.astro    # lesson sidebar
    LessonPlayer.astro  # Mux player or hls.js (Appwrite) + mark complete
    starwind/           # Starwind UI components
  layouts/
    DefaultLayout.astro, MainLayout.astro
```

## Customizing the Landing Page

`src/pages/index.astro` is built from the `Hero`, `HowItWorks` and `Features` components. Edit those, or rewrite `index.astro` to fit your style.

## Working with AI coding agents

[AGENTS.md](AGENTS.md) gives coding agents such as Claude Code, Cursor and Codex the commands, setup steps and security rules for this project. `CLAUDE.md` points Claude Code to it.

## License

[MIT](LICENSE)
