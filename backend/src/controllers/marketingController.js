/**
 * @file backend/src/controllers/marketingController.js
 * @description Barrel re-exporting modularized marketing list, location, and alert controllers.
 */

export {
  normalizeMarketingWeekdays,
  parseValidCoordinates,
  haversineDistanceKm,
  recordLocationGpsSelection,
  nextDayIST,
} from "./marketing/marketingHelpers.js";

export {
  listItems,
  createItem,
  updateItem,
  removeItem,
  restoreItem,
} from "./marketing/marketingItemsCrud.js";

export {
  markPurchased,
  markPurchasedBulk,
  removeItemsBulk,
  restoreItemsBulk,
  changeDateBulk,
} from "./marketing/marketingItemsBulk.js";

export {
  listLocations,
  createLocation,
  updateLocation,
  trackLocationSelection,
  updateLocationMarketingWeekdays,
  deleteLocation,
} from "./marketing/marketingLocations.js";

export {
  sendMarketingListForDate,
  sendScheduledEmail,
  listWeeklyAlertAcceptances,
  acceptWeeklyAlert,
} from "./marketing/marketingEmailsAndAlerts.js";
