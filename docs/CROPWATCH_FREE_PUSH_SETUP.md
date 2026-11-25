# CropWatch mobile push without a Render cron service

The database webhook starts delivery when a new mobile delivery is queued. Supabase Cron runs the same worker once a minute for retries, Expo receipt checks and quiet hours. The existing database RPCs still enforce user scope, session validity and retry limits. The function sends the same generic message as `src/push.js`.

1. Keep `CROPWATCH_PUSH_ENABLED=1` and `EXPO_PUSH_ACCESS_TOKEN` on the Render web service. The phone must remain registered in the APK.
2. In the correct CropWatch Supabase project, create the Edge Function secret `CROPWATCH_DB_SECRET_KEY` with the project's **default** secret API key, and `EXPO_PUSH_ACCESS_TOKEN` with the Expo token used on Render. Set `CROPWATCH_PUSH_WEBHOOK_KEY` to an independently generated 32-byte secret represented as 64 hexadecimal characters. Use Supabase's Edge Functions secrets interface; never place these values in the repository.
3. Deploy `supabase/functions/cropwatch-push-deliver/index.ts` as `cropwatch-push-deliver` with JWT verification **off** as specified by `supabase/config.toml`. The function authenticates the scheduler using `x-cropwatch-push-key`. It uses the database API secret only for its own server-side RPC calls. Do not expose this function to the app.
4. In Supabase Vault, create `cropwatch_push_url` with this project's exact `https://<project-ref>.supabase.co` URL and `cropwatch_push_webhook_key` with the value of `CROPWATCH_PUSH_WEBHOOK_KEY`. Use Vault's secret input rather than writing values into a stored SQL script.
5. Run `docs/CROPWATCH_FREE_PUSH_SETUP.sql` once in the CropWatch SQL editor. Check Cron jobs for `cropwatch-push-retry`. It invokes the function every minute. The webhook invokes it when a new delivery is queued. Avoid running a separate Render push Cron Job, which could duplicate processing load.
6. Test with two accounts: keep the receiving Android phone registered, then from the website perform a supported case action (such as assigning its technician). Check Edge Function invocations and logs, the phone banner, and the `cropwatch_private.mobile_deliveries` status. Test a second event while the app is closed. An Expo ticket alone does not prove delivery to the phone; the receipt is checked by the fallback schedule.

Supabase Free includes Edge Function invocations, but monitor the project's usage. At one invocation per minute the fallback makes about 43,200 calls in a 30-day month, plus calls for new deliveries. This setup does not change the open app screen's refresh behavior.

## Browser delivery using Supabase

The Render free-plan Shell is unavailable. Browser notifications can use a separate Supabase Edge Function and Cron schedule. This worker does not invoke the Android worker or resume a phone test. It shares the existing browser queue and Web Push implementation. Keep its VAPID pair identical to the pair on Render. Monitor Supabase usage. A two-minute schedule produces approximately 21,600 invocations in a 30-day month.

1. Extract the browser delivery update into the current project folder. Commit and push the included files. Keep your existing Render environment values.
2. In the CropWatch Supabase dashboard, open Edge Functions secrets. Copy the four existing Render values CROPWATCH_WEB_PUSH_ENABLED, CROPWATCH_WEB_PUSH_PUBLIC_KEY, CROPWATCH_WEB_PUSH_PRIVATE_KEY and CROPWATCH_WEB_PUSH_SUBJECT into secrets with those exact names. Add CROPWATCH_DB_SECRET_KEY with the same project secret as Render's SUPABASE_SECRET_KEY. SUPABASE_URL is supplied automatically by Supabase.
3. Generate a dedicated scheduler credential locally using the following command. Save it as the Edge Function secret CROPWATCH_WEB_PUSH_WEBHOOK_KEY. Keep it private.

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

4. From the project folder in VS Code's terminal, log into your Supabase account and deploy the new function. Replace YOUR_PROJECT_REF with the project reference from the CropWatch project settings, without the URL. The API deployment option avoids requiring Docker.

   ```powershell
   npx.cmd supabase login
   npx.cmd supabase functions deploy cropwatch-web-push-deliver --project-ref YOUR_PROJECT_REF --use-api --no-verify-jwt
   ```

   The function deliberately uses a dedicated scheduler key instead of a user JWT. Its source rejects unauthenticated requests. The included deno.json pins the Web Push dependency. Deploy from the project root so its shared source dependencies are available.
5. In Supabase Vault, add cropwatch_web_push_url with the project's exact https://YOUR_PROJECT_REF.supabase.co origin. Add cropwatch_web_push_webhook_key with the same value as CROPWATCH_WEB_PUSH_WEBHOOK_KEY. Use Vault's secret-entry form.
6. Run docs/CROPWATCH_WEB_PUSH_SCHEDULE.sql in the CropWatch SQL Editor. This optional operations script creates the private invocation function and the named cropwatch-web-push-retry job. It can be rerun without creating a second job with that name. It runs every two minutes, including deferred deliveries and retries. It leaves the Android schedule separate.
7. In Cron, check that cropwatch-web-push-retry is active. In Edge Functions, check that cropwatch-web-push-deliver invocations return 200 and aggregate counts. Zero accepted is expected when the queue is empty. A 401 indicates mismatched scheduler credentials. A 503 indicates missing configuration or a database/provider failure. Confirm browser registration first, then a permitted case event with a consenting test account. A provider acceptance alone does not prove display on the target browser.

To pause browser delivery, deactivate only cropwatch-web-push-retry in Supabase Cron. Pending messages retain their existing queue behavior.

Local verification covered scheduler authorization, POST-only invocation, missing secrets, database failure, browser-only RPCs, repeatable SQL setup, private execution grants, Deno type checking and a Deno encryption/queue smoke test with controlled transport. Actual hosted execution and real browser delivery require the CropWatch project. The connected account did not expose that project.


## Existing mobile scheduler credentials

The Android worker accepts its dedicated CROPWATCH_PUSH_WEBHOOK_KEY. For older deployments without that secret it derives a scoped HMAC credential from its existing CROPWATCH_DB_SECRET_KEY. The operations SQL initializes cropwatch_push_webhook_key from the older cropwatch_push_key Vault entry using the same HMAC context, entirely inside the database. Existing dedicated keys take precedence. New installations can use the explicit dedicated-key setup above. Keep the legacy Vault database key synchronized when rotating the worker's database credential.
