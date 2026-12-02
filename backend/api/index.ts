import { Router } from "express";
import { levelsRouter } from "./levels";
import { placeholderRouter } from "./placeholder";

export const apiRouter = Router();

apiRouter.use("/placeholder", placeholderRouter);
apiRouter.use("/levels", levelsRouter);
