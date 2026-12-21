/**
 * @file frontend/src/pages/MarketingLocations/MarketingLocations.jsx
 * @description React page component for Marketing Locations.
 * @exports MarketingLocations
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import {
  ChevronDown,
  ChevronRight,
  Compass,
  LocateFixed,
  MapPin,
  Pencil,
  Star,
  Trash2,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import {
  fetchLocationsWithGps,
  formatDistanceLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  recordLocationSelection,
} from "../../lib/locationTracker";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import Pagination from "../../components/Pagination/Pagination";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { usePagination } from "../../hooks/usePagination";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { useCollapsibleState } from "../../hooks/useCollapsiblePreference";
import "../MarketingList/marketing.css";

export default function MarketingLocations({ user } = {}) {
  const isEditor =
    String(user?.role || "")
      .trim()
      .toLowerCase() === "editor";
  const isProtectedForEditor = (row) => {
    if (!isEditor) return false;
    const creatorRole = String(row?.created_by_role || row?.createdByRole || "")
      .trim()
      .toLowerCase();
    return creatorRole === "admin" || creatorRole === "manager";
  };
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [currentCoords, setCurrentCoords] = useState(null);
  const [detectingGps, setDetectingGps] = useState(false);
  const [pinningId, setPinningId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = usePersistedModalState("deleteTarget", null);
  const [deleting, setDeleting] = useState(false);
  const [formCollapsed, setFormCollapsed] = useCollapsibleState("add-location", false);
  useEffect(() => {
    if (editing) setFormCollapsed(false);
  }, [editing]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const pagination = usePagination("marketing-locations", "name");
  const swipeProps = useSwipePagination({ page, total, pageSize: pagination.pageSize, setPage });

  const initialLoadedRef = useRef(false);
  const load = async (overrideCoords = null) => {
    const isSilent = initialLoadedRef.current;
    setLoading(true);
    try {
      let coords = overrideCoords || currentCoords;
      if (!isValidCoordinates(coords)) {
        coords = await getCurrentGpsPosition({ timeout: 4000 }).catch(() => null);
        if (isValidCoordinates(coords)) {
          setCurrentCoords(coords);
        }
      }
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(Number(pagination.pageSize) || 10),
      });
      if (pagination.search?.trim()) qs.set("search", pagination.search.trim());
      if (pagination.sortColumn) qs.set("sortColumn", pagination.sortColumn);
      if (pagination.sortDirection) qs.set("sortDirection", pagination.sortDirection);
      if (isValidCoordinates(coords)) {
        qs.set("lat", String(coords.latitude));
        qs.set("lng", String(coords.longitude));
      }
      const data = await api(`/marketing-locations?${qs.toString()}`, { silent: isSilent });
      initialLoadedRef.current = true;
      if (Array.isArray(data)) {
        setRows(data);
        setTotal(data.length);
      } else {
        setRows(Array.isArray(data?.rows) ? data.rows : []);
        setTotal(Number(data?.total || 0));
      }
      setError("");
    } catch (e) {
      setError(e.message || "Unable to load locations");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(
      () => {
        void load();
      },
      pagination.search?.trim() ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [
    page,
    pagination.pageSize,
    pagination.search,
    pagination.sortColumn,
    pagination.sortDirection,
  ]);

  const captureCurrentGpsForForm = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({
        timeout: 8000,
        maximumAge: 0,
        enableHighAccuracy: true,
        allowCacheFallback: false,
      });
      if (!isValidCoordinates(coords)) {
        showToast(
          "warning",
          "Unable to read current GPS coordinates. Check browser/app location permissions.",
        );
        return;
      }
      setCurrentCoords(coords);
      setLatitude(Number(coords.latitude).toFixed(6));
      setLongitude(Number(coords.longitude).toFixed(6));
      showToast("success", "Current GPS coordinates captured.");
      await load(coords);
    } finally {
      setDetectingGps(false);
    }
  };

  const pinRowToCurrentGps = async (row) => {
    setPinningId(row.id);
    try {
      const coords = await getCurrentGpsPosition({
        timeout: 8000,
        maximumAge: 0,
        enableHighAccuracy: true,
      });
      if (!isValidCoordinates(coords)) {
        showToast("warning", "Unable to read current GPS coordinates. Check location permissions.");
        return;
      }
      setCurrentCoords(coords);
      await recordLocationSelection(row.id, {
        coords,
        source: "manual_gps_pin",
        pinLocationCoordinates: true,
      });
      showToast("success", `Pinned current GPS coordinates to ${row.name}.`);
      await load(coords);
    } catch (e) {
      setError(e.message || "Unable to pin GPS coordinates");
    } finally {
      setPinningId(null);
    }
  };

  const pageSize = Number(pagination.pageSize) || 10;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const visibleRows = rows;

  useEffect(() => {
    if (page > pageCount && total > 0) setPage(pageCount);
  }, [page, pageCount, total]);

  const resetForm = () => {
    setEditing(null);
    setName("");
    setAddress("");
    setLatitude("");
    setLongitude("");
  };

  const save = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const hasCoords = latitude !== "" && longitude !== "";
      const payload = {
        name: name.trim(),
        address: address.trim(),
        latitude: hasCoords ? Number(latitude) : null,
        longitude: hasCoords ? Number(longitude) : null,
        clearCoordinates: Boolean(editing && !hasCoords),
      };
      await api(editing ? `/marketing-locations/${editing}` : "/marketing-locations", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      resetForm();
      setPage(1);
      await load();
    } catch (e) {
      setError(e.message || "Unable to save location");
    }
  };

  const edit = (row) => {
    setEditing(row.id);
    setName(row.name || "");
    setAddress(row.address || "");
    setLatitude(
      row.latitude !== null && row.latitude !== undefined
        ? String(Number(row.latitude).toFixed(6))
        : "",
    );
    setLongitude(
      row.longitude !== null && row.longitude !== undefined
        ? String(Number(row.longitude).toFixed(6))
        : "",
    );
    setError("");
  };

  const confirmRemove = async () => {
    if (!deleteTarget?.id || deleting) return;
    setDeleting(true);
    setError("");
    try {
      await api(`/marketing-locations/${deleteTarget.id}`, {
        method: "DELETE",
        loadingMessage: "Deleting location…",
      });
      setDeleteTarget(null);
      await load();
    } catch (e) {
      setError(e.message || "Unable to delete location");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="marketing-page marketing-locations-page"
      style={swipeProps.style}
      onTouchStart={swipeProps.onTouchStart}
      onTouchEnd={swipeProps.onTouchEnd}
    >
      <div className="page-heading">
        <div>
          <h1>Add Location</h1>
          <p>
            Manage places where marketing-list items are purchased and map GPS coordinates for
            automatic nearest and most-frequent selection.
          </p>
        </div>
      </div>

      {error ? (
        <div className="marketing-error" role="alert">
          {error}
        </div>
      ) : null}

      <form className="card marketing-form-grid" onSubmit={save}>
        <button
          type="button"
          className="collapsible-form-toggle"
          aria-expanded={!formCollapsed}
          onClick={() => setFormCollapsed((v) => !v)}
        >
          <span className="collapsible-form-toggle-left">
            <MapPin size={18} />
            <span>{editing ? "Edit location" : "Add location"}</span>
          </span>
          {formCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
        </button>
        {!formCollapsed ? (
          <>
            <label>
              <span>
                Location name <RequiredStar />
              </span>
              <input
                required
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Local market"
              />
            </label>
            <label>
              Address / notes
              <input
                maxLength={500}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="Optional address or notes"
              />
            </label>
            <label>
              Latitude (optional GPS)
              <input
                type="number"
                step="any"
                min="-90"
                max="90"
                value={latitude}
                onChange={(event) => setLatitude(event.target.value)}
                placeholder="e.g. 22.572645"
              />
            </label>
            <label>
              Longitude (optional GPS)
              <input
                type="number"
                step="any"
                min="-180"
                max="180"
                value={longitude}
                onChange={(event) => setLongitude(event.target.value)}
                placeholder="e.g. 88.363892"
              />
            </label>
            <div className="location-form-actions" style={{ gridColumn: "1 / -1" }}>
              <button className="primary" type="submit">
                {editing ? "Update location" : "Add location"}
              </button>
              <button
                type="button"
                onClick={captureCurrentGpsForForm}
                disabled={detectingGps}
                title="Fill latitude and longitude from your current GPS position"
              >
                <LocateFixed size={15} />{" "}
                <span>{detectingGps ? "Detecting GPS…" : "Use current GPS"}</span>
              </button>
              {(latitude !== "" || longitude !== "") && (
                <button
                  type="button"
                  onClick={() => {
                    setLatitude("");
                    setLongitude("");
                  }}
                >
                  Clear GPS
                </button>
              )}
              {editing ? (
                <button type="button" onClick={resetForm}>
                  Cancel
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </form>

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
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Location"
        message={
          deleteTarget
            ? `Delete "${deleteTarget.name}"? Existing list items will keep their history but show no location.`
            : "Delete this location? Existing list items will keep their history but show no location."
        }
        confirmLabel="Delete"
        onCancel={() => !deleting && setDeleteTarget(null)}
        onConfirm={confirmRemove}
        busy={deleting}
      />
    </div>
  );
}
