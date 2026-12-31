/**
 * @file frontend/src/pages/MarketingLocations/LocationListSection.jsx
 * @description Saved locations list, pagination, and GPS distance display.
 */

import React from "react";
import {
  Compass,
  Edit3,
  LocateFixed,
  MapPin,
  Navigation,
  Pencil,
  Star,
  Trash2,
} from "lucide-react";
import Pagination from "../../components/Pagination/Pagination";
import {
  formatDistanceKm,
  isValidCoordinates,
} from "../../lib/locationTracker";

export default function LocationListSection({
  currentCoords,
  edit,
  formatDistanceLabel,
  isProtectedForEditor,
  loading,
  pagination,
  pinRowToCurrentGps,
  pinningId,
  safePage,
  setDeleteTarget,
  setPage,
  swipeProps,
  total,
  visibleRows,
}) {
  return (
      <section className="location-section" aria-labelledby="locations-heading">
        <div className="subheading location-list-heading">
          <div>
            <h2 id="locations-heading">Saved locations</h2>
            <p>
              {total} {total === 1 ? "location" : "locations"}
              {isValidCoordinates(currentCoords)
                ? ` · Current GPS active (${Number(currentCoords.latitude).toFixed(4)}, ${Number(currentCoords.longitude).toFixed(4)})`
                : ""}
            </p>
          </div>
        </div>

        <Pagination
          page={safePage}
          setPage={setPage}
          total={total}
          {...pagination}
          sortOptions={[
            { value: "name", label: "Location" },
            { value: "distance_km", label: "Nearest GPS distance" },
            { value: "usage_count", label: "Most frequently used" },
            { value: "address", label: "Address / notes" },
          ]}
        />

        {loading ? (
          <div className="location-empty-state">Loading locations…</div>
        ) : visibleRows.length ? (
          <div className="location-list" ref={swipeProps.rowsRef}>
            {visibleRows.map((row) => {
              const distLabel = formatDistanceLabel(row.distance_km);
              const uses = Number(row.usage_count || 0);
              const hasRowGps =
                row.latitude !== null &&
                row.latitude !== undefined &&
                row.longitude !== null &&
                row.longitude !== undefined;

              return (
                <article
                  className={`location-card${row.auto_recommended ? " is-recommended-location" : ""}`}
                  key={row.id}
                >
                  <div className="location-card-icon">
                    <MapPin size={19} aria-hidden="true" />
                  </div>
                  <div className="location-card-content">
                    <div className="location-card-title-row">
                      <h3>{row.name}</h3>
                      <div className="location-badges">
                        {row.auto_recommended && (
                          <span className="location-badge badge-recommended">
                            <Compass size={12} /> Auto-mapped
                          </span>
                        )}
                        {row.is_nearest && distLabel && (
                          <span className="location-badge badge-nearest">
                            📍 Nearest ({distLabel})
                          </span>
                        )}
                        {!row.is_nearest && distLabel && (
                          <span className="location-badge badge-distance">📍 {distLabel} away</span>
                        )}
                        {uses > 0 && (
                          <span
                            className={`location-badge ${
                              row.is_most_frequent ? "badge-frequent" : "badge-usage"
                            }`}
                          >
                            <Star size={11} />{" "}
                            {row.is_most_frequent ? `Most frequent (${uses}x)` : `${uses}x used`}
                          </span>
                        )}
                      </div>
                    </div>
                    <p>{row.address || "No address or notes added"}</p>
                    {hasRowGps ? (
                      <p className="location-gps-coords">
                        GPS: {Number(row.latitude).toFixed(5)}, {Number(row.longitude).toFixed(5)}
                      </p>
                    ) : (
                      <p className="location-gps-coords muted">
                        GPS coordinates will be learned automatically when selected or can be pinned
                        now.
                      </p>
                    )}
                  </div>
                  <div className="location-card-actions">
                    <button
                      type="button"
                      className="icon-button soft"
                      onClick={() => pinRowToCurrentGps(row)}
                      disabled={pinningId === row.id || isProtectedForEditor(row)}
                      aria-label={`Pin current GPS to ${row.name}`}
                      title={
                        isProtectedForEditor(row)
                          ? "Editors cannot modify locations created by an Admin or Manager"
                          : pinningId === row.id
                            ? "Pinning current GPS…"
                            : "Map this location to your current GPS position"
                      }
                    >
                      <LocateFixed size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-button soft"
                      disabled={isProtectedForEditor(row)}
                      onClick={() => edit(row)}
                      aria-label={`Edit ${row.name}`}
                      title={
                        isProtectedForEditor(row)
                          ? "Editors cannot modify locations created by an Admin or Manager"
                          : `Edit ${row.name}`
                      }
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-button danger-soft location-delete-icon"
                      disabled={isProtectedForEditor(row)}
                      onClick={() => setDeleteTarget(row)}
                      aria-label={`Delete ${row.name}`}
                      title={
                        isProtectedForEditor(row)
                          ? "Editors cannot remove locations created by an Admin or Manager"
                          : `Delete ${row.name}`
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="location-empty-state">
            {pagination.search
              ? "No locations match your search."
              : "No locations added yet. Add your first location above."}
          </div>
        )}

        <Pagination
          page={safePage}
          setPage={setPage}
          total={total}
          {...pagination}
          sortOptions={[
            { value: "name", label: "Location" },
            { value: "distance_km", label: "Nearest GPS distance" },
            { value: "usage_count", label: "Most frequently used" },
            { value: "address", label: "Address / notes" },
          ]}
        />
      </section>
  );
}
