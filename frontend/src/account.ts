import { API_BASE } from "./api/assessmentApi";
export type User = {
  id: string;
  name: string;
  email: string;
  hasPassword: number;
};
export type Session = {
  user: User | null;
  google: boolean;
  verify: boolean;
  emailPaused: boolean;
};
export type Item = {
  id: string;
  title: string;
  student: string;
  createdAt: string;
  status: string;
  percentage: number | null;
  questions: number;
};
export async function api<T>(
  path: string,
  body?: unknown,
  remove = false,
): Promise<T> {
  const response = await fetch(API_BASE + path, {
    credentials: "include",
    signal: AbortSignal.timeout(20000),
    ...(remove
      ? { method: "DELETE" }
      : body !== undefined
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
  });
  if (response.status === 401 && path !== "/auth/login")
    window.dispatchEvent(new Event("expired"));
  const data = await response.json().catch(() => {
    throw Error("The server is unavailable. Please try again.");
  });
  if (!response.ok)
    throw Error(data.message || "Request failed. Please try again.");
  return data;
}
export const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
