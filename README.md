# TickedAI

[Read the two-page TickedAI project brief](TickedAI.pdf) for the model IDs, handwriting workflow, database design and test results.

tickedai helps teachers review handwritten exam responses. The React and Vite client uploads a question paper and one answer sheet to an Express API. Gemini extracts questions and maps responses, DeepSeek reads answer pages in batches of up to four, and Groq grades matched answers. Check the transcriptions, assignments and marks against the originals before using the results.

## Live deployment

| Service | URL | Health check |
| --- | --- | --- |
| Frontend (Vercel) | [https://tickedai.vercel.app/](https://tickedai.vercel.app/) | [API through Vercel](https://tickedai.vercel.app/api/health) |
| Backend (Render) | [https://tickedai.onrender.com/](https://tickedai.onrender.com/) | [Direct API](https://tickedai.onrender.com/api/health) |

Open the frontend to sign in with Google. Both health checks should return JSON with `"success": true`. If only the direct check succeeds, inspect the rewrite in [frontend/vercel.json](frontend/vercel.json).

Vercel forwards `/api/*` to Render. Set both `FRONTEND_URL` and `API_URL` on Render to `https://tickedai.vercel.app` so the browser uses the same origin for login and API requests. Register `https://tickedai.vercel.app/api/auth/google/callback` as the Google OAuth redirect URI. Keep credentials on Render. This frontend build requires no Vercel environment variables.

## Remaining work before wider release

- [ ] **Verify live grading.** Upload a question paper and a matching answer sheet with three 2-mark answers in shuffled order. Include two correct answers and one incorrect answer. Check the extracted text, question numbers, feedback and expected total of 4/6. Repeat with handwritten scans and multi-page layouts.
- [ ] **Verify assessment history.** Sign out, sign back in and reopen the saved result. Confirm the marks and original files are available to the owner.
- [ ] **Verify persistent storage on Render.** Confirm that the SQLite database and uploads under `/app/uploads` survive a redeploy. Test backup and restore with synthetic data before using real student records.
- [ ] **Resume email when SMTP is available.** The live backend uses `EMAIL_PAUSED=true`. Configure `SMTP_URL` and `MAIL_FROM`, set `EMAIL_PAUSED=false`, redeploy and test registration and password recovery.

## Local setup

Install Node.js 24 and Ghostscript. Make `gswin64c.exe` on Windows or `gs` on Linux available on PATH, or define `GS_BIN` with the absolute executable path.

Run these commands from the repository root.

```sh
npm ci
npm --prefix backend ci
npm --prefix frontend ci
```

If `backend/.env` does not already exist, copy `backend/.env.example` to it. Supply `GEMINI_API_KEY`, `DEEPSEEK_API_KEY` and `GROQ_API_KEY` there. Select model IDs available to your account. The question and answer extractors require image input and JSON output. The example IDs are configurable defaults. Never place credentials in the frontend.

Run `npm run dev` and open http://localhost:3000. The API runs at http://localhost:5000/api. Keep local development on loopback. A local signup without SMTP creates an immediate session, and forgot-password messages are saved in `backend/uploads/local-mail.txt`. Do not publish development storage or reuse it in production. With SMTP configured, signup emails a single-use activation link and the teacher sets a password after opening it.

## Accounts and Google OAuth

For a temporary deployment without outbound email, set `EMAIL_PAUSED=true` on the server. Leave `SMTP_URL` and `MAIL_FROM` unset. Existing password accounts can still sign in. Configure Google OAuth for new users, since email registration and password recovery are unavailable during the pause. To resume email, set the SMTP credentials and sender, set `EMAIL_PAUSED=false`, and redeploy. Test delivery before inviting users.

Each teacher can view only their own assessments. The dashboard shows completed work, scores and resumable jobs. Use Assessments to search by filename, filter by status or permanently delete a record and its files. Profile settings allow a display name change and a password reset. Sessions last seven days. A successful reset invalidates all sessions and outstanding links. Activation and reset links expire in 20 minutes.

Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for a Google OAuth web application. The button is hidden until both are configured. Register the exact authorized redirect URI `http://localhost:5000/api/auth/google/callback` for development and `https://YOUR-DOMAIN/api/auth/google/callback` for production. Google and password accounts with the same email are not silently linked. Sign in with the original method. Google-created accounts may set a password through email recovery.

Assessments that predate account ownership are preserved but not assigned. Older anonymous results links will not grant access. Keep a private backup of the old database and uploads. Do not assign them to a teacher until you have independently confirmed ownership.

## Assessment workflow

1. Upload two readable, unencrypted PDFs. The limit is 20 MB and 100 pages per document. Very large page dimensions are rejected. Each question needs identifiable marks. Check that the print is legible.
2. Start analysis. The API returns an assessment ID and processes the documents in the background. The UI polls for status.
3. After a failure, use **Resume assessment**. Open Assessments to find an upload after refreshing or changing devices. Starting a new assessment clears that shortcut.
4. Check the per-question feedback. Unmatched answers do not contribute to the score. Review their transcriptions in the results. A zero may indicate a missing match. For explicit same-page OR pairs with equal maximum marks, one entire option counts. If both were attempted, the higher score counts provisionally. Verify the choice against the exam rules. Cross-page choices, unequal totals, other optional sections and unclear handwriting need manual review. A result link opens saved feedback without regrading. Keep the link private.

## Verification

- `npm run check` builds both applications, type-checks backend tests and runs the test suite.
- `npm test` uses generated PDFs, temporary storage and mocked AI responses. Ghostscript is required. No paid model requests are needed.
- `npm run build` produces `frontend/dist` and `backend/dist`. Use the production container below, or set STATIC_DIR to the absolute path of frontend/dist and run the compiled server with production variables.

## Self-hosted production deployment with Docker Compose

The root Dockerfile builds a single origin with Vite static assets, Express, Node 24 and Ghostscript. Run **one replica** per SQLite database. Host it behind an HTTPS reverse proxy on the same machine. The production client uses relative `/api` routes. The backend Dockerfile alone builds only the API.

1. Create a private `backend/.env.production` using `backend/.env.example` as the template. Use fresh provider credentials for production. Set `FRONTEND_URL` and `API_URL` to the same public origin such as `https://school.example.org` with no trailing slash. Set `SMTP_URL` to the mail provider connection URI, for example `smtps://username:encoded-password@mail.example.org:465`. Percent-encode credentials. Configure `MAIL_FROM` with a verified sender and set the Google client credentials above. Never commit secrets.
2. Set `TRUST_PROXY_HOPS=1` only if exactly one trusted proxy forwards requests and overwrites forwarded headers. Set the proxy body limit above 40 MB and its upload timeout to at least 5 minutes. Forward to `127.0.0.1:8080`. Prevent proxy logs from retaining OAuth callback query parameters.
3. From the root run `docker compose up --build -d`. Run `docker compose ps` and check `/api/health`. The named volume mounts at `/app/uploads`. Never expose that directory from a static server. Stop the worker for a consistent backup of the whole volume, including SQLite, original files and rendered pages. Preserve absolute paths when restoring.
4. Verify signup email delivery, one-time password recovery, Google consent, logout, PDF processing and history on the public HTTPS origin before inviting users. Set provider spending limits, monitor storage and configure backup retention. The service uses in-process rate limiting and a single worker. This deployment does not provide horizontal scaling or institutional compliance guarantees.
5. To upgrade, back up the volume first and run `docker compose up --build -d`. Do not remove the volume when stopping the service. Interrupted assessments can be resumed from history.

The workflow stores student content and sends parts to external AI providers. Remove identifiers and check permissions before uploading. Establish a deletion and backup policy. Deleting an assessment removes active files and the record. Backups and third-party systems have their own retention policies.

## Main API routes

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/assessment` | Multipart fields `questionPaper` and `answerSheet` |
| POST | `/api/assessment/:id/process` | Start or resume |
| GET | `/api/assessment/:id/process-status` | Progress and page checkpoints |
| GET | `/api/evaluation/:id/result` | Scores, feedback and ungraded answers |
| POST | `/api/evaluation/:id/:questionId` | Regrade one question |

The active frontend entry point is `frontend/src/main.tsx`. The older `frontend/app` and `frontend/lib` directories are outside the Vite build.
