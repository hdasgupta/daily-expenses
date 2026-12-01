const UNIT_FAMILY = {
  kg: { family: "mass", toBase: 1000 },
  kgs: { family: "mass", toBase: 1000 },
  kilo: { family: "mass", toBase: 1000 },
  kilos: { family: "mass", toBase: 1000 },
  kilogram: { family: "mass", toBase: 1000 },
  kilograms: { family: "mass", toBase: 1000 },
  g: { family: "mass", toBase: 1 },
  gm: { family: "mass", toBase: 1 },
  gms: { family: "mass", toBase: 1 },
  gram: { family: "mass", toBase: 1 },
  grams: { family: "mass", toBase: 1 },
  l: { family: "volume", toBase: 1000 },
  ltr: { family: "volume", toBase: 1000 },
  ltrs: { family: "volume", toBase: 1000 },
  liter: { family: "volume", toBase: 1000 },
  liters: { family: "volume", toBase: 1000 },
  litre: { family: "volume", toBase: 1000 },
  litres: { family: "volume", toBase: 1000 },
  ml: { family: "volume", toBase: 1 },
  milliliter: { family: "volume", toBase: 1 },
  millilitre: { family: "volume", toBase: 1 },
  milliliters: { family: "volume", toBase: 1 },
  millilitres: { family: "volume", toBase: 1 },
  doz: { family: "count", toBase: 12 },
  dozen: { family: "count", toBase: 12 },
  dozens: { family: "count", toBase: 12 },
  pc: { family: "count", toBase: 1 },
  pcs: { family: "count", toBase: 1 },
  piece: { family: "count", toBase: 1 },
  pieces: { family: "count", toBase: 1 },
  no: { family: "count", toBase: 1 },
  nos: { family: "count", toBase: 1 },
  unit: { family: "count", toBase: 1 },
  units: { family: "count", toBase: 1 },
};

function normalizeUnit(unitName) {
  return String(unitName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

export function resolveIngredientStockStatus({
  ingredient,
  mapped,
  ingKey,
  stockStatusByItemId = {},
  stockStatusByItemName = {},
  inStockItemIdSet = null,
  inStockItemNameSet = null,
  servingsRatio = 1,
}) {
  const mappedIdKey = mapped?.itemId ? String(mapped.itemId) : "";
  const statusInfo =
    (mappedIdKey && stockStatusByItemId?.[mappedIdKey]) ||
    stockStatusByItemName?.[ingKey] ||
    null;

  if (!statusInfo) {
    if (
      (mapped?.itemId && inStockItemIdSet?.has(Number(mapped.itemId))) ||
      inStockItemNameSet?.has(ingKey)
    ) {
      return "in_stock";
    }
    return mapped?.itemName ? "out_of_stock" : null;
  }

  const mainStatus = statusInfo.status;
  if (mainStatus === "out_of_stock") {
    return "out_of_stock";
  }

  // Compare quantities only when ingredient unit matches/converts to stock unit.
  // If units do not match, mark ingredient stock status as the item's main stock status.
  const rawQty = Number(ingredient?.quantity);
  const ingUnitMeta = UNIT_FAMILY[normalizeUnit(ingredient?.unit)];
  const stockUnitMeta = UNIT_FAMILY[normalizeUnit(statusInfo.unitName)];

  if (
    Number.isFinite(rawQty) &&
    rawQty > 0 &&
    ingUnitMeta &&
    stockUnitMeta &&
    ingUnitMeta.family === stockUnitMeta.family
  ) {
    const requiredInStockUnit = (rawQty * servingsRatio * ingUnitMeta.toBase) / stockUnitMeta.toBase;
    if (Number(statusInfo.totalQty || 0) < requiredInStockUnit) {
      return "out_of_stock";
    }
  }

  return mainStatus;
}
