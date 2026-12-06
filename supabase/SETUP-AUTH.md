# Phase 3, step 0: turn on sign-in

This is a one-time setup in Google Cloud and Supabase. It takes about 15 minutes.
Nothing here goes into the code: the Google client secret is stored only in Supabase.

Values you will need:

| What | Value |
|---|---|
| Site | `https://pinsketch.github.io` |
| Supabase project | `https://auweozxcfzowxxxhmlbv.supabase.co` |
| Google redirect URI (callback) | `https://auweozxcfzowxxxhmlbv.supabase.co/auth/v1/callback` |
| Local testing address | `http://localhost:8000` |

---

## A. Google Cloud: create the sign-in client

1. Open https://console.cloud.google.com and sign in with the Google account that should own PinSketch (ideally a DevSolAi account, not a personal one).
2. At the top left, open the project picker, choose **New project**, name it `PinSketch`, and press **Create**. Then make sure `PinSketch` is selected in the project picker.
3. In the search bar type **Google Auth Platform** and open it. Press **Get started**.
   - **App information:** App name `PinSketch`, user support email = your support address.
   - **Audience:** choose **External**.
   - **Contact information:** your email.
   - Tick the agreement and press **Create**.
4. In the left menu open **Branding**:
   - **Application home page:** `https://pinsketch.github.io`
   - **Application privacy policy link:** `https://pinsketch.github.io/privacy.html` (I am adding this page in step 1)
   - **Authorized domains:** add `pinsketch.github.io` and `auweozxcfzowxxxhmlbv.supabase.co`
   - Do **not** upload a logo yet. A logo makes Google require a brand review that takes days.
   - Press **Save**.
5. In the left menu open **Data access** and press **Add or remove scopes**. Tick only these three, then **Update** and **Save**:
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`
   - `openid`
6. In the left menu open **Clients** and press **Create client**:
   - **Application type:** Web application
   - **Name:** `PinSketch web`
   - **Authorized JavaScript origins:** `https://pinsketch.github.io` and `http://localhost:8000`
   - **Authorized redirect URIs:** `https://auweozxcfzowxxxhmlbv.supabase.co/auth/v1/callback`
   - Press **Create**. A box shows the **Client ID** and **Client secret**. Keep this tab open for part B. Do not paste the secret into a chat, email or the code.
7. In the left menu open **Audience** and press **Publish app**, then confirm.
   While the app is in "Testing", only accounts listed as test users can sign in. With just the email and profile scopes, publishing does not need a Google review.

## B. Supabase: turn on Google

1. Open https://supabase.com/dashboard and open the PinSketch project.
2. Go to **Authentication** → **Sign In / Providers** (on some dashboards: **Providers**).
3. Open **Google**, switch it **on**, paste the **Client ID** and **Client secret** from A6, and press **Save**.
   The "Callback URL" Supabase shows there must match the redirect URI in A6 exactly.

## C. Supabase: email and password

1. Same page, open **Email**. Check that it is **on**, and that **Confirm email** is **on** (new accounts must click a link before they can sign in). Save.
2. Go to **Authentication** → **URL Configuration**:
   - **Site URL:** `https://pinsketch.github.io`
   - **Redirect URLs:** add `https://pinsketch.github.io/**` and `http://localhost:8000/**`
   - Save.

## D. Email sending through Gmail (pilot setup)

Supabase's built-in mailer only sends to members of your Supabase team, so students would never get their confirmation emails. Until PinSketch has its own domain, emails go out through the owner's Gmail account. Limits: about 500 emails a day, and some may land in spam. Fine for a pilot.

### D1. Create a Gmail app password
1. Open https://myaccount.google.com/security with the Gmail account that will send the emails.
2. **2-Step Verification** must be **On** (app passwords need it). Turn it on if it is off.
3. Open https://myaccount.google.com/apppasswords
4. App name: `PinSketch Supabase`, press **Create**. Google shows a 16-letter password. Copy it **without spaces**. It is shown only once. Do not paste it into a chat, email or the code.

### D2. Give it to Supabase
**Authentication** → **Emails** → **SMTP Settings** → switch on **Enable custom SMTP**:

| Field | Value |
|---|---|
| Sender email | the same Gmail address (Gmail rewrites any other sender) |
| Sender name | `PinSketch` |
| Host | `smtp.gmail.com` |
| Port number | `465` |
| Username | the full Gmail address |
| Password | the 16-letter app password from D1 |
| Minimum interval between emails | leave the default (60 seconds) |

Press **Save changes**.

### D3. Allow more emails per hour
**Authentication** → **Rate Limits** → **Rate limit for sending emails**: set `100` per hour and save. (Gmail's own limit is about 500 a day.)

### D4. Make the emails look like PinSketch
**Authentication** → **Emails** → **Templates**. Replace the subject and body of these two templates and save each one.

**Confirm signup**
- Subject: `Confirm your PinSketch account`
- Body:
```html
<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#15191f;line-height:1.55">
  <h2 style="margin:0 0 12px">Welcome to PinSketch</h2>
  <p>Press the button to confirm your email and finish creating your account.</p>
  <p style="margin:22px 0"><a href="{{ .ConfirmationURL }}" style="background:#2563eb;color:#ffffff;padding:11px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Confirm my email</a></p>
  <p style="font-size:13px;color:#6a7382">Open the link on the same device where you signed up. If you did not create a PinSketch account, ignore this email.</p>
  <p style="font-size:13px;color:#6a7382">PinSketch by DevSolAi · https://pinsketch.github.io</p>
</div>
```

**Reset password**
- Subject: `Reset your PinSketch password`
- Body:
```html
<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#15191f;line-height:1.55">
  <h2 style="margin:0 0 12px">Choose a new password</h2>
  <p>Someone asked to reset the password of the PinSketch account for {{ .Email }}. Press the button to choose a new one.</p>
  <p style="margin:22px 0"><a href="{{ .ConfirmationURL }}" style="background:#2563eb;color:#ffffff;padding:11px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Choose a new password</a></p>
  <p style="font-size:13px;color:#6a7382">If you did not ask for this, ignore this email. Your password stays the same.</p>
  <p style="font-size:13px;color:#6a7382">PinSketch by DevSolAi · https://pinsketch.github.io</p>
</div>
```

### D5. Test it
In a private browser window open the site, **Sign in** → **Create account**, and use a different email address you can read (not the sending Gmail). The confirmation email should arrive within a minute; check spam too. Open the link, and you should come back to PinSketch signed in.
Then try **Forgot your password?** once.

### Later: your own domain
When PinSketch or DevSolAi gets a domain, sign up with a sender service (Resend, Brevo or Amazon SES), add the DNS records it gives you, and replace host, port, username, password and sender email in D2 with the service's values. Nothing in the code changes.

## E. Create the account tables

1. In Supabase open **SQL Editor** → **New query**.
2. Open `supabase/phase3.sql` from this repository, copy all of it, paste it in, and press **Run**. It should say "Success. No rows returned".
3. Optional: **Authentication** → **Sign In / Providers** → **Email**: set the minimum password length to 8 (the sign-up form already asks for 8).

## F. Switch on classes

1. In Supabase open **SQL Editor** → **New query**.
2. Open `supabase/phase3-classes.sql`, copy all of it, paste it in, and press **Run** ("Success. No rows returned").
   It adds classes, join codes, assignments and hand-ins, and lets teachers see their own students (only theirs).
3. Try it: sign in, open your account, choose **Teacher**, then open **Classes** in the top menu and press **New class**.

## G. Security update (December 2026)

Run `supabase/phase3-classes.sql` once more (SQL Editor → New query → paste → Run). It is safe to run again; it adds a limit on wrong join codes (10 per hour per account), so class codes cannot be guessed by trying many.

Recommended settings in Supabase:
- **Authentication → Sign In / Providers → Email:** minimum password length 8.
- **Authentication → Rate Limits:** keep the defaults (they slow down sign-in guessing).
- **Authentication → Attack Protection:** turn on CAPTCHA later if fake sign-ups appear.

## H. Tell Claude when done

Reply with which parts are done (for example "A, B, C done, D later"). Do not send the client secret. Nothing else is needed from you: the site only uses the publishable key it already has.
