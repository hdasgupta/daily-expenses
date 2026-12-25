/**
 * @file frontend/src/components/RoleLogoBadge/RoleLogoBadge.jsx
 * @description Renders a unique bottom-right circular role badge icon over logo containers in role-specific app builds.
 * @exports RoleLogoBadge
 */

import React from "react";
import { Briefcase, Eye, Pencil, Shield, Utensils } from "lucide-react";
import { APP_ROLE, APP_ROLE_LABEL } from "../../lib/appRole";

const ROLE_BADGE_ICONS = {
  admin: Shield,
  manager: Briefcase,
  editor: Pencil,
  guest: Utensils,
  reviewer: Eye,
};

export default function RoleLogoBadge({ size = "sm" }) {
  const Icon = ROLE_BADGE_ICONS[APP_ROLE];
  if (!Icon) return null;

  const iconSize = size === "md" ? 15 : 10;

  return (
    <span
      className={`role-logo-badge role-logo-badge--${size}`}
      title={`${APP_ROLE_LABEL} app`}
      aria-label={`${APP_ROLE_LABEL} app`}
    >
      <Icon size={iconSize} strokeWidth={2.5} aria-hidden="true" />
    </span>
  );
}
