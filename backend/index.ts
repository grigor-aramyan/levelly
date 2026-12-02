import { config } from "./config";
import express from "express";
import { apiRouter } from "./api";
import { startScheduler } from "./jobs/scheduler";

const app = express();

app.use(express.json());
app.use("/api", apiRouter);

app.listen(config.port, (error) => {
  if (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }

  console.log(`Server listening on http://localhost:${config.port}`);
  const jobs = startScheduler();
  console.log(`Scheduled ${jobs.length} jobs; next run at ${jobs.map((job) => job.nextRun()?.toISOString()).sort()[0]}`);
});
