import React from "react";
import { SITE, siteOf } from "@erp/domain";
import { copy } from "../../config/copy";
import { PROFILE_ICONS } from "../auth/ProfileIcons";

// A computer's site, Factory or Showroom (docs/65): an icon and the word, never colour alone (R18).
// Shown on every tile and in the detail card's head, so the showroom's computers stand out at a glance.

const text = copy.connectedComputers;

export const SiteBadge: React.FC<{ site: string }> = ({ site }) => {
  const known = siteOf(site);
  const showroom = known === SITE.SHOWROOM;
  return (
    <span className="prf-site" data-site={known.toLowerCase()}>
      <span className="prf-site-icon">{showroom ? PROFILE_ICONS.showroom : PROFILE_ICONS.factory}</span>
      {text.site[known]}
    </span>
  );
};
