import express from "express";
import { apiRouter } from "./api";

const port = Number(process.env.PORT ?? 3000);

const app = express();

app.use(express.json());
app.use("/api", apiRouter);

app.listen(port, (error) => {
  if (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }

  console.log(`Server listening on http://localhost:${port}`);
});
