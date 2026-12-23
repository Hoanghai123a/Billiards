import { useEffect } from "react";

const KEYBOARD_THRESHOLD = 80;
const FOCUSABLE_SELECTOR = "input, textarea, select, [contenteditable=\"true\"]";

function getViewport() {
  const viewport = window.visualViewport;
  return {
    height: viewport?.height ?? window.innerHeight,
    offsetTop: viewport?.offsetTop ?? 0,
    width: viewport?.width ?? window.innerWidth,
  };
}

function updateViewportVars() {
  const root = document.documentElement;
  const viewport = getViewport();
  const keyboardInset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
  const keyboardOpen = keyboardInset > KEYBOARD_THRESHOLD;

  root.style.setProperty("--app-viewport-height", `${Math.round(viewport.height)}px`);
  root.style.setProperty("--app-viewport-width", `${Math.round(viewport.width)}px`);
  root.style.setProperty("--keyboard-inset", `${Math.round(keyboardInset)}px`);
  root.classList.toggle("keyboard-open", keyboardOpen);
  return keyboardOpen;
}

function keepFocusedFieldVisible() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.matches(FOCUSABLE_SELECTOR)) return;

  const viewport = getViewport();
  const rect = active.getBoundingClientRect();
  const safeTop = viewport.offsetTop + 12;
  const safeBottom = viewport.offsetTop + viewport.height - 16;
  if (rect.top >= safeTop && rect.bottom <= safeBottom) return;

  // Let the browser choose the correct nested scroll container, then re-check
  // after the keyboard animation has settled on iOS and Android WebViews.
  active.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  window.setTimeout(() => {
    if (document.activeElement === active) active.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  }, 220);
}

export default function KeyboardViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    let focusTimer = 0;

    const refresh = () => {
      const keyboardOpen = updateViewportVars();
      if (keyboardOpen) {
        window.clearTimeout(focusTimer);
        focusTimer = window.setTimeout(keepFocusedFieldVisible, 80);
      }
    };
    const onFocusIn = () => {
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        updateViewportVars();
        keepFocusedFieldVisible();
      }, 80);
    };
    const onFocusOut = () => window.setTimeout(updateViewportVars, 120);

    updateViewportVars();
    window.addEventListener("resize", refresh, { passive: true });
    window.addEventListener("orientationchange", refresh, { passive: true });
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("focusout", onFocusOut);
    viewport?.addEventListener("resize", refresh, { passive: true });
    viewport?.addEventListener("scroll", refresh, { passive: true });

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("resize", refresh);
      window.removeEventListener("orientationchange", refresh);
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("focusout", onFocusOut);
      viewport?.removeEventListener("resize", refresh);
      viewport?.removeEventListener("scroll", refresh);
      document.documentElement.classList.remove("keyboard-open");
    };
  }, []);

  return null;
}
