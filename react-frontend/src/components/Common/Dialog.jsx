import React, { useLayoutEffect, useRef } from "react";
import Icon from "./Icon";

/**
 * A modal window. The browser's own <dialog> keeps the focus inside, closes on Escape and gives the
 * focus back afterwards. `labelledBy` is the id of the heading inside.
 */
export default function Dialog({ labelledBy, className = "", onClose, children }) {
  const ref = useRef(null);
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // Chrome closes on a second Escape without asking
      onClose={() => !ref.current?.open && onClose()}
      // The dialog itself is only hit outside its content. Selecting text and letting go there must not close it.
      onMouseDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => e.target === e.currentTarget && pressedOutside.current && onClose()}
    >
      <div className="dialog-content">
        <button type="button" className="btn btn-icon dialog-close" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        {children}
      </div>
    </dialog>
  );
}

/** Asks before something that cannot be undone. */
export function ConfirmDialog({ title, children, action, onConfirm, onCancel }) {
  return (
    <Dialog labelledBy="confirm-title" className="dialog-small" onClose={onCancel}>
      <div className="dialog-body">
        <h2 id="confirm-title">{title}</h2>
        <p>{children}</p>
        <div className="button-row">
          <button type="button" className="btn btn-danger" onClick={onConfirm}>
            {action}
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </Dialog>
  );
}
