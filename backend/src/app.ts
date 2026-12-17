import express from "express";
import cors from "cors";
import adminRoutes from "./routes/admin.routes";
import ownerRoutes from "./routes/owner.routes";
import workerRoutes from "./routes/worker.routes";
import customerRoutes from "./routes/customer.routes";
import { prisma } from "./config/prisma";
import { errorHandler } from "./middleware/error.middleware";

const app = express();

const allowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : [])
];

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Service and Workforce Management API is running!",
  });
});

async function handleHealthCheck(_req: express.Request, res: express.Response) {
  try {
    const result = await prisma.$queryRaw<
      { database: string; current_user: string }[]
    >`
      SELECT
        current_database() AS database,
        current_user AS current_user
    `;

    res.status(200).json({
      success: true,
      message: "PostgreSQL connected successfully!",
      data: result[0],
    });
  } catch (error: any) {
    console.error("Database health check failed:", error);

    res.status(500).json({
      success: false,
      message: "Database connection failed. Check DATABASE_URL and PostgreSQL service status.",
    });
  }
}

app.get("/api/health", handleHealthCheck);
app.get("/api/health/db", handleHealthCheck);

app.use("/api/admin", adminRoutes);
app.use("/api/owner", ownerRoutes);
app.use("/api/worker", workerRoutes);
app.use("/api/customer", customerRoutes);

app.use(errorHandler);

export default app;
