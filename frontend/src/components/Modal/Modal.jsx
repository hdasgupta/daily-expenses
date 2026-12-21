/**
 * @file frontend/src/components/Modal/Modal.jsx
 * @description Shared React UI component for Modal.
 * @exports Modal
 */

import React from "react";
import { X } from "lucide-react";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";

export default function Modal({ open, title, onClose, children, footer, cardClassName = "" }) {
  const { mounted, closing } = useAnimatedPresence(Boolean(open), 190);
  if (!mounted) return null;
  const stateClass = closing ? " is-closing" : "";
  return (
    <div
      className={`modal-backdrop${stateClass}`}
      role="presentation"
      onMouseDown={closing ? undefined : onClose}
    >
      <div
        className={`modal-card${cardClassName ? ` ${cardClassName}` : ""}${stateClass}`}
        role="dialog"
        aria-modal="true"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="icon-button" title="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}
