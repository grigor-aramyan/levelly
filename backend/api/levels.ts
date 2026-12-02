import { Router, type Request, type Response } from "express";
import { isTimeframe, TIMEFRAMES } from "../domain/types";
import { getLevels } from "../services/levels";

/** GET /api/levels?symbol=EURUSD&timeframe=1h (both optional) */
async function listLevels(req: Request, res: Response): Promise<void> {
  const { symbol, timeframe } = req.query;

  if (symbol !== undefined && typeof symbol !== "string") {
    res.status(400).json({ error: "symbol must be a single string" });
    return;
  }
  if (timeframe !== undefined && !isTimeframe(timeframe)) {
    res.status(400).json({ error: `timeframe must be one of ${TIMEFRAMES.join(", ")}` });
    return;
  }

  const levels = await getLevels({ symbol: symbol?.toUpperCase(), timeframe });
  res.json({ levels });
}

export const levelsRouter = Router();

levelsRouter.get("/", listLevels);
