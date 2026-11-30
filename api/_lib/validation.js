function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validateDietProfile(body) {
    if (!isPlainObject(body)) {
        return { valid: false, message: "Request body must be a JSON object." };
    }

    const source = isPlainObject(body.profile) ? body.profile : body;

    const age = Number(source.age);
    const weight = Number(source.weight);
    const height = Number(source.height);

    if (!Number.isFinite(age) || age < 10 || age > 120) {
        return { valid: false, message: "Age must be a number between 10 and 120." };
    }

    if (!Number.isFinite(weight) || weight < 30 || weight > 300) {
        return { valid: false, message: "Weight must be a number between 30 and 300 kg." };
    }

    if (!Number.isFinite(height) || height < 100 || height > 250) {
        return { valid: false, message: "Height must be a number between 100 and 250 cm." };
    }

    if (typeof source.goal !== "string" || !source.goal.trim()) {
        return { valid: false, message: "Fitness goal is required." };
    }

    const goal = source.goal.trim();
    if (goal.length > 200) {
        return { valid: false, message: "Fitness goal must be 200 characters or fewer." };
    }

    let activity = "Moderate Exercise (3-4 days/wk)";
    if (source.activity !== undefined && source.activity !== null) {
        if (typeof source.activity !== "string" || !source.activity.trim()) {
            return { valid: false, message: "Activity level must be a non-empty string." };
        }
        activity = source.activity.trim();
        if (activity.length > 200) {
            return { valid: false, message: "Activity level must be 200 characters or fewer." };
        }
    }

    let dietaryRestrictions = "No Restrictions";
    if (source.dietaryRestrictions !== undefined && source.dietaryRestrictions !== null) {
        if (typeof source.dietaryRestrictions !== "string") {
            return { valid: false, message: "Dietary restrictions must be a string." };
        }
        const trimmedDiet = source.dietaryRestrictions.trim();
        if (trimmedDiet.length > 500) {
            return { valid: false, message: "Dietary restrictions must be 500 characters or fewer." };
        }
        dietaryRestrictions = trimmedDiet || "No Restrictions";
    }

    return {
        valid: true,
        value: {
            age,
            weight,
            height,
            goal,
            activity,
            dietaryRestrictions
        }
    };
}

function validateCoachRequest(body) {
    if (!isPlainObject(body)) {
        return { valid: false, message: "Request body must be a JSON object." };
    }

    if (!Array.isArray(body.history) || body.history.length === 0) {
        return { valid: false, message: "Chat history must be a non-empty array." };
    }

    if (body.history.length > 100) {
        return { valid: false, message: "Chat history exceeds maximum allowed length." };
    }

    const sanitizedHistory = [];
    for (let i = 0; i < body.history.length; i++) {
        const msg = body.history[i];
        if (!isPlainObject(msg)) {
            return { valid: false, message: "Each chat message must be an object." };
        }

        const sender = msg.sender;
        if (sender !== "user" && sender !== "ai" && sender !== "model") {
            return { valid: false, message: "Each chat message must have a valid sender ('user' or 'ai')." };
        }

        if (typeof msg.text !== "string" || !msg.text.trim()) {
            return { valid: false, message: "Each chat message must contain non-empty text." };
        }

        if (msg.text.length > 4000) {
            return { valid: false, message: "Chat message text must be 4000 characters or fewer." };
        }

        sanitizedHistory.push({
            sender,
            text: msg.text.trim()
        });
    }

    let currentPlan = null;
    if (body.currentPlan !== undefined && body.currentPlan !== null) {
        if (!isPlainObject(body.currentPlan)) {
            return { valid: false, message: "currentPlan must be an object or null." };
        }
        currentPlan = body.currentPlan;
    }

    return {
        valid: true,
        value: {
            history: sanitizedHistory,
            currentPlan
        }
    };
}

module.exports = {
    validateDietProfile,
    validateCoachRequest
};
