const key = "tickedai-current-assessment";

// Browser storage may be disabled. Keep the current tab usable in that case.
export function saveAssessmentId(id: string) {
  try { sessionStorage.setItem(key, id); } catch { /* optional */ }
}

export function getSavedAssessmentId() {
  try {
    const id = sessionStorage.getItem(key);
    return id && /^[a-f0-9-]{36}$/i.test(id) ? id : null;
  } catch { return null; }
}

export function clearSavedAssessmentId() {
  try { sessionStorage.removeItem(key); } catch { /* optional */ }
}
