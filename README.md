# ACE Quiz Arena

This is a working browser MVP of ACE Quiz Arena.

## Included
- Secondary and Tertiary sections
- Tertiary: 100/200/300-level-compatible categories
- ACE Academy franchise branding with logo and tagline
- UTME year-aware question upload and year/subject selection
- Secondary: UTME/WASSCE-compatible categories
- Practice mode with random questions and user-selected question count, without a time limit
- Exam mode with a mandatory countdown
- Standard UTME mode: English fixed at 60 questions plus 3 user-selected subjects fixed at 40 questions each, with all topics included and a result scaled to /400
- Standard Quiz Challenge examples
- Sign up/sign in flow
- Admin question-bank interface with full question editing
- Add/edit/delete questions
- Responsive design

## Deploy on Vercel
This version is prepared for Vercel Functions and Neon Postgres so accounts, questions and challenges can be shared between devices.

1. In your Vercel project, connect a **Neon Postgres** database from the Vercel Marketplace.
2. Add `DATABASE_URL` to the Vercel project environment variables (the Neon integration can provide it).
3. Add `ADMIN_PASSWORD` with the administrator password you want to use.
4. Redeploy the project.
5. Open the site and create/sign in to an account. The same account can then be used on another device.
6. Sign in to the Admin area and upload questions. They are saved to the shared database instead of only to the phone's browser.

The API creates its required database tables automatically on first use. User authentication uses secure, HttpOnly server-side session cookies; passwords are stored as salted scrypt hashes, and login state is not stored in localStorage. Vercel's current recommended marketplace database option for Postgres is Neon. See Vercel's Neon integration documentation for the connection setup. 

## Local fallback
If the API/database is temporarily unavailable, the app keeps a local browser copy so the interface can still be opened. It will sync to the shared bank once the server is available and the administrator signs in.

## Important
Do not put the database connection string or administrator password in `app.js`. They belong in Vercel Environment Variables. The old hard-coded administrator password has been removed from the frontend.

## Optional question Faculty and Department metadata

The question upload forms support optional Faculty and Department values for manually entered questions, JSON/CSV bank imports, and per-file JSON uploads when creating quiz challenges. Values can also be provided in question JSON using `faculty` and `department` fields (or `facultyName` / `departmentName`). When an upload-level value is supplied, it is applied to questions in that upload; otherwise existing per-question values are retained. These fields are metadata and are not required to upload questions.

## Comprehension passage JSON format

English comprehension uploads can group every passage with its own questions. The admin uploader accepts a top-level `passages` array; each passage can have `passageId`, `passageText`, an optional `passageTitle` and a nested `questions` array. The uploader flattens these into the question bank while retaining the passage text and assigning a globally unique ID such as `UTME_ENG_2024_P01` when a suitable unique ID is not supplied. A question's `passageId` connects it to the correct passage. Passage IDs are kept distinct across exam years, and uploads are checked for missing passage text and invalid questions.

Example:

```json
{
  "examType": "UTME",
  "subject": "English Language",
  "year": 2024,
  "passages": [
    {
      "passageId": "UTME_ENG_2024_P01",
      "passageTitle": "Passage 1",
      "passageText": "Full passage text...",
      "questions": [
        {
          "questionNumber": 1,
          "question": "Question text...",
          "options": ["A", "B", "C", "D"],
          "answer": "B",
          "explanation": "Explanation..."
        }
      ]
    }
  ]
}
```

Quiz selection rules:
- Full English quizzes, including Standard UTME English, select at most one passage group across all selected years and include all questions attached to that passage. Other selected English questions fill the remaining requested count. If there are not enough non-comprehension questions to reach the requested count without adding another passage, the app explains the limitation rather than splitting or adding a second passage.
- When the only selected English topic is Comprehension (including Reading Comprehension), all available passages and their associated questions from the selected year or years are included; the requested question count does not truncate passage groups.
- Passage text is displayed with every associated question and again during corrections. Quiz challenges preserve passage groups as well.

## Payments and premium access (new)

This build replaces the Subscriptions menu item with Payments and adds admin-configured account details and package prices, email-based payment review, one-calendar-year premium access tied to the approving user's database account, paid/free question flags, and paid/free quiz challenge flags.

Before enabling payments in production, configure these Vercel environment variables:

- `ADMIN_APPROVAL_EMAIL`: optional. Admin email approval is turned off (v53); this address is only used as the admin email when `ADMIN_EMAILS` is empty.
- `PAYMENT_SETTINGS_PASSWORD`: a strong secret that must be different from `ADMIN_PASSWORD`; it gates changes to bank details, pricing, and the review email.
- `RESEND_API_KEY`: API key for Resend email delivery.
- `FROM_EMAIL`: sender address on a domain verified with Resend.
- `APP_URL`: the public HTTPS origin of this site, with no trailing slash.

Redeploy after setting the variables. Sign in to the Admin page, open **Manage Payments**, enter bank details, a payment-review email, and one package row for each Secondary exam or Tertiary class. Enter the separate payments settings password to save. A user chooses a package on **Payments**, transfers the exact displayed amount, then selects **Yes, I have paid**. The reviewer receives a secure one-time review link with **Grant access**, **Insufficient Payment**, and **Cancel** actions. Granting access sends the user an email with a **Go to page** button and sets the entitlement to expire one calendar year after approval. Review links expire after seven days.

Use the same exact package label across payment settings and question metadata. For example, a paid question marked `Secondary` + `UTME` is covered by the `Secondary` / `UTME` package. A paid tertiary question marked `Tertiary` + `200 Level` is covered by `Tertiary` / `200 Level`.

**Important:** this workflow verifies payment by a human reviewer; it does not automatically read bank transactions. Test with a small, non-production setup first, and confirm the sender domain and delivery of all three email paths before accepting real payments. Server-side filtering keeps premium questions/challenges out of the normal public data response unless the signed-in account has a matching active entitlement.


### Paid quiz challenge payments (v2.6)

To sell an individual quiz challenge, first mark that challenge **Paid / Premium**. Then open **Admin → Manage Payments** and add a price row with **Academic level = Quiz Challenge**, **Exam / Class = the exact challenge title**, and the amount in naira. Keep the challenge title and payment package name identical. Users who click Start on an unpaid-to-them paid challenge are taken to Payments with that challenge preselected. Payment review uses the same secure one-time email link and the same **Grant access / Insufficient Payment / Cancel** actions as class and exam packages. Approval grants access to that challenge only, for one calendar year, on the purchasing account.

The challenge payment review email identifies the purchase as a quiz challenge. Approval email links return the user to the Quiz Challenge area. A paid challenge remains visible to users who have not purchased it, but its question content is not sent to them before approval.


### Profile registration, single-device sessions, and admin deletion filters (v2.7)

- User profiles require the academic details to be completed and at least one subject/course to be registered before Save becomes available. The registration picker is populated from question metadata already present in the question bank and is filtered by Secondary exam selections or Tertiary class/faculty. Profiles are saved against the signed-in database account so registrations follow the account across devices.
- Practice and quiz selection are restricted to registered subjects/courses. A challenge alert is eligible only when every subject/course included in the challenge is registered on the user's profile. Challenge creation stores the included subject list for this check.
- Only one active user session is allowed per account. Signing in on another device invalidates the previous session; the old page checks the session periodically and asks the user to sign in again.
- Admin **Delete an entire selection** uses a single Section dropdown (Secondary or Tertiary), followed by multi-select checkbox dropdowns for exam type/class, subject/course, and topic. Each dropdown updates according to the selections above it and includes an All option.
- The profile's Edit button appears after a profile is saved. While editing, Save remains disabled until all required details and at least one valid registered subject/course are selected.

These changes require the existing Neon database and `/api/data` serverless function. Deploy the updated `site/ace_current/ace_faculty_dept` project and test profile registration, two-device login, practice filtering, challenge alerts, and bulk deletion before public use.

Admin login protection: only accounts in `ADMIN_EMAILS` can open the admin area, and they must enter `ADMIN_PASSWORD`. (The older email-approval step was removed in v53.)

### Admin login email approval (v2.8, removed in v53)

Every correct admin-password attempt now requires a second approval. The backend sends an email to `ADMIN_APPROVAL_EMAIL` with **Yes** and **No** options. The requester stays on a waiting screen; choosing **Yes** allows the same browser session to enter the admin dashboard, while **No** denies access. The one-time approval link expires after 15 minutes. This requires `ADMIN_APPROVAL_EMAIL`, `RESEND_API_KEY`, `FROM_EMAIL`, and `APP_URL` to be configured in Vercel. If the email cannot be sent or the approval inbox is not configured, the admin login fails closed and no admin session is created.

## Sharing quiz challenge links

Users and admins can use **Share Quiz** on saved quiz challenge cards (and admins can use it from Explore Current Quizzes). The link opens that specific challenge using the `?challenge=<challenge-id>` query parameter. On supported mobile browsers it opens the device share sheet; otherwise it copies the link where clipboard access is available, with a manual-copy fallback. Recipients must sign in or create an account. Existing profile completion, registered-subject/category eligibility, challenge expiry/lock state, attempt limits, and premium payment/access checks continue to apply; a link does not grant access by itself. The temporary built-in example challenges are not shareable because they are generated locally rather than saved as persistent challenge records.


### Supreme Owner account

Set `SUPREME_OWNER_PASSWORD` in Vercel Environment Variables to a separate, strong secret, then redeploy. On the Admin Login screen, the Supreme Owner can enter this password without signing in to a candidate account or completing a profile, and does not need email approval for each login. The Supreme Owner dashboard includes a control to revoke all active sessions for regular administrators. Keep this secret private and different from `ADMIN_PASSWORD`. Regular admin access still uses the existing approval flow.

## Mathematics in questions

Questions, options and solutions render LaTeX with KaTeX (loaded from cdnjs). Wrap maths in `$...$` (inline), `$$...$$` or `\[...\]` (display), or `\(...\)`. Examples: `$\frac{3}{4}$`, `$x^{2}+5x+6=0$`, `$\sqrt{x}$`, `$\sqrt[3]{27}$`, `$\frac{-b\pm\sqrt{b^{2}-4ac}}{2a}$`, `$\sum_{i=1}^{n} i$`, `$\int_0^1 x\,dx$`, `$\alpha,\beta,\pi,\theta,\leq,\neq,\infty$`. In JSON files, escape backslashes: `"$\\frac{3}{4}$"`.

## Quiz Studio (multi-subject quizzes)
Create Quiz Challenge now builds one quiz from many subjects and many sources: Questions Bank, JSON upload (one file per subject, or one file whose questions each carry a `subject`), manual entry, or subjects copied from an existing quiz. Each subject has its own "ask N of M" count. Current Quizzes has Edit Quiz and "New quiz from this" (copy, drop subjects, add others). During a quiz, students switch subjects via tabs and a question palette.

## Admin access (v52)

- Only signed-in accounts whose email is listed in the `ADMIN_EMAILS` environment variable (comma-separated) can see or use the admin area. If it is not set, `ADMIN_APPROVAL_EMAIL` is used.
- The admin screens are **not** in the public `app.js`. They live in `api/_admin-ui.js`, which Vercel never serves directly. The data API sends that code only to listed accounts (`/api/data?adminUi=1`), so students' browsers never download it.
- To change an admin screen, edit the JavaScript inside the function in `api/_admin-ui.js`.

- Email approval for admin sign-in was removed in v53: a listed email plus `ADMIN_PASSWORD` (or `SUPREME_OWNER_PASSWORD`) opens the admin area. The Supreme Owner's "Sign out all regular admins" button ends every regular admin session.
- Admin emails can also be managed in the app (v54): the Supreme Owner opens **Admin → 👥 Admins → Manage admin emails** to add or remove admins. Changes work immediately, with no redeploy. Emails in `ADMIN_EMAILS` are permanent owners and can only be removed on Vercel.
