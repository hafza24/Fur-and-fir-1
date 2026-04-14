// /src/hooks/useSwipeGesture.ts
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';

interface SwipeGestureOptions {
  enabled?: boolean;
  direction?: 'left' | 'right';
  maxSwipe?: number;
  openThreshold?: number;
}

interface SwipeHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
}

interface SwipeGestureResult {
  handlers: SwipeHandlers;
  style: CSSProperties;
  isOpen: boolean;
  isDragging: boolean;
  revealProgress: number;
  close: () => void;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const useSwipeGesture = ({
  enabled = true,
  direction = 'left',
  maxSwipe = 92,
  openThreshold = 56,
}: SwipeGestureOptions = {}): SwipeGestureResult => {
  const pointerIdRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const hasHorizontalIntentRef = useRef(false);
  const translateXRef = useRef(0);

  const [translateX, setTranslateX] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Determine allowed swipe direction (negative = left, positive = right)
  const isLeft = direction === 'left';
  const minTranslate = isLeft ? -maxSwipe : 0;
  const maxTranslate = isLeft ? 0 : maxSwipe;

  const close = useCallback(() => {
    setTranslateX(0);
    translateXRef.current = 0;
    setIsOpen(false);
    setIsDragging(false);
  }, []);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled) return;
    pointerIdRef.current = event.pointerId;
    startXRef.current = event.clientX;
    startYRef.current = event.clientY;
    hasHorizontalIntentRef.current = false;
    setIsDragging(false);
  }, [enabled]);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || pointerIdRef.current !== event.pointerId) return;

    const deltaX = event.clientX - startXRef.current;
    const deltaY = event.clientY - startYRef.current;

    if (!hasHorizontalIntentRef.current) {
      if (Math.abs(deltaX) < 4 && Math.abs(deltaY) < 4) return;
      // If vertical movement dominates, cancel swipe
      if (Math.abs(deltaY) > Math.abs(deltaX)) {
        pointerIdRef.current = null;
        return;
      }
      hasHorizontalIntentRef.current = true;
    }

    event.preventDefault();

    // For right swipe we allow positive deltaX, for left swipe negative deltaX
    let nextTranslate = isLeft ? Math.min(0, deltaX) : Math.max(0, deltaX);
    nextTranslate = clamp(nextTranslate, minTranslate, maxTranslate);

    translateXRef.current = nextTranslate;
    setTranslateX(nextTranslate);
    setIsDragging(true);
  }, [enabled, isLeft, maxTranslate, minTranslate]);

  const finishGesture = useCallback(() => {
    if (!enabled) return;

    const absTranslate = Math.abs(translateXRef.current);
    const shouldOpen = absTranslate >= openThreshold;

    if (shouldOpen) {
      const target = isLeft ? -maxSwipe : maxSwipe;
      setTranslateX(target);
      translateXRef.current = target;
      setIsOpen(true);
    } else {
      setTranslateX(0);
      translateXRef.current = 0;
      setIsOpen(false);
    }

    pointerIdRef.current = null;
    hasHorizontalIntentRef.current = false;
    setIsDragging(false);
  }, [enabled, isLeft, maxSwipe, openThreshold]);

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || pointerIdRef.current !== event.pointerId) return;
    finishGesture();
  }, [enabled, finishGesture]);

  const onPointerCancel = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || pointerIdRef.current !== event.pointerId) return;
    finishGesture();
  }, [enabled, finishGesture]);

  const style = useMemo<CSSProperties>(() => ({
    transform: `translate3d(${translateX}px, 0, 0)`,
    transition: isDragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
    willChange: 'transform',
  }), [isDragging, translateX]);

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
    style,
    isOpen,
    isDragging,
    revealProgress: Math.min(1, Math.abs(translateX) / maxSwipe),
    close,
  };
};