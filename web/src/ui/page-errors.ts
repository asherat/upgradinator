import { createApp } from "vue";
import type { App, Component } from "vue";
import { setStatus } from "../state.ts";

function messageOf(problem: unknown): string {
  if (problem instanceof Error) {
    return problem.message;
  }
  return String(problem);
}

export function reportPageError(problem: unknown): void {
  console.error(problem);
  setStatus("Something went wrong (" + messageOf(problem) + "). Reload the page, and report it if it happens again.", "error");
}

function reportErrorEvent(event: ErrorEvent): void {
  reportPageError(event.error || event.message);
}

function reportRejection(event: PromiseRejectionEvent): void {
  reportPageError(event.reason);
}

export function watchPageErrors(): void {
  window.addEventListener("error", reportErrorEvent);
  window.addEventListener("unhandledrejection", reportRejection);
}

export function createPageApp(component: Component, props?: Record<string, unknown>): App {
  const app = createApp(component, props);
  app.config.errorHandler = reportPageError;
  return app;
}
