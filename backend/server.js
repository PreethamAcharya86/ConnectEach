import http from "http";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import dotenv from "dotenv";
import postRoutes from "./routes/posts_routes.js";
import userRoutes from "./routes/user_routes.js";
import teamRoutes from "./routes/team_routes.js";
import aiRoutes from "./routes/ai_routes.js";
import authRoutes from "./routes/auth_routes.js";
import { connectRedis, disconnectRedis, pingRedis } from "./utils/redisClient.js";
import { generalApiLimiter } from "./middleware/rateLimiter.js";
import { closeSocketServer, initSocketServer } from "./utils/socketServer.js";

dotenv.config();

const app = express();
app.set("trust proxy", 1);

const exposedHeaders = [
  "X-Cache",
  "RateLimit-Limit",
  "RateLimit-Remaining",
  "RateLimit-Reset",
  "Retry-After",
];

const corsOptions = process.env.CORS_ORIGIN
  ? {
      origin: process.env.CORS_ORIGIN.split(",").map((o) => o.trim()),
      credentials: true,
      exposedHeaders,
    }
  : { exposedHeaders };

app.use(cors(corsOptions));
app.use(express.json());
app.use(express.static("uploads"));

const port = process.env.PORT || 5000;

app.get("/health", async (req, res) => {
  const mongoConnected = mongoose.connection.readyState === 1;
  const redisConnected = await pingRedis();

  const statusCode = mongoConnected ? 200 : 503;
  res.status(statusCode).json({
    status: mongoConnected ? "ok" : "degraded",
    uptime: process.uptime(),
    services: {
      mongodb: mongoConnected ? "connected" : "disconnected",
      redis: redisConnected ? "connected" : "disconnected",
    },
  });
});

app.use(generalApiLimiter);

app.use(postRoutes);
app.use(userRoutes);
app.use(teamRoutes);
app.use(aiRoutes);
app.use(authRoutes);

const connectData = async () => {
  const mongoUri = process.env.ATLASDB_URL || process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error("MongoDB connection string (ATLASDB_URL or MONGODB_URI) is not configured.");
    return;
  }
  try {
    await mongoose.connect(mongoUri);
    console.log("Connected to DB");
  } catch (error) {
    console.error("MongoDB connection error:", error?.message || error);
  }
};

const httpServer = http.createServer(app);
initSocketServer(httpServer, process.env.CORS_ORIGIN);

const server = httpServer.listen(port, () => {
  console.log(`Server is running on port ${port}`);
  connectData();
  connectRedis();
});

let isShuttingDown = false;

async function gracefulShutdown(signal) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`[Server] Received ${signal}. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    console.error("[Server] Forced exit after shutdown timeout.");
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  server.close(async () => {
    try {
      await closeSocketServer();
      await disconnectRedis();
      if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close();
        console.log("[MongoDB] Connection closed");
      }
      console.log("[Server] Graceful shutdown complete.");
      process.exit(0);
    } catch (err) {
      console.error("[Server] Error during graceful shutdown:", err?.message || err);
      process.exit(1);
    }
  });
}

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
