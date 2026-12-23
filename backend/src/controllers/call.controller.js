import { getIceServers as fetchIceServers } from "../services/iceServers.service.js";

/**
 * POST /api/calls/ice-servers
 * Returns WebRTC ICE server configuration for the authenticated user.
 */
export const getIceServersController = async (req, res, deps = {}) => {
  const { getIceServersFn = fetchIceServers } = deps;

  try {
    const iceServers = await getIceServersFn();
    return res.status(200).json({ iceServers });
  } catch (error) {
    console.error("Error in getIceServers controller:", error?.message || "Unknown error");
    return res.status(500).json({ message: "Failed to retrieve ICE servers" });
  }
};
