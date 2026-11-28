import { Router } from "express";
import { placeholderRouter } from "./placeholder";

export const apiRouter = Router();

apiRouter.use("/placeholder", placeholderRouter);
