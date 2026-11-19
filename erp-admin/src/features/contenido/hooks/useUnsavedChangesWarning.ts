"use client";

import { useEffect } from "react";

const EXIT_REQUEST_EVENT = "content-editor:request-exit";
const HISTORY_GUARD_KEY = "__contentEditorGuard";
const CONFIRM_MESSAGE = "Tienes cambios sin guardar. ¿Quieres salir y descartarlos?";

/** Call before actions such as signing out that navigate without using a link. */
export function requestContentEditorExit(): boolean {
  if (typeof window === "undefined") return true;
  return window.dispatchEvent(new Event(EXIT_REQUEST_EVENT, { cancelable: true }));
}

interface NavigationAttempt extends Event {
  navigationType?: string;
  destination?: { sameDocument?: boolean; url?: string };
}

/** Warn only while the editor contains changes that have not been saved. */
export function useUnsavedChangesWarning(isDirty: boolean): void {
  useEffect(() => {
    if (!isDirty) return;

    const wantsToStay = () => !window.confirm(CONFIRM_MESSAGE);

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    const onLinkClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) return;

      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;

      const destination = new URL(link.href, window.location.href);
      const current = new URL(window.location.href);
      if (
        destination.origin !== current.origin ||
        (destination.pathname === current.pathname && destination.search === current.search)
      ) return;

      if (wantsToStay()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const onExitRequest = (event: Event) => {
      if (wantsToStay()) event.preventDefault();
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onLinkClick, true);
    window.addEventListener(EXIT_REQUEST_EVENT, onExitRequest);

    // The Navigation API can cancel same-document Back/Forward before Next.js
    // unmounts the editor. Older browsers get a same-URL history guard.
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    let removeHistoryGuard = () => {};

    if (navigation) {
      const onNavigate = (event: Event) => {
        const attempt = event as NavigationAttempt;
        if (
          attempt.navigationType !== "traverse" ||
          !attempt.destination?.sameDocument ||
          !event.cancelable
        ) return;

        const destination = new URL(attempt.destination.url ?? window.location.href);
        const current = new URL(window.location.href);
        if (destination.pathname === current.pathname && destination.search === current.search) return;
        if (wantsToStay()) event.preventDefault();
      };
      navigation.addEventListener("navigate", onNavigate);
      removeHistoryGuard = () => navigation.removeEventListener("navigate", onNavigate);
    } else {
      const marker = String(Date.now()) + ":" + String(Math.random());
      const editorUrl = window.location.href;
      const state = window.history.state;
      const guardState = {
        ...(typeof state === "object" && state !== null ? state : {}),
        [HISTORY_GUARD_KEY]: marker,
      };
      window.history.pushState(guardState, "", editorUrl);
      let leavingByHistory = false;

      const onPopState = () => {
        if (leavingByHistory) return;
        if (wantsToStay()) {
          window.history.pushState(guardState, "", editorUrl);
        } else {
          leavingByHistory = true;
          window.removeEventListener("popstate", onPopState);
          window.history.go(-1);
        }
      };
      window.addEventListener("popstate", onPopState);
      removeHistoryGuard = () => {
        window.removeEventListener("popstate", onPopState);
        if (
          !leavingByHistory &&
          window.location.href === editorUrl &&
          window.history.state?.[HISTORY_GUARD_KEY] === marker
        ) {
          window.history.back();
        }
      };
    }

    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onLinkClick, true);
      window.removeEventListener(EXIT_REQUEST_EVENT, onExitRequest);
      removeHistoryGuard();
    };
  }, [isDirty]);
}
