/**
 * Keep the scroll position of an element while its content changes size, until
 * the user scrolls.
 *
 * No signal reports all these changes: notebook cells attach and render in
 * steps, and an editor measures its lines after showing them. So this observes
 * the size of the content, like the JupyterLab windowed list.
 *
 * @param scroller The element that scrolls.
 * @param content The element whose size changes.
 * @param offset A function that returns the distance to scroll, or null to
 * stop.
 * @param onStop A function to call when the corrections stop.
 * @returns A function that stops the corrections.
 */
export function keepScrollPosition(
  scroller: HTMLElement,
  content: Element,
  offset: () => number | null,
  onStop: () => void
): () => void {
  const events = ['wheel', 'keydown', 'pointerdown'];
  let expected = scroller.scrollTop;
  // Whether the content was too short to reach the position.
  let atEnd = false;
  let frame = 0;
  // The number of frames left to correct the position again.
  let frames = 0;
  const correct = (): void => {
    const distance = offset();
    if (distance === null) {
      stop();
      return;
    }
    const target = scroller.scrollTop + distance;
    scroller.scrollTop = target;
    expected = scroller.scrollTop;
    atEnd = expected < target - 1;
    // The content can change size once it is shown at its new position.
    if (Math.abs(distance) > 1 && frames-- > 0) {
      // A resize can come while a frame is pending: keep only one frame.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(correct);
    }
  };
  const observer = new ResizeObserver(() => {
    frames = 5;
    correct();
  });
  const onScroll = (): void => {
    const top = scroller.scrollTop;
    // The content got shorter, which moved the view up.
    if (atEnd && top < expected) {
      expected = top;
    } else if (Math.abs(top - expected) > 1) {
      // The scrollbar or other code moved the view.
      stop();
    }
  };
  const stop = (): void => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    events.forEach(type => scroller.removeEventListener(type, stop, true));
    scroller.removeEventListener('scroll', onScroll);
    scroller.style.overflowAnchor = '';
    onStop();
  };
  events.forEach(type => scroller.addEventListener(type, stop, true));
  scroller.addEventListener('scroll', onScroll);
  // The browser's scroll anchoring would also move the view.
  scroller.style.overflowAnchor = 'none';
  observer.observe(content);
  return stop;
}
