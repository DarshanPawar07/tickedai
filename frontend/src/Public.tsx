import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  FileUp,
  ScanText,
  ClipboardCheck,
  Eye,
  EyeOff,
  ArrowLeft,
  Check,
  MailCheck,
} from "lucide-react";
import { api, message, type Session } from "./account";
import { API_BASE } from "./api/assessmentApi";

export function Logo({ home = "" }: { home?: string }) {
  return (
    <a className="wordmark" href={"#" + home} aria-label="tickedai home">
      <img src="/mark.svg" alt="" />
      ticked<span>ai</span>
    </a>
  );
}
const steps = [
  [
    FileUp,
    "Upload two PDFs",
    "Add the question paper and one student’s handwritten answer sheet.",
  ],
  [
    ScanText,
    "Match the answers",
    "AI reads the handwriting and connects each response to its question, even across pages.",
  ],
  [
    ClipboardCheck,
    "Review every mark",
    "Compare the transcript with your original and check the suggested marks and feedback.",
  ],
] as const;
export function Guide() {
  return (
    <div className="steps">
      {steps.map(([Icon, title, copy], i) => (
        <article key={title}>
          <span className="illustrated">
            <Icon size={25} />
          </span>
          <div>
            <h3>
              {i + 1}. {title}
            </h3>
            <p>{copy}</p>
          </div>
        </article>
      ))}
    </div>
  );
}
export function Landing({ signed }: { signed: boolean }) {
  const start = signed ? "#dashboard" : "#register";
  return (
    <div className="public">
      <header className="top wrap">
        <Logo />
        <nav>
          <a href="#how">How it works</a>
          <a href="#faq">FAQ</a>
        </nav>
        <div className="actions">
          {!signed && <a href="#login">Log in</a>}
          <a className="btn" href={start}>
            {signed ? "Dashboard" : "Get started"} <ArrowRight size={17} />
          </a>
        </div>
      </header>
      <main>
        <section className="intro wrap">
          <div className="pitch">
            <div className="kicker">
              <span>✦</span> AI assessment for teachers
            </div>
            <h1>
              Less grading.
              <br />
              More{" "}
              <em>
                teaching.
                <svg
                  viewBox="0 0 310 20"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path d="M3 15Q140 -4 305 9Q168 5 3 19Z" fill="#f3bb42" />
                </svg>
              </em>
            </h1>
            <p>
              Turn handwritten answer sheets into question-by-question marks and
              feedback. You review the work and make the final call.
            </p>
            <div className="actions">
              <a href={start} className="btn large">
                {signed ? "Open dashboard" : "Get started"}{" "}
                <ArrowRight size={19} />
              </a>
              <a className="under" href="#how">
                See how it works
              </a>
            </div>
          </div>
          <img
            className="art"
            src="/teacher.webp"
            alt="Teacher marking a stack of handwritten papers"
          />
        </section>
        <section id="how" className="how">
          <div className="wrap">
            <div className="overline">How it works</div>
            <h2>From paper to feedback</h2>
            <Guide />
          </div>
        </section>
        <section className="faq" id="faq">
          <h2>Questions teachers ask</h2>
          {[
            [
              "Can I use scanned papers?",
              "Yes. Upload two unencrypted PDFs, each under 20 MB and up to 100 pages. Clear, upright scans with question numbers and printed marks work best.",
            ],
            [
              "Does AI decide the final grade?",
              "No. Check the extracted text, diagrams, optional questions and scoring against your marking scheme before recording any grade.",
            ],
            [
              "Who can see my assessments?",
              "Your dashboard requires your account. Documents are stored on the server and content goes to external AI providers. Remove student identifiers before uploading.",
            ],
            [
              "Can I return to an assessment?",
              "Yes. Sign in and open Assessments to view results or resume an interrupted evaluation.",
            ],
          ].map(([question, answer]) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      </main>
      <footer className="wrap top">
        <Logo />
        <a href="#privacy">Privacy & data</a>
      </footer>
    </div>
  );
}
export function Privacy() {
  return (
    <article className="reading">
      <h1>Privacy & data</h1>
      <h3>Before uploading</h3>
      <p>
        Use only papers you are authorized to process. Remove names,
        identification numbers and other identifying information from the files
        and filenames.
      </p>
      <h3>What is stored</h3>
      <p>
        The server stores account details, password hashes, uploaded PDFs,
        rendered pages, extracted text, scores and feedback. Signing out ends
        your session. Records persist until deleted. You can remove individual
        papers and their results from Assessments. For account removal contact
        the administrator of this installation.
      </p>
      <h3>External processing</h3>
      <p>
        Gemini receives question pages and mapping data. DeepSeek reads answer
        pages. Groq receives questions and responses for grading. Google
        sign-in, when enabled, shares your account identifier, name and email.
        Password emails use the configured email provider.
      </p>
      <h3>Site usage and performance</h3>
      <p>
        We use Vercel Web Analytics to count visits and page views and Vercel
        Speed Insights to measure loading speed, responsiveness and layout
        stability. We report page names without assessment IDs or recovery links.
      </p>
      <h3>Human review</h3>
      <p>
        Check all results before using them. AI can misread handwriting, skip
        information or apply a different rubric.
      </p>
    </article>
  );
}
export function Account({
  page,
  detail,
  session,
  refresh,
}: {
  page: string;
  detail: string;
  session: Session;
  refresh: () => Promise<void>;
}) {
  const signup = page === "register",
    forgot = page === "forgot",
    reset = page === "reset" || page === "activate",
    login = page === "login";
  const [visible, show] = useState(false),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false);
  const [error, setError] = useState(
    detail === "google-error"
      ? "Google sign-in failed. Please try again."
      : detail === "password-account"
        ? "An account already uses this email. Sign in with your password."
        : "",
  );
  const needsPassword = login || reset || (signup && !session.verify);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const body = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (reset && body.password !== body.confirm)
        throw Error("Passwords do not match.");
      const result = await api<{ sent?: boolean }>(
        "/auth/" + (reset ? "reset" : page),
        reset ? { code: detail, password: body.password } : body,
      );
      if (result.sent) {
        setSent(true);
        return;
      }
      await refresh();
      location.hash = reset
        ? "login/updated"
        : sessionStorage.getItem("returnTo") || "dashboard";
      sessionStorage.removeItem("returnTo");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  const title = login
    ? "Welcome back"
    : signup
      ? "Create your account"
      : forgot
        ? "Forgot your password?"
        : page === "activate"
          ? "Set your password"
          : "Choose a new password";
  return (
    <main className="account">
      <section>
        <Logo />
        <div className="formbox">
          {session.emailPaused && (forgot || signup) ? (
            <>
              <h1>{forgot ? "Password recovery paused" : "Create your account"}</h1>
              <p>
                {forgot
                  ? "We can’t send password reset links right now. Please try again later."
                  : "New registrations by email are temporarily paused."}
              </p>
              {signup && session.google && (
                <a className="google" href={API_BASE + "/auth/google"}>
                  <b>G</b> Continue with Google
                </a>
              )}
              <div className="alt">
                <a href={session.user ? "#settings" : "#login"}>
                  <ArrowLeft size={15}/> {session.user ? "Back to settings" : "Back to login"}
                </a>
              </div>
            </>
          ) : sent ? (
            <>
              <MailCheck size={46} />
              <h1>Check your inbox</h1>
              <p>
                {forgot
                  ? "If this email is registered, a reset link is on its way."
                  : "If this address is available, we’ve sent a link to finish registration."}{" "}
                The link expires in 20 minutes.
              </p>
              {!session.verify && (
                <p>
                  Local development mode saves email in
                  backend/uploads/local-mail.txt.
                </p>
              )}
              <a className="under" href="#login">
                Back to login
              </a>
            </>
          ) : (
            <>
              <h1>{title}</h1>
              <p>
                {login
                  ? "Sign in to your teaching workspace."
                  : signup
                    ? "Keep your papers, scores and feedback together."
                    : forgot
                      ? "Enter your email to request a password reset link."
                      : "Use 12 to 128 characters."}
              </p>
              {detail === "updated" && (
                <div className="success" role="status">
                  Password saved. Sign in to continue.
                </div>
              )}
              {session.google && (signup || login) && (
                <>
                  <a className="google" href={API_BASE + "/auth/google"}>
                    <b>G</b> Continue with Google
                  </a>
                  <div className="or">or use email</div>
                </>
              )}
              <form onSubmit={submit}>
                {signup && (
                  <label>
                    Full name
                    <input
                      name="name"
                      autoComplete="name"
                      placeholder="Your name"
                      maxLength={70}
                      required
                    />
                  </label>
                )}
                {!reset && (
                  <label>
                    Email address
                    <input
                      type="email"
                      autoComplete="email"
                      name="email"
                      placeholder="you@school.edu"
                      maxLength={254}
                      required
                    />
                  </label>
                )}
                {needsPassword && (
                  <label>
                    Password
                    <div className="password">
                      <input
                        name="password"
                        autoComplete={
                          login ? "current-password" : "new-password"
                        }
                        type={visible ? "text" : "password"}
                        minLength={login ? 1 : 12}
                        maxLength={128}
                        placeholder={
                          login
                            ? "Enter your password"
                            : "At least 12 characters"
                        }
                        required
                      />
                      <button
                        type="button"
                        aria-label={visible ? "Hide password" : "Show password"}
                        onClick={() => show(!visible)}
                      >
                        {visible ? <EyeOff /> : <Eye />}
                      </button>
                    </div>
                  </label>
                )}
                {reset && (
                  <label>
                    Confirm password
                    <input
                      type={visible ? "text" : "password"}
                      name="confirm"
                      autoComplete="new-password"
                      required
                    />
                  </label>
                )}
                {login && session.emailPaused && (
                  <small>Password reset emails are temporarily paused.</small>
                )}
                {login && !session.emailPaused && (
                  <a className="forgot" href="#forgot">
                    Forgot password?
                  </a>
                )}
                {error && <div role="alert">{error}</div>}
                <button className="btn large" disabled={busy}>
                  {busy
                    ? "Please wait…"
                    : login
                      ? "Log in"
                      : signup
                        ? session.verify
                          ? "Send verification link"
                          : "Create account"
                        : forgot
                          ? "Send reset link"
                          : "Save password"}{" "}
                  <ArrowRight size={18} />
                </button>
              </form>
              <div className="alt">
                {login ? (
                  <>
                    New to tickedai? <a href="#register">Create an account</a>
                  </>
                ) : (
                  <a href="#login">
                    <ArrowLeft size={15} /> Back to login
                  </a>
                )}
              </div>
            </>
          )}
        </div>
        <a href="#privacy">Privacy & data</a>
      </section>
      <aside>
        <img src="/teacher.webp" alt="" />
        <h2>More time for teaching.</h2>
        <p>
          <Check size={18} /> Review every mark before it counts.
        </p>
      </aside>
    </main>
  );
}
