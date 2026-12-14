# Daily Expenses — Functional & Non-Functional Requirements

**Project**: Rehabilitation Center Expense Tracker (`daily-expenses-master`)
**Last Updated**: 2026-12-13

> **Maintenance Rule**: Update this file whenever any functional, non-functional, frontend, or backend requirement is added, modified, or removed.

## 1. System Overview & Technology Stack

- **Frontend**: React `19.3.1`, Vite `8.4.2`, `@formkit/auto-animate` `0.11.0`, Recharts `3.11.3`, `lucide-react`, `pdfjs-dist`, Capacitor `9.2.0` (Android).
- **Backend**: Node.js (ESM), Express `5.3.0`, PostgreSQL (`pg` `8.23.1` / Neon), AWS S3-compatible object storage (`@aws-sdk/client-s3`), `pdfkit` (`0.21.0`), `node-cron` (`4.6.0`), `multer` (`2.5.0`), `csv-parse` (`7.0.3`), `bcryptjs` (`3.0.3`), `jsonwebtoken` (`9.0.3`).
- **Deployment**: Vercel serverless / Render (`render.yaml`) + Capacitor Android APK (`https://daily-expenses-wbffmh.vercel.app` with Android App Links `autoVerify="true"`).

## 2. Functional Requirements

### 2.1 Authentication, Session & Multi-Account Management
- **FR-AUTH-01**: Users authenticate via email and password (`POST /auth/login`) and receive a stateless JWT token.
- **FR-AUTH-02**: Password reset via OTP email (`POST /auth/request-reset`, `POST /auth/reset-password`).
- **FR-AUTH-03**: Multi-account switching in the client (`accountStore.js`, `credentialVault.js`): users can sign into multiple accounts, switch active accounts, or log out of one or all accounts.
- **FR-AUTH-04**: Role-Based Access Control (RBAC) with roles (`admin`, `manager`, `editor`) and granular permissions (`add-expense`, `add-survivor`, `add-item`, `add-unit`, `bulk-upload-expenses`, `bulk-upload-categories-items`, `report`, `dashboard`, `add-user`, `job-status`, `marketing-list`).
- **FR-AUTH-05**: Restore last authenticated route (`PUT /me/last-page`, `localStorage`) on session resume, Android WebView recreation, and Android App Link deep-link navigation.

### 2.2 Navigation & Global UI Shell
- **FR-NAV-01**: Sidebar drawer organizes links into collapsible groups (`Add Data`, `Diet Chart` [Diet Chart, Recipe Master, Diet & Stock], `Manipulation` [Reports, Survivor Monthly Report, Dashboard, Price Trend, Order Usage, Ingredient Usage, Diet Cost], `Job`, `Metadata` [Categories/Items, Units, Survivors, Marketing Locations, Ingredient Mapping, Similar Items, Reminder Times], `Bulk upload` [Categories/Items, Expenses], `Administration`).
- **FR-NAV-02**: Sidebar group collapse/expand states persist per user in `localStorage` (`nav_collapsed_groups:<userId>`), auto-expand the group containing the active route, and animate smoothly via `@formkit/auto-animate`.
- **FR-NAV-03**: Global light/dark theme toggle and UI preferences synced via `/me/ui-preferences`.
- **FR-NAV-04**: Clickable top-left version badge (`v{APP_VERSION}`) in `Layout.jsx` and `Login.jsx` opens `RequirementsModal` displaying the bundled `REQUIREMENTS.md` with live search filtering, multi-level heading (`##`, `###`, `####`) and entry-level collapse/expand toggles, **Expand All / Collapse All** control, `@formkit/auto-animate` transitions, and `localStorage` persistence of open state, query, and collapsed IDs.

### 2.3 Add Data

#### Marketing List (`/marketing-list`)
- **FR-MKT-01**: Create, edit, delete, and list shopping/marketing items with mandatory **Date**, **Shopping location**, **Category**, and **Item name**, plus optional unit, quantity, and **Original price** (`approximate_cost`).
- **FR-MKT-02**: Bulk actions: mark selected items purchased, remove selected items (with persisted `<ConfirmDialog>`), change target date in bulk (persisted modal + target date), and share lists via WhatsApp (`whatsappShare.js`).
- **FR-MKT-03**: WhatsApp sharing includes `handleShareWhatsApp`, `handleSharePurchasedWhatsApp` (**Purchased (N)** header action), and per-item `handleSharePurchasedItemWhatsApp` on purchased cards—prioritizing each item's marketing list price (`getEffectiveRowApproximateCost`) with `expense_price` fallback and **Original price** labels.
- **FR-MKT-04**: Selecting items to purchase (`buySelected`) prefills **Add Expense** (`marketing-purchase-prefill`), summing `getEffectiveRowApproximateCost` into `totalCost` and formatting the prefilled comment (`• Item — Qty (₹...)`).
- **FR-MKT-05**: **Edit Purchased Item** modal displays purchase date (`Calendar`) and location (`MapPin`) pill badges in the header; weekly alert acceptances (`GET/POST /marketing-list/weekly-acceptances`) and scheduled marketing list email (`POST /marketing-list/send-email`) are supported.

#### Add Expense (`/add-expense`)
- **FR-EXP-01**: Create, edit, delete, and list expenses with date, category, item, unit, quantity, total cost, payment/location metadata, and survivor cost-sharing (`expense_shares`).
- **FR-EXP-02**: Upload, view, and stream expense proofs (images/PDFs) stored in S3/R2 (`POST /expenses/:id/proof`, `GET /expenses/:id/proof-url`, `GET /expenses/:id/proof-file`); uploading a new proof removes the replaced `proof_key` from the S3 bucket when no other expense references it.
- **FR-EXP-03**: Deduplicate PDF proofs (`GET /expenses/proofs/duplicate-pdfs`, `POST /expenses/proofs/deduplicate-pdfs`):
  - Detect duplicate PDF proofs by content hash/signature and allow cleanup.
- **FR-EXP-04**: Clean & remap unlinked S3 PDFs (`GET /expenses/proofs/unlinked-pdfs`, `GET /expenses/proofs/missing-proof-expenses`, `GET /expenses/proofs/unlinked-pdf-file`, `POST /expenses/proofs/remap-unlinked-pdfs`, `POST /expenses/proofs/delete-unlinked-pdfs`):
  - Scan the S3 bucket for PDF objects not referenced by any `expenses.proof_key`, match `expense-proofs/<expenseId>/...` keys against existing expenses missing a `proof_key` (selecting the newest upload per expense), and provide **Auto-Match GPay PDFs** (`gpayPdfMatcher.js` rendering capped `<= 900px` page 1 via `pdfjs-dist` + Tesseract OCR with immediate canvas/worker memory cleanup, instant per-row status updates, and 1-to-1 date/amount matching against missing-proof expenses), **Remap** (re-linking back to matched expenses and refreshing the list), an individual **View** button (`Eye` icon opening `<ProofViewer>`) per unlinked PDF row, and **Delete All** with server-side re-verification before deletion.
  - Display **Proof PDFs Holding Multiple Expenses** (PDFs linked to >= 2 expenses) in a dedicated table with a **View** action, plus per-group/per-PDF subtotals and overall grand total rows in the **Duplicate PDF Proofs in S3** modal.

#### Inventory Management (`/inventory`)
- **FR-INV-01**: Track Stock On Hand (`inventory_balances`) and Stock In/Out history (`inventory_transactions`).
- **FR-INV-02**: Stock On Hand status tabs: **All Stock** (first tab), **In Stock**, **Low Stock**, and **Out of Stock** (with `resetKey` on `Pagination` so tab switches reset cleanly without triggering row swipe animations).
- **FR-INV-03**: On the **All Stock** tab, render a stock status icon badge next to each item colored **green** (`#16a34a`) for In Stock, **amber** (`#d97706`) for Low Stock, and **red** (`#dc2626`) for Out of Stock.
- **FR-INV-04**: Support **Stock Status** (`status`) as a sort criterion on the **All Stock** tab: ascending order sorts `In Stock` -> `Low Stock` -> `Out of Stock` (descending reverses it).
- **FR-INV-05**: Pinned items always appear at the top of Stock On Hand, sorted among themselves using the active sort column and direction.
- **FR-INV-06**: Support reorder levels (`PUT /inventory/reorder-level`), pinning (`PUT /inventory/pin`), category/item visibility toggles, purchase sync (`POST /inventory/sync-purchases`), and Diet Chart recipe stock-out deductions (`POST /inventory/deduct-food-chart`, `POST /inventory/recipe-stock-out-batch`).
- **FR-INV-07**: Persist Stock On Hand and Transaction History sort column and direction (`stock_sort_col`, `stock_sort_dir`, `txn_sort_col`, `txn_sort_dir`) in both `localStorage` and `public.inventory_user_preferences`.

### 2.4 Diet Chart

#### Diet Chart (`/food-chart`)
- **FR-DC-01**: Manage daily meal entries (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`) linked to recipes (`GET/POST/PUT/DELETE /food-chart`).
- **FR-DC-02**: Auto-add recipes for a day or full week (`POST /food-chart/auto-add`, `POST /food-chart/auto-add-week`), check week status (`GET /food-chart/week-status`), and export weekly Diet Chart PDF (`POST /food-chart/weekly-pdf`).
- **FR-DC-03**: Display a bold, high-contrast, read-only (`disabled`) like/dislike feedback indicator button on each Diet Chart recipe entry (`is-food-chart-readonly`, `strokeWidth={2.4}`).
- **FR-DC-04**: Disable the per-recipe **Remove** (`Trash2`) button whenever stock-out transactions are already recorded (`hasRecipeStockOut`), and disable the **Reset** button whenever any recipe for the selected date and location has stock-out data registered (`hasAnyRecipeStockOut`).
- **FR-DC-05**: Use in-app `<Modal>` / `<ConfirmDialog>` dialogs for editing servings (**Edit Servings**) and removing recipes (**Remove Recipe**), require **Meal section** (marked with `<RequiredStar />`) in the **Add Recipe** modal, and rank recipes in the **Add Recipe** picker by per-timing usage (`usageByMeal` from `GET /diet-chart/recipes`, falling back to overall usage count).

#### Recipe Master (`/recipe-master`)
- **FR-RM-01**: Create, edit, and delete recipes (`GET/POST/PUT/DELETE /recipes`) with ingredients, quantities, units, meal timings, and area/state (`region`) metadata, backed by the curated `backend/src/data/recipes.json` catalog (including no-microwave bun/burger and traditional chaat recipes, excluding beef).
- **FR-RM-02**: Filter recipes via a horizontally scrollable **Area / State** (`region`) `role="tablist"` chip bar (`extractRegions` + `region` filtering in `recipeSearch.js` persisted in `localStorage`), alongside search, category, and timing filters, with **Clear filters** and a persistent sticky filter banner (`.recipe-sticky-filter-banner`, showing `All recipes · Search & Filters` when unfiltered).
- **FR-RM-03**: Display clean recipe price (`· ₹...`) and usage count (`{usageCount}x`) badges without `Approx` or `Used` labels.
- **FR-RM-04**: Search/link/unmatch YouTube recipe videos (`GET /recipes/youtube-search`, `POST /recipes/youtube-unmatch`) with inline 16:9 embedded playback (`RecipeYouTubeVideo.jsx`) for default and alternative-language videos, a **Back to default video** / **Close player** toggle, and an **Open in YouTube** fallback.
- **FR-RM-05**: Record recipe feedback (`PUT /recipes/feedback`) and persist Recipe Master user preferences (`GET/PUT /recipe-master/preferences`).

#### Diet & Stock (`/recipe-vs-stock`, alias `/marketing-vs-recipe`)
- **FR-DS-01**: Provide a single-page weekly comparison where the user selects a location (auto-selected by GPS via `fetchLocationsWithGps` with manual override & GPS refresh) and a Sunday–Saturday week range.
- **FR-DS-02**: Display both (1) the selected week's **Diet Chart** (read-only via `GET /food-chart?startDate=...&endDate=...`) in a horizontally scrollable compact table (dates as rows with a frozen 90°-rotated `Date` column, frozen `thead th` meal columns, showing recipe names only) and (2) the selected week's **Marketing List** (read-only, filtered to purchased items and future planned `pending` items with a `Planned` badge in the selected week, location, and Inventory recipe categories, showing **Purchased Item** color-coded by inventory status [green/amber/red] and **Currently In Stock** from `GET /inventory`).
- **FR-DS-03**: Color-code each recipe in the Diet Chart table using chronological intelligent stock projection (`GET /inventory?mode=weekly-recipe-stock-projection`): **green** when all probable stock-out items have enough stock, **amber** when some are insufficient, **red** when all are insufficient, **blue** (non-clickable) when no stock-out data exists, and **grey** (non-clickable) for past dates (`date < today`) or recipes with individual stock-out data already recorded (`alreadyDeducted`)—simulating sequential stock deductions across meals (`Breakfast` -> `Lunch` -> `Evening Snacks` -> `Dinner`) from today onward.
- **FR-DS-04**: Clicking any eligible recipe opens a modal showing each **Probable Item (Stock Out)**, **Stock Out Amount**, and **Total Amount in Stock** (plus projected stock after prior meals/dates).
- **FR-DS-05**: Provide a collapsible top filter card (`useCollapsibleState` / `.mvr-filter-card`), a clickable sticky-top filter summary banner (`.report-sticky-filter-banner`), top and bottom `<Pagination />` controls (`marketing_vs_recipe`) with search and persistent sorting, long horizontal swipe pagination (`useSwipePagination`), and week-navigation horizontal swipes (long swipe on Diet Chart; short `50px` swipe on Marketing List).

### 2.5 Manipulation & Analytics

#### Reports (`/report`, `/report/drilldown`)
- **FR-RPT-01**: Query filterable expense reports (`POST /reports/query`) using toggle-slider category multi-pickers (`.check-option.switch-option`) and drill down into underlying rows (`POST /reports/drilldown`).
- **FR-RPT-02**: Save, share, and unshare report filter selections (`report-selections`), export PDF (`POST /reports/export-pdf`), email PDF (`POST /reports/email-pdf`), and schedule one-time report emails (`POST /reports/schedule-email`).

#### Survivor Monthly Report (`/survivor-monthly-report`)
- **FR-SMR-01**: View monthly expense allocations per survivor (`GET /survivor-monthly-report`) and export PDF (`POST /survivor-monthly-report/pdf`), with a frozen 90°-rotated `Survivor` column in both `.smr-matrix-table` (**Survivor vs Category Total Cost**) and `.smr-breakdown-table` (**Per-Survivor Cost Breakdown**), and clickable diet-timing summary cards in **Monthly Meal Summary** (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`) with a **Reset** button—scoped to past-date recipes (`chart_date < today`) or recipes with recorded stock-out data.
- **FR-SMR-02**: Support horizontal touch swipe month navigation (`triggerMonthSwipe`, respecting horizontal scroll edges and capping at the current month) and double-tap/double-click to jump to the current month with unified swipe animation across all month-dependent sections (`.smr-month-content`).

#### Dashboard (`/dashboard`, `/dashboard/report/:reportKey`, `/dashboard/drilldown/:reportKey`)
- **FR-DSH-01**: Overview KPIs (`GET /dashboard/overview`), customizable dashboard queries (`POST /dashboard/query`), per-report saved filters (`GET/PUT /dashboard/filters/:reportKey`), reusable filter presets (`GET/POST/DELETE /dashboard/filter-presets`), a **Smart Instant Filters** card on the Dashboard home page (`Dashboard.jsx`) that loads saved filters from dashboard detail pages (`GET /dashboard/filters-all`) provides an **Apply to all** action (`PUT /dashboard/filters-all` + `localStorage` sync) that applies selected Category/Survivor filters to all 16 dashboard detail reports, and renders the **Report Type** matrix column rotated 90° with text wrapping (`.dashboard-matrix-type-col`), and themed **Schedule email** toolbar action (`DashboardDetail.jsx`).
- **FR-DSH-02**: **Dashboard Drilldown** (`DashboardDrilldown.jsx`) supports persistent pagination (`usePagination("dashboard_drilldown")`), live search, column sorting (Date, Category, Item, Survivor, Expense type, Expense, Share), top/bottom `<Pagination />` controls, and `useSwipePagination`.

#### Price Trend (`/price-trend`), Order Usage (`/order-frequency`) & Ingredient Usage (`/ingredient-frequency`, alias `/recipe-frequency`)
- **FR-ANA-01**: **Price Trend** analyzes item unit price trends over time (`GET /price-trend`, `/price-trend/items`, `/price-trend/smart-unit`) with persisted user preferences.
- **FR-ANA-02**: **Order Usage** tracks purchase frequency by item (`GET /order-frequency`, `/order-frequency/items`) with persisted user preferences.
- **FR-ANA-03**: **Ingredient Usage** tracks ingredient usage frequency across planned recipes (`GET /recipe-frequency`, `/recipe-frequency/items`) with persisted user preferences.

#### Diet Cost & Drilldown (`/recipe-cost`, `/recipe-cost/daily|weekly|monthly|yearly`, `/recipe-cost/drilldown`)
- **FR-RC-01**: Hub page (`/recipe-cost`) with 4 period cards: **Daily** (7d), **Weekly** (4w), **Monthly** (3m), and **Yearly** (2y), auto-resetting `fromDate` and `toDate` to the current Kolkata date's default range on visit/day-change (preserving dates when returning from drilldown).
- **FR-RC-02**: **Special Meal Mapping** modal (`GET/PUT /weekly-recipe-cost/special-mapping`) to select a Food Category and map Breakfast, Lunch, Evening Snacks, and Dinner expense items; matched expenses are added directly to daily/period/weekly costs.
- **FR-RC-03**: Clickable **Avg Breakfast**, **Avg Lunch**, **Avg Evening Snacks**, **Avg Dinner**, and **Avg Daily Recipe Cost** links navigate to `/recipe-cost/drilldown` filtered to that meal or all meals.
- **FR-RC-04**: Drilldown (**Cost per Recipe & Diet Timing**) computes **Avg / Day** as `Week Total ÷ Planned` (`occurrences`), merges duplicate recipes across meals when viewing all timings (summing `occurrences` and `totalCost` with multiple diet-timing badges), omits the `Range` filter chip, defaults sort to `occurrences` descending (`weekly-recipe-cost-drilldown-recipes-v2`), and persists payload & UI state in `localStorage` with `sessionStorage` fallback.

### 2.6 Job & Scheduled Reports (`/job-status`)
- **FR-JOB-01**: View status of recurring email jobs (daily, weekly, monthly, yearly, planned recipe, marketing list) and one-time report email jobs (`GET /job-status`).
- **FR-JOB-02**: Create, update, and delete custom scheduled dashboard reports (`GET/POST/PUT/DELETE /scheduled-reports`) with recipient selection and themed submit controls (`ScheduledReportForm.jsx`).
- **FR-JOB-03**: Global background heartbeat (`POST /scheduler/tick`) and Vercel Cron (`GET /scheduler/tick`) execute due scheduled jobs reliably.

### 2.7 Metadata, Reminders, Bulk Upload & Administration
- **FR-META-01**: CRUD for **Categories & Items** (`/add-item`), **Units** (`/add-unit`), **Survivors** (`/add-survivor` with Indian pincode lookup via `GET /pincode/:pincode`), and **Marketing Locations** (`/marketing-locations` with GPS tracking, right-stacked icon-only Pin GPS / Edit / Delete actions, red `.location-delete-icon`, and persisted `<ConfirmDialog>` deletion).
- **FR-META-02**: **Ingredient Mapping** (`/ingredient-mappings`) to map recipe ingredients to inventory/expense items, including auto-mapping (`POST /ingredient-mappings/auto-map`) and skipped-ingredient tracking.
- **FR-META-03**: **Similar Items** (`/similar-items`) to group equivalent items (`GET/POST/PUT/DELETE /similar-items`).
- **FR-META-04**: **Reminder Times** (`/stock-out-reminder-times` -> `ReminderTimes.jsx`) backed by `stock_out_reminder_schedules` (`GET /inventory?mode=stock-out-reminder-schedules`, `POST /inventory` `save-stock-out-reminder-schedules` & `delete-stock-out-reminder-schedules`):
  - Auto-selects the nearest location from `locations` via GPS (`Use Nearest (GPS)` button), wraps the configuration form in a collapsible **Configure Reminder Times** section (auto-expanding on Edit), uses accessible toggle switches (`.sors-switch`), and displays a transposed **Configured Location Schedules** table (sticky 90-degree rotated, text-wrapped `Reminder` column + **Edit**/`Pencil` and **Remove**/`Trash2` icon buttons with in-app `<Modal>` delete confirmation).
  - Evaluates **Breakfast Stock Out** (default `11:00` IST), **Lunch Stock Out** (default `11:00` IST), **Evening Snacks Stock Out** (default `21:00` IST), **Dinner Stock Out** (default `21:00` IST), **Marketing List (Unpurchased)** (default `21:00` IST), **Pinned Low & Out of Stock** (`Pinned Low Stock`, default `21:00` IST), and **No Recipes (Next 7 Days)** (`No Recipes`, default `21:00` IST, checking `food_chart_entries` across the next 7 days from today for days with zero planned recipes) on app open/refresh, every 60 seconds, and immediately on save (`ReminderModal.jsx` with context pills, color-accented cards, status badges, and per-section **Open** quick-jump buttons). Both **Pinned Low & Out of Stock** and **No Recipes Planned** include an explicit **Read** button at the bottom of the section; clicking **Read** immediately hides that section (closing the popup if no sections remain) and suppresses it for the rest of the day (`localStorage` `sors_pinned_seen:<userId>:<date>` and `sors_no_recipe_read:<userId>:<date>`).
- **FR-BULK-01**: CSV bulk upload for expenses (`POST /bulk-upload/expenses`) and categories/items (`POST /bulk-upload/categories-items`).
- **FR-ADMIN-01**: User management (`/add-user`, `GET/POST/PUT/DELETE /users`, `GET /roles`) for creating users, assigning roles/permissions, and managing accounts.

## 3. Frontend & UX Requirements

- **FE-01 (Pagination, Background AJAX & AutoAnimate)**: Shared `Pagination.jsx` and `usePagination.js` support column sorting, direction toggling (`setSort(column, nextDir)`), and immediate persistence in `localStorage` (`pagination_prefs:<module>`) synced with `GET/PUT /pagination/:module` (and `inventory_user_preferences` for Inventory). All initial page mounts display the global loader (`initialLoadedRef` guard), while subsequent pagination page/size/search/sort AJAX requests pass `silent: true` to run in the background without blocking loaders. `useSwipePagination.js` combines long-swipe page navigation with `@formkit/auto-animate` default animations (`rowsRef` attached strictly to table `<tbody>` or list/card row containers across all 15 paginated views so headings, tabs, filters, forms, and `<Pagination />` controls remain static).
- **FE-02 (Global Collapsible Sections & Animations)**: Every section card across all pages (`useAutoCollapsibleSections.js`, `useCollapsiblePreference.js`) and every sidebar `.drawer-group` (`Layout.jsx`) is collapsible with persisted state (`localStorage` + `/me/ui-preferences`) and smooth expand/collapse animations (`@formkit/auto-animate` on `.collapsible-form-toggle` containers, `.diet-meal-card`, `.mvr-filter-card`, and `.drawer-group`, plus height/opacity transitions on `[data-auto-collapsible="true"]` cards).
- **FE-03 (Modal Persistence, Sticky Headers & Pop Animations)**: All modals, confirmation dialogs, and `<ProofViewer>` popups persist open state, companion form fields, and async payloads across page refreshes and `React.StrictMode` remounts via `usePersistedModalState.js`, animate smoothly on open/close (`useAnimatedPresence.js`: `modalPopUp`/`modalPopDown` + `modalBackdropIn`/`modalBackdropOut`), and pin headers/close buttons at the top while keeping bodies scrollable.
- **FE-04 (Aero Glassmorphism, Background & Sticky Banners)**: Semi-transparent Aero glassmorphic styling (`--aero-surface`, `--aero-header-sheen`, `--aero-drawer-bg`, `backdrop-filter: blur(...) saturate(...)`) applies across `.site-header`, `.navigation-drawer`, modals, `.loader-overlay`/`.loader-card`, `.toast`, and all sticky-top banners/table headers in light and dark modes, layered over a viewport-fixed geometric prism & ambient Aero glow background (`body::before`). All sticky-top date/filter banners are clickable to expand and scroll to the page's collapsible form/filter section.
- **FE-05 (Smart FIFO Toast Queue & Context Loaders)**: `Toast.jsx` displays one toast at a time via a FIFO queue (all dispatched toasts queued, `5s` duration for errors, `2s` for info/warning/success, pause-on-hover) with a clickable `1 of N (+M queued)` pill that expands a scrollable queue list with per-item dismissal and **Next** / **Clear all** controls. `apiLoadingMessages.js` provides endpoint- and mode-specific global loader messages.
- **FE-06 (Screen Magnifier, Touch Gestures & Proof Viewer)**: `ScreenMagnifier.jsx` disables accidental body text selection/callouts (`user-select: none` except form inputs), activates a `176px` `2.2x` circular magnifying glass on `1000ms` double-tap-and-hold (syncing nested scroll offsets and `<canvas>` buffers), and applies a `200ms` single-tap delay while exempting interactive controls (inputs, `.pdf-viewer-btn`, `.app-version-button`, sticky banners, and `.requirements-*` toggles). `ProofViewer.jsx` (`pdfjs-dist`) supports rapid `+`/`-` zoom and two-finger pinch-to-zoom. `useSwipeTransition` animates date/week/month transitions.
- **FE-07 (Mandatory Form Field Indicators, Smooth Scroll & Tooltip Animation)**: Every mandatory (`required`) field across all application forms and modals displays a red asterisk (`<RequiredStar />` / `.required-star`) inline beside its label (including conditional required fields such as Stock Out Notes, Fixed Share Price, and Password/Confirm Password). On form submission, `MandatoryFieldFeedback.jsx` intercepts HTML5 `invalid` events across all forms/modals, smoothly scrolls the first missing/invalid mandatory field into view below sticky headers, pulses its border ring (`.mandatory-field-invalid-ring`), and displays an Aero glassmorphic, theme-matched animated floating validation tooltip (`.mandatory-field-tooltip` using `--aero-header-sheen`, `--card`, `--text`, and `--danger` across light and dark modes) that tracks scroll position and dismisses on input/click/Escape.
- **FE-08 (Routing, Native Android & Error Reporting)**: Client-side routing via `window.history`, `RouteErrorBoundary`, `lazyWithRetry` with chunk-load recovery (`_v` cache-bust reload), Android hardware back navigation stack (`__dailyExpensesGoBack`), Capacitor native file saving/sharing (`@capacitor/filesystem`, `@capacitor/share`), and automatic client error reporting (`clientErrorReporter.js`).

## 4. Backend & Database Requirements

- **BE-01 (Modular REST API Architecture)**: Express 5 modular `routes -> controllers -> services -> models/sql` architecture under `/api`, with focused route modules (`authRoutes.js`, `dietChartRoutes.js`, `marketingInventoryRoutes.js`, `masterDataRoutes.js`, `expenseRoutes.js`, `analyticsReportRoutes.js`).
- **BE-02 (Database Persistence)**: PostgreSQL (`pg` pool) with automated idempotent schema bootstrap (`schemaSql.js`) covering `users`, `roles`, `permissions`, `role_permissions`, `survivors`, `categories`, `items`, `units`, `expenses`, `expense_shares`, `report_selections`, `pagination_settings`, `scheduler_job_runs`, `scheduler_job_executions`, `scheduled_report_jobs`, `dashboard_filter_presets`, `dashboard_user_filters`, `report_user_preferences`, `recipe_master_user_preferences`, `order_frequency_user_preferences`, `price_trend_user_preferences`, `inventory_user_preferences`, `marketing_locations`, `marketing_location_gps_logs`, `marketing_weekly_alert_acceptances`, `marketing_list_items`, `password_otps`, `recipe_master`, `food_chart_entries`, `inventory_balances`, `inventory_transactions`, `stock_out_reminder_schedules`, and `weekly_recipe_cost_special_mapping`.
- **BE-03 (Object Storage)**: S3/Cloudflare R2 storage (`storageService.js`) with presigned URLs and authenticated proxy streaming for expense proofs.
- **BE-04 (PDF Generation & Worker Pool)**: Server-side PDF generation via `pdfkit` and `pdfWorkerPool.js` / `pdfWorker.js` for expense reports, dashboard exports, survivor monthly reports, weekly Diet Charts, and scheduled email attachments.
- **BE-05 (Email & Admin Alerts)**: Transactional and scheduled email delivery (`mailService.js`, `adminAlertService.js`) for OTPs, daily/weekly/monthly/yearly reports, planned recipes, and marketing lists.

## 5. Non-Functional Requirements

- **NFR-SEC-01 (Authentication & Password Security)**: Passwords hashed with `bcryptjs`; stateless JWT (`jsonwebtoken`) bearer authentication; CORS allowlist supporting configured web origins, `*.vercel.app`, and Capacitor native origins; `x-powered-by` disabled.
- **NFR-SEC-02 (Authorization)**: Every protected API route enforces `auth` and permission checks (`permit` / `permitAny`).
- **NFR-LOC-01 (Timezone Enforcement)**: `indiaTimezoneOnly` middleware and date utilities enforce `Asia/Kolkata` (IST) consistency across API requests, reports, and scheduled jobs.
- **NFR-PERF-01 (Response Compression & Payloads)**: HTTP compression middleware (`compression.js`) on non-Vercel Node servers; JSON body limit `10mb`; `multer` memory storage bounded by `maxUploadBytes`; `prefers-reduced-motion` respected for animations.
- **NFR-REL-01 (Health & Readiness)**: `/api/health` (liveness) and `/api/health/ready` (DB connectivity + startup readiness) endpoints; Vercel serverless cold-start/transient DB recovery and stale scheduler execution reconciliation (`reconcileStale*`).
- **NFR-MAINT-01 (Code Quality, Modularity & Testing)**: ESM modules, modular files (<= 500 lines per module), Prettier formatting (`.prettierrc.json`), syntax checks (`npm run check`), and unit tests (`reportSql`, `timezone`, `reportPdf`, `proofService`, `bulkUploadExpenseParser`, `bulkUploadRow`).
