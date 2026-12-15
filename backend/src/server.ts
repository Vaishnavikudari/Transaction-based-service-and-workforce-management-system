import "dotenv/config";
import http from "node:http";
import app from "./app";
import { prisma } from "./config/prisma";
import { initSocket } from "./config/socket";

const PORT = Number(process.env.PORT) || 5000;

const startServer = async () => {
  try {
    await prisma.$connect();

    console.log("Connected to Neon PostgreSQL successfully!");

    const httpServer = http.createServer(app);
    initSocket(httpServer);

    httpServer.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running at http://localhost:${PORT} and http://127.0.0.1:${PORT}`);
    });
  } catch (error) {
    console.error("Failed to start backend:", error);
    process.exit(1);
  }
};

startServer();
