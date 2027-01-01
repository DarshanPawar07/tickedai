import { useEffect, useState, useCallback, type FormEvent } from "react";
import {
  LayoutDashboard,
  Files,
  CircleHelp,
  Settings,
  LogOut,
  Plus,
  Search,
  ChevronRight,
  FileText,
  ChartNoAxesCombined,
  CheckCheck,
  Menu,
  X,
  ArrowRight,
  FolderOpen,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Account, Landing, Logo, Guide, Privacy } from "./Public";
import { api, message, type Session, type Item, type User } from "./account";
import Workflow from "./Workflow";
import { clearSavedAssessmentId } from "./stores/assessmentStore";

function Profile({
  user,
  refresh,
  emailPaused,
}: {
  user: User;
  refresh: () => Promise<void>;
  emailPaused: boolean;
}) {
  const [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  async function update(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      await api(
        "/auth/profile",
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      await refresh();
      setNotice("Profile updated.");
    } catch (err) {
      setNotice(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="reading">
      <h1>Account settings</h1>
      <form onSubmit={update}>
        <label>
          Full name
          <input
            name="name"
            autoComplete="name"
            defaultValue={user.name}
            required
            maxLength={70}
          />
        </label>
        <label>
          Email address
          <input value={user.email} readOnly />
        </label>
        {notice && <p role="status">{notice}</p>}
        <button className="btn" disabled={busy}>
          Save changes
        </button>
      </form>
      <h3>Sign-in & security</h3>
      {emailPaused ? <p>Password reset emails are temporarily paused.</p> : <>
      <p>
        Use a link sent to your email to set a new password and sign out of all
        devices.
      </p>
      <a className="under" href="#forgot">
        Request a password link
      </a>
      </>}
      <h3>Assessment data</h3>
      <a className="under" href="#privacy">
        Privacy & data
      </a>
    </section>
  );
}
function History({ user, home }: { user: User; home: boolean }) {
  const [items, setItems] = useState<Item[] | null>(null),
    [error, setError] = useState(""),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [page, setPage] = useState(0);
  useEffect(() => {
    let live = true,
      timer: number;
    async function load() {
      try {
        const { assessments } = await api<{ assessments: Item[] }>(
          "/assessment",
        );
        if (live) {
          setItems(assessments);
          setError("");
          if (
            assessments.some(
              (i) =>
                !["completed", "failed", "rate_limited", "created"].includes(
                  i.status,
                ),
            )
          )
            timer = window.setTimeout(load, 5000);
        }
      } catch (err) {
        if (live) setError(message(err));
      }
    }
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  const [deleting, setDeleting] = useState(false);
  async function remove(item: Item) {
    if (
      !window.confirm(
        "Permanently delete " +
          item.student +
          " and its question paper, rendered pages and results?",
      )
    )
      return;
    setDeleting(true);
    try {
      await api("/assessment/" + item.id, undefined, true);
      setItems((old) => old?.filter((entry) => entry.id !== item.id) ?? null);
      setPage(0);
    } catch (e) {
      setError(message(e));
    } finally {
      setDeleting(false);
    }
  }
  const rows = items ?? [],
    done = rows.filter((i) => i.status === "completed");
  const filtered = rows.filter(
    (i) =>
      (filter === "all" ||
        (filter === "complete") === (i.status === "completed")) &&
      [i.title, i.student]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const average = done.length
    ? Math.round(
        done.reduce((sum, i) => sum + (i.percentage ?? 0), 0) / done.length,
      ) + "%"
    : "—";
  const visible = home
    ? rows.slice(0, 5)
    : filtered.slice(page * 10, page * 10 + 10);
  return (
    <>
      <div className="dashhead">
        <div>
          <div className="overline">
            {home
              ? new Date().toLocaleDateString(undefined, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })
              : "Workspace"}
          </div>
          <h1>{home ? "Hello, " + user.name.split(" ")[0] : "Assessments"}</h1>
        </div>
        <a className="btn" href="#new">
          <Plus size={18} />
          New assessment
        </a>
      </div>
      {error ? (
        <div role="alert">
          {error} <button onClick={() => location.reload()}>Retry</button>
        </div>
      ) : !items ? (
        <p role="status">Loading assessments…</p>
      ) : (
        <>
          {home && (
            <div className="metrics">
              {(
                [
                  [Files, "Assessments", rows.length],
                  [CheckCheck, "Completed", done.length],
                  [ChartNoAxesCombined, "Average score", average],
                ] as const
              ).map(([Icon, label, value]) => (
                <div key={label}>
                  <span className="illustrated">
                    <Icon />
                  </span>
                  <div>
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
          <section className="history">
            {home ? (
              <div className="listhead">
                <h2>Recent assessments</h2>
                <a href="#assessments">
                  View all <ArrowRight size={16} />
                </a>
              </div>
            ) : (
              <div className="filters">
                <div>
                  <Search size={18} />
                  <input
                    type="search"
                    aria-label="Search assessments"
                    placeholder="Search by PDF name"
                    value={query}
                    onChange={(e) => {
                      setPage(0);
                      setQuery(e.target.value);
                    }}
                  />
                </div>
                <select
                  aria-label="Filter by status"
                  value={filter}
                  onChange={(e) => {
                    setPage(0);
                    setFilter(e.target.value);
                  }}
                >
                  <option value="all">All statuses</option>
                  <option value="complete">Completed</option>
                  <option value="pending">Incomplete</option>
                </select>
              </div>
            )}
            {!rows.length ? (
              <div className="welcome">
                <div>
                  <h2>Ready for your first paper?</h2>
                  <p>
                    Upload the question paper and a handwritten answer sheet.
                    Your results will appear here.
                  </p>
                  <a className="under" href="#new">
                    Upload your PDFs <ArrowRight size={16} />
                  </a>
                </div>
                <img src="/teacher.webp" alt="" />
              </div>
            ) : !visible.length ? (
              <p className="empty">
                <FolderOpen /> No assessments match your search.
              </p>
            ) : (
              visible.map((i) => {
                const completed = i.status === "completed",
                  pending = ["failed", "created", "rate_limited"].includes(
                    i.status,
                  );
                return (
                  <div key={i.id} className="row">
                    <a
                      className="record"
                      href={
                        "#" + (completed ? "result" : "progress") + "/" + i.id
                      }
                    >
                      <span className="filebadge">
                        <FileText />
                      </span>
                      <div>
                        <strong>{i.title}</strong>
                        <small>{i.student}</small>
                      </div>
                      <time>
                        {new Date(i.createdAt).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </time>
                      <span
                        className={
                          "state " +
                          (completed ? "done" : pending ? "waiting" : "")
                        }
                      >
                        {completed
                          ? "Completed"
                          : pending
                            ? "Resume"
                            : "In progress"}
                      </span>
                      <b>{completed ? i.percentage + "%" : "—"}</b>
                      <ChevronRight size={17} />
                    </a>
                    {!home && (
                      <button
                        className="trash"
                        disabled={deleting}
                        onClick={() => remove(i)}
                        aria-label={"Delete " + i.student}
                      >
                        <Trash2 size={17} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
            {!home && filtered.length > 10 && (
              <div className="pager">
                <button disabled={!page} onClick={() => setPage(page - 1)}>
                  Previous
                </button>{" "}
                Page {page + 1} of {Math.ceil(filtered.length / 10)}{" "}
                <button
                  disabled={10 * (page + 1) >= filtered.length}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
          {home && (
            <div className="reminder">
              <ShieldCheck size={22} />
              <span>
                Remove student identifiers before uploading. Check AI feedback
                against your marking scheme.
              </span>
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function App() {
  const [route, setRoute] = useState(location.hash.slice(1)),
    [session, setSession] = useState<Session>(),
    [error, setError] = useState(""),
    [open, setOpen] = useState(false);
  const [page, detail = ""] = route.split("/");
  const refresh = useCallback(async () => {
    const next = await api<Session>("/auth/session");
    setSession(next);
    setError("");
  }, []);
  useEffect(() => {
    function sync() {
      if (document.visibilityState === "visible")
        void refresh().catch(() =>
          setError("Connection lost. Reload to retry."),
        );
    }
    document.addEventListener("visibilitychange", sync);
    function change() {
      setRoute(location.hash.slice(1));
      setOpen(false);
      window.scrollTo(0, 0);
    }
    function expired() {
      clearSavedAssessmentId();
      setSession((old) => old && { ...old, user: null });
      location.hash = "login";
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("hashchange", change);
    window.addEventListener("expired", expired);
    window.addEventListener("keydown", escape);
    void refresh().catch((err) => setError(message(err)));
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("hashchange", change);
      window.removeEventListener("expired", expired);
      window.removeEventListener("keydown", escape);
    };
  }, [refresh]);
  useEffect(() => {
    if (session && ["how", "faq"].includes(page))
      document.getElementById(page)?.scrollIntoView();
    if (
      session &&
      !session.user &&
      /^(result|progress)\/[a-f0-9-]{36}$/.test(route)
    )
      sessionStorage.setItem("returnTo", route);
  }, [route, page, session]);
  async function logout() {
    try {
      await api("/auth/logout", {});
      clearSavedAssessmentId();
      sessionStorage.removeItem("returnTo");
      setSession((old) => old && { ...old, user: null });
      location.hash = "login";
    } catch (err) {
      setError(message(err));
    }
  }
  if (!session)
    return (
      <main className="center">
        <Logo />
        {error ? (
          <>
            <p role="alert">Could not connect to tickedai.</p>
            <button className="btn" onClick={() => location.reload()}>
              Retry
            </button>
          </>
        ) : (
          <p>Opening your workspace…</p>
        )}
      </main>
    );
  const user = session.user;
  if (["how", "faq"].includes(page) || (!page && !user))
    return <Landing signed={!!user} />;
  if (page === "privacy" && !user)
    return (
      <div className="wrap">
        <header className="top">
          <Logo />
          <a href="#login">Log in</a>
        </header>
        <Privacy />
      </div>
    );
  if (!user || ["forgot", "activate", "reset"].includes(page))
    return (
      <Account
        key={route}
        page={
          ["forgot", "register", "activate", "reset"].includes(page)
            ? page
            : "login"
        }
        detail={detail}
        session={session}
        refresh={refresh}
      />
    );
  const links = [
    ["dashboard", "Overview", LayoutDashboard],
    ["assessments", "Assessments", Files],
    ["new", "New assessment", Plus],
    ["help", "Help & guides", CircleHelp],
    ["settings", "Settings", Settings],
  ] as const;
  return (
    <div className={"shell " + (open ? "menu-open" : "")}>
      <div className="mobilehead">
        <Logo home="dashboard" />
        <button
          onClick={() => setOpen(!open)}
          aria-label="Menu"
          aria-expanded={open}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
      {open && (
        <button
          className="scrim"
          onClick={() => setOpen(false)}
          aria-label="Close navigation"
        />
      )}
      <aside className="rail">
        <Logo home="dashboard" />
        <div className="overline">Workspace</div>
        <nav>
          {links.map(([key, label, Icon]) => (
            <a
              key={key}
              href={"#" + key}
              aria-current={(page || "dashboard") === key ? "page" : undefined}
            >
              <Icon size={19} />
              {label}
            </a>
          ))}
        </nav>
        <div className="person">
          <a href="#settings">
            <b>{user.name.slice(0, 1).toUpperCase()}</b>
            <div>
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </div>
          </a>
          <button onClick={logout}>
            <LogOut size={17} />
            Log out
          </button>
        </div>
      </aside>
      <main className="desk" key={user.id + route}>
        {error && <p role="alert">{error}</p>}
        {page === "privacy" ? (
          <Privacy />
        ) : page === "help" ? (
          <>
            <h1>Help & guides</h1>
            <Guide />
            <article className="reading">
              <h3>Preparing scans</h3>
              <p>
                Use upright PDFs with legible handwriting, visible marks and
                clear question labels. Each PDF may contain up to 100 pages and
                20 MB.
              </p>
              <h3>Interrupted processing</h3>
              <p>
                Open Assessments, choose the unfinished paper and select Resume
                assessment. Saved pages and grades are reused.
              </p>
              <h3>Optional questions</h3>
              <p>
                For equal-mark alternatives on the same page, one option counts.
                Check the selected branch and verify every grade before
                recording it.
              </p>
              <a className="under" href="#privacy">
                Privacy & data
              </a>
            </article>
          </>
        ) : page === "settings" ? (
          <Profile user={user} refresh={refresh} emailPaused={session.emailPaused} />
        ) : page === "new" ||
          (["progress", "result"].includes(page) &&
            /^[a-f0-9-]{36}$/i.test(detail)) ? (
          <Workflow resume={page === "progress" ? detail : undefined} />
        ) : (
          <History user={user} home={page !== "assessments"} />
        )}
      </main>
    </div>
  );
}
