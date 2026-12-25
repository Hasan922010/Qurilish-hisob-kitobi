export const DRAFT_PREFIX = "qurilish_erp_draft_v1_";

export function loadDraft<T>(key: string, fallback: T): { value: T; restored: boolean } {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + key);
    if (!raw) return { value: fallback, restored: false };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { value: fallback, restored: false };
    }
    return { value: { ...fallback, ...parsed }, restored: true };
  } catch {
    return { value: fallback, restored: false };
  }
}

export function saveDraft<T>(key: string, value: T): void {
  try {
    localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function hasDraft(key: string): boolean {
  try {
    return Boolean(localStorage.getItem(DRAFT_PREFIX + key));
  } catch {
    return false;
  }
}

export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(DRAFT_PREFIX + key);
  } catch {
    // ignore
  }
}

export function countSavedDrafts(): number {
  let count = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) count += 1;
    }
  } catch {
    // ignore
  }
  return count;
}

export function clearAllDrafts(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}
