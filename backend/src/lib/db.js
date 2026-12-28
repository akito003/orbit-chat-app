import mongoose from "mongoose";

export function buildHealthPayload({
  readyState = mongoose.connection.readyState,
  uptime = process.uptime(),
} = {}) {
  const isConnected = readyState === 1;
  return {
    statusCode: isConnected ? 200 : 503,
    body: {
      status: isConnected ? "ok" : "error",
      uptime,
      db: isConnected ? "connected" : "disconnected",
    },
  };
}

export const connectDB = async ({
  connectFn = (uri) => mongoose.connect(uri),
  uri = process.env.MONGODB_URI,
  isProduction = process.env.NODE_ENV === "production",
  exitFn = (code) => process.exit(code),
  logger = console,
} = {}) => {
  try {
    const conn = await connectFn(uri);
    logger.log(`MongoDB connected: ${conn.connection.host}`);
    return { connected: true, host: conn.connection.host };
  } catch (error) {
    logger.error("Error connecting to MongoDB:", error);
    if (isProduction) {
      exitFn(1);
    }
    return { connected: false, error };
  }
};