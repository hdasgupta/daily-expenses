/**
 * @file frontend/src/components/RequiredStar/RequiredStar.jsx
 * @description Shared React UI component for Required Star.
 * @exports RequiredStar
 */

import React from "react";

export default function RequiredStar({ show = true }) {
  if (!show) return null;
  return (
    <span className="required-star" aria-hidden="true">
      *
    </span>
  );
}
