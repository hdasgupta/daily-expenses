# Daily Expenses — Functional & Non-Functional Requirements

## 1. System Overview & Architecture

Daily Expenses (West Bengal Forum for Mental Health — Rehabilitation Center Expense Tracker) is a full-stack web and Android application for managing daily operational expenses, marketing procurement lists, kitchen inventory, recipe planning, diet charts, survivor tracking, analytics, and automated email/PDF reporting.

- **Frontend**: React `19.3.1`, Vite `8.4.3`, `@formkit/auto-animate` `0.11.0`, `lucide-react` `1.91.0`, `recharts` `3.11.3`, `pdfjs-dist` `6.5.438`, and Capacitor `9.2.0` (`org.wbfmh.dailyexpenses`, bundling `frontend/dist`).
- **Backend**: Node.js + Express `5.3.0` serverless API (`backend/api/index.js` -> `backend/src/app.js`), PostgreSQL (Neon, `pg` with `Asia/Kolkata` timezone), AWS S3 / Cloudflare R2 object storage, `pdfkit` PDF generation, `nodemailer` email delivery, and worker-thread pools (`cpuWorkerPool`, `pdfWorkerPool`).
- **Deployment & Automation**:
  - Frontend hosted on Vercel (`frontend/vercel.json` rewrites `/api/*` to `https://daily-expenses-8pbr.vercel.app/api/*`).
  - Backend hosted on Vercel (`backend/vercel.json` with 60s max function duration and daily cron `/api/scheduler/tick` at `30 18 * * *` UTC).
  - Android APK built via GitHub Actions (`.github/workflows/android-apk.yml`) on pushes to `master` affecting `frontend/**`.
  - Dependabot (`.github/dependabot.yml`) scoped to `/`, `/frontend`, and `/backend`.
  - Unified build version (`YYYY.MM.DD.HH.mm` IST) resolved from the latest Git commit timestamp in `frontend/vite.config.js` (`__APP_VERSION__`) and `android-apk.yml`, alongside embedded documentation (`__REQUIREMENTS_MD__`).

---

## 2. Backend Functional Requirements

### 2.1 Authentication, Multi-Account & Role-Based Access Control (RBAC)
- **Endpoints** (`authRoutes.js`, `authController.js`, `authService.js`):
  - `POST /api/auth/login` (email/username + password, returns JWT + user profile + permissions).
  - `GET /api/auth/me` (current authenticated user), `POST /api/auth/logout`.
  - `POST /api/auth/forgot-password` & `POST /api/auth/reset-password` (OTP generation and verification via `public.password_otps`).
- **Roles & Permissions** (`public.roles`, `public.permissions`, `public.role_permissions`, `auth.js` middleware):
  - **`admin`**: Full access (`add-expense`, `add-survivor`, `add-item`, `add-unit`, `bulk-upload-expenses`, `bulk-upload-categories-items`, `report`, `dashboard`, `add-user`, `job-status`, `marketing-list`).
  - **`manager`**: Operational & reporting access (`add-expense`, `add-survivor`, `add-item`, `add-unit`, `report`, `dashboard`, `job-status`, `marketing-list`).
  - **`editor`**: Data entry access (`add-expense`, `marketing-list`).
  - Middleware (`auth`, `requirePermission`, `requireAnyPermission`) enforces permission checks on every protected route.

### 2.2 Expense Tracking & Proof Lifecycle
- **Endpoints** (`expenseRoutes.js`, `expenseController.js`, `expenseService.js`, `expenseModel.js`):
  - CRUD for `public.expenses` and split/shared expenses (`public.expense_shares` across `public.survivors`).
  - Supports category, item, other-item text, quantity, unit, unit/total cost (`₹`), date, comment, and optional survivor sharing.
  - **Proof Management** (`storageService.js`, `proofService.js`, `proofDedupeService.js`, `proofPdfRender.js`):
    - Upload, preview, download, and delete receipt/proof files (images and PDFs) stored in S3/R2.
    - Proof deduplication and server-side PDF page rendering.
  - **Duplicate Expense & Anomaly Guard** (`expenseAnomalyService.js`, `expenseController.js`, `expenseRoutes.js`):
    - `POST /expenses/check-anomalies` warns before save/update on matching date, rounded amount (`₹`), and location (excluding the current record when editing) or when survivor allocation count deviates from active headcount.
    - `GET /expenses/anomalies` scans past expenses for duplicate groups and survivor allocation deviations, attaching survivor share details (`expense_shares` joined with `survivors`) and `missingSurvivors` for incomplete allocations.
    - `POST /expenses/anomalies/accept` and `POST /expenses/anomalies/accept-all` persist dismissed keys in `public.expense_anomaly_dismissals` so accepted anomalies stay hidden across future scans and pre-save checks.
    - `DELETE /expenses/anomalies/:id` deletes a flagged anomaly expense directly, bypassing the standard 1-week edit lock.

### 2.3 Marketing List, Locations & Inventory Management
- **Marketing List** (`marketingInventoryRoutes.js`, `marketingController.js`, `marketing_list_items`):
  - Create, edit, mark purchased, remove, and **re-order** already-purchased items for the same date and location (duplicate blocking applies only to `status === 'pending'` items).
  - **Locations & GPS** (`marketing_locations`, `marketing_location_gps_logs`): Manage procurement/kitchen locations with GPS coordinates and pincode lookup (`pincodeService.js`).
  - **Weekly Alert Acceptances** (`marketing_weekly_alert_acceptances`): Track acknowledged weekly procurement alerts.
- **Inventory & Stock Out** (`inventoryController.js`, `inventoryService.js`, `inventory_balances`, `inventory_transactions`):
  - Track `stock_in`, `stock_out`, and `adjustment` movements per location, item, and unit, plus live stock balances.
  - **Recipe Stock-Out Batching**: `POST /api/inventory` (`action: "recipe-stock-out-batch"`) records recipe-linked `stock_out` movements (constrained to the last 7 days, rejecting quantities exceeding in-stock balances).
  - **Planned Stock-Out Registry (`public.recipe_planned_stock_outs`)**:
    - `GET /api/inventory?mode=recipe-planned-stock-out&recipeName=...` fetches saved planned items for a recipe.
    - `POST /api/inventory` (`action: "save-recipe-planned-stock-out"`) saves/replaces planned items transactionally and returns `approxRecipePrice`.
    - **Cross-Recipe Historical Threshold Validation**: On save, converts all mass units to grams (`g`), volume units to millilitres (`ml`), and count units to `pcs` across all recipes' non-zero (`COALESCE(quantity, 0) > 0`) `stock_out` batches (`txn_date`, `food_timing`, `location_id`, `recipe_key`). Computes `minActual * 0.8` (`-20%` of min) to `maxActual * 1.2` (`+20%` of max). If any planned item falls outside this range and `confirmThresholdWarning` is false, returns `{ requiresConfirmation: true, hasOutOfRange: true, report, warnings }` without saving until confirmed.
  - **Default Pre-Fill & Last Stock-Out**: `getLastStockOutForRecipe` (`includePlanned = true` by default) returns planned items first when present, falling back to the latest non-zero actual `stock_out` batch (`includePlanned = false` bypasses planned items).
  - **Stock-Out Reminder Schedules** (`stock_out_reminder_schedules`): Save and delete meal reminder times per location.
  - **Smart Reorder Forecasting** (`reorderForecastService.js`, `GET /inventory/reorder-forecast`):
    - Ensures inventory schema (`ensureInventorySchema()`), computes average daily `stock_out` burn rate across `14`, `30`, `60`, or `90`-day windows with compatible unit normalization (`g`/`gram`, `kg`/`kilo gram`, `l`/`litre`, `ml`/`milli litre`).
    - Returns estimated days remaining, runout date, urgency tier (`out`, `critical ≤3d`, `soon ≤7d`, `watch ≤14d`, `healthy`, `no_usage`), static reorder breach flag, and suggested reorder quantity for 14 days of cover.

### 2.4 Diet Chart, Recipe Master & Diet vs. Stock
- **Endpoints** (`dietChartRoutes.js`, `dietChartController.js`, with `/food-chart` aliases):
  - **Recipe Catalog** (`backend/src/data/recipes.json` — 1,834+ recipes including *Maggie / Maggi*, `public.recipe_master`, `public.recipe_feedback`):
    - `GET /api/diet-chart/recipes` returns recipes sorted by same weekday + meal timing (`usageByMealWeekday`, then `usageByMeal`, then total `usageCount`), `feedback` (`like`/`dislike`/`none`), `hasRecentStockOut` (non-zero `stock_out`), `hasPlannedStockOut`, and `approxRecipePrice`.
    - **Recipe Price Calculation**: Calculates `approxRecipePrice` from the latest non-zero `stock_out` batch using latest purchased/expense item unit prices and unit conversions; for recipes without latest `stock_out` data, falls back to `public.recipe_planned_stock_outs`.
    - **YouTube Recipe Search** (`youtubeRecipeSearchService.js`): Fetches relevant cooking tutorial videos for recipes.
  - **Diet Chart Entries** (`public.food_chart_entries`): Schedule recipes by date, location, meal (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`), and servings; lock/edit/remove entries.
  - **Diet vs. Stock Projection** (`getWeeklyRecipeStockProjection`): Maps scheduled weekly diet chart recipes to required inventory items (prioritizing planned stock-outs, then latest non-zero actual stock-outs) vs. current stock balances.

### 2.5 Analytics, Reports & Cost Drilldowns
- **Dashboard** (`dashboardController.js`, `dashboardService.js`, `dashboardFilterService.js`, `dashboardReportService.js`, `dashboardPdfService.js`):
  - KPI totals, period comparisons, category/item/location breakdowns, drilldowns, user filter persistence (`dashboard_filter_presets`, `dashboard_user_filters`), and PDF export.
- **Reports** (`reportController.js`, `reportService.js`, `reportModel.js`, `reportPdfService.js`, `reportPreferenceService.js`):
  - Custom date-range/category/item/location/survivor reports, saved selections (`report_selections`), user preferences (`report_user_preferences`), drilldowns, and PDF export.
- **Diet Cost & Weekly Recipe Cost** (`weeklyRecipeCostController.js`, `weeklyRecipeCostService.js`, `weekly_recipe_cost_special_mapping`):
  - Daily, weekly, monthly, and yearly diet cost aggregation by meal timing using actual latest non-zero `stock_out` prices with `recipe_planned_stock_outs` fallback, plus special meal expense mapping.
- **Frequency, Price & Mapping Analytics**:
  - **Order Frequency** (`orderFrequencyController.js`, `orderFrequencyService.js`, `order_frequency_user_preferences`).
  - **Recipe Frequency** (`recipeFrequencyController.js`, `recipeFrequencyService.js`).
  - **Price Trend** (`priceTrendController.js`, `priceTrendService.js`, `price_trend_user_preferences`).
  - **Survivor Monthly Report** (`survivorMonthlyReportController.js`, `survivorMonthlyReportService.js`, `survivorMonthlyReportPdfService.js`).
  - **Ingredient Mappings & Item Equivalence** (`ingredientMappingController.js`, `ingredientMappingService.js`, `itemEquivalenceController.js`, `itemEquivalenceService.js`).
- **Monthly Closing / Audit Pack** (`auditPackController.js`, `auditPackService.js`, zero-dependency `utils/zipBuilder.js` & `utils/xlsxBuilder.js`):
  - `GET /reports/audit-pack/preview` returns monthly KPIs, category breakdown, survivor-wise breakdown, diet/stock-out counts, and proof availability (using `public.users.full_name`).
  - `GET /reports/audit-pack/download` builds a downloadable ZIP (`audit-pack-YYYY-MM.zip`) containing `01_audit_summary.pdf`, a multi-sheet OpenXML Excel workbook `02_monthly_audit_workbook.xlsx` (*Expense Ledger*, *Survivor Breakdown*, *Diet & Stock-Out*, *Proof Index*), and indexed `proofs/*.pdf` binaries from object storage when configured.

### 2.6 Scheduled Jobs & Automated Email Reports
- **Scheduler** (`scheduledReportController.js`, `scheduledReportService.js`, `scheduledReportScheduler.js`, `mailService.js`):
  - Manage recurring jobs (`public.scheduled_report_jobs`) and inspect execution logs (`scheduler_job_runs`, `scheduler_job_executions`).
  - Automated PDF + email reports: Daily (`dailyEmailReportService`), Weekly (`weeklyEmailReportService`), Monthly (`monthlyEmailReportService`), Yearly (`yearlyEmailReportService`), One-Time (`oneTimeReportEmailService`), Daily Planned Recipe (`dailyPlannedRecipeEmailService`), and Weekly Diet Chart PDF (`weeklyDietChartPdfService`).
  - `POST /api/scheduler/tick` triggered by Vercel Cron and frontend heartbeat (`useSchedulerHeartbeat.js`).

### 2.7 Master Data, Survivors, Users & Bulk Upload
- **Master Data** (`masterDataController.js`, `masterDataService.js`, `masterDataModel.js`, `masterDataSql.js`):
  - Categories (`show_in_inventory`, `is_recipe_category`), Items (`show_in_inventory`, `metaItems` returning `unit_id` from latest marketing/expense history), and Units.
- **Survivors** (`survivorController.js`, `survivorService.js`, `survivorModel.js`): Manage survivor profiles for shared expense attribution.
- **Users** (`userController.js`, `userService.js`, `userModel.js`): Admin user creation, role assignment, and status management.
- **Pagination Settings** (`paginationController.js`, `paginationService.js`, `paginationModel.js`): Per-page server-backed page-size settings (`pagination_settings`).
- **Bulk Upload** (`bulkUploadController.js`, `bulkUploadService.js`, `bulkUploadExpenseParser.js`, `bulkCsv.js`): CSV bulk import for expenses and categories/items.
- **Job Status & Admin Alerts** (`jobStatusController.js`, `jobStatusService.js`, `adminAlertService.js`).

---

## 3. Backend Non-Functional Requirements

- **Security & Data Protection**:
  - Passwords hashed (`utils/password.js`), JWT authentication on all non-auth endpoints, strict RBAC (`requirePermission`), and parameterized SQL queries (`$1, $2...`) preventing SQL injection.
- **Performance & Concurrency**:
  - Serverless-safe PostgreSQL pool sizing (`DB_POOL_MAX`, default `2` on Vercel, `10` locally) with `statement_timeout` and `connectionTimeoutMillis`.
  - Offloaded CPU-heavy tasks and PDF generation to Node worker pools (`cpuWorkerPool.js`, `pdfWorkerPool.js`).
  - HTTP response compression (`middleware/compression.js`) and ETag/304 conditional caching on `/diet-chart/recipes` (invalidated automatically by usage, stock-out, planned stock-out, feedback, and price signatures).
- **Reliability & Timezone Consistency**:
  - PostgreSQL `DATE` (OID `1082`) parsed as `YYYY-MM-DD` strings (`db/index.js`) and session timezone locked to `Asia/Kolkata` to prevent off-by-one UTC date shifts.
  - Transactional writes (`withTransaction` and explicit `pool.connect()` `BEGIN`/`COMMIT`/`ROLLBACK`) and idempotent schema initialization (`ensureInventorySchema`, `ensureRecipePlannedStockOutTable`).
  - Structured JSON logging (`requestLogger.js`) and centralized error handling (`errorHandler.js`).
- **Backward Compatibility**:
  - Route aliases preserved for `/food-chart` alongside `/diet-chart` in `dietChartRoutes.js` and `marketingInventoryRoutes.js`.

---

## 4. Frontend Functional Requirements

### 4.1 Theme, Visual Design System & Global UI Shell
- **Named Themes & Automatic Holiday Mode** (`frontend/src/styles/01-theme-and-layout.css` – `08-reminders-and-magnifier.css`, `useHolidayTheme.js`):
  - Aero Glassmorphism aesthetic (`--aero-*` gradients, borders, highlights, and `backdrop-filter: blur(...) saturate(...)`) and consistent `₹0.00` currency formatting across all views.
  - **9 WCAG AA/AAA High-Contrast Named Themes** split into two independent Settings selections displayed as wrapable horizontal grids:
    - **Everyday Theme** (`ui:theme_preset`): **Light** (*Sky Blue*, *Sage Mint*, *Warm Sand*) or **Dark** (*Deep Ocean*, *Midnight Slate*, *Charcoal Forest*).
    - **Holiday & Sunday Theme** (`ui:holiday_theme_preset`, defaulting to *Crimson Festive*): *Crimson Festive*, *Royal Marigold*, or *Holiday Night*. Applies **only on Sundays and configured holidays** in `Asia/Kolkata` (including date-filter page overrides via `HOLIDAY_THEME_CHANGED_EVENT`); regular days use the selected Everyday Theme.
  - Every preset defines verified `--btn-text` foreground overrides so primary buttons, active chips, body copy, and muted labels retain strong contrast.
- **Global Shell & Settings Modal (`Layout.jsx`)**:
  - Top header with build version badge (`vYYYY.MM.DD.HH.mm`), multi-account switcher (`accountStore.js`, `credentialVault.js`), role badge, **Settings** button (replacing the legacy Sun/Moon toggle), screen magnifier toggle (`ScreenMagnifier.jsx`), requirements viewer (`RequirementsModal.jsx`), and logout.
  - **Settings** modal (`Modal.jsx`) provides **Everyday Theme**, **Holiday & Sunday Theme**, **Animations (Start / Stop)**, and **Collapsibility (Collapsible / Non-collapsible)**.
  - Collapsible grouped navigation drawer filtered by user permissions, plus reminder notifications (`ReminderModal.jsx`), global `Toast.jsx`, `Loader.jsx`, and `MandatoryFieldFeedback.jsx`.
  - Synchronous boot initialization in `main.jsx` (and `<head>` script in `frontend/index.html`) restores `ui:theme_preset`, `ui:holiday_theme_preset` (checking Sunday and cached holidays in `Asia/Kolkata`), `ui:animations_enabled`, and `ui:collapsible_enabled` before first paint, alongside the floating theme toggle pill on `Login.jsx`.

### 4.2 Animations & Motion System
- **Unified AutoAnimate Plugin (`frontend/src/lib/autoAnimatePlugins.js`)**:
  - `SLIDE_EASING` (`cubic-bezier(0.22, 1, 0.36, 1)`), `animateSlideFromLeft`, and `createSlideFromLeftPlugin` power slide-in reveals across the app.
  - **Sticky Top Banner Slide-Down / Slide-Up (`STICKY_TOP_BANNER_SELECTOR`)**: Vertical slide-down (`240ms`) and slide-up (`180ms`) via `@formkit/auto-animate` on all sticky top banners while preserving `translateX(-50%)` centering.
- **Navigation Drawer Slide-In (`Layout.jsx`, `01-theme-and-layout.css`)**:
  - Drawer container slides in over `0.16s cubic-bezier(0.22, 1, 0.36, 1)`; drawer items stagger in from the left (`offsetX: -28`, `duration: 300ms`, `35ms` stagger, `45ms` initial delay) using `IntersectionObserver` for scroll-revealed items.
- **Page Section & Collapsible Animations**:
  - `useSectionReveal.js`: Initial route reveal guard (`page-loading-blank`, `140ms` no-API fallback / `15s` safety timer) and lazy left-slide reveals (`offsetX: -36`, `duration: 620ms`) driven by `IntersectionObserver` (`threshold: 0.01`, `rootMargin: "0px 0px -2% 0px"`) plus `MutationObserver` for dynamically loaded cards.
  - `useAutoCollapsibleSections.js`: Smooth AutoAnimate expand/collapse transitions for collapsible form and filter sections.
- **List, Swipe & Pagination Animations**:
  - `useSwipePagination.js`: AutoAnimate row transitions (`useAutoAnimate()`) on paginated tables/lists paired with 1-second tap-and-hold swipe navigation.
  - `useSwipeTransition.js`: Smooth horizontal slide transition when stepping dates, months, or pages via touch swipe.
- **Modal & Overlay Presence (`useAnimatedPresence.js`, `03-reports-and-pickers.css`)**:
  - Smooth `190ms` mount/unmount (`is-closing`) lifecycle for `Modal.jsx` and `ConfirmDialog.jsx`.
  - Keyframes: `modalBackdropIn`, `modalBackdropOut`, `modalPopUp`, `modalPopDown`.
- **Feedback, Validation & Loader Keyframes**:
  - **Mandatory Field Feedback (`02-forms-and-tables.css`)**: `mandatoryFieldPulse` highlight pulse and directional tooltip transitions (`mandatoryTooltipInTop`, `mandatoryTooltipInBottom`, `mandatoryTooltipOutTop`, `mandatoryTooltipOutBottom`).
  - **Global Loader (`03-reports-and-pickers.css`)**: `hourglass` rotation animation inside `Loader.jsx`.
  - **Toast Notifications (`04-responsive-and-modals.css`)**: `toast-progress` countdown bar animation inside `Toast.jsx`.
  - **Job Status Spinner (`jobStatus.css`)**: `job-status-spin` continuous rotation for active background jobs.
- **Global Start / Stop Animation Toggle**: Settings -> **Animations** (`localStorage("ui:animations_enabled")`, `html.no-animations`, event `ui:animations-changed`) starts or stops all app animations live—disabling CSS animations/transitions/smooth scroll, gating `animateSlideFromLeft` and `createSlideFromLeftPlugin`, toggling `@formkit/auto-animate` controllers in `useAutoCollapsibleSections.js`, and finishing/canceling active Web Animations via `document.getAnimations({ subtree: true })`.
- **Accessibility**: All JavaScript and CSS animations honor `prefers-reduced-motion: reduce` (shortening durations to `1ms` and skipping `page-loading-blank` / reveal delays).

### 4.3 Roles, Permissions & Persistent Pages / State
- **Role-Based Route & UI Gating (`permissions.js`, `routes.js`)**:
  - Routes enforce `permission` / `anyPermissions` (`admin`, `manager`, `editor`); unauthorized navigation redirects safely.
- **Persistent Pages, Modals & User Preferences**:
  - **Route Restoration**: `useAuthBootstrap.js` and `navigationHistory.js` persist `daily-expenses:last-authenticated-path` and navigation history so reloads/app restarts resume on the user's last active page.
  - **Persisted Modal State (`usePersistedModalState.js`)**: Preserves open modals and in-progress form rows across accidental reloads/navigation (e.g., `DietChart.jsx` stock-out modal, `RecipeMaster.jsx`, `Expense.jsx`).
  - **Collapsible Section Preferences & Global Non-collapsible Mode (`useCollapsiblePreference.js`, `useAutoCollapsibleSections.js`, `Layout.jsx`, `RequirementsModal.jsx`)**: Remembers expanded/collapsed sections per user. Setting **Collapsibility** to **Non-collapsible** in Settings (`localStorage("ui:collapsible_enabled")`, `html.no-collapsible`, event `ui:collapsible-changed`) disables collapsing across all collapsible sections, navigation drawer tree groups/subgroups, and popup trees (`RequirementsModal`), expands collapsed sections live, and hides all collapse arrows/chevrons and **Expand All / Collapse All** buttons (`.collapse-all-btn`, `.requirements-toggle-all-btn`).
  - **Sticky Filter Banners (`useStickyFilterBanner.js`)**: Pins active filter summaries on scroll.
  - **Cross-Page Drilldown Return State**: `WeeklyRecipeCost` <-> `WeeklyRecipeCostDrilldown` and `Dashboard` <-> `DashboardDrilldown` persist filter/page/tab state in `localStorage`/`sessionStorage` (`WEEKLY_RECIPE_COST_RETURN_KEY`, `WEEKLY_RECIPE_COST_DRILLDOWN_KEY`) so returning from drilldown restores the exact view.
  - **Per-User Backend + Local Preferences**: Dashboard filter presets, Report preferences, Recipe Master filters/sort, Order Frequency preferences, and Price Trend preferences. `AuditPack` (`daily-expenses:audit-pack-filters`) and `ReorderForecast` (`daily-expenses:reorder-forecast-filters`) persist filter selections and manual vs. automatic GPS location mode in `localStorage`.

### 4.4 Frontend Pages (All 32 Pages)
1. **Login** (`/login`): Single/multi-account sign-in, OTP password reset, credential vault.
2. **Dashboard** (`/dashboard`): KPI cards, charts, filter presets, PDF download, and drilldown links.
3. **DashboardDetail** (`/dashboard/detail`): Detailed metric breakdown view.
4. **DashboardDrilldown** (`/dashboard/drilldown`): Item/category/location drilldown transactions.
5. **Expense** (`/add-expense`): Add/edit/filter/delete expenses, survivor splits, proof upload/preview, and **Duplicate Expense & Anomaly Guard** (pre-save warning + past expense scan modal with survivor/missing-survivor details, **Accept**, **Reject**, **Accept All**, fixed bottom footer, `.primary`/`.danger` theme buttons, and live **Rescan**).
6. **MarketingList** (`/marketing-list`): Daily/location procurement list, purchase/cost entry, **Re-order** button on unlocked purchased items, and dedicated Category **Reset** button (unwrapped from `<label>` with string-normalized option values, clearing category, item, qty, unit, price, `editing`, and `items`).
7. **Inventory** (`/inventory`): Stock balances, `stock_in`/`stock_out`/`adjustment` ledger, low-stock alerts.
8. **DietChart** (`/diet-chart`, alias `/food-chart`): Daily meal planner (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`), recipe picker with prices, day's total recipe expense, batch stock-out modal (pre-filled from Recipe Master planned list by default, else last non-zero stock-out) with insufficient-stock warnings.
9. **RecipeMaster** (`/recipe-master`): Browse/search 1,834+ recipes by name/category/region/ingredient/in-stock availability, like/dislike feedback, add to diet chart, view last stock-out (`includePlanned=false`), **Planned Stock Out** icon button (`ClipboardList`, 2-row action grid) opening a table modal matching Diet Chart's stock-out UI with auto-selected DB default units, auto-prefill from last stock-out when none saved, cross-recipe historical threshold check (`-20%` min to `+20%` max in `g`/`ml`/`pcs`) showing a pre-submit comparison report only when out-of-range, immediate `approxRecipePrice` update on save, and YouTube recipe videos.
10. **MarketingVsRecipe** (`/marketing-vs-recipe`, Diet & Stock): Weekly diet chart vs. stock projection, dark-grey chips (`is-stock-dark-grey`) for recipes with recorded stock-out data (clickable to view recorded items), light-grey past chips, double-tap/double-click to jump to current week, disabled **This Week** button when already in current week, and horizontal-only scroll on the selected week's diet table.
11. **RecipeCostHub** (`/recipe-cost`): Hub linking Daily, Weekly, Monthly, and Yearly Diet Cost pages.
12. **WeeklyRecipeCost** (`/recipe-cost/daily`, `/weekly`, `/monthly`, `/yearly`, `/weekly-recipe-cost`): Stacked meal-timing bar chart (`Recharts`) with interactive tooltip containing compact `ArrowUpRight` icon buttons (header button for full drilldown, per-meal buttons for meal-filtered drilldown) plus breakdown table.
13. **WeeklyRecipeCostDrilldown** (`/recipe-cost/drilldown`, `/weekly-recipe-cost/drilldown`): Recipe-level and daily breakdown tabs with pagination and back-state restoration.
14. **Reports** (`/reports`): Custom multi-filter expense reports, saved selections, PDF export, drilldown.
15. **ReportDrilldown** (`/reports/drilldown`): Transaction-level drilldown from Reports.
16. **SurvivorMonthlyReport** (`/survivor-monthly-report`): Monthly per-survivor shared expense report & PDF.
17. **OrderFrequency** (`/order-frequency`): Item procurement frequency analytics.
18. **RecipeFrequency** (`/recipe-frequency`): Recipe scheduling frequency analytics.
19. **PriceTrend** (`/price-trend`): Historical item unit-price trend charts.
20. **SimilarItems** (`/similar-items`): Duplicate/similar item detection and merging helper.
21. **IngredientMappings** (`/ingredient-mappings`): Map recipe ingredients to inventory items.
22. **CategoriesItems** (`/categories-items`): Manage categories, items, and `show_in_inventory` / `is_recipe_category` flags.
23. **Units** (`/units`): Manage measurement units.
24. **MarketingLocations** (`/marketing-locations`): Manage locations and GPS coordinates.
25. **Survivors** (`/survivors`): Manage survivor profiles.
26. **Users** (`/users`): Admin user & role management.
27. **StockOutVariance** (`/stock-out-variance`): Cooked vs. Planned stock-out variance insights comparing `recipe_planned_stock_outs` against non-zero `inventory_transactions` stock-outs with Daily (7 days), Weekly (4 weeks), Monthly (3 months), and Yearly (2 years) period presets, automatic GPS location selection, smart unit matching (`g`/`gram`, `kg`/`kilo gram`, `l`/`litre`, `ml`/`milli litre`), configurable drift threshold (default `±20%`), cost delta (`₹`), status filtering, sticky top filter banner (`.report-sticky-filter-banner`), and collapsed-by-default breakdown with Expand All / Collapse All icon button.
28. **AuditPack** (`/audit-pack`): Monthly Closing / Audit Pack preview and ZIP download (`01_audit_summary.pdf`, multi-sheet `02_monthly_audit_workbook.xlsx`, and indexed `proofs/*.pdf`) with automatic GPS location selection, persistent filters, and sticky top filter banner.
29. **ReorderForecast** (`/reorder-forecast`): Smart Reorder Forecasting with `14/30/60/90`-day lookback windows, nearest-GPS location auto-selection (`fetchLocationsWithGps` + **Use GPS** button), persistent filters, sticky top filter banner, urgency filters, KPI summary cards, and runout/14-day reorder table loading immediately without waiting on GPS.
30. **ReminderTimes** (`/reminder-times`): Configure meal stock-out reminder schedules.
31. **BulkUpload** (`/bulk-upload`): CSV bulk upload for expenses and categories/items.
32. **JobStatus** (`/job-status`): Manage scheduled email report jobs and view execution logs.

### 4.5 Shared Frontend Components (All 21 Components)
`AddIngredientToMarketingModal`, `ConfirmDialog`, `Layout`, `Loader`, `MandatoryFieldFeedback`, `Modal`, `Pagination`, `PasswordField`, `ProofViewer`, `RecipeLastStockOutModal`, `RecipeYouTubeVideo`, `ReminderModal`, `RequiredStar`, `RequirementsModal`, `RouteErrorBoundary`, `ScheduleRecipients`, `ScheduledReportForm`, `ScreenMagnifier`, `SmartMultiSelect`, `Toast`, `WhatsAppIcon`.

---

## 5. Frontend Non-Functional Requirements

### 5.1 Responsiveness & Mobile UX
- Mobile-first CSS breakpoints (`<= 900px`, `<= 768px`, `<= 420px`) with 32px–35px touch targets, swipe pagination, and no unintended vertical scrolling on embedded diet tables.

### 5.2 Performance & Caching
- `apiCache.js` client-side response caching, `/diet-chart` -> `/food-chart` 404 fallback in `api.js`, and incremental recipe list rendering (`visibleCount` + Load More).

### 5.3 Resilience & Error Handling
- `index.html` asset-load probe & cache-clear recovery fallback card if a stale chunk fails to load.
- `RouteErrorBoundary.jsx` catches runtime render errors per route; `clientErrorReporter.js` captures client errors.

### 5.4 Accessibility
- Semantic landmarks, `aria-label` / `aria-modal` attributes, keyboard navigation, and `prefers-reduced-motion` support.

---

## 6. Gesture Controls

### 6.1 Pagination Swipe (1-Second Tap-and-Hold + Horizontal Swipe)
- Implemented via `useSwipePagination.js` (`startLongPressSwipe`, `SWIPE_HOLD_MS = 1000`).
- Moving more than `14px` before the 1-second hold completes cancels the hold so normal horizontal/vertical table scrolling continues uninterrupted.
- Holding still for `>= 1000ms` arms swipe pagination (with subtle `navigator.vibrate(30)` haptic feedback when supported), attaches a non-passive `touchmove` listener calling `preventDefault()`, and locks `overflowX: "hidden"` on the touched `.table-scroll` container until `touchend`/`touchcancel`.
- Requires a horizontal swipe (`Math.abs(dx) >= clamp(70, 22% viewport width, 120)` and `Math.abs(dx) > Math.abs(dy) * 1.4`) to step Previous/Next page.
- Applies across all paginated pages: `CategoriesItems`, `DashboardDrilldown`, `Expense` (list section), `IngredientMappings`, `Inventory` (`stockSwipeRef` & `txnSwipeRef`), `JobStatus`, `MarketingList` (list section), `MarketingLocations`, `MarketingVsRecipe` (`mktSwipe`), `Reports` (`selectionSwipeProps`, `reportSwipeProps`), `Survivors`, `Units`, `Users`, `WeeklyRecipeCost`, and `WeeklyRecipeCostDrilldown`.

### 6.2 Date & Month Swipe Navigation
- Single-finger horizontal swipes navigate previous/next day or month on `DietChart.jsx`, outer `Expense.jsx`, outer `MarketingList.jsx`, `SurvivorMonthlyReport.jsx`, and `MarketingVsRecipe.jsx` (diet/page swipes). Automatically ignored when a modal is open or when interacting with form controls (`input`, `select`, `textarea`).

### 6.3 Proof PDF Pinch-to-Zoom (`ProofViewer.jsx`)
- Two-finger pinch gesture dynamically scales PDF proof previews relative to the starting pinch distance (`pinchStateRef`).

### 6.4 Screen Magnifier Long-Press (`ScreenMagnifier.jsx`)
- Touch-and-hold gesture activates the screen magnifier lens at the held coordinates; moving before the timer completes updates/cancels the pending hold.

### 6.5 Sticky Top Filter Banner Tap-to-Scroll
- Tapping (or pressing `Enter`/`Space` on) the floating `.report-sticky-filter-banner` on `AuditPack`, `ReorderForecast`, and `StockOutVariance` smoothly scrolls back up to the filter card.
