# CropWatch mobile push without a Render cron service

The database webhook starts delivery when a new mobile delivery is queued. Supabase Cron runs the same worker once a minute for retries, Expo receipt checks and quiet hours. The existing database RPCs still enforce user scope, session validity and retry limits. The function sends the same generic message as `src/push.js`.

1. Keep `CROPWATCH_PUSH_ENABLED=1` and `EXPO_PUSH_ACCESS_TOKEN` on the Render web service. The phone must remain registered in the APK.
2. In the correct CropWatch Supabase project, create the Edge Function secret `CROPWATCH_DB_SECRET_KEY` with the project's **default** secret API key, and `EXPO_PUSH_ACCESS_TOKEN` with the Expo token used on Render. Use Supabase's Edge Functions secrets interface; never place these values in the repository.
3. Deploy `supabase/functions/cropwatch-push-deliver/index.ts` as `cropwatch-push-deliver` with JWT verification **off** as specified by `supabase/config.toml`. The function checks the secret API key on the `apikey` header itself. Do not expose this function to the app.
4. In Supabase Vault, create `cropwatch_push_url` with this project's exact `https://<project-ref>.supabase.co` URL and `cropwatch_push_key` with the same default secret API key. Use Vault's secret input rather than writing values into a stored SQL script.
5. Run `docs/CROPWATCH_FREE_PUSH_SETUP.sql` once in the CropWatch SQL editor. Check Cron jobs for `cropwatch-push-retry`. It invokes the function every minute. The webhook invokes it when a new delivery is queued. Avoid running a separate Render push Cron Job, which could duplicate processing load.
6. Test with two accounts: keep the receiving Android phone registered, then from the website perform a supported case action (such as assigning its technician). Check Edge Function invocations and logs, the phone banner, and the `cropwatch_private.mobile_deliveries` status. Test a second event while the app is closed. An Expo ticket alone does not prove delivery to the phone; the receipt is checked by the fallback schedule.

Supabase Free includes Edge Function invocations, but monitor the project's usage. At one invocation per minute the fallback makes about 43,200 calls in a 30-day month, plus calls for new deliveries. This setup does not change the open app screen's refresh behavior.
