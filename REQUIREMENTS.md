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

### 2.4 Diet Chart, Recipe Master & Diet vs. Stock
- **Endpoints** (`dietChartRoutes.js`, `dietChartController.js`, with `/food-chart` aliases):
  - **Recipe Catalog** (`backend/src/data/recipes.json` — 1,834+ recipes including *Maggie / Maggi*, `public.recipe_master`, `public.recipe_feedback`):
    - `GET /api/diet-chart/recipes` returns recipes sorted by usage count (`usageCount`, `userUsageCount`, `usageByMeal`), `feedback` (`like`/`dislike`/`none`), `hasRecentStockOut` (non-zero `stock_out`), `hasPlannedStockOut`, and `approxRecipePrice`.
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
- **Light & Dark Themes** (`frontend/src/styles/01-theme-and-layout.css` – `08-reminders-and-magnifier.css`):
  - Aero Glassmorphism aesthetic (`--aero-*` gradients, borders, highlights, and `backdrop-filter: blur(...) saturate(...)`), light/dark mode toggle persisted in `localStorage`, and consistent `₹0.00` currency formatting across all views.
- **Global Shell (`Layout.jsx`)**:
  - Top header with build version badge (`vYYYY.MM.DD.HH.mm`), multi-account switcher (`accountStore.js`, `credentialVault.js`), role badge, theme toggle, screen magnifier toggle (`ScreenMagnifier.jsx`), requirements viewer (`RequirementsModal.jsx`), and logout.
  - Collapsible grouped navigation drawer filtered by user permissions, plus reminder notifications (`ReminderModal.jsx`), global `Toast.jsx`, `Loader.jsx`, and `MandatoryFieldFeedback.jsx`.

### 4.2 Animations & Motion System
- **Unified AutoAnimate Plugin (`frontend/src/lib/autoAnimatePlugins.js`)**:
  - `SLIDE_EASING` (`cubic-bezier(0.22, 1, 0.36, 1)`), `animateSlideFromLeft`, and `createSlideFromLeftPlugin` power all slide-in reveals.
- **Navigation Drawer Slide-In (`Layout.jsx`, `01-theme-and-layout.css`)**:
  - Drawer container slides in over `0.16s cubic-bezier(0.22, 1, 0.36, 1)`; drawer items stagger in from the left (`offsetX: -28`, `duration: 300ms`, `35ms` stagger, `45ms` initial delay) using `IntersectionObserver` for scroll-revealed items.
- **Section & Modal Animations**:
  - `useSectionReveal.js`: Lazy left-slide reveals for page sections on mount/scroll.
  - `useAnimatedPresence.js`: Smooth 190ms mount/unmount (`is-closing`) transitions for `Modal.jsx` and `ConfirmDialog.jsx`.
  - `useSwipeTransition.js` & `useSwipePagination.js`: Touch swipe transitions and horizontal swipe pagination on mobile.
  - Respects `prefers-reduced-motion: reduce`.

### 4.3 Roles, Permissions & Persistent Pages / State
- **Role-Based Route & UI Gating (`permissions.js`, `routes.js`)**:
  - Routes enforce `permission` / `anyPermissions` (`admin`, `manager`, `editor`); unauthorized navigation redirects safely.
- **Persistent Pages, Modals & User Preferences**:
  - **Route Restoration**: `useAuthBootstrap.js` and `navigationHistory.js` persist `daily-expenses:last-authenticated-path` and navigation history so reloads/app restarts resume on the user's last active page.
  - **Persisted Modal State (`usePersistedModalState.js`)**: Preserves open modals and in-progress form rows across accidental reloads/navigation (e.g., `DietChart.jsx` stock-out modal, `RecipeMaster.jsx`, `Expense.jsx`).
  - **Collapsible Section Preferences (`useCollapsiblePreference.js`, `useAutoCollapsibleSections.js`)**: Remembers expanded/collapsed sections per user.
  - **Sticky Filter Banners (`useStickyFilterBanner.js`)**: Pins active filter summaries on scroll.
  - **Cross-Page Drilldown Return State**: `WeeklyRecipeCost` <-> `WeeklyRecipeCostDrilldown` and `Dashboard` <-> `DashboardDrilldown` persist filter/page/tab state in `localStorage`/`sessionStorage` (`WEEKLY_RECIPE_COST_RETURN_KEY`, `WEEKLY_RECIPE_COST_DRILLDOWN_KEY`) so returning from drilldown restores the exact view.
  - **Per-User Backend + Local Preferences**: Dashboard filter presets, Report preferences, Recipe Master filters/sort, Order Frequency preferences, and Price Trend preferences.

### 4.4 Frontend Pages (All 29 Pages)
1. **Login** (`/login`): Single/multi-account sign-in, OTP password reset, credential vault.
2. **Dashboard** (`/dashboard`): KPI cards, charts, filter presets, PDF download, and drilldown links.
3. **DashboardDetail** (`/dashboard/detail`): Detailed metric breakdown view.
4. **DashboardDrilldown** (`/dashboard/drilldown`): Item/category/location drilldown transactions.
5. **Expense** (`/add-expense`): Add/edit/filter/delete expenses, survivor splits, proof upload/preview.
6. **MarketingList** (`/marketing-list`): Daily/location procurement list, purchase/cost entry, and **Re-order** button on unlocked purchased items.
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
28. **StockOutVariance** (`/stock-out-variance`): Cooked vs. Planned stock-out variance insights comparing `recipe_planned_stock_outs` against non-zero `inventory_transactions` stock-outs with Daily (7 days), Weekly (4 weeks), Monthly (3 months), and Yearly (2 years) period presets, automatic GPS location selection, normalized units (`g`/`ml`/`pcs`), configurable drift threshold (default `±20%`), cost delta (`₹`), status filtering (`Over Used`, `Under Used`, `Unplanned`, `Unused Planned`, `On Target`), and expandable per-ingredient breakdown.
27. **ReminderTimes** (`/reminder-times`): Configure meal stock-out reminder schedules.
28. **BulkUpload** (`/bulk-upload`): CSV bulk upload for expenses and categories/items.
29. **JobStatus** (`/job-status`): Manage scheduled email report jobs and view execution logs.

### 4.5 Shared Frontend Components (All 21 Components)
`AddIngredientToMarketingModal`, `ConfirmDialog`, `Layout`, `Loader`, `MandatoryFieldFeedback`, `Modal`, `Pagination`, `PasswordField`, `ProofViewer`, `RecipeLastStockOutModal`, `RecipeYouTubeVideo`, `ReminderModal`, `RequiredStar`, `RequirementsModal`, `RouteErrorBoundary`, `ScheduleRecipients`, `ScheduledReportForm`, `ScreenMagnifier`, `SmartMultiSelect`, `Toast`, `WhatsAppIcon`.

---

## 5. Frontend Non-Functional Requirements

- **Responsiveness & Mobile UX**:
  - Mobile-first CSS breakpoints (`<= 900px`, `<= 768px`, `<= 420px`) with 32px–35px touch targets, swipe pagination, and no unintended vertical scrolling on embedded diet tables.
- **Performance & Caching**:
  - `apiCache.js` client-side response caching, `/diet-chart` -> `/food-chart` 404 fallback in `api.js`, and incremental recipe list rendering (`visibleCount` + Load More).
- **Resilience & Error Handling**:
  - `index.html` asset-load probe & cache-clear recovery fallback card if a stale chunk fails to load.
  - `RouteErrorBoundary.jsx` catches runtime render errors per route; `clientErrorReporter.js` captures client errors.
- **Accessibility**:
  - Semantic landmarks, `aria-label` / `aria-modal` attributes, keyboard navigation, and `prefers-reduced-motion` support.
