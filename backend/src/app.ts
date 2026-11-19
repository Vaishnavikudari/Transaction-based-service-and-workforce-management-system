import express from "express";
import cors from "cors";
import adminRoutes from "./routes/admin.routes";
import ownerRoutes from "./routes/owner.routes";
import workerRoutes from "./routes/worker.routes";
import customerRoutes from "./routes/customer.routes";
import { prisma } from "./config/prisma";

const app = express();

// Middleware
app.use(cors({
  origin: "*", // allow frontend access
  credentials: true,
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Basic API route
app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Service and Workforce Management API is running!",
  });
});

// Database health route
app.get("/api/health/db", async (_req, res) => {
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
      message: "Neon PostgreSQL connected successfully!",
      data: result[0],
    });
  } catch (error: any) {
    console.error("Database health check failed:", error);

    res.status(500).json({
      success: false,
      message: "Database connection failed",
      error: error.message
    });
  }
});

// Mount admin portal API routes
app.use("/api/admin", adminRoutes);
// Mount service owner portal API routes
app.use("/api/owner", ownerRoutes);
// Mount worker portal API routes
app.use("/api/worker", workerRoutes);
// Mount customer portal API routes
app.use("/api/customer", customerRoutes);
// Also alias to /api for convenience
app.use("/api", adminRoutes);

export default app;
