# OpenCourse – Self-Hosted Single-Course Platform

**OpenCourse** is a lightweight, open-source platform that lets content creators **build, host, and sell a single course**. Optimized for hackathons or small creators, it provides a minimal, self-hosted alternative to platforms like Teachable.

**Tagline:** Build, host, and sell your own course.

---

## Features

### Instructor
- Login via **Clerk**; the account whose email matches `INSTRUCTOR_EMAIL` is the instructor
- Create the course: title, description, thumbnail, price
- Add lessons with a title, description, lesson number and a video uploaded straight to **Mux**
- Edit or delete lessons; lessons are shown in lesson-number order
- Preview the course as a student sees it at `/course` (no payment needed)

### Student
- Login via **Clerk**
- Pay for the course via **Stripe Checkout**
- Access all lessons once payment is confirmed by the Stripe webhook
- Track progress:
  - Mark lessons complete ✅ (completed lessons are highlighted in the sidebar)
  - Progress bar and lesson checklist on `/profile`

### Self-Hosted & Open-Source
- Single-course deployment → simple & easy to demo
- Minimal setup: Astro (server-rendered, Node), Appwrite DB, Clerk auth, Mux video, Stripe payments

---

## Tech Stack

| Layer              | Technology                                  |
|--------------------|---------------------------------------------|
| Frontend / server  | Astro (SSR, Node standalone) + Tailwind CSS |
| Authentication     | Clerk                                       |
| Database / Storage | Appwrite (server SDK, `node-appwrite`)      |
| Video Hosting      | Mux                                         |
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

# Mux
MUX_TOKEN_ID=<your_mux_token_id>
MUX_TOKEN_SECRET=<your_mux_token_secret>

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

### 4. Stripe setup

Point a webhook at `<your-site>/api/stripe-webhook` and subscribe it to at least `checkout.session.completed`. Put its signing secret in `STRIPE_WEBHOOK_SECRET`. For local testing:

```bash
stripe listen --forward-to localhost:3000/api/stripe-webhook
```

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
| videoID     | string       | Mux playback ID        |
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
| `/api/add-lesson`      | Instructor     | Add a lesson once its Mux upload has finished                        |
| `/api/update-lesson`   | Instructor     | Update a lesson's title, description and number                      |
| `/api/delete-lesson`   | Instructor     | Delete a lesson                                                      |
| `/api/mark-complete`   | Paid student / instructor | Mark a lesson complete for the signed-in user            |
| `/api/stripe-checkout` | Signed-in user | Create a Stripe Checkout session and redirect to it                  |
| `/api/stripe-webhook`  | Stripe         | Verify the signature; on `checkout.session.completed` mark the student as paid |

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
  pages/
    index.astro         # landing page (Hero, HowItWorks, Features)
    login.astro         # Clerk sign-in
    course.astro        # course player (paid students + instructor)
    checkout.astro      # buy the course
    profile.astro       # student progress
    instructor/
      index.astro       # create the course
      lessons.astro     # list + add lessons (Mux upload)
      [id].astro        # edit / delete a lesson
    api/                # see "API Routes"
  components/
    Hero.astro, HowItWorks.astro, Features.astro, FeatureCard.astro, StepCard.astro
    Navbar.astro, Footer.astro
    LessonList.astro    # lesson sidebar
    LessonPlayer.astro  # Mux player + mark complete
    starwind/           # Starwind UI components
  layouts/
    DefaultLayout.astro, MainLayout.astro
```

## Customizing the Landing Page

`src/pages/index.astro` is built from the `Hero`, `HowItWorks` and `Features` components. Edit those, or rewrite `index.astro` to fit your style.
