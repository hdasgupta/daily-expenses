import { getWeeklyRecipeCost } from "../services/weeklyRecipeCostService.js";

export async function getWeeklyRecipeCostReport(req, res) {
  const data = await getWeeklyRecipeCost({
    locationId: req.query.locationId || "",
    from: req.query.from || "",
    to: req.query.to || "",
  });
  res.json(data);
}
