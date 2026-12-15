import type http from "node:http";
import { Server, type Socket } from "socket.io";
import { verifyToken, type AuthPayload } from "../utils/jwt";
import { prisma } from "./prisma";

let ioInstance: Server | null = null;

interface AuthedSocket extends Socket {
  data: {
    user?: AuthPayload;
  };
}

function extractSocketToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, "").trim();
  }
  const header = socket.handshake.headers?.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice(7).trim();
  }
  return null;
}

export function initSocket(httpServer: http.Server): Server {
  const allowedOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : [])
  ];

  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST"],
      credentials: true
    }
  });

  // Authenticate every Socket.IO handshake using the shared JWT verifier
  io.use((socket: AuthedSocket, next) => {
    const token = extractSocketToken(socket);
    if (!token) {
      return next(new Error("Authentication required."));
    }
    try {
      const payload = verifyToken(token);
      socket.data.user = payload;
      return next();
    } catch {
      return next(new Error("Invalid or expired authentication token."));
    }
  });

  io.on("connection", (socket: AuthedSocket) => {
    socket.on("tracking:join", async (payload: { booking_id?: string }, ack?: (res: any) => void) => {
      try {
        const user = socket.data.user;
        const bookingId = typeof payload?.booking_id === "string" ? payload.booking_id.trim() : "";

        if (!user || !bookingId) {
          const err = { ok: false, message: "Valid booking_id is required." };
          socket.emit("tracking:error", err);
          if (typeof ack === "function") ack(err);
          return;
        }

        const assignment = await prisma.assignment.findUnique({
          where: { booking_id: bookingId },
          select: {
            worker_id: true,
            work_status: true,
            booking: {
              select: {
                customer_id: true,
                owner_id: true,
                status: true
              }
            }
          }
        });

        if (!assignment) {
          const err = { ok: false, booking_id: bookingId, message: "Assignment not found." };
          socket.emit("tracking:error", err);
          if (typeof ack === "function") ack(err);
          return;
        }

        let authorized = false;
        if (user.role === "ADMIN") authorized = true;
        else if (user.role === "CUSTOMER" && assignment.booking?.customer_id === user.sub) authorized = true;
        else if (user.role === "SERVICE_OWNER" && assignment.booking?.owner_id === user.sub) authorized = true;
        else if (user.role === "WORKER" && assignment.worker_id === user.sub) authorized = true;

        if (!authorized) {
          const err = { ok: false, booking_id: bookingId, message: "Access denied for tracking room." };
          socket.emit("tracking:error", err);
          if (typeof ack === "function") ack(err);
          return;
        }

        if (
          assignment.work_status === "Completed" ||
          assignment.booking?.status === "Completed" ||
          assignment.booking?.status === "Cancelled"
        ) {
          const err = { ok: false, booking_id: bookingId, message: "Tracking has ended for this booking." };
          socket.emit("tracking:error", err);
          if (typeof ack === "function") ack(err);
          return;
        }

        const room = `tracking:${bookingId}`;
        await socket.join(room);
        const okRes = { ok: true, booking_id: bookingId, room };
        socket.emit("tracking:joined", okRes);
        if (typeof ack === "function") ack(okRes);
      } catch {
        const err = { ok: false, message: "Failed to join tracking room." };
        socket.emit("tracking:error", err);
        if (typeof ack === "function") ack(err);
      }
    });

    socket.on("tracking:leave", async (payload: { booking_id?: string }) => {
      const bookingId = typeof payload?.booking_id === "string" ? payload.booking_id.trim() : "";
      if (bookingId) {
        await socket.leave(`tracking:${bookingId}`);
      }
    });
  });

  ioInstance = io;
  return io;
}

export function getIO(): Server | null {
  return ioInstance;
}

export function emitTrackingLocation(
  bookingId: string,
  payload: {
    booking_id: string;
    worker_id: string;
    latitude: number;
    longitude: number;
    work_status: string;
    is_tracking_active: boolean;
    updated_at: string;
  }
): void {
  ioInstance?.to(`tracking:${bookingId}`).emit("tracking:location", payload);
}

export function emitTrackingStopped(
  bookingId: string,
  payload: {
    booking_id: string;
    work_status: string;
    is_tracking_active: false;
    message: string;
  }
): void {
  ioInstance?.to(`tracking:${bookingId}`).emit("tracking:stopped", payload);
}

export function emitTrackingStatus(
  bookingId: string,
  payload: {
    booking_id: string;
    work_status: string;
    booking_status: string;
  }
): void {
  ioInstance?.to(`tracking:${bookingId}`).emit("tracking:status", payload);
}
