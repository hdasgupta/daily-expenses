import React from "react";

export default function RequiredStar({ show = true }) {
  if (!show) return null;
  return (
    <span className="required-star" aria-hidden="true">
      *
    </span>
  );
}
