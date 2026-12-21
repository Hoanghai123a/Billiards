export type PrintMode = "direct" | "station";

const PRINT_MODE_KEY = "billiard:print-mode:v1";

function savePrintMode(mode: PrintMode) {
  try {
    window.localStorage.setItem(PRINT_MODE_KEY, mode);
  } catch {
    // Private browsing and restricted WebViews can deny localStorage access.
  }
}

export function getPrintMode(): PrintMode {
  if (typeof window === "undefined") return "station";

  const requestedMode = new URLSearchParams(window.location.search).get("print");
  if (requestedMode === "direct" || requestedMode === "station") {
    savePrintMode(requestedMode);
    return requestedMode;
  }

  try {
    return window.localStorage.getItem(PRINT_MODE_KEY) === "direct" ? "direct" : "station";
  } catch {
    return "station";
  }
}
