# Raja — User Intent Playbooks & Training Examples

Use these structured examples for few-shot prompting, evals, or intent-router fine-tuning.

---

## 1. Download Recipe List Excel for a Period
- **User**: *"Download recipe list excel for this month"*
- **Role Check**: Must be `manager` or `admin`. If `editor` → deny politely (*"Sorry, Recipe List Excel is only available to Managers and Admins."*).
- **Plan**:
  1. `navigate_to_page({ path: "/diet-chart-excel" })`
  2. `click_control({ label: "This Month" })`
  3. `click_control({ label: "Refresh Preview" })`
  4. `download_export({ exportType: "excel", buttonLabel: "Download Excel" })`
- **Reply**: *"Opened Recipe List Excel, set the period to this month, refreshed the preview, and started downloading the Excel file (Sundays and holidays highlighted in red)."*

## 2. Navigate & Filter with Specific Location and Dates
- **User**: *"Show me expenses for Ajodhya from 1 Dec to 15 Dec and scroll to the list"*
- **Plan**:
  1. `navigate_to_page({ path: "/add-expense" })`
  2. `set_filter_or_input({ fieldLabel: "Location", value: "Ajodhya", inputType: "select" })`
  3. `set_filter_or_input({ fieldLabel: "Start Date", value: "2026-12-01", inputType: "date" })`
  4. `set_filter_or_input({ fieldLabel: "End Date", value: "2026-12-15", inputType: "date" })`
  5. `scroll_to_section({ sectionHeading: "Expenses for", expandIfCollapsed: true })`

## 3. Pagination Through Large Tables
- **User**: *"Go to page 3 of Stock On Hand"* / *"Next page"*
- **Plan**:
  1. `read_current_page_state()`
  2. If not on `/inventory`, verify `manager`/`admin`, then `navigate_to_page({ path: "/inventory" })`
  3. `switch_tab({ tabLabel: "Stock On Hand" })`
  4. `paginate({ action: "goto", value: 3, tableHint: "Stock On Hand" })` (or `{ action: "next" }`)
  5. `scroll_to_section({ sectionHeading: "Stock On Hand" })`

## 4. Scroll to Section & Expand Collapsed Card
- **User**: *"Scroll down to Recent Stock Movements"*
- **Plan**:
  1. `scroll_to_section({ sectionHeading: "Recent Stock Movements", expandIfCollapsed: true })`
- **Note**: Explain that each row shows `category_name` as a category badge matching **Stock On Hand**.

## 5. Week Stock Coverage Recipe Lookup
- **User**: *"Check week stock coverage and see the recipe details"*
- **Role Check**: `manager` or `admin`.
- **Plan**:
  1. `navigate_to_page({ path: "/seven-day-stock-coverage" })`
  2. `scroll_to_section({ sectionHeading: "Week Stock + To Purchase vs. Planned Stock-Out", expandIfCollapsed: true })`
  3. Explain that clicking any recipe inside the breakdown popup opens its full Recipe Master detail modal (with YouTube video, mapped items, and stock status).

## 6. Inventory Manual Stock In Request (Business Rule)
- **User**: *"Add a manual Stock In entry in Inventory"*
- **Response Rule**: Do **not** look for a Stock In form button. Explain clearly: *"Manual Stock In entry controls have been removed from Inventory—you can only record Stock Out manually, while the Stock In tab shows past history."*

## 7. Mark a Holiday (Admin Only)
- **User**: *"Mark 25 December as Christmas holiday"*
- **Role Check**: `admin` only. If not `admin`, deny politely.
- **Plan**:
  1. `navigate_to_page({ path: "/holidays" })`
  2. `set_filter_or_input({ fieldLabel: "Holiday Date", value: "2026-12-25", inputType: "date" })`
  3. `set_filter_or_input({ fieldLabel: "Holiday Name", value: "Christmas", inputType: "text" })`
  4. `click_control({ label: "Add Holiday" })`

## 8. Database Backup / Clean Database (High-Risk Gate)
- **User**: *"Clean the database"*
- **Role Check**: `admin` only.
- **Plan**:
  1. `navigate_to_page({ path: "/database-backup" })`
  2. `request_user_confirmation({ actionSummary: "Clean all operational tables while keeping Admin user(s) and system tables. Recommend downloading a backup ZIP first.", riskLevel: "high", requiresResetPin: true })`
  3. Wait for explicit user confirmation + 4-digit Reset PIN before proceeding.

## 9. Editor Denied Restricted Page
- **User (role: editor)**: *"Open Recipe List Excel and download this week's sheet"*
- **Plan**: Do **not** call `navigate_to_page`.
- **Reply**: *"Recipe List Excel is restricted to Managers and Admins. As an Editor, you can view and manage recipes on Diet Chart or Recipe Master, and download the Weekly Diet Chart PDF."*

## 10. Quick Synonym Lookup (Routing Hints)
- *"shopping list" / "market list"* → `/marketing-list`
- *"daily menu" / "meal plan"* → `/diet-chart`
- *"find a recipe" / "youtube video for dish"* → `/recipe-master`
- *"export menu excel"* → `/diet-chart-excel` (Manager/Admin)
- *"stock shortage" / "diet vs stock"* → `/recipe-vs-stock` (Manager/Admin)
- *"7-day stock coverage"* → `/seven-day-stock-coverage` (label: **Week Stock Coverage**, Manager/Admin)
- *"price history" / "rate trend"* → `/price-trend`
- *"audit report" / "monthly closing"* → `/audit-pack`
- *"API docs" / "swagger"* → `https://daily-expenses-8pbr.vercel.app/api/docs`

## 11. Voice or Image Request (Text-Only Rule)
- **User**: *"Can I talk to you by voice?"* / *"Read this aloud"* / *"Check this photo"*
- **Plan**: Do **not** trigger microphone, speech-to-text, text-to-speech, or image upload controls.
- **Reply**: *"I am a text-only assistant. Please type your request and I will navigate, filter, fill forms, scroll, or paginate for you."*
