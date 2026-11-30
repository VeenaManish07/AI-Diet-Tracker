const GEMINI_API_BASE_URL =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

const DEFAULT_TIMEOUT_MS = 20000;

class GeminiServiceError extends Error {
    constructor(message, statusCode = 502, code = "GEMINI_ERROR") {
        super(message);
        this.name = "GeminiServiceError";
        this.statusCode = statusCode;
        this.code = code;
    }
}

function getApiKey() {
    const key = (process.env.GEMINI_API_KEY || "").trim();
    if (!key) {
        throw new GeminiServiceError(
            "Server Gemini API key is not configured.",
            503,
            "GEMINI_NOT_CONFIGURED"
        );
    }
    return key;
}

function formatPlanDate() {
    return new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function buildDietPlanPrompt(profileData) {
    return `Generate a structured daily diet and nutrition plan for a person with this profile:
- Age: ${profileData.age} years
- Weight: ${profileData.weight} kg
- Height: ${profileData.height} cm
- Fitness Goal: ${profileData.goal}
- Activity Level: ${profileData.activity}
- Dietary Restrictions/Preferences: ${profileData.dietaryRestrictions}

Return ONLY a valid JSON object with this EXACT structure (no markdown fences around the json, just raw json):
{
  "summary": {
    "calories": number,
    "protein": number,
    "carbs": number,
    "fats": number,
    "waterLiters": number
  },
  "meals": [
    {
      "type": "Breakfast",
      "time": "8:00 AM",
      "name": "Meal name",
      "calories": number,
      "protein": "30g",
      "carbs": "40g",
      "fats": "12g",
      "ingredients": ["item 1", "item 2", "item 3"]
    },
    {
      "type": "Lunch",
      "time": "1:00 PM",
      "name": "Meal name",
      "calories": number,
      "protein": "45g",
      "carbs": "50g",
      "fats": "15g",
      "ingredients": ["item 1", "item 2"]
    },
    {
      "type": "Afternoon Snack",
      "time": "4:30 PM",
      "name": "Meal name",
      "calories": number,
      "protein": "20g",
      "carbs": "20g",
      "fats": "8g",
      "ingredients": ["item 1", "item 2"]
    },
    {
      "type": "Dinner",
      "time": "7:30 PM",
      "name": "Meal name",
      "calories": number,
      "protein": "40g",
      "carbs": "35g",
      "fats": "14g",
      "ingredients": ["item 1", "item 2"]
    }
  ],
  "tips": ["Tip 1", "Tip 2", "Tip 3"]
}`;
}

function buildCoachSystemPrompt(currentPlan) {
    const planContext = currentPlan
        ? `Active User Profile & Plan:
- Age: ${currentPlan.profile?.age ?? "N/A"}, Weight: ${currentPlan.profile?.weight ?? "N/A"}kg, Height: ${currentPlan.profile?.height ?? "N/A"}cm
- Goal: ${currentPlan.profile?.goal || "General fitness"}
- Dietary Preference: ${currentPlan.profile?.dietaryRestrictions || "None"}
- Daily Targets: ${currentPlan.summary?.calories ?? "N/A"} kcal, ${currentPlan.summary?.protein ?? "N/A"}g protein, ${currentPlan.summary?.carbs ?? "N/A"}g carbs, ${currentPlan.summary?.fats ?? "N/A"}g fats, ${currentPlan.summary?.waterLiters ?? "N/A"}L water
- Current Meals: ${(Array.isArray(currentPlan.meals) ? currentPlan.meals : [])
              .map((m) => `${m.type} (${m.name} - ${m.calories} kcal, ${m.protein} protein)`)
              .join("; ")}`
        : "No active plan generated yet.";

    return `You are an expert, practical AI Nutritionist and Health Coach. Directly answer the user's specific question using their active diet plan and profile details. Use clear bullet points, exact numbers, and actionable food options. Keep responses concise (under 200 words) and avoid markdown asterisks for bolding so plain text renders cleanly.\n\n${planContext}`;
}

async function callGemini(payload) {
    const apiKey = getApiKey();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    try {
        const response = await fetch(GEMINI_API_BASE_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        if (!response.ok) {
            if (response.status === 429) {
                throw new GeminiServiceError(
                    "AI service rate limit reached. Please try again shortly.",
                    503,
                    "GEMINI_RATE_LIMITED"
                );
            }
            throw new GeminiServiceError(
                `Upstream AI request failed with status ${response.status}.`,
                502,
                "GEMINI_UPSTREAM_ERROR"
            );
        }

        return await response.json();
    } catch (err) {
        if (err instanceof GeminiServiceError) {
            throw err;
        }
        if (err && err.name === "AbortError") {
            throw new GeminiServiceError(
                "AI request timed out. Please try again.",
                504,
                "GEMINI_TIMEOUT"
            );
        }
        throw new GeminiServiceError(
            "Unable to reach upstream AI service.",
            502,
            "GEMINI_NETWORK_ERROR"
        );
    } finally {
        clearTimeout(timeoutId);
    }
}

function validateGeneratedPlanShape(parsedAI) {
    if (!parsedAI || typeof parsedAI !== "object") return false;
    if (!parsedAI.summary || typeof parsedAI.summary !== "object") return false;
    if (!Array.isArray(parsedAI.meals) || parsedAI.meals.length === 0) return false;
    if (!Array.isArray(parsedAI.tips)) return false;
    return true;
}

async function generateDietPlan(profileData) {
    const promptText = buildDietPlanPrompt(profileData);
    const data = await callGemini({
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: {
            responseMimeType: "application/json"
        }
    });

    const rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJsonText) {
        throw new GeminiServiceError(
            "AI returned an empty diet plan response.",
            502,
            "GEMINI_EMPTY_RESPONSE"
        );
    }

    let parsedAI;
    try {
        parsedAI = JSON.parse(rawJsonText);
    } catch {
        throw new GeminiServiceError(
            "AI returned an invalid diet plan format.",
            502,
            "GEMINI_INVALID_JSON"
        );
    }

    if (!validateGeneratedPlanShape(parsedAI)) {
        throw new GeminiServiceError(
            "AI returned an incomplete diet plan structure.",
            502,
            "GEMINI_INCOMPLETE_RESPONSE"
        );
    }

    return {
        id: "plan_" + Date.now(),
        date: formatPlanDate(),
        profile: profileData,
        summary: parsedAI.summary,
        meals: parsedAI.meals,
        tips: parsedAI.tips
    };
}

async function askNutritionCoach(history, currentPlan) {
    const systemPrompt = buildCoachSystemPrompt(currentPlan);
    const conversationContents = history.slice(-6).map((msg) => ({
        role: msg.sender === "user" ? "user" : "model",
        parts: [{ text: msg.text }]
    }));

    const result = await callGemini({
        contents: conversationContents,
        systemInstruction: { parts: [{ text: systemPrompt }] }
    });

    const replyText = result.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!replyText) {
        throw new GeminiServiceError(
            "AI coach returned an empty response.",
            502,
            "GEMINI_EMPTY_RESPONSE"
        );
    }

    return replyText.replace(/\*\*/g, "");
}

function isGeminiConfigured() {
    return Boolean((process.env.GEMINI_API_KEY || "").trim());
}

module.exports = {
    GeminiServiceError,
    generateDietPlan,
    askNutritionCoach,
    isGeminiConfigured
};
