# Daily Expenses — Functional & Non-Functional Requirements

**Project**: Rehabilitation Center Expense Tracker (`daily-expenses-master`)
**Last Updated**: 2026-12-13

> **Maintenance Rule**: Update this file whenever any functional, non-functional, frontend, or backend requirement is added, modified, or removed.

---

## 1. System Overview & Technology Stack

- **Frontend**: React `19.3.1`, Vite `8.4.2`, Recharts `3.11.3`, `lucide-react`, `pdfjs-dist`, Capacitor `9.1.1` (Android).
- **Backend**: Node.js (ESM), Express `5.3.0`, PostgreSQL (`pg` `8.23.1` / Neon), AWS S3-compatible object storage (`@aws-sdk/client-s3`), `pdfkit` (`0.21.0`), `node-cron` (`4.6.0`), `multer` (`2.5.0`), `csv-parse` (`7.0.3`), `bcryptjs` (`3.0.3`), `jsonwebtoken` (`9.0.3`).
- **Deployment**: Vercel serverless / Render (`render.yaml`) + Capacitor Android APK.

---

## 2. Functional Requirements

### 2.1 Authentication, Session & Multi-Account Management
- **FR-AUTH-01**: Users authenticate via email and password (`POST /auth/login`) and receive a JWT token.
- **FR-AUTH-02**: Password reset via OTP email (`POST /auth/request-reset`, `POST /auth/reset-password`).
- **FR-AUTH-03**: Multi-account switching in the client (`accountStore.js`, `credentialVault.js`): users can sign into multiple accounts, switch active accounts, or log out of one or all accounts.
- **FR-AUTH-04**: Role-Based Access Control (RBAC) with roles (`admin`, `manager`, `editor`) and granular permissions (`add-expense`, `add-survivor`, `add-item`, `add-unit`, `bulk-upload-expenses`, `bulk-upload-categories-items`, `report`, `dashboard`, `add-user`, `job-status`, `marketing-list`).
- **FR-AUTH-05**: Restore last authenticated route (`PUT /me/last-page`, `localStorage`) on session resume and Android WebView recreation.

### 2.2 Navigation & Global UI Shell
- **FR-NAV-01**: Sidebar drawer organizes links into collapsible groups (`Add Data`, `Diet Chart` [Food Chart, Recipe Master, Recipe vs Stock], `Manipulation`, `Job`, `Metadata`, `Bulk upload`, `Administration`).
- **FR-NAV-02**: Group collapse/expand states persist per user in `localStorage` (`nav_collapsed_groups:<userId>`), and the group containing the active route automatically expands.
- **FR-NAV-03**: Global light/dark theme toggle and UI preferences synced via `/me/ui-preferences`.
- **FR-NAV-04**: Built-in Voice Assistant (`VoiceAssistant.jsx`, `voiceEngine.js`) for hands-free navigation/actions.

### 2.3 Add Data
#### Marketing List (`/marketing-list`)
- **FR-MKT-01**: Create, edit, delete, and list shopping/marketing items with category, item, unit, quantity, approximate cost, target date, and location.
- **FR-MKT-02**: Bulk actions: mark selected items purchased, remove selected items, change target date in bulk, and share list via WhatsApp (`whatsappShare.js`).
- **FR-MKT-03**: Selecting items to purchase (`buySelected`) prefills **Add Expense** (`marketing-purchase-prefill`), including summing `getEffectiveRowApproximateCost` into `totalCost`.
- **FR-MKT-04**: Weekly alert acceptances (`GET/POST /marketing-list/weekly-acceptances`) and scheduled marketing list email (`POST /marketing-list/send-email`).

#### Add Expense (`/add-expense`)
- **FR-EXP-01**: Create, edit, delete, and list expenses with date, category, item, unit, quantity, total cost, payment/location metadata, and survivor cost-sharing (`expense_shares`).
- **FR-EXP-02**: Upload, view, and stream expense proofs (images/PDFs) stored in S3/R2 (`POST /expenses/:id/proof`, `GET /expenses/:id/proof-url`, `GET /expenses/:id/proof-file`).
- **FR-EXP-03**: Deduplicate PDF proofs (`GET /expenses/proofs/duplicate-pdfs`, `POST /expenses/proofs/deduplicate-pdfs`):
  - Detect duplicate PDF proofs by content hash/signature and allow cleanup.
  - Display **Proof PDFs Holding Multiple Expenses** (PDFs linked to >= 2 expenses) in a dedicated table with a **View** action.

#### Inventory Management (`/inventory`)
- **FR-INV-01**: Track Stock On Hand (`inventory_balances`) and Stock In/Out history (`inventory_transactions`).
- **FR-INV-02**: Stock On Hand status tabs: **All Stock** (first tab), **In Stock**, **Low Stock**, and **Out of Stock**.
- **FR-INV-03**: On the **All Stock** tab, render a stock status icon badge next to each item colored **green** (`#16a34a`) for In Stock, **amber** (`#d97706`) for Low Stock, and **red** (`#dc2626`) for Out of Stock.
- **FR-INV-04**: Support **Stock Status** (`status`) as a sort criterion on the **All Stock** tab: ascending order sorts `In Stock` -> `Low Stock` -> `Out of Stock` (descending reverses it).
- **FR-INV-05**: Pinned items always appear at the top of Stock On Hand, sorted among themselves using the active sort column and direction.
- **FR-INV-06**: Support reorder levels (`PUT /inventory/reorder-level`), pinning (`PUT /inventory/pin`), category/item visibility toggles, purchase sync (`POST /inventory/sync-purchases`), and food-chart recipe stock-out deductions (`POST /inventory/deduct-food-chart`, `POST /inventory/recipe-stock-out-batch`).
- **FR-INV-07**: Persist Stock On Hand and Transaction History sort column and direction (`stock_sort_col`, `stock_sort_dir`, `txn_sort_col`, `txn_sort_dir`) in both `localStorage` and `public.inventory_user_preferences`.

### 2.4 Diet Chart
#### Food Chart (`/food-chart`)
- **FR-FC-01**: Manage daily meal entries (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`) linked to recipes (`GET/POST/PUT/DELETE /food-chart`).
- **FR-FC-02**: Auto-add recipes for a day or full week (`POST /food-chart/auto-add`, `POST /food-chart/auto-add-week`), check week status (`GET /food-chart/week-status`), and export weekly food chart PDF (`POST /food-chart/weekly-pdf`).
- **FR-FC-03**: Display a bold, high-contrast, read-only (`disabled`) like/dislike feedback indicator button on each Food Chart recipe entry (`is-food-chart-readonly`, `strokeWidth={2.4}`).

#### Recipe Master (`/recipe-master`)
- **FR-RM-01**: Create, edit, and delete recipes (`GET/POST/PUT/DELETE /recipes`) with ingredients, quantities, units, and meal timings.
- **FR-RM-02**: Search/link/unmatch YouTube recipe videos (`GET /recipes/youtube-search`, `POST /recipes/youtube-unmatch`) and record recipe feedback (`PUT /recipes/feedback`).
- **FR-RM-03**: Persist Recipe Master user preferences (`GET/PUT /recipe-master/preferences`).

#### Recipe vs Stock (`/recipe-vs-stock`, alias `/marketing-vs-recipe`)
- **FR-MVR-01**: Under `Diet Chart`, provide a single-page weekly comparison where the user selects a location (auto-selected by GPS via `fetchLocationsWithGps` with manual override & GPS refresh) and a Sunday–Saturday week range.
- **FR-MVR-02**: Display both (1) the selected week's **Diet Chart** (read-only, via `GET /food-chart?startDate=...&endDate=...`) in a horizontally scrollable compact table (dates as rows, diet timings as columns, showing recipe names only) and (2) the selected week's **Marketing List** (read-only, filtered to purchased items in the selected week, location, and Inventory recipe categories, showing only **Purchased Item** name and **Currently In Stock** from `GET /inventory`) on the same page.
- **FR-MVR-03**: Color-code each recipe in the Diet Chart table using chronological intelligent stock projection (`GET /inventory?mode=weekly-recipe-stock-projection`): **green** when all probable stock-out items have enough stock, **amber** when some are insufficient, and **red** when all probable stock-out items are insufficient, **blue** (non-clickable) when no stock-out data exists, and **grey** (non-clickable) for past dates (`date < today`) or recipes that already have individual stock-out data recorded (`alreadyDeducted`)—simulating sequential stock deductions chronologically across meals (`Breakfast` -> `Lunch` -> `Evening Snacks` -> `Dinner`) from today onward (skipping past dates and already-deducted entries).
- **FR-MVR-04**: Clicking any recipe in the `Marketing vs Recipe` table opens a popup modal showing each **Probable Item (Stock Out)**, **Stock Out Amount**, and **Total Amount in Stock** (plus projected stock at that meal when prior meals/dates reduce it).
- **FR-MVR-05**: Make the top filter card on `Marketing vs Recipe` collapsible (`useCollapsibleState`), stick the selected week/location filter summary banner on top when scrolling down (`useStickyFilterBanner` + `.report-sticky-filter-banner`), and paginate the Marketing List below it using `usePagination("marketing_vs_recipe")` + `Pagination` (with long-swipe page navigation via `useSwipePagination`) with search and persistent sorting by `Item Name` or `Currently In Stock`.
- **FR-MVR-06**: Support long horizontal touch swipe in the **Selected Week's Diet Chart** section of `Recipe vs Stock`: swiping left-to-right navigates to the previous week, and right-to-left navigates to the next week (accounting for horizontal table scroll consumption).

### 2.5 Manipulation & Analytics
#### Reports (`/report`, `/report/drilldown`)
- **FR-RPT-01**: Query filterable expense reports (`POST /reports/query`) and drill down into underlying rows (`POST /reports/drilldown`).
- **FR-RPT-02**: Save, share, and unshare report filter selections (`report-selections`), export PDF (`POST /reports/export-pdf`), email PDF (`POST /reports/email-pdf`), and schedule one-time report emails (`POST /reports/schedule-email`).

#### Survivor Monthly Report (`/survivor-monthly-report`)
- **FR-SMR-01**: View monthly expense allocations per survivor (`GET /survivor-monthly-report`) and export PDF (`POST /survivor-monthly-report/pdf`).

#### Dashboard (`/dashboard`, `/dashboard/report/:reportKey`, `/dashboard/drilldown/:reportKey`)
- **FR-DSH-01**: Overview KPIs (`GET /dashboard/overview`), customizable dashboard queries (`POST /dashboard/query`), per-report saved filters (`GET/PUT /dashboard/filters/:reportKey`), and reusable filter presets (`GET/POST/DELETE /dashboard/filter-presets`).

#### Price Trend (`/price-trend`)
- **FR-PT-01**: Analyze item unit price trends over time (`GET /price-trend`, `/price-trend/items`, `/price-trend/smart-unit`) with persisted user preferences.

#### Order Frequency (`/order-frequency`)
- **FR-OF-01**: Track purchase frequency by item (`GET /order-frequency`, `/order-frequency/items`) with persisted user preferences.

#### Ingredient Frequency (`/ingredient-frequency`, alias `/recipe-frequency`)
- **FR-IF-01**: Track ingredient usage frequency across planned recipes (`GET /recipe-frequency`, `/recipe-frequency/items`) with persisted user preferences.

#### Recipe Cost & Drilldown (`/recipe-cost`, `/recipe-cost/daily|weekly|monthly|yearly`, `/recipe-cost/drilldown`)
- **FR-RC-01**: Hub page (`/recipe-cost`) with 4 period cards: **Daily** (7d), **Weekly** (4w), **Monthly** (3m), and **Yearly** (2y).
- **FR-RC-02**: **Special Meal Mapping** modal on `/recipe-cost` (`GET/PUT /weekly-recipe-cost/special-mapping`) to select a Food Category and map Breakfast, Lunch, Evening Snacks, and Dinner expense items; matched expenses are added directly to daily/period/weekly costs.
- **FR-RC-03**: In the Recipe Cost report table, **Avg Breakfast**, **Avg Lunch**, **Avg Evening Snacks**, **Avg Dinner**, and **Avg Daily Recipe Cost** are clickable links navigating to `/recipe-cost/drilldown` filtered to that meal or all meals.
- **FR-RC-04**: Drilldown (**Cost per Recipe & Diet Timing**) computes **Avg / Day** as `Week Total ÷ Planned` (`occurrences`). When viewing all timings, duplicate recipes across meals are merged, summing `occurrences` and `totalCost` and displaying multiple diet-timing badges.
- **FR-RC-05**: Drilldown omits the `Range` filter chip, defaults sort to `occurrences` descending (`weekly-recipe-cost-drilldown-recipes-v2`), and persists payload & UI state in `localStorage` with `sessionStorage` fallback.

### 2.6 Job & Scheduled Reports (`/job-status`)
- **FR-JOB-01**: View status of recurring email jobs (daily, weekly, monthly, yearly, planned recipe, marketing list) and one-time report email jobs (`GET /job-status`).
- **FR-JOB-02**: Create, update, and delete custom scheduled dashboard reports (`GET/POST/PUT/DELETE /scheduled-reports`) with recipient selection.
- **FR-JOB-03**: Global background heartbeat (`POST /scheduler/tick`) and Vercel Cron (`GET /scheduler/tick`) execute due scheduled jobs reliably.

### 2.7 Metadata, Bulk Upload & Administration
- **FR-META-01**: CRUD for **Categories & Items** (`/add-item`), **Units** (`/add-unit`), **Survivors** (`/add-survivor` with Indian pincode lookup via `GET /pincode/:pincode`), and **Marketing Locations** (`/marketing-locations` with GPS tracking).
- **FR-META-02**: **Ingredient Mapping** (`/ingredient-mappings`) to map recipe ingredients to inventory/expense items, including auto-mapping (`POST /ingredient-mappings/auto-map`) and skipped-ingredient tracking.
- **FR-META-03**: **Similar Items** (`/similar-items`) to group equivalent items (`GET/POST/PUT/DELETE /similar-items`).
- **FR-BULK-01**: CSV bulk upload for expenses (`POST /bulk-upload/expenses`) and categories/items (`POST /bulk-upload/categories-items`).
- **FR-ADMIN-01**: User management (`/add-user`, `GET/POST/PUT/DELETE /users`, `GET /roles`) for creating users, assigning roles/permissions, and managing accounts.

---

## 3. Frontend Requirements

- **FE-01 (Pagination, Animations & Sort Persistence)**: Shared `Pagination.jsx` and `usePagination.js` support column sorting and direction toggling (`setSort(column, nextDir)`), reversing the sort arrow icon accurately, plus smooth directional swipe-out and swipe-in animations on page changes across all paginated lists/tables (respecting `prefers-reduced-motion`). All pagination sort criteria and page sizes persist immediately in `localStorage` (`pagination_prefs:<module>`) and sync with `GET/PUT /pagination/:module` (and `inventory_user_preferences` for Inventory).
- **FE-02 (Routing & Resilience)**: Client-side routing via `window.history`, `RouteErrorBoundary`, `lazyWithRetry` with automatic chunk-load recovery (`_v` cache-bust reload), and Android hardware back navigation stack (`__dailyExpensesGoBack`).
- **FE-03 (Native Android / Capacitor)**: Support Capacitor localhost/ionic origins, native file saving/sharing (`@capacitor/filesystem`, `@capacitor/share`), and WebView background/resume path restoration.
- **FE-04 (Error Reporting)**: Automatic client error reporting (`clientErrorReporter.js`) with user context.
- **FE-05 (Rich Visualizations, Swipe Transitions & Proofs)**: Recharts-based trend/frequency charts, `pdfjs-dist` inline proof previewer (`ProofViewer.jsx`), sticky filter banners, `useSwipePagination`, and smooth directional swipe-out/swipe-in transitions (`useSwipeTransition`) whenever date, week, or month changes (including prev/next buttons).

---

## 4. Backend Requirements

- **BE-01 (REST API Architecture)**: Express 5 modular `routes -> controllers -> services -> models/sql` architecture under `/api`.
- **BE-02 (Database Persistence)**: PostgreSQL (`pg` pool) with automated idempotent schema bootstrap (`schemaSql.js`) covering `users`, `roles`, `permissions`, `role_permissions`, `survivors`, `categories`, `items`, `units`, `expenses`, `expense_shares`, `report_selections`, `pagination_settings`, `scheduler_job_runs`, `scheduler_job_executions`, `scheduled_report_jobs`, `dashboard_filter_presets`, `dashboard_user_filters`, `report_user_preferences`, `recipe_master_user_preferences`, `order_frequency_user_preferences`, `price_trend_user_preferences`, `inventory_user_preferences`, `marketing_locations`, `marketing_location_gps_logs`, `marketing_weekly_alert_acceptances`, `marketing_list_items`, `password_otps`, `recipe_master`, `food_chart_entries`, `inventory_balances`, `inventory_transactions`, and `weekly_recipe_cost_special_mapping`.
- **BE-03 (Object Storage)**: S3/Cloudflare R2 storage (`storageService.js`) with presigned URLs and authenticated proxy streaming for expense proofs.
- **BE-04 (PDF Generation & Worker Pool)**: Server-side PDF generation via `pdfkit` and `pdfWorkerPool.js` / `pdfWorker.js` for expense reports, dashboard exports, survivor monthly reports, weekly food charts, and scheduled email attachments.
- **BE-05 (Email & Admin Alerts)**: Transactional and scheduled email delivery (`mailService.js`, `adminAlertService.js`) for OTPs, daily/weekly/monthly/yearly reports, planned recipes, and marketing lists.

---

## 5. Non-Functional Requirements

- **NFR-SEC-01 (Authentication & Password Security)**: Passwords hashed with `bcryptjs`; stateless JWT (`jsonwebtoken`) bearer authentication; CORS allowlist supporting configured web origins, `*.vercel.app`, and Capacitor native origins; `x-powered-by` disabled.
- **NFR-SEC-02 (Authorization)**: Every protected API route enforces `auth` and permission checks (`permit` / `permitAny`).
- **NFR-LOC-01 (Timezone Enforcement)**: `indiaTimezoneOnly` middleware and date utilities enforce `Asia/Kolkata` (IST) consistency across API requests, reports, and scheduled jobs.
- **NFR-PERF-01 (Response Compression & Payloads)**: HTTP compression middleware (`compression.js`) on non-Vercel Node servers; JSON body limit `10mb`; `multer` memory storage bounded by `maxUploadBytes`.
- **NFR-REL-01 (Health & Readiness)**: `/api/health` (liveness) and `/api/health/ready` (DB connectivity + startup readiness) endpoints; Vercel serverless cold-start/transient DB recovery and stale scheduler execution reconciliation (`reconcileStale*`).
- **NFR-MAINT-01 (Code Quality & Testing)**: ESM modules, Prettier formatting (`.prettierrc.json`), syntax checks (`npm run check`), and unit tests (`reportSql`, `timezone`, `reportPdf`, `proofService`, `bulkUploadExpenseParser`, `bulkUploadRow`).

---

## 6. Requirement Change Log

| Date | Summary of Change |
| --- | --- |
| 2026-12-10 | Updated `FE-05`: Added `useSwipeTransition` for smooth directional swipe-out/swipe-in animations on date, week, and month changes (prev/next buttons and swipes) across `Expense`, `MarketingList`, `FoodChart`, `Inventory`, `SurvivorMonthlyReport`, and `Recipe vs Stock`. |
| 2026-12-10 | Updated `FR-MVR-05`: Enabled long-swipe pagination (`useSwipePagination`) on the Selected Week's Marketing List section of `Recipe vs Stock`. |
| 2026-12-10 | Updated `FE-01`: Added smooth directional swipe-out/swipe-in animations in `Pagination.jsx` on every page change across the application. |
| 2026-12-10 | Added `FR-MVR-06`: Long swipe in Selected Week's Diet Chart on `Recipe vs Stock` navigates weeks (left-to-right = previous week, right-to-left = next week). |
| 2026-12-10 | Renamed `Marketing vs Recipe` page and navigation link to `Recipe vs Stock` (`/recipe-vs-stock`, keeping `/marketing-vs-recipe` as an alias). |
| 2026-12-10 | Updated `FR-MVR-03`: Recipes with individual stock-out data already recorded (`alreadyDeducted`) are marked as past recipes (**grey** and non-clickable). |
| 2026-12-10 | Updated `FR-MVR-05`: Added sticky selected-filter banner (`.report-sticky-filter-banner` via `useStickyFilterBanner`) on scroll on `Marketing vs Recipe`. |
| 2026-12-10 | Added `FR-MVR-05`: Made the top filter card collapsible and added persistent search/sort/pagination (`marketing_vs_recipe`) below the Marketing List on `Marketing vs Recipe`. |
| 2026-12-10 | Updated `FR-MVR-03`: Past-date recipes on `Marketing vs Recipe` are marked **grey**, rendered non-clickable, and excluded from forward stock-deduction simulation. |
| 2026-12-10 | Updated `FR-MVR-03`: Recipes without probable stock-out data on `Marketing vs Recipe` are styled **blue** and rendered non-clickable. |
| 2026-12-10 | Added `FR-MVR-04`: Clicking any recipe on `Marketing vs Recipe` opens a popup displaying probable stock-out items, stock-out amounts, and total amount in stock. |
| 2026-12-10 | Added `FR-MVR-03`: Chronological intelligent stock projection (`weekly-recipe-stock-projection`) for `Marketing vs Recipe` recipe table—color-coding recipes green (all probable items in stock), amber (partial), or red (all insufficient) across sequential meals and dates. |
| 2026-12-10 | Updated `FR-MVR-02`: Restrict `Marketing vs Recipe` Marketing List to purchased items only and display only two columns: `Purchased Item` name and `Currently In Stock` (from `GET /inventory`). |
| 2026-12-10 | Updated `FR-MVR-02`: Render the Diet Chart on `Marketing vs Recipe` as a horizontally scrollable compact table with dates as rows, diet timings (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`) as columns, and recipe names only. |
| 2026-12-10 | Updated `FR-MVR-02`: Filter the Marketing List on `Marketing vs Recipe` to only show items belonging to Recipe Categories selected in the Inventory page (`GET /inventory/recipe-categories`). |
| 2026-12-10 | Added `FR-MVR-01` & `FR-MVR-02`: New `Marketing vs Recipe` page (`/marketing-vs-recipe`) under `Diet Chart` with GPS auto-selected location, Sunday–Saturday week range selector, and side-by-side read-only weekly Diet Chart (`GET /food-chart` range support) and Marketing List on one page. |
| 2026-12-10 | Added `FR-FC-03`: Food Chart like/dislike feedback indicator button styled bolder (`strokeWidth={2.4}`, higher-contrast borders/backgrounds, full opacity) while remaining `disabled`. |
| 2026-12-09 | Initial baseline `REQUIREMENTS.md` created covering all functional, non-functional, frontend, and backend requirements (including collapsible nav groups, multi-expense proof PDF detection, Recipe Cost 4-period hub & Special Meal Mapping, drilldown range removal & merged timings, Inventory All Stock status icon badges, Stock Status sort with pinned-item ordering, sort direction toggle fix, and persistent pagination sort criteria). |
- **2026-12-10**: Excluded tab bars (`[role="tablist"]`, `.inventory-tabs`) and tab-switch page resets (`resetKey` on `Pagination` for Inventory `Stock On Hand` and `Recent Stock Movements` tabs) from pagination swipe-out/swipe-in animations; ensured `FoodChart` and `MarketingList` swipe containers stay mounted across loading states.
- **2026-12-10**: Added horizontal touch swipe month navigation with smooth swipe-out/swipe-in animation (`triggerMonthSwipe`) on the `Survivor Monthly Report` page (respecting horizontal table scroll edges and capping at the current month).
- **2026-12-10**: Added double-tap / double-click to jump to the current month with swipe-out/swipe-in animation on `Survivor Monthly Report`.
- **2026-12-10**: Color-coded `Purchased Item` names in `Selected Week's Marketing List` on `Recipe vs Stock` by inventory status (green = in stock, amber = low stock, red = out of stock).
- **2026-12-10**: Added short horizontal swipe (`50px` up to long-swipe threshold) in `Selected Week's Marketing List` on `Recipe vs Stock` to navigate previous/next week with `triggerWeekSwipe`, while preserving long-swipe pagination.
- **2026-12-10**: Included planned (`pending`) recipe-category marketing list items for future dates (`purchase_date > today`) in `Selected Week's Marketing List` on `Recipe vs Stock` with a `Planned` badge.
- **2026-12-11**: Configured Android App Links (`autoVerify="true"` for `https://daily-expenses-wbffmh.vercel.app` in `AndroidManifest.xml`), `frontend/public/.well-known/assetlinks.json` + `vercel.json` exception, and `MainActivity.kt` / `App.jsx` deep-link route forwarding.
- **2026-12-11**: Rotated the `Date` column 90 degrees (`writing-mode: vertical-rl; transform: rotate(180deg)`) and froze it (`position: sticky; left: 0`) in `Selected Week's Diet Chart` on `Recipe vs Stock`.
- **2026-12-11**: Froze the heading row (`thead th` with `position: sticky; top: 0` inside `.mvr-diet-table-wrap`) in `Selected Week's Diet Chart` on `Recipe vs Stock`.
- **2026-12-11**: Expanded `smrContentRef` on `Survivor Monthly Report` to wrap all month-dependent sections (KPI cards, Survivor vs Category Total Cost matrix, Per-Survivor Cost Breakdown, and Monthly Meal Summary) for unified swipe-out/swipe-in animations.
- **2026-12-11**: Froze the `Survivor` column (`position: sticky; left: 0`) in `.smr-matrix-table` and restored section spacing/padding (`.smr-month-content` `gap: 16px`, `.card` `padding: 18px 20px`) on `Survivor Monthly Report`.
- **2026-12-11**: Rotated the `Survivor` column 90 degrees (`writing-mode: vertical-rl; transform: rotate(180deg)`) and froze it on the left in `Per-Survivor Cost Breakdown` (`.smr-breakdown-table`) on `Survivor Monthly Report`.
- **2026-12-11**: Pinned modal headings and close (`X`) icon buttons at the top across all modals (`.modal-card` / `.modal-header` in `styles.css`, `.diet-modal > header` in `dietChart.css`, and `.marketing-expense-detail-header` / `.marketing-weekly-audit-header` in `marketing.css`) while keeping modal bodies scrollable.
- **2026-12-11**: Removed the `Approx` label from the recipe price badge and detail metadata on `Recipe Master` (displaying `· ₹...`).
- **2026-12-11**: Removed the `Used` label from the usage count badge on `Recipe Master` (displaying `{usageCount}x`).
- **2026-12-11**: Added automatic app-open / every-page-refresh Food Chart stock-out reminder popup (`GET /inventory?mode=today-stock-out-reminder` + `<Modal>` in `App.jsx`): checks today's `Breakfast` & `Lunch` from 11:00 AM IST and `Evening Snacks` & `Dinner` from 9:00 PM IST.
- **2026-12-11**: Added `Stock Out Reminder Times` page under `Metadata` (`/stock-out-reminder-times` -> `StockOutReminderSettings.jsx`) backed by `stock_out_reminder_schedules` (`GET /inventory?mode=stock-out-reminder-schedules`, `POST /inventory` `save-stock-out-reminder-schedules`) to configure location-wise popup check times and enable/pause toggles per diet timing (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`).
- **2026-12-11**: Restricted `Stock Out Reminder Times` (`StockOutReminderSettings.jsx`) to locations in the `locations` table only, auto-selecting the nearest location via GPS (`fetchLocationsWithGps` + `getCurrentGpsPosition` + `Use Nearest (GPS)` button).
- **2026-12-11**: Replaced the wide horizontal table in `StockOutReminderSettings.jsx` with a responsive `.sors-meal-list` card-row layout in `styles.css` so time inputs and Active/Paused toggles fit cleanly on mobile screens without horizontal clipping.
- **2026-12-11**: Replaced the `Active / Paused` checkboxes on `Stock Out Reminder Times` (`StockOutReminderSettings.jsx`) with accessible toggle switch sliders (`.sors-switch`).
- **2026-12-11**: Added per-group / per-PDF subtotals and overall grand total rows alongside individual expense amounts in the `Duplicate PDF Proofs in S3` modal on `Add Expenses` (`Expense.jsx`).
- **2026-12-11**: Added two no-microwave, no-oven bun bread recipes to `backend/src/data/recipes.json`: `static-2085` (`Bakery-Style Soft Bun Bread (No-Microwave Pressure Cooker / Kadhai Baked)`) and `static-2086` (`Steam-Baked Soft Bun Bread (No-Microwave Steamer / Cooker Bun)`).
- **2026-12-11**: Added 8 no-microwave burger recipes (`static-2087` to `static-2094`, excluding beef) to `backend/src/data/recipes.json` covering Aloo Tikki, Paneer Tikka, Egg Masala, Crispy Chicken, Kolkata Mutton Keema, Soya & Rajma, Crispy Fish Fillet, and Vegetable & Cheese Melt burgers.
- **2026-12-11**: Added 9 traditional sweet & street-food chaat recipes (`static-2095` to `static-2103`) to `backend/src/data/recipes.json`: Rajasthani Atta Churma, Gujarati Bhakri Churma Ladoo, Panipuri/Golgappa, Aloo Kabuli Chana Chaat, Mumbai Bhel Puri, Sev Puri, Dahi Papdi Chaat, Ragda Pattice, and Delhi Tawa Aloo Chaat.
- **2026-12-11**: Deduplicated `backend/src/data/recipes.json` by removing 3 duplicate recipes (`static-1404` Chana Jor Garam, `static-1411` Chakli / Butter Murukku, `static-1287` Dimer Devil) in favor of their cleaner canonical counterparts (`static-2030`, `static-2028`, `static-2065`).
- **2026-12-11**: Renamed the **Recipe Cost** page and navigation/report labels (`Recipe Cost`, `Daily/Weekly/Monthly/Yearly Recipe Cost`, and drilldown titles) to **Diet Cost** across `Layout.jsx`, `RecipeCostHub.jsx`, `WeeklyRecipeCost.jsx`, and `WeeklyRecipeCostDrilldown.jsx`.
- **2026-12-11**: Renamed **Recipe vs Stock** to **Diet & Stock** in sidebar navigation (`Layout.jsx`) and page heading (`MarketingVsRecipe.jsx`), keeping existing `/recipe-vs-stock` and `/marketing-vs-recipe` routes intact.
- **2026-12-11**: Renamed **Food Chart** to **Diet Chart** across sidebar navigation (`Layout.jsx`), page headings/modals/toasts/PDFs/emails, voice commands (`VoiceAssistant.jsx`, `voiceEngine.js`), and cross-page references (`App.jsx`, `RecipeMaster.jsx`, `Inventory.jsx`, `SurvivorMonthlyReport.jsx`, `WeeklyRecipeCost.jsx`, `StockOutReminderSettings.jsx`), keeping existing `/food-chart` routes and API paths intact.
- **2026-12-11**: Renamed **Ingredient Frequency** to **Ingredient Usage** in sidebar navigation (`Layout.jsx`) and page heading/tooltip (`RecipeFrequency.jsx`), keeping existing `/ingredient-frequency` and `/recipe-frequency` routes intact.
- **2026-12-11**: Renamed **Order Frequency** to **Order Usage** across `Layout.jsx`, `OrderFrequency.jsx`, `api.js`, and `SimilarItems.jsx`, keeping existing `/order-frequency` routes and API paths intact.
- **2026-12-11**: Renamed **Stock Out Reminder Times** to **Reminder Times** in sidebar navigation (`Layout.jsx`), page heading (`StockOutReminderSettings.jsx`), and reminder modal hint (`App.jsx`), keeping existing `/stock-out-reminder-times` route intact.
- **2026-12-11**: Enhanced the **Reminder Times** stock-out check in `App.jsx` and `StockOutReminderSettings.jsx` to evaluate Breakfast, Lunch, Evening Snacks, and Dinner against the selected location's configured reminder times on every app open/page refresh and every 60 seconds while open (plus immediately on schedule save) until today's Diet Chart stock-out data is recorded.
- **2026-12-11**: Fixed `StockOutReminderSettings.jsx` save payload serialization (`JSON.stringify(...)` instead of raw object) and `showToast(type, message)` argument order.
- **2026-12-11**: Fixed permission check in `App.jsx` for the Diet Chart stock-out reminder popup to use `normalizePermissions(user?.permissions).includes("add-expense")` instead of object-key lookup.
- **2026-12-11**: Scoped `getTodayStockOutReminder` (`inventoryService.js`) strictly to today's planned Diet Chart recipes for the target location and due meal timings (removing warnings for unplanned meals) and displayed the location name in the `App.jsx` warning popup.
- **2026-12-11**: Fixed per-meal stock-out matching in `getTodayStockOutReminder` (`inventoryService.js`) so timed stock-out entries only satisfy their own meal timing, and added live GPS fallback in `App.jsx` when cached GPS is unavailable.
- **2026-12-11**: Made the `App.jsx` stock-out reminder check non-blocking on page refresh (checking immediately with cached/default location on any route and refining via live GPS in the background if needed).
- **2026-12-11**: Transposed `Configured Location Schedules` on **Reminder Times** (`StockOutReminderSettings.jsx` + `styles.css`) so diet timings (`Breakfast`, `Lunch`, `Evening Snacks`, `Dinner`, plus `Action`) are rows with a sticky `Diet Timing` column and locations are columns, with clean time/badge formatting.
- **2026-12-11**: Overrode `.data-table` `min-width: 680px` on `.sors-schedules-table` (`min-width: 0`) and constrained the sticky `Diet Timing` column width (`120px–145px`) in `styles.css` so location schedule columns appear immediately beside `Diet Timing` on mobile screens.
- **2026-12-11**: Replaced the `Edit` text button in `Configured Location Schedules` (`StockOutReminderSettings.jsx`) with **Edit** (`Pencil`) and **Remove** (`Trash2`) icon buttons, backed by `POST /inventory` (`delete-stock-out-reminder-schedules` -> `deleteStockOutReminderSchedules` in `inventoryService.js`).
- **2026-12-11**: Replaced `window.confirm` with an in-app `<Modal>` confirmation dialog for removing custom location schedules in `StockOutReminderSettings.jsx` so deletion works reliably in mobile browsers and Capacitor Android WebView.
- **2026-12-11**: Disabled the **Remove** (`Trash2`) button on **Diet Chart** (`FoodChart.jsx`) for any recipe entry that already has stock-out transactions recorded (`hasRecipeStockOut`).
- **2026-12-11**: Replaced `window.prompt` in **Diet Chart** (`FoodChart.jsx` `edit` servings action) with an in-app `<Modal>` (`Edit Servings`) so editing recipe servings works reliably in mobile browsers and Capacitor Android WebView.
- **2026-12-12**: Updated the page heading in `StockOutReminderSettings.jsx` to **Stock out Reminder Times** (keeping the sidebar label as **Reminder Times**).
- **2026-12-12**: Replaced `window.confirm` in **Diet Chart** (`FoodChart.jsx` `remove` recipe action) with an in-app `<ConfirmDialog>` modal (`Remove Recipe`) so recipe removal confirmation works reliably on mobile browsers and Android WebView.
- **2026-12-12**: Removed redundant `Bulk upload` prefix from the **Bulk upload** sidebar items in `Layout.jsx` (`Categories/Items` and `Expenses`), while keeping `Bulk upload` in the sidebar group heading and `BulkUpload.jsx` page headings (`Bulk Upload Expenses`, `Bulk Upload Categories & Items`).
- **2026-12-12**: Disabled the **Reset** button on **Diet Chart** (`FoodChart.jsx`) whenever at least one recipe for the selected date and location already has stock-out data registered (`hasAnyRecipeStockOut`).
- **2026-12-12**: Added `ScreenMagnifier.jsx` mounted globally in `App.jsx` (`styles.css` `.screen-magnifier-lens`): double-tapping and holding for more than 3 seconds displays a 176px circular magnifying glass (`2.2x` zoom) that magnifies the screen beneath the finger, pans live on drag, and dismisses on release.
- **2026-12-12**: Disabled screen text selection and touch callouts on `body` (`user-select: none; -webkit-user-select: none; -webkit-touch-callout: none` in `styles.css`) while keeping text selection enabled in `input`, `textarea`, `select`, and `[contenteditable="true"]` fields.
- **2026-12-12**: Added a global `250ms` single-tap delay in `ScreenMagnifier.jsx` (`onCaptureClick` in capture phase, exempting `input`/`select`/`textarea`/`label`) so double-taps and 3-second double-tap-and-hold magnifier gestures cancel pending first-tap clicks instead of triggering accidental actions.
- **2026-12-12**: Reduced `ScreenMagnifier.jsx` double-tap-and-hold activation duration from `3000ms` (3 seconds) to `2000ms` (2 seconds).
- **2026-12-12**: Reduced `ScreenMagnifier.jsx` double-tap-and-hold activation duration from `2000ms` (2 seconds) to `1000ms` (1 second).
- **2026-12-12**: Fixed single-tap suppression in `ScreenMagnifier.jsx` by ignoring browser-emulated mouse events within `800ms` of touch events and invoking `.click()` on the resolved interactive target after the `200ms` double-tap check.
- **2026-12-12**: Fixed `ReferenceError: now is not defined` in `ScreenMagnifier.jsx` (`onCaptureClick` using `Date.now()`) so delayed single clicks/taps schedule and dispatch properly.
- **2026-12-12**: Removed the `Approx.` / `Approximate` wording from **Marketing List** (`MarketingList.jsx`) selection/purchasing summaries (`selected · ₹...`, `Total cost (selected)`, purchased item edit/detail labels) and from the prefilled Add Expenses comment (`• Item — Qty (₹...)`).
- **2026-12-12**: Fixed `ScreenMagnifier.jsx` (`buildClonedViewport`) horizontal and vertical scroll-offset restoration by syncing inner `scrollTop`/`scrollLeft` before stripping `[data-magnifier-overlay='true']` nodes (preventing DOM index shift) and re-applying scroll offsets after layout reflow so horizontally scrolled tables and containers zoom the exact text under the cursor.
- **2026-12-12**: Auto-reset `fromDate` and `toDate` to the current Kolkata date's default range on **Diet Cost** Daily/Weekly/Monthly/Yearly pages (`WeeklyRecipeCost.jsx`) instead of restoring stale cached dates from `localStorage` (while still preserving dates when returning from drilldown), and auto-refresh the range when the app resumes on a new day.
- **2026-12-12**: Replaced category filter checkboxes in **Reports** (`Reports.jsx` `MultiPicker` with `useSlider`, `styles.css` `.check-option.switch-option`) with toggle sliders beside each category option.
- **2026-12-12**: Added `className="primary"` to the **Save Mapping** button in the **Special Meal Mapping** modal (`RecipeCostHub.jsx`) so it matches the app theme.
- **2026-12-12**: Modularized large files (> 500 lines) into focused modules under 500 lines:
  - `backend/src/routes/index.js` split into `authRoutes.js`, `dietChartRoutes.js`, `marketingInventoryRoutes.js`, `masterDataRoutes.js`, `expenseRoutes.js`, and `analyticsReportRoutes.js`.
  - `frontend/src/styles.css` split into 8 partials under `frontend/src/styles/`; `dietChart.css`, `marketing.css`, and `inventory.css` split into partials under `frontend/src/pages/styles/`.
  - `frontend/src/lib/api.js` split into `apiCache.js`, `apiLoadingMessages.js`, and `api.js`.
  - `frontend/src/App.jsx` split into `config/routes.js`, `lib/permissions.js`, `lib/navigationHistory.js`, `components/StockOutReminderModal.jsx`, `hooks/useSchedulerHeartbeat.js`, `hooks/useAuthBootstrap.js`, and `hooks/useNavigationSync.js`.
- **2026-12-12**: Added theme button classes to **Schedule email** buttons across `DashboardDetail.jsx` (`className="secondary"` for Daily/Weekly/Monthly/Yearly report toolbars) and `ScheduledReportForm.jsx` (`className="primary"` for the modal/Job Status form submit button).
- **2026-12-12**: Added top `<Pagination />` control above the **Selected Week's Marketing List** table in **Diet & Stock** (`MarketingVsRecipe.jsx`) so pagination, search, and sort controls appear on both top and bottom.
- **2026-12-12**: Made every section card across all pages collapsible (`useAutoCollapsibleSections.js`, `Layout.jsx`, `useCollapsiblePreference.js`, `07-mappings-and-similar-items.css`), persisting collapsed states per page/section via `localStorage` and `/me/ui-preferences` while preserving existing custom `.collapsible-form-toggle` sections and interactive header buttons.
- **2026-12-12**: Fixed PDF viewer (`ProofViewer.jsx`, `08-reminders-and-magnifier.css`, `ScreenMagnifier.jsx`) zoom-in behavior: exempted `.pdf-viewer-btn` from double-tap click suppression so rapid `+`/`-` taps work immediately, copied `<canvas>` pixel buffers into `ScreenMagnifier` clones so double-tap magnifier renders PDF pages, removed `max-width: 100%` clipping on zoomed `.pdf-viewer-page-wrap` with centered `margin: 0 auto` scrolling, and added two-finger pinch-to-zoom on `.pdf-viewer-viewport`.
- **2026-12-12**: Enabled inline YouTube video playback inside **Recipe Master** and **Diet Chart** recipe details (`RecipeYouTubeVideo.jsx`, `dietChart-part4.css`) via a responsive 16:9 embedded player on click (including alternative language videos), with a **Close player** toggle and an **Open in YouTube** fallback.
- **2026-12-12**: Added a **Back to default video** button and included the default video (tagged `(Default)`) in the **Other languages** switcher in `RecipeYouTubeVideo.jsx` when playing an alternative language video.
- **2026-12-13**: Removed unnecessary `.patch` files (`reportService.js.patch`, `Reports.jsx.patch`) and unreferenced source files (`VoiceAssistant.jsx`, `voiceAssistant.css`, `voiceEngine.js`, `errorRoute.js`, `expandedStarterRecipes.js`) from the codebase.
- **2026-12-13**: Applied a semi-transparent Aero glassmorphic effect (`--aero-surface`, `--aero-header-sheen`, `--aero-drawer-bg`, `backdrop-filter: blur(...) saturate(...)`, translucent borders, and inner highlights) to the sticky navigation header (`.site-header`), navigation drawer (`.navigation-drawer`), and all modal dialogs and modal headings (`.modal-card`, `.modal-header`, `.modal-footer`, `.diet-modal`, `.diet-modal > header`, `.marketing-confirm-dialog`) across light and dark themes.
- **2026-12-13**: Applied semi-transparent Aero glassmorphism (`--aero-surface`, `backdrop-filter: blur(22px) saturate(185%)`, translucent borders, and inner highlights) to the global loader message overlay and card (`.loader-overlay`, `.loader-card`, `.loader-count-pill`).
- **2026-12-13**: Made the top-left version badge (`v{APP_VERSION}` in `Layout.jsx` and `Login.jsx`) clickable to open `RequirementsModal.jsx`, displaying a formatted, searchable view of `REQUIREMENTS.md` bundled via Vite (`__REQUIREMENTS_MD__`).
- **2026-12-13**: Applied semi-transparent Aero glassmorphism (`--aero-header-sheen`, `backdrop-filter: blur(18px) saturate(180%)`, translucent borders, and inner highlights) to every sticky-top banner, sticky table header, and sticky modal header across the app (`.expense-sticky-date-banner`, `.report-sticky-filter-banner`, `.diet-sticky-date-banner`, `.recipe-sticky-filter-banner`, `.marketing-sticky-date-banner`, `.mvr-diet-table thead th`, `.marketing-expense-detail-header`, `.marketing-weekly-audit-header`, and `.requirements-toolbar`) in both light and dark modes.
- **2026-12-13**: Applied semi-transparent Aero glassmorphism (`--aero-header-sheen`, `backdrop-filter: blur(22px) saturate(185%)`, translucent borders, and inner highlights) to toast notifications (`.toast`) across light and dark themes.
- **2026-12-13**: Styled the Marketing List item remove icon button (`.marketing-item-remove-icon`) in solid red (`#dc2626`, hover `#b91c1c`) with white icon contrast to match `.marketing-bulk-remove-btn`.
- **2026-12-13**: Added WhatsApp sharing for purchased items with actual expense costs in **Marketing List** (`MarketingList.jsx`): a per-item WhatsApp share icon button on every purchased item card (`handleSharePurchasedItemWhatsApp`), a **Purchased (N)** WhatsApp button in the list header (`handleSharePurchasedWhatsApp`) that shares all purchased items and total cost, and actual `expense_price` inclusion in `handleShareWhatsApp`.
- **2026-12-13**: Renamed user-facing **Approximate cost** / **Approx. cost** / **Approx** labels and WhatsApp summary text in **Marketing List** (`MarketingList.jsx`) to **Original price**.
- **2026-12-13**: Updated Marketing List WhatsApp sharing (`handleShareWhatsApp`, `handleSharePurchasedWhatsApp`, `handleSharePurchasedItemWhatsApp` in `MarketingList.jsx`) to use each item's marketing list price (`getEffectiveRowApproximateCost`) instead of the combined `expense_price`, falling back to `expense_price` only when no item price is set.
- **2026-12-13**: Added a static, viewport-fixed (`body::before` with `position: fixed`) theme-aware geometric prism & ambient Aero glow background pattern (`--bg-ambient-glow`, `--bg-pattern-image`) supporting both light and dark modes across all pages including login.
- **2026-12-13**: Made every sticky-top date/filter banner across all pages clickable (`useAutoCollapsibleSections.js`) to expand the page's collapsible form/filter section (if collapsed) and smoothly scroll to it below the sticky header.
- **2026-12-13**: Updated **Recipe Master** (`RecipeMaster.jsx`) to always show `.recipe-sticky-filter-banner` when scrolled past the Search & Filters card, even when no search text or filter is active (`All recipes · Search & Filters`).
- **2026-12-13**: Added an **Expand All / Collapse All** icon button and individual collapsible section/subsection toggles to `RequirementsModal.jsx`.
- **2026-12-13**: Upgraded `RequirementsModal.jsx` to support multi-level expand/collapse across all three heading levels (`##`, `###`, and `####`), both individually and via the Expand All / Collapse All icon button.
- **2026-12-13**: Made every individual paragraph, blockquote, and requirement/changelog list item in `RequirementsModal.jsx` collapsible to a single-line ellipsis (`…`) preview, integrated with Expand All / Collapse All.
- **2026-12-13**: Persisted `RequirementsModal` open state (`ui:requirements_modal_open`), search query, and collapsed section/entry IDs in `localStorage` across `Layout.jsx`, `Login.jsx`, and `RequirementsModal.jsx` so refreshing the page keeps the popup open in its previous state.
- **2026-12-13**: Added `usePersistedModalState` (`frontend/src/hooks/usePersistedModalState.js`) and wired it across all application pages (`CategoriesItems`, `DashboardDetail`, `Expense`, `FoodChart`, `IngredientMappings`, `Inventory`, `JobStatus`, `MarketingList`, `MarketingVsRecipe`, `RecipeCostHub`, `RecipeMaster`, `Reports`, `SimilarItems`, `StockOutReminderSettings`, `Survivors`, `Units`, `Users`, plus `RequirementsModal`) so any open modal/popup remains open across page refreshes.
- **2026-12-13**: Updated `Toast.jsx` (`04-responsive-and-modals.css`) to display only one toast at a time using a smart FIFO queue with consecutive duplicate suppression, pause-on-hover, a queue counter pill (`1 of N`), and **Next** / **Clear all** controls.
- **2026-12-13**: Made the `1 of N (+M queued)` toast pill in `Toast.jsx` clickable to expand a scrollable preview list of all queued notifications (pausing auto-dismiss while open) with per-item removal.
- **2026-12-13**: Removed consecutive duplicate suppression in `Toast.jsx` so every dispatched toast (even with identical message text) is queued and shown in sequence.
- **2026-12-13**: Configured `Toast.jsx` and `04-responsive-and-modals.css` so error toasts display for **5 seconds** (`5s`) and all other toast types (`information`, `warning`, `success`) display for **2 seconds** (`2s`).
- **2026-12-13**: Extended `expandAndScrollToForm` in `useAutoCollapsibleSections.js` to also target `.mvr-filter-card` and click `button[aria-expanded="false"]` (**Show Filters** in **Diet & Stock**) so clicking the sticky-top banner expands and scrolls to the filter form.
- **2026-12-13**: Persisted `stockOutModalRecipe` and `stockOutModalData` alongside `stockOutModalOpen` in `RecipeMaster.jsx` and `FoodChart.jsx` (with automatic `useEffect` re-fetch on mount when open and cleanup on close) so refreshing the page while the Last Stock Out popup is open preserves and refreshes its recipe data.
- **2026-12-13**: Persisted `batchInvMeta` and `batchInvRows` alongside `batchInvOpen` in `FoodChart.jsx` and added a StrictMode-safe `useEffect` to reload categories, units, live stock balances, and last stock-out rows when the **Update Inventory** popup is open after a page refresh (clearing them on close/submit).
- **2026-12-13**: Persisted `editServingsValue` (with fallback initialization from `editServingsTarget.entry.servings` and cleanup on close/submit) and `ingStockOutForm` in `FoodChart.jsx` so **Edit Servings** and single-ingredient stock-out modals keep their input values across page refreshes.
- **2026-12-13**: Audited and fixed all remaining persisted modals across the app so companion form fields and async modal payloads survive page refreshes and `React.StrictMode` remounts: `MarketingList.jsx` (`purchasedEditForm` + fallback/cleanup, `weeklyQtyEdits`, and `detailExpense` `useEffect` reload), `CategoriesItems.jsx` (`categoryName`, `categoryShowInInventory`, `itemName`, `itemCategoryId`, `itemShowInInventory`), `Units.jsx` (`modalName`), `SimilarItems.jsx` (`editingGroupId`, `groupName`, `canonicalItemId`, `selectedIds`, `itemFilter`), `Expense.jsx` (`dedupeModalOpen` `useEffect` scan), `RecipeCostHub.jsx` (`mappingModalOpen` `useEffect` load), `Inventory.jsx` (`txnForm`, `stockOutMeal`, `stockOutRecipe`, `reorderInput`, `orderDate`, `orderQty`, `visCat`, and `visItems` `useEffect` reload), and `Reports.jsx` (`shareSelectionTarget`, `scheduleDate`, `scheduleTime`, `scheduleName`, `selectedScheduleManagerIds`, and `useEffect` reloads for `loadModal`, `shareModal`, and `scheduleEmailModal`).
- **2026-12-13**: Added purchase date (`Calendar`) and location (`MapPin`) pill badges (`.marketing-edit-meta-badge`) to the **Edit Purchased Item** modal heading in `MarketingList.jsx` (`marketing-part4.css`).
- **2026-12-13**: Persisted the **Add Recipe** picker modal (`adding`, `addingMeal`, `addingQuery`, `addingPickerCategory`) and `addIngredient` in `FoodChart.jsx`, `addIngredient` and `chartRecipe` in `RecipeMaster.jsx`, `pendingBulkRemoval`, `changeDateModalOpen`, and `proofViewerExpenseId` in `MarketingList.jsx`, and `ProofViewer` state across `Expense.jsx`, `Reports.jsx`, `DashboardDrilldown.jsx`, and `ReportDrilldown.jsx`.
- **2026-12-13**: Persisted `changeDateTargetDate` (`targetDate`) alongside `changeDateModalOpen` in `MarketingList.jsx` and verified all `<Modal>`, `<ConfirmDialog>`, `.diet-modal`, `.marketing-confirm-overlay`, and `<ProofViewer>` popups across all pages persist open state and payloads across refreshes.
- **2026-12-13**: Updated **Add Location** (`MarketingLocations.jsx`, `marketing-part1.css`, `marketing-part2.css`) so location card actions (Pin GPS, Edit, Delete) render as icon-only buttons stacked vertically on the right side (on both desktop and mobile), styled the delete icon button red (`.location-delete-icon` `#dc2626`), and replaced `window.confirm` with the reusable `<ConfirmDialog>` persisted via `usePersistedModalState("deleteTarget", null)`.
- **2026-12-13**: Added smooth pop-up (`modalPopUp` + `modalBackdropIn`) and pop-down (`modalPopDown` + `modalBackdropOut`) animations (with `prefers-reduced-motion` support) to all modals and dialogs via `useAnimatedPresence` (`frontend/src/hooks/useAnimatedPresence.js`), `Modal.jsx` (`03-reports-and-pickers.css`), `AddIngredientToMarketingModal.jsx`, `.diet-modal` (`dietChart-part1.css`, `FoodChart.jsx`, `RecipeMaster.jsx`), and `.marketing-confirm-dialog` (`marketing-part3.css`, `MarketingList.jsx`).
- **2026-12-13**: Added **Marketing List (Unpurchased)** reminder scheduling (default `21:00` / **9:00 PM** IST, customizable per location) to `inventoryService.js` (`getTodayStockOutReminder`, `listStockOutReminderSchedules`, `saveStockOutReminderSchedules`), `StockOutReminderSettings.jsx`, and `StockOutReminderModal.jsx` to remind about today's `pending` (unpurchased) Marketing List items with an **Open Marketing List** action.
- **2026-12-13**: Updated the `StockOutReminderSettings.jsx` page heading to **Reminder Times** and updated reminder row/table labels to **Breakfast Stock Out**, **Lunch Stock Out**, **Evening Snacks Stock Out**, **Dinner Stock Out**, and **Marketing List (Unpurchased)**.
- **2026-12-13**: Wrapped the top form on **Reminder Times** (`StockOutReminderSettings.jsx`) in a collapsible section titled **Configure Reminder Times** (expanding automatically when editing a location from **Configured Location Schedules**).
- **2026-12-13**: Added **Pinned Low & Out of Stock** (`Pinned Low Stock`, default `21:00` / 9:00 PM IST) to **Reminder Times** (`inventoryService.js`, `StockOutReminderSettings.jsx`, `StockOutReminderModal.jsx`) to surface pinned `inventory_balances` items with `quantity_on_hand <= 0` or `quantity_on_hand <= reorder_level`, with `localStorage`-backed once-per-day display (`sors_pinned_seen:<userId>:<date>`) so the popup is shown only once.
- **2026-12-13**: Updated `GET /diet-chart/recipes` (`dietChartController.js`) to return per-timing `usageByMeal` counts from `food_chart_entries`, and updated the **Add Recipe** picker in `FoodChart.jsx` to rank recipes most frequently used for the selected diet timing (`meal`) at the top (falling back to overall usage count).
- **2026-12-13**: Redesigned `StockOutReminderModal.jsx` and `08-reminders-and-magnifier.css` (`.sorm-*`) with location/date context pills, color-accented category cards (Diet Chart Stock Out, Unpurchased Marketing List, Pinned Low & Out of Stock), item count/quantity/status badges, contextual per-section **Open** quick-jump pill buttons in each card header, and a single clean **Got it** footer button.
- **2026-12-13**: Audited and refined `inferLoadingMessage` (`apiLoadingMessages.js`) and `Reports.jsx` so every endpoint, sub-route, HTTP verb, and query mode displays an accurate, context-specific loader message (including bulk marketing actions, proof viewing/removal, diet chart auto-add/single-delete, inventory pin/reminder/history modes, dashboard presets, and master metadata routes).
- **2026-12-13**: Updated all server-paginated endpoints and pagination preference loading (`usePagination.js`, `CategoriesItems.jsx`, `Expense.jsx`, `Reports.jsx`, `Survivors.jsx`, `Units.jsx`, `Users.jsx`, `IngredientMappings.jsx`, `JobStatus.jsx`) to pass `silent: true` so page changes, page-size changes, sorting, and searching run via background AJAX without displaying any blocking loader message.
- **2026-12-13**: Updated `isBackgroundRequest` in `frontend/src/lib/api.js` to also honor `options.silent` (alongside `options.background` and `options.hideLoader`) so all `silent: true` paginated AJAX requests suppress the global blocking loader.
- **2026-12-13**: Added `app:api:request-start` / `app:api:request-end` lifecycle events in `api.js` and updated `useSwipePagination.js`, `Inventory.jsx`, and `08-reminders-and-magnifier.css` (`pageSwipeInNext` / `pageSwipeInPrev`) to strictly gate pagination animations on `dataKey` updates via `useLayoutEffect` across all server-paginated pages (`CategoriesItems.jsx`, `Expense.jsx`, `IngredientMappings.jsx`, `Inventory.jsx`, `JobStatus.jsx`, `Reports.jsx`, `Survivors.jsx`, `Units.jsx`, `Users.jsx`) so the new page data always loads and commits before the `180ms` directional swipe animation begins.
- **2026-12-13**: Removed premature pre-fetch `el.animate` swipe-out/swipe-in logic from `Pagination.jsx` so all pagination page-change animations are strictly handled by `useSwipePagination` after the newly fetched `dataKey` renders.
- **2026-12-13**: Moved `data-page-anim={stockSwipeAnim["data-page-anim"]}` in **Stock On Hand** (`Inventory.jsx`) from the outer `<section className="card">` onto the inner table/empty-state wrapper so the `All Stock` / `In Stock` / `Low Stock` / `Out of Stock` tabs and pagination controls stay stationary on page change.
- **2026-12-13**: Bound `data-page-anim={mktSwipe["data-page-anim"]}` onto `.mvr-table-wrap` in **Selected Week's Marketing List** (`MarketingVsRecipe.jsx`) so pagination page changes animate the table smoothly while keeping the section header and pagination controls stationary.
- **2026-12-13**: Slowed down pagination page-change swipe animations (`pageSwipeInNext` / `pageSwipeInPrev` in `08-reminders-and-magnifier.css` from `180ms` to `380ms`, and `useSwipePagination.js` cleanup timeout from `210ms` to `420ms`) across all paginated views.
- **2026-12-13**: Added persistent pagination (`usePagination("dashboard_drilldown")`), search, sorting (Date, Category, Item, Survivor, Expense type, Expense, Share), top/bottom `<Pagination />` controls, and smooth `useSwipePagination` page-change animations on `.table-scroll` to **Dashboard Drilldown** (`DashboardDrilldown.jsx`).
- **2026-12-13**: Enabled the initial page loader on first mount across all pages (including all paginated pages: `CategoriesItems`, `Expense`, `IngredientMappings`, `Inventory`, `JobStatus`, `MarketingLocations`, `Survivors`, `Units`, `Users`, as well as `MarketingVsRecipe`, `OrderFrequency`, `RecipeFrequency`, `StockOutReminderSettings`, and `SurvivorMonthlyReport`), while keeping all subsequent pagination page/size/search/sort AJAX requests `silent: true`.
- **2026-12-13**: Scoped `data-page-anim` across every paginated view in the application (`CategoriesItems`, `DashboardDrilldown`, `Expense`, `IngredientMappings`, `Inventory`, `JobStatus`, `MarketingList`, `MarketingLocations`, `MarketingVsRecipe`, `Reports`, `Survivors`, `Units`, `Users`, `WeeklyRecipeCost`, `WeeklyRecipeCostDrilldown`) strictly to the table/rows container (rows + column headings) so page headings, tabs, filters, forms, and pagination controls remain completely static on page change.
- **2026-12-13**: Replaced horizontal swipe-in pagination keyframes with directional 3D page-turn animations (`pageTurnInNext` / `pageTurnInPrev`, `400ms` with `perspective(1200px)` and `rotateY`/`scale`) in `08-reminders-and-magnifier.css` across all paginated views.
- **2026-12-13**: Integrated `@formkit/auto-animate` (`^0.11.0`, `useAutoAnimate` via `useSwipePagination.js`) across all paginated table `<tbody>` and list/card containers (`CategoriesItems`, `DashboardDrilldown`, `Expense`, `IngredientMappings`, `Inventory`, `JobStatus`, `MarketingList`, `MarketingLocations`, `MarketingVsRecipe`, `Reports`, `Survivors`, `Units`, `Users`, `WeeklyRecipeCost`, `WeeklyRecipeCostDrilldown`) to smoothly animate row additions, removals, and page transitions.
- **2026-12-13**: Configured `useSwipePagination.js` to use default `useAutoAnimate()` (`@formkit/auto-animate/react`) animations and removed the custom CSS `pageTurnInNext` / `pageTurnInPrev` `data-page-anim` keyframes so pagination transitions rely cleanly on AutoAnimate's default row/card animations.
- **2026-12-13**: Added smooth collapse/expand animations across the entire application: attached `@formkit/auto-animate` to all `.collapsible-form-toggle` containers, `.diet-meal-card`, `.mvr-filter-card` (`useAutoCollapsibleSections.js`), and sidebar `.drawer-group` navigation groups (`Layout.jsx`), plus smooth height/opacity expand and collapse transitions on all `[data-auto-collapsible="true"]` cards.
- **2026-12-13**: Added an **Area / State** (`region`) tab filter (`extractRegions` + `region` filtering in `recipeSearch.js` and a horizontally scrollable `role="tablist"` bar in `RecipeMaster.jsx`) with `localStorage` persistence and Clear filters / sticky banner support.
- **2026-12-13**: Fixed **Requirements & Changelog** (`RequirementsModal.jsx` + `ScreenMagnifier.jsx`) section, subsection, and entry collapse/expand behavior so toggles work even when a filter query is present, exempted modal toggle buttons from `ScreenMagnifier` tap delay, and added `@formkit/auto-animate` collapse/expand animations to modal sections.
