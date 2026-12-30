/**
 * @file frontend/src/components/MissingStockOutBlocker/MissingRecipeList.jsx
 * @description Renders the list of past-7-day recipes missing actual stock-out entries.
 */

import React from "react";
import { PackageMinus, Trash2 } from "lucide-react";

export default function MissingRecipeList({
  missingRecipes,
  fmtDate,
  removingId,
  openStockOutForm,
  removeRecipeFromChart,
}) {
  return (
    <div className="msob-list">
      {missingRecipes.map((entry) => (
        <div key={entry.entryId} className="msob-row">
          <div className="msob-row-info">
            <span className="msob-row-name">{entry.recipeName}</span>
            <span className="msob-row-meta">
              {fmtDate(entry.chartDate)} · {entry.meal} · {entry.locationName}
            </span>
          </div>
          <div className="msob-row-actions">
            <button
              type="button"
              className="msob-icon-btn is-fill"
              title={`Fill actual stock-out for ${entry.recipeName}`}
              aria-label={`Fill actual stock-out for ${entry.recipeName}`}
              disabled={Boolean(removingId)}
              onClick={() => void openStockOutForm(entry)}
            >
              <PackageMinus size={17} />
            </button>
            <button
              type="button"
              className="msob-icon-btn is-remove"
              title={`Remove ${entry.recipeName} from diet chart`}
              aria-label={`Remove ${entry.recipeName} from diet chart`}
              disabled={removingId === entry.entryId}
              onClick={() => void removeRecipeFromChart(entry)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
