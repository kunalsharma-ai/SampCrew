import { createContext, type RefObject, useContext, useEffect, useRef, useState } from 'react';
import { Keyboard, type KeyboardEvent, Platform, TextInput, type View } from 'react-native';

/**
 * The keyboard never covers what is being typed (Kunal, 4 December 2026: "the keyboard appears and I'm unable to type
 * my password").
 *
 * Android apps now draw edge to edge, so the window no longer shrinks when the keyboard opens and the old
 * KeyboardAvoidingView trick did nothing there; on iPhone it was applied twice on the sign-in screen. Instead each
 * screen measures how much of itself the keyboard covers and adds that much room at the bottom of its scroll, then
 * scrolls the focused field into view. On a phone where the window does shrink, the overlap measures 0 and nothing
 * is added, so it is right either way.
 */

/** How far apart the bottom of `frame` (in the window) and the top of the keyboard are: the room to add. */
export function keyboardOverlap(frame: { y: number; height: number }, keyboardTop: number): number {
  return Math.max(0, Math.round(frame.y + frame.height - keyboardTop));
}

/** How far to scroll so a field (in the window) sits above the keyboard with a margin; 0 when it already does. */
export function scrollToReveal(field: { y: number; height: number }, keyboardTop: number, margin = 24): number {
  return Math.max(0, Math.round(field.y + field.height + margin - keyboardTop));
}

const SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

/** The keyboard's top edge in the window while it is open, else null. */
export function useKeyboardTop(): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const a = Keyboard.addListener(SHOW, (e: KeyboardEvent) => setTop(e.endCoordinates.screenY));
    const b = Keyboard.addListener(HIDE, () => setTop(null));
    const c = Platform.OS === 'ios' ? Keyboard.addListener('keyboardWillChangeFrame', (e: KeyboardEvent) => setTop(e.endCoordinates.screenY)) : null;
    return () => {
      a.remove();
      b.remove();
      c?.remove();
    };
  }, []);
  return top;
}

/** The room the keyboard takes from the view behind `ref` (0 when closed or when the window already shrank). */
export function useKeyboardInset(ref: RefObject<View | null>): { inset: number; keyboardTop: number | null } {
  const keyboardTop = useKeyboardTop();
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (keyboardTop === null) return setInset(0);
    const node = ref.current;
    if (!node) return;
    node.measureInWindow((_x, y, _w, height) => setInset(keyboardOverlap({ y, height }, keyboardTop)));
  }, [keyboardTop, ref]);
  return { inset, keyboardTop };
}

/** Scrolls a screen so the focused field is above the keyboard. Given by Screen; fields call it when focused. */
export interface Reveal {
  reveal(): void;
}
export const RevealContext = createContext<Reveal | null>(null);

/** Asks the screen around a field to bring it above the keyboard (after the keyboard had a moment to open). */
export function useReveal() {
  const ctx = useContext(RevealContext);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return () => {
    if (!ctx) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => ctx.reveal(), Platform.OS === 'android' ? 280 : 120);
  };
}

/** The field that has the keyboard now, measured in the window (null when none or on the web). */
export function focusedFieldFrame(cb: (frame: { y: number; height: number } | null) => void) {
  const input = TextInput.State.currentlyFocusedInput?.() as unknown as View | null;
  if (!input || typeof (input as View).measureInWindow !== 'function') return cb(null);
  (input as View).measureInWindow((_x, y, _w, height) => cb({ y, height }));
}
