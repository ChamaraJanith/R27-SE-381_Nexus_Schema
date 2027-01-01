/**
 * Shared client-side identity & heartbeat helpers for preventing accidental
 * deallocation of the shared Azure VM while another teammate is active.
 */

export const VM_SESSION_ID_KEY = 'nexus_vm_session_id';
export const VM_MEMBER_NAME_KEY = 'nexus_vm_member_name';
export const VM_HEARTBEAT_INTERVAL_MS = 30_000;

/** Returns a stable per-browser session ID persisted in `localStorage`. */
export function getOrCreateVmSessionId(): string {
  try {
    const existing = window.localStorage.getItem(VM_SESSION_ID_KEY);
    if (existing && existing.trim().length > 0) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(VM_SESSION_ID_KEY, generated);
    return generated;
  } catch {
    return `ephemeral-${Date.now()}`;
  }
}

/** Returns the user's optional display name for VM presence badges. */
export function getStoredVmMemberName(): string {
  try {
    return window.localStorage.getItem(VM_MEMBER_NAME_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

/** Persists the user's display name for VM presence badges. */
export function setStoredVmMemberName(name: string): void {
  try {
    const clean = name.trim();
    if (clean) {
      window.localStorage.setItem(VM_MEMBER_NAME_KEY, clean);
    } else {
      window.localStorage.removeItem(VM_MEMBER_NAME_KEY);
    }
  } catch {
    // Ignore storage errors (e.g., private browsing restrictions)
  }
}
