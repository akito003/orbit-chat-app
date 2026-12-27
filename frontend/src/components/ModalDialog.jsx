import { useCallback, useEffect, useRef } from "react";
import { animate } from "animejs";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";

const OPEN_DURATION = 220;
const CLOSE_DURATION = 180;

/**
 * Accessible wrapper around the native HTML <dialog> modal element.
 * Handles top-layer presentation, animated enter/exit, Esc/back-gesture and
 * outside-click dismissal, focus containment, and scroll-chaining prevention.
 */
const ModalDialog = ({
  isOpen,
  onClose,
  labelledBy,
  maxWidthClass = "max-w-md",
  dialogClassName,
  panelClassName = "w-full",
  children,
}) => {
  const dialogRef = useRef(null);
  const panelRef = useRef(null);
  const openAnimationRef = useRef(null);
  const closeAnimationRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const suppressNativeCloseRef = useRef(false);
  const previousFocusRef = useRef(null);
  const isOpenRef = useRef(isOpen);
  const onCloseRef = useRef(onClose);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const resetPanelStyles = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.style.opacity = "";
    panel.style.transform = "";
  }, []);

  const restorePreviousFocus = useCallback(() => {
    const target = previousFocusRef.current;
    previousFocusRef.current = null;
    if (
      target &&
      target.isConnected !== false &&
      typeof target.focus === "function"
    ) {
      try {
        target.focus();
      } catch {
        // Ignore focus errors if element is no longer focusable
      }
    }
  }, []);

  const closeDialogNow = useCallback(() => {
    const dialog = dialogRef.current;
    closeAnimationRef.current = null;

    if (dialog?.open) {
      suppressNativeCloseRef.current = true;
      dialog.close();
    }
    if (dialog) {
      dialog.dataset.motionState = "closed";
    }
    resetPanelStyles();
    restorePreviousFocus();
  }, [resetPanelStyles, restorePreviousFocus]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const panel = panelRef.current;
    if (!dialog || !panel) return;

    openAnimationRef.current?.cancel?.();
    openAnimationRef.current = null;

    if (isOpen) {
      closeAnimationRef.current?.cancel?.();
      closeAnimationRef.current = null;

      if (!dialog.open && typeof dialog.showModal === "function") {
        if (typeof document !== "undefined" && document.activeElement !== dialog) {
          previousFocusRef.current = document.activeElement;
        }
        dialog.showModal();
      }
      dialog.dataset.motionState = "open";

      if (reducedMotion) {
        resetPanelStyles();
      } else {
        panel.style.opacity = "0";
        panel.style.transform = "translateY(10px) scale(0.985)";
        openAnimationRef.current = animate(panel, {
          opacity: [0, 1],
          translateY: [10, 0],
          scale: [0.985, 1],
          duration: OPEN_DURATION,
          ease: "outQuart",
        });
      }
      return;
    }

    if (!dialog.open) {
      dialog.dataset.motionState = "closed";
      return;
    }

    dialog.dataset.motionState = "closing";

    if (reducedMotion) {
      closeDialogNow();
      return;
    }

    const closingAnimation = animate(panel, {
      opacity: 0,
      translateY: 8,
      scale: 0.985,
      duration: CLOSE_DURATION,
      ease: "inQuad",
      onComplete: () => {
        if (closeAnimationRef.current !== closingAnimation) return;
        if (isOpenRef.current) return;
        closeDialogNow();
      },
    });
    closeAnimationRef.current = closingAnimation;
  }, [closeDialogNow, isOpen, reducedMotion, resetPanelStyles]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      openAnimationRef.current?.cancel?.();
      closeAnimationRef.current?.cancel?.();
      if (dialog?.open) {
        suppressNativeCloseRef.current = true;
        dialog.close();
        restorePreviousFocus();
      }
    };
  }, [restorePreviousFocus]);

  const requestClose = useCallback(() => {
    onCloseRef.current?.();
  }, []);

  const isOutsideDialog = (event) => {
    const dialog = dialogRef.current;
    if (!dialog || event.target !== dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  const handlePointerDown = (event) => {
    pressedOutsideRef.current = isOutsideDialog(event);
  };

  const handlePointerUp = (event) => {
    if (pressedOutsideRef.current && isOutsideDialog(event)) {
      requestClose();
    }
    pressedOutsideRef.current = false;
  };

  const handleNativeClose = () => {
    if (suppressNativeCloseRef.current) {
      suppressNativeCloseRef.current = false;
      return;
    }
    requestClose();
  };

  return (
    <dialog
      ref={dialogRef}
      closedby="none"
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClose={handleNativeClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      className={
        dialogClassName ||
        `m-auto w-[calc(100%-2rem)] ${maxWidthClass} bg-transparent p-0 border-0 text-text focus:outline-none`
      }
    >
      <div ref={panelRef} className={panelClassName}>
        {children}
      </div>
    </dialog>
  );
};

export default ModalDialog;
