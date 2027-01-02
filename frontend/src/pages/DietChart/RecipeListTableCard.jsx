/**
 * @file frontend/src/pages/RecipeList/RecipeListTableCard.jsx
 * @description Preview table of date-by-meal diet chart recipes with floating header sync.
 */

import React from "react";
import { ArrowLeftRight, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";

export default function RecipeListTableCard({
  activeTimings,
  canAddToCell,
  canModifyRecipe,
  dateBlocks,
  floatingHead,
  floatingHeadScrollRef,
  loading,
  mealTotals,
  mutatingRecipe = false,
  onAddRecipe,
  onRemoveRecipe,
  onReplaceRecipe,
  openRecipeDetail,
  previewOpen,
  selectedLocationName,
  setPreviewOpen,
  tableRef,
  tableWrapRef,
  theadRef,
  totalRecipes,
}) {
  return (
      <div className="card">
        <button
          type="button"
          onClick={() => setPreviewOpen((prev) => !prev)}
          aria-expanded={previewOpen}
          aria-label={previewOpen ? "Collapse preview" : "Expand preview"}
          style={{
            width: "100%",
            background: "none",
            border: "none",
            padding: 0,
            margin: 0,
            marginBottom: previewOpen ? "12px" : 0,
            color: "inherit",
            cursor: "pointer",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            textAlign: "left",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            {previewOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            <h2 style={{ margin: 0 }}>Preview</h2>
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {selectedLocationName && <span className="badge">{selectedLocationName}</span>}
            <span className="badge">{dateBlocks.length} days</span>
            <span className="badge">{totalRecipes} recipes</span>
          </div>
        </button>

        {!previewOpen ? null : loading ? (
          <p className="muted" style={{ margin: "12px 0" }}>
            Loading scheduled recipes…
          </p>
        ) : dateBlocks.length === 0 ? (
          <p className="muted" style={{ margin: "12px 0" }}>
            No recipes scheduled for the selected period and location.
          </p>
        ) : (
          <>
          {floatingHead.visible && (
            <div
              ref={floatingHeadScrollRef}
              className="recipe-list-floating-head"
              style={{
                top: `${floatingHead.top}px`,
                left: `${floatingHead.left}px`,
                width: `${floatingHead.width}px`,
              }}
              onScroll={(e) => {
                if (tableWrapRef.current) {
                  tableWrapRef.current.scrollLeft = e.currentTarget.scrollLeft;
                }
              }}
              aria-hidden="true"
            >
              <table className="recipe-list-table">
                <thead>
                  <tr>
                    <th
                      className="recipe-list-sticky-corner"
                      style={
                        floatingHead.colWidths[0]
                          ? {
                              width: `${floatingHead.colWidths[0]}px`,
                              minWidth: `${floatingHead.colWidths[0]}px`,
                              maxWidth: `${floatingHead.colWidths[0]}px`,
                            }
                          : undefined
                      }
                    >
                      Date
                    </th>
                    {activeTimings.map((meal, idx) => {
                      const w = floatingHead.colWidths[idx + 1];
                      return (
                        <th
                          key={meal}
                          className="recipe-list-sticky-header"
                          style={w ? { width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` } : undefined}
                        >
                          {meal}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
              </table>
            </div>
          )}
          <div
            ref={tableWrapRef}
            className="recipe-list-table-wrap recipe-list-table-wrap--natural"
          >
            <table
              ref={tableRef}
              data-holiday-managed="true"
              className="recipe-list-table"
            >
              <thead ref={theadRef}>
                <tr>
                  <th className="recipe-list-sticky-corner">
                    Date
                  </th>
                  {activeTimings.map((meal) => (
                    <th
                      key={meal}
                      className="recipe-list-sticky-header"
                    >
                      {meal}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dateBlocks.map((block, blockIdx) => {
                  const isAlt = blockIdx % 2 === 1;
                  const rowBg = block.isToday
                    ? "color-mix(in srgb, var(--primary) 13%, transparent)"
                    : block.isSpecialRed
                      ? "rgba(244, 63, 94, 0.13)"
                      : isAlt
                        ? "var(--soft)"
                        : "transparent";
                  const dateBg = block.isToday
                    ? "color-mix(in srgb, var(--primary) 20%, var(--card))"
                    : block.isSpecialRed
                      ? "color-mix(in srgb, var(--danger) 14%, var(--card))"
                      : isAlt
                        ? "var(--soft-strong)"
                        : "var(--card)";
                  const dateColor = block.isToday
                    ? "var(--primary)"
                    : block.isSpecialRed
                      ? "var(--danger)"
                      : "var(--text)";
                  const dateAccent = block.isToday
                    ? "inset 3px 0 0 var(--primary)"
                    : block.isSpecialRed
                      ? "inset 3px 0 0 var(--danger)"
                      : undefined;
                  return block.rows.map((row) => (
                    <tr key={`${block.iso}-${row.idx}`}>
                      {row.idx === 0 && (
                        <td
                          rowSpan={block.rowSpan}
                          className="recipe-list-sticky-date"
                          style={{
                            textAlign: "center",
                            verticalAlign: "middle",
                            fontWeight: 600,
                            padding: "10px 4px",
                            border: "1px solid var(--line)",
                            background: dateBg,
                            color: dateColor,
                            boxShadow: dateAccent,
                          }}
                        >
                          <div className="recipe-list-date-vertical">
                          <div>{block.dateText}</div>
                          {block.dayText && (
                            <div
                              style={{
                                fontWeight: 500,
                                color: block.isToday
                                  ? "var(--primary)"
                                  : block.isSpecialRed
                                    ? "var(--danger)"
                                    : "var(--muted)",
                              }}
                            >
                              ({block.dayText})
                            </div>
                          )}
                          {block.isToday && (
                            <div
                              style={{
                                display: "inline-block",
                                marginTop: "4px",
                                padding: "1px 8px",
                                borderRadius: "999px",
                                fontSize: "11px",
                                fontWeight: 600,
                                background: "var(--primary)",
                                color: "#ffffff",
                              }}
                            >
                              Today
                            </div>
                          )}
                          {block.holidayName && (
                            <div
                              style={{
                                fontWeight: 600,
                                marginTop: "2px",
                                whiteSpace: "normal",
                                color: "var(--danger)",
                              }}
                            >
                              {block.holidayName}
                            </div>
                          )}
                          </div>
                        </td>
                      )}
                      {row.values.map((recipeItem, mealIdx) => {
                        const mealName = activeTimings[mealIdx];
                        const mealItems = block.rows.map((r) => r.values[mealIdx]).filter(Boolean);
                        const allowModify = recipeItem && typeof canModifyRecipe === "function"
                          ? canModifyRecipe(block.iso, recipeItem)
                          : false;
                        const isAddAnchorRow =
                          mealItems.length > 0 ? row.idx === mealItems.length - 1 : row.idx === 0;
                        const allowAdd =
                          typeof canAddToCell === "function" &&
                          canAddToCell(block.iso, mealItems) &&
                          isAddAnchorRow;

                        return (
                          <td
                            key={mealName}
                            style={{
                              padding: "8px 10px",
                              border: "1px solid var(--line)",
                              background: rowBg,
                              verticalAlign: "middle",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "6px",
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                {recipeItem ? (
                                  recipeItem.isOutsideFood ? (
                                    <span
                                      style={{
                                        fontWeight: 500,
                                        display: "inline-flex",
                                        alignItems: "center",
                                        flexWrap: "wrap",
                                        gap: "4px",
                                      }}
                                    >
                                      <span>{recipeItem.name}</span>
                                      <span className="outside-food-badge" style={{ marginLeft: 0 }}>
                                        Outside Food
                                      </span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void openRecipeDetail(recipeItem)}
                                      title={`View ${recipeItem.name} details`}
                                      style={{
                                        background: "none",
                                        border: "none",
                                        padding: 0,
                                        margin: 0,
                                        color: "inherit",
                                        font: "inherit",
                                        fontWeight: 500,
                                        textAlign: "left",
                                        cursor: "pointer",
                                        textDecoration: "underline",
                                        textDecorationColor:
                                          "color-mix(in srgb, currentColor 35%, transparent)",
                                        textUnderlineOffset: "2px",
                                      }}
                                    >
                                      {recipeItem.name}
                                    </button>
                                  )
                                ) : (
                                  <span className="muted">—</span>
                                )}
                              </div>
                              {(allowModify || allowAdd) && (
                                <div
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "3px",
                                    flexShrink: 0,
                                  }}
                                >
                                  {allowModify && typeof onReplaceRecipe === "function" && (
                                    <button
                                      type="button"
                                      className="icon-button"
                                      disabled={mutatingRecipe}
                                      onClick={() => onReplaceRecipe(recipeItem)}
                                      title={`Replace ${recipeItem.name}`}
                                      aria-label={`Replace ${recipeItem.name}`}
                                      style={{ padding: "3px", minWidth: "24px", minHeight: "24px" }}
                                    >
                                      <ArrowLeftRight size={13} />
                                    </button>
                                  )}
                                  {allowModify && typeof onRemoveRecipe === "function" && (
                                    <button
                                      type="button"
                                      className="icon-button"
                                      disabled={mutatingRecipe}
                                      onClick={() => void onRemoveRecipe(recipeItem)}
                                      title={`Remove ${recipeItem.name}`}
                                      aria-label={`Remove ${recipeItem.name}`}
                                      style={{
                                        padding: "3px",
                                        minWidth: "24px",
                                        minHeight: "24px",
                                        color: "var(--danger)",
                                      }}
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                  {allowAdd && typeof onAddRecipe === "function" && (
                                    <button
                                      type="button"
                                      className="icon-button"
                                      disabled={mutatingRecipe}
                                      onClick={() => onAddRecipe(block.iso, mealName)}
                                      title={`Add recipe to ${mealName} (${block.dateText})`}
                                      aria-label={`Add recipe to ${mealName} on ${block.dateText}`}
                                      style={{
                                        padding: "3px",
                                        minWidth: "24px",
                                        minHeight: "24px",
                                        color: "var(--primary)",
                                      }}
                                    >
                                      <Plus size={13} />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ));
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: "var(--soft-strong)", fontWeight: 600 }}>
                  <td
                    style={{
                      textAlign: "center",
                      padding: "9px 8px",
                      border: "1px solid var(--line)",
                    }}
                  >
                    Total ({totalRecipes})
                  </td>
                  {activeTimings.map((meal) => (
                    <td
                      key={meal}
                      style={{
                        padding: "9px 12px",
                        border: "1px solid var(--line)",
                      }}
                    >
                      {mealTotals[meal]}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          </>
        )}
      </div>
  );
}
