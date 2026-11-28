import { Router, type Request, type Response } from "express";
import { getPlaceholderMessage } from "../services/placeholder";

function getPlaceholder(_req: Request, res: Response): void {
  res.type("text/plain").send(getPlaceholderMessage());
}

export const placeholderRouter = Router();

placeholderRouter.get("/", getPlaceholder);
