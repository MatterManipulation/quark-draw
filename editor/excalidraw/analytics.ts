// Keep call sites upstream-compatible; Draw never sends analytics.
export const trackEvent = (
  _category: string,
  _action: string,
  _label?: string,
  _value?: number,
): void => {};
