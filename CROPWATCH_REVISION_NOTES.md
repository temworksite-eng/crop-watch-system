# CropWatch — authentication and hero revision

This ZIP is an **incremental update**. It does not contain the entire CropWatch repository. Merge it into your existing project (keep the original `package.json`, `package-lock.json`, `src/errors.js`, `src/server.js`, `public/assets/styles.css`, earliest Supabase migrations, and `.env`). Do not replace your live database with the ZIP.

## Changes made

- Registration has a **Confirm password** field checked by browser JavaScript and the Express API. Public registration sends only a name to Supabase; server/database role selection is not exposed. Duplicate account responses are privacy-aware instead of claiming an account was necessarily created.
- Existing server-side Supabase email sign-in, signed HTTP-only session cookies, role-scoped dashboards, sign-out, and password reset remain in place. The recovery callback no longer expects an undocumented `redirectType` field from the PKCE code exchange.
- Removed the homepage hero eyebrow, without changing hero typography or page navigation.
- Four **video** scenes now rotate automatically and crossfade when playback succeeds. The existing Mindanao rice-field clip stays first. Other scenes: a Philippine rice-terrace panorama, a ground-level rice close-up, and the existing Philippine coconut farm clip. Static photos are no longer rotating slides, but the original image stays as a fallback if video playback fails or reduced motion is preferred. The sequence auto-starts without hover.
- The two new Pexels videos are streamed from the Pexels video CDN; this requires internet access and a browser that allows access to that host. The credit text and on-site media credits have been updated. The close-up video's country is **not independently confirmed as the Philippines**. The original Mindanao MP4 is animation derived from a photograph (not naturally filmed plant movement), and the supplied coconut MP4 is **1440×810** rather than 1080p. These are transparent source limitations, not claims of full visual compliance.

## Installation

1. Back up or commit your existing CropWatch repository.
2. Copy this ZIP's updated files into that repository; keep your existing `.env` and base files.
3. Confirm your real Supabase project has the existing schema and migration history, including the farmer-profile signup trigger and RLS. Run `scripts/audit-auth-read-only.sql` in Supabase SQL Editor and investigate any missing profiles or disabled RLS. Do not expose the server secret in frontend HTML/JS.
4. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` on the server only. Configure `APP_ORIGIN` correctly for localhost or your HTTPS deployment. In Supabase Auth, configure Email signups, confirmation, SMTP and the existing callback redirect allowlist detailed in `UPGRADE.md`.
5. In the **complete project**, run `npm ci`, `npm test`, then `npm run dev`. Clear browser cache or hard-refresh after updating JS/CSS.
6. On desktop and mobile, watch each video complete and crossfade; test Pause slideshow and Pause field videos. Check `prefers-reduced-motion` and disable autoplay to confirm a static image remains visible.

## Live tests required (not possible from this ZIP alone)

- Register **two distinct** real email addresses, verify both via email, and compare `auth.users` with `public.profiles` (both should be `farmer`). Attempt to register the same address twice and confirm no duplicate profile is created.
- Sign in both users, sign out, refresh the page, use wrong passwords, and test Forgot/Reset Password in the same browser. Verify no unauthenticated or farmer account can access MAO/staff pages or APIs.
- Test with actual Supabase configuration and confirm outbound email and logs; user setup and RLS cannot be remotely validated through this ZIP.
- Check the two CDN-hosted Pexels URLs actually load on your deployed origin. **If they do not**, download original clips from their credited Pexels pages, compress them to your own 1080p H.264 MP4 files and change their `src` entries in `public/assets/landing.js` to local `/assets/...` paths. This also removes third-party runtime dependency. Do not replace videos with still-image slides.

## Credits and quality limitations

The original first clip in the upload is a 1920×1200 photo animation, not genuine wind footage. It is deliberately preserved because the request explicitly says to keep the original first scene; replacing it with a real filmed Philippine rice-field clip is still recommended to satisfy the natural-motion requirement. The fourth provided coconut clip is 1440×810 and is similarly kept without artificial upscaling. The CDN close-up scene shows actual moving rice, but the location cannot be verified. Sources and licenses are in `public/assets/homepage-credits.txt`.

## Verification completed in this sandbox

- JavaScript parsed using `node --check` on all modified scripts.
- The supplement `test/auth-hero-update.test.js` can run with only Node's built-in test runner and checks the intended structure. This does **not** simulate a real Supabase login or verify actual external video playback.
- `ffprobe` checked the existing MP4 dimensions.

## What could not be verified here

The upload lacks `package.json`/lockfile, the original base migrations, core base CSS, and the Supabase keys for CropWatch. Consequently the full Express app and real registration/sign-in, user profiles, live RLS policies, actual crossfades, email confirmation, and responsive browser behavior cannot be certified from this upload alone.
