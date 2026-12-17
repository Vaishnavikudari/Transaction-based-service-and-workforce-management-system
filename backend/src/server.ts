import "dotenv/config";
import http from "node:http";
import app from "./app";
import { prisma } from "./config/prisma";
import { initSocket } from "./config/socket";
import { getJwtSecret } from "./utils/jwt";

const PORT = Number(process.env.PORT) || 5000;

const startServer = async () => {
  try {
    getJwtSecret();
    if (!process.env.DIRECT_URL) {
      console.warn("Notice: DIRECT_URL is not set in backend/.env (required only when running Prisma CLI migrations).");
    }

    await prisma.$connect();

    console.log("Connected to PostgreSQL successfully!");

    const httpServer = http.createServer(app);
    initSocket(httpServer);

    httpServer.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running at http://localhost:${PORT} and http://127.0.0.1:${PORT}`);
    });
  } catch (error: any) {
    console.error("Failed to start backend:", error?.message || error);
    process.exit(1);
  }
};

startServer();
