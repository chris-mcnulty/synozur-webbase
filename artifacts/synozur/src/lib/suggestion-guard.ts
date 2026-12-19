// Binds an async AI suggestion to the image it was requested for. The detail
// view reports which image is on screen (or null when closed); a reply is
// applied only if that same image is still showing, so a slow reply for
// image A can never fill — and then be saved onto — image B.
export interface SuggestionGuard {
  /** Image currently shown, or null when the detail view is closed. */
  setActive(id: string | null): void;
  /** Run `request` for `id`; `apply` runs only if `id` is still active. */
  run<T>(
    id: string,
    request: () => Promise<T>,
    apply: (value: T) => void,
    onError?: (err: unknown) => void,
  ): Promise<boolean>;
}

export function createSuggestionGuard(initial: string | null = null): SuggestionGuard {
  let active = initial;
  return {
    setActive(id) {
      active = id;
    },
    async run(id, request, apply, onError) {
      try {
        const value = await request();
        if (active !== id) return false;
        apply(value);
        return true;
      } catch (err) {
        if (active === id) onError?.(err);
        return false;
      }
    },
  };
}
