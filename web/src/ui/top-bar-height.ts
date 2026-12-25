export function followTopBarHeight(): void {
  const topBar = document.querySelector(".topbar") as HTMLElement;
  new ResizeObserver(function keepHeight() {
    document.documentElement.style.setProperty("--topbar-height", topBar.offsetHeight + "px");
  }).observe(topBar);
}
