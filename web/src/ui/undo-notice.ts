import { canUndoHide, lastHidden, undoNoticeText } from "./not-interested.ts";

export function undoNoticeView(): string | null {
  if (!canUndoHide()) {
    return null;
  }
  return undoNoticeText(lastHidden.value);
}
