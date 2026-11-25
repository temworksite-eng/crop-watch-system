# Facebook setup for CropWatch Caraga

CropWatch uses the existing Supabase OAuth route. The owner has confirmed website Facebook sign-in. After adding the native Redirect URL, Android returns to the app but its session completion still needs the Build 10 device retest. For a new deployment, keep `ENABLE_FACEBOOK_AUTH=0` until the provider is configured and ready to test.

## 1. Configure your dedicated Meta app

1. Open [Meta for Developers](https://developers.facebook.com/apps/). Create or select a dedicated CropWatch app with the **Authenticate and request data from users with Facebook Login** use case (some dashboards call this **Authentication and Account Creation**).
2. In **Use Cases → Authentication and Account Creation → Customize/Edit**, enable `public_profile` and `email`; both should be ready for testing. Supabase needs Facebook to supply an email address. A Facebook account registered only with a phone number may not supply one; email/password registration remains available.
3. Open your dedicated CropWatch Supabase project, then **Authentication → Sign In / Providers → Facebook**. Copy its callback URL. For a standard hosted project it is:

   ```text
   https://<YOUR-CROPWATCH-PROJECT-REF>.supabase.co/auth/v1/callback
   ```

4. In **Meta → Facebook Login → Settings → Valid OAuth Redirect URIs**, paste that exact Supabase callback. Do not put CropWatch's `/auth/facebook/callback` here. The two callbacks serve different stages of the flow.
5. In **Meta → App Settings → Basic**, complete the app name, contact email, icon, category and required domain/website fields. Use your actual deployment domain, currently `cropwatch-caraga.onrender.com`, and website URL `https://cropwatch-caraga.onrender.com/`.
6. Enter the public Privacy Policy URL `https://cropwatch-caraga.onrender.com/privacy` and Terms URL `https://cropwatch-caraga.onrender.com/terms`. Before enabling public Facebook access, publish a real operator contact and usable account-data deletion instructions on your privacy page (or a dedicated public page), and enter that page as Meta's **User data deletion → Data deletion instructions URL**. The current prototype's general privacy text is not a completed operator-specific deletion process. There is no automatic Meta deletion callback in this app.
7. Copy the Meta **App ID** and **App Secret** into the Supabase Facebook provider settings and enable that provider. Keep the App Secret in Supabase; CropWatch does not need it in Render or browser code.

## 2. Configure Supabase redirects

Under **Authentication → URL Configuration**, retain the existing settings you need and add these exact production redirects. Use the actual Render origin if yours changes.

| Purpose | Allowed redirect URL |
| --- | --- |
| Facebook return to CropWatch | `https://cropwatch-caraga.onrender.com/auth/facebook/callback` |
| Android Facebook return to the installed app | `cropwatch://auth/facebook` |
| Email confirmation | `https://cropwatch-caraga.onrender.com/auth/confirmation/callback` |
| Android registration confirmation page | `https://cropwatch-caraga.onrender.com/auth/mobile-confirmation` |
| Password recovery | `https://cropwatch-caraga.onrender.com/auth/recovery/callback` |
| Optional signed-in account linking | `https://cropwatch-caraga.onrender.com/auth/facebook-link/callback` |

Set **Site URL** to `https://cropwatch-caraga.onrender.com`. For local testing, also allow the same paths beginning `http://localhost:3000`. Keep the hosted Site URL on production when sharing one Supabase project across computers. The server supplies the local redirect explicitly during local tests.

For Android, add `cropwatch://auth/facebook` exactly to Supabase's **Redirect URLs**, without a trailing slash. Keep the existing web callbacks and Site URL. This app URL belongs in Supabase, while Meta's Valid OAuth Redirect URI remains the project's HTTPS Supabase callback from section 1. The installed Build 9 APK already declares the `cropwatch` scheme and uses a persisted PKCE verifier.

If Facebook started from Android finishes on the CropWatch website, verify this allowlist first. A live diagnostic observed the mobile endpoint request `cropwatch://auth/facebook` while Supabase stored the website homepage as the flow's referrer. After saving the allowed mobile URL, cancel the old sign-in attempt and start a new one from the app. Retrying an old browser tab can retain the earlier return destination. This configuration correction does not require reinstalling the app or replacing its signing credentials.

Build 10 also allows Facebook's harmless `#_=_` return marker through the existing PKCE completion handler. Build 9 discarded any callback containing a fragment without showing an error. Implicit access-token fragments remain rejected. Install the compatible update over the existing app, then start a fresh Facebook attempt and verify that the dashboard opens.

Run `npm.cmd run check:facebook -- https://cropwatch-caraga.onrender.com` to check the effective web and mobile return destinations. The command starts and cancels isolated Supabase OAuth flows without contacting Facebook, signing in a real user, creating an application account or sending email. It reports if Supabase substitutes the homepage. A successful command checks the allowlist behavior; the installed phone still needs its real Facebook return test. On a Node 24 Cloud host with an environment proxy, enable Node's `NODE_USE_ENV_PROXY=1` for the command.

Leave the existing four migrations and profile trigger in place. Public registrations still receive `farmer`; neither registration method accepts a staff role from a browser. Existing profiles retain their roles and case relationships.

## 3. Configure Render

In your existing CropWatch Render service, open **Environment**. Keep the three existing Supabase values and set:

```dotenv
APP_ORIGIN=https://cropwatch-caraga.onrender.com
ENABLE_FACEBOOK_AUTH=1
ENABLE_FACEBOOK_LINKING=0
ENABLE_DEMO_TOOLS=0
```

`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` stay server-side. Do not put these values in `public/`, GitHub, screenshots or the deliverable ZIP. Do not add a Meta App Secret environment variable to frontend code. Use the same flags in your local `.env` when testing locally. Restart the local process after changing `.env`; save and redeploy after changing Render settings.

The public Facebook buttons appear only if the server flag is enabled **and** Supabase `/auth/v1/settings` reports Facebook enabled. Provider checks are cached for up to 60 seconds; a failed check hides the buttons temporarily. This confirms configuration availability, not successful Meta approval or end-to-end sign-in.

Optional: only enable `ENABLE_FACEBOOK_LINKING=1` after enabling manual identity linking in Supabase Auth and allowing the linking callback. It exposes the existing signed-in **Connect Facebook** action in Account settings. Normal returning-user login does not require this flag.

## 4. Test development and public access

In Meta Development mode, test using a real account authorized under **App Roles**. Confirm the invitation in that account. To admit ordinary users, complete the required items shown in Meta's Publish/App Review dashboard, obtain the permission access Meta requires for your app, complete review or business verification if requested, then switch/publish to Live mode. Requirements depend on the app type and requested access; a passing role-account test does not establish public availability.

Test these cases in Brave on your actual deployment:

1. From Create Account, continue with a new Facebook identity that grants email. Verify one Auth user, one matching profile and Farmer dashboard. Sign out and sign in again; its profile ID and reports must stay the same.
2. Cancel consent, decline email, and try an account without a confirmed Facebook email. Check the explanatory message and continued availability of email registration.
3. Try a returning email-account user. Supabase owns identity linking; CropWatch never merges profiles merely because browser-supplied emails match. For an identity conflict, sign in using the existing method, then use Connect Facebook only if you configured manual linking.
4. Verify an existing technician/administrator keeps its role. Check refresh, sign-out, expired callback and mobile navigation. Never elevate a new public Facebook user to staff automatically.
5. Repeat with an ordinary non-role Facebook account after Live mode. Record the outcome before calling Facebook login working publicly.

Email/password accepts any valid email provider, not just Gmail. Keep email confirmation enabled if already used. Configure public email delivery/SMTP and test confirmation and recovery using inboxes you control; check spam. Open the latest link in the browser that requested it, within the temporary flow window.

References: [Supabase Facebook guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-facebook), [Supabase identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking), [Meta app dashboard](https://developers.facebook.com/apps/).
