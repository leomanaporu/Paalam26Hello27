# Paalam 2026, Hello 2027

A public, no-login New Year freedom wall. Visitors can leave short text notes or browser-recorded voice messages, react to notes, report abusive content, and share a 9:16 story card.

## Features

- Responsive, static vanilla HTML/CSS/JavaScript interface.
- Public notes, categories, recipient search, reactions, report moderation, and note permalinks (`?note=<uuid>`).
- 2027 time capsules that remain sealed until their unlock timestamp.
- Voice messages recorded in-browser (up to 60 seconds / 5 MB) and stored in Supabase Storage.
- Paginated wall, loading skeletons, empty states, retry messaging, offline feedback, and buffered Realtime notices.
- Share-card image generation with a site watermark and a save-image fallback for Facebook/Messenger in-app browsers.
- Client-side content checks plus server-side validation and basic rate limiting.

## Stack

- HTML, CSS, and browser JavaScript; no build step or frontend framework.
- Supabase Database, Postgres RPC functions, Storage, and Realtime.
- Supabase JS v2 loaded from jsDelivr; html2canvas is loaded on demand only when generating a share card.

## Local Development

1. Serve the repository root over HTTP. For example, with Python installed:

   ```sh
   python -m http.server 8000
   ```

2. Open `http://localhost:8000`.
3. Without Supabase credentials the page shell and composer work, but notes cannot be loaded or posted. Voice recording preview works in a secure context; uploads need a configured Supabase project.

## Supabase Setup

1. Create a Supabase project.
2. In `supabase_setup.sql`, replace `CHANGE-ME-to-a-long-random-secret` with a long random value before running the script. Keep this value private; it is not a browser credential.
3. Run the full script in the Supabase Dashboard SQL Editor. It creates or upgrades `public.notes`, `public.reports`, private rate-limit tables, indexes, RLS policies, RPC functions, and the `voice-messages` Storage bucket. It is designed to preserve existing notes and tables.
4. In `supabase_config.js`, set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the project URL and **public anon/publishable key only**. Never put a `service_role` key, database password, or admin secret in frontend code.
5. Confirm the Storage bucket is public for playback, limited to 5 MB per file, and accepts `audio/webm` and `audio/mp4`. The SQL creates the anonymous upload policy for the `voice/` object path.
6. Confirm Realtime is enabled for the project. Note arrivals are broadcast by the `post_note` RPC without including note bodies.
7. Test a text note, a voice note, a report, a time capsule, and a permalink before sharing the public URL.

## Moderation

The admin panel is available at `/adminpanel-crowdcontrol/`. Before running `supabase_setup.sql`, replace the `private.admin` key placeholder with a long, randomly generated secret. Enter that secret in the panel when prompted; it stays in the current page session and is never embedded in frontend code. The panel loads recent notes and reports and hides selected notes from the public wall. Keep the key private and use HTTPS in deployment.

The site has no authenticated users. Anonymous Storage uploads and the public audio bucket mean anyone can upload eligible audio and access published voice messages. Review Supabase Storage usage limits and project quotas before launch. The client ID cooldown is a basic anti-spam layer, not proof of identity; the SQL also applies an atomic global post cap.

## Deployment

Deploy the repository root as a static site; there is no build command and the output directory is the repository root.

### Cloudflare Pages

1. Push the repository to GitHub or another supported Git provider.
2. In Cloudflare, create a Pages project and connect the repository.
3. Leave the build command empty and set the output directory to `/` (or the project root, depending on the Pages setup screen).
4. Add the final custom domain and test microphone permissions over HTTPS.

### Vercel

1. Import the Git repository into Vercel.
2. Select **Other** as the framework preset, with no build command.
3. Set the output directory to `.` / repository root and deploy.
4. Add the final domain and verify HTTPS microphone access.

## Before Launch

- Replace the Supabase URL and public anon key in `app.js`.
- Replace `https://YOUR-DOMAIN.example/` and `https://YOUR-DOMAIN.example/og.png` in the Open Graph and Twitter metadata in `index.html` with the deployed absolute URLs.
- Provide a real 1200×630 social preview image at the configured `og:image` URL.
- Run the updated `supabase_setup.sql` in the Supabase SQL Editor and verify its policies/functions in the Dashboard.
- Verify the project's abuse/reporting, storage-quota, retention, privacy, and moderation expectations before posting the link publicly.
