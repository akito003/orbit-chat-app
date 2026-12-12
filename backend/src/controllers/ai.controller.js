import AiConversation from "../models/aiConversation.model.js";
import { generateTuesdayReply, isGeminiConfigured } from "../services/gemini.service.js";

export const MAX_STORED_AI_MESSAGES = 100;
export const AI_CONTEXT_MESSAGES = 20;

/**
 * Send a message to Tuesday and generate an AI response.
 */
export const chatWithAi = async (req, res, deps = {}) => {
  const {
    AiConversationModel = AiConversation,
    generateReply = generateTuesdayReply,
    isConfigured = isGeminiConfigured,
    now = () => new Date(),
  } = deps;

  try {
    const userId = req.user._id;
    const { message } = req.body;

    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ message: "Message content cannot be empty" });
    }

    if (message.length > 2000) {
      return res.status(400).json({ message: "Message exceeds maximum length of 2000 characters" });
    }

    if (!isConfigured()) {
      return res.status(503).json({
        message: "Gemini API key is not configured. Please add a valid GEMINI_API_KEY in backend/.env to talk with Tuesday.",
        isConfigured: false,
      });
    }

    // Retrieve existing conversation (if any) and slice to context window
    const existingConversation = await AiConversationModel.findOne({ userId });
    const existingMessages = Array.isArray(existingConversation?.messages)
      ? existingConversation.messages
      : [];

    const previousHistory = existingMessages
      .slice(-AI_CONTEXT_MESSAGES)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    // Generate reply via Gemini service with automatic fallback
    const result = await generateReply(previousHistory, message.trim());
    const replyText = typeof result === "string" ? result : result.reply;
    const modelUsed = typeof result === "object" ? result.modelUsed : "gemini-3.8-flash";

    console.log(`[Tuesday AI] Persisting reply for user ${userId} generated via model: ${modelUsed}`);

    const userEntry = {
      role: "user",
      content: message.trim(),
      createdAt: now(),
    };
    const assistantEntry = {
      role: "assistant",
      content: replyText,
      createdAt: now(),
    };

    let savedMessages;
    if (typeof AiConversationModel.findOneAndUpdate === "function") {
      const updated = await AiConversationModel.findOneAndUpdate(
        { userId },
        {
          $push: {
            messages: {
              $each: [userEntry, assistantEntry],
              $slice: -MAX_STORED_AI_MESSAGES,
            },
          },
        },
        { upsert: true, new: true }
      );
      savedMessages = updated.messages;
    } else {
      const conversation =
        existingConversation || new AiConversationModel({ userId, messages: [] });
      conversation.messages.push(userEntry, assistantEntry);
      if (conversation.messages.length > MAX_STORED_AI_MESSAGES) {
        conversation.messages = conversation.messages.slice(-MAX_STORED_AI_MESSAGES);
      }
      await conversation.save();
      savedMessages = conversation.messages;
    }

    const userMsg = savedMessages[savedMessages.length - 2];
    const assistantMsg = savedMessages[savedMessages.length - 1];

    res.status(200).json({
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      modelUsed,
    });
  } catch (error) {
    console.error("Error in chatWithAi controller:", error);
    res.status(500).json({
      message: "Unable to generate a response right now. Please try again later.",
    });
  }
};

/**
 * Fetch authenticated user's private Tuesday conversation history.
 */
export const getAiHistory = async (req, res) => {
  try {
    const userId = req.user._id;
    const conversation = await AiConversation.findOne({ userId });

    if (!conversation) {
      return res.status(200).json([]);
    }

    res.status(200).json(conversation.messages);
  } catch (error) {
    console.error("Error in getAiHistory controller:", error.message);
    res.status(500).json({ message: "Failed to retrieve conversation history" });
  }
};

/**
 * Clear the authenticated user's private Tuesday conversation history.
 */
export const clearAiHistory = async (req, res) => {
  try {
    const userId = req.user._id;
    await AiConversation.deleteOne({ userId });

    res.status(200).json({ message: "Conversation history cleared successfully" });
  } catch (error) {
    console.error("Error in clearAiHistory controller:", error.message);
    res.status(500).json({ message: "Failed to clear conversation history" });
  }
};

/**
 * @deprecated Diagnostic endpoint currently unused by frontend after checkAiStatus removal; safe for manual/health diagnostics.
 * Check if Gemini is configured on the backend, returning current model architecture.
 */
export const getAiStatus = (req, res) => {
  const primaryModel =
    process.env.GEMINI_PRIMARY_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    "gemini-3.8-flash";
  const fallbackModel =
    process.env.GEMINI_FALLBACK_MODEL?.trim() ||
    "gemini-3.6-flash";
  const thinkingLevel =
    process.env.GEMINI_THINKING_LEVEL?.trim() ||
    "LOW";

  res.status(200).json({
    isConfigured: isGeminiConfigured(),
    primaryModel,
    fallbackModel,
    thinkingLevel,
    model: primaryModel,
  });
};
