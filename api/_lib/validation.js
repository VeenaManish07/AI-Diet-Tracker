const STRICT_NUMBER_STRING_REGEX = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const DISALLOWED_CONTROL_CHARS_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

const MAX_MEALS = 12;
const MAX_INGREDIENTS_PER_MEAL = 30;
const MAX_TIPS = 20;

const PROFILE_ALLOWED_KEYS = new Set(["age", "weight", "height", "goal", "activity", "dietaryRestrictions"]);
const SUMMARY_ALLOWED_KEYS = new Set(["calories", "protein", "carbs", "fats", "waterLiters"]);
const MEAL_ALLOWED_KEYS = new Set([
    "type",
    "time",
    "name",
    "description",
    "calories",
    "protein",
    "carbs",
    "fats",
    "ingredients"
]);
const PLAN_ALLOWED_KEYS = new Set(["id", "date", "profile", "summary", "meals", "tips"]);

function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

function hasOnlyAllowedKeys(obj, allowedSet) {
    for (const key of Object.keys(obj)) {
        if (!allowedSet.has(key)) {
            return key;
        }
    }
    return null;
}

function parseStrictNumber(value) {
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : null;
    }
    if (typeof value === "string") {
        const trimmed = value.trim();
        if (!trimmed || !STRICT_NUMBER_STRING_REGEX.test(trimmed)) {
            return null;
        }
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

function sanitizeText(value, { maxLength, allowNewlines = false, required = false, fieldName = "Field" }) {
    if (typeof value !== "string") {
        return { valid: false, message: `${fieldName} must be a string.` };
    }

    if (DISALLOWED_CONTROL_CHARS_REGEX.test(value)) {
        return { valid: false, message: `${fieldName} contains unsupported control characters.` };
    }

    const normalized = allowNewlines
        ? value.replace(/\r\n?/g, "\n").replace(/\t/g, " ").trim()
        : value.replace(/[\r\n\t]+/g, " ").trim();

    if (required && !normalized) {
        return { valid: false, message: `${fieldName} is required.` };
    }

    if (normalized.length > maxLength) {
        return { valid: false, message: `${fieldName} must be ${maxLength} characters or fewer.` };
    }

    return { valid: true, value: normalized };
}

function validateDietProfile(body) {
    if (!isPlainObject(body)) {
        return { valid: false, message: "Request body must be a JSON object." };
    }

    const source = body.profile !== undefined ? body.profile : body;
    if (!isPlainObject(source)) {
        return { valid: false, message: "Profile must be a JSON object." };
    }

    const age = parseStrictNumber(source.age);
    if (age === null || age < 10 || age > 120) {
        return { valid: false, message: "Age must be a valid number between 10 and 120." };
    }

    const weight = parseStrictNumber(source.weight);
    if (weight === null || weight < 30 || weight > 300) {
        return { valid: false, message: "Weight must be a valid number between 30 and 300 kg." };
    }

    const height = parseStrictNumber(source.height);
    if (height === null || height < 100 || height > 250) {
        return { valid: false, message: "Height must be a valid number between 100 and 250 cm." };
    }

    const goalCheck = sanitizeText(source.goal, {
        maxLength: 200,
        allowNewlines: false,
        required: true,
        fieldName: "Fitness goal"
    });
    if (!goalCheck.valid) {
        return goalCheck;
    }

    let activity = "Moderate Exercise (3-4 days/wk)";
    if (source.activity !== undefined && source.activity !== null) {
        const activityCheck = sanitizeText(source.activity, {
            maxLength: 200,
            allowNewlines: false,
            required: true,
            fieldName: "Activity level"
        });
        if (!activityCheck.valid) {
            return activityCheck;
        }
        activity = activityCheck.value;
    }

    let dietaryRestrictions = "No Restrictions";
    if (source.dietaryRestrictions !== undefined && source.dietaryRestrictions !== null) {
        const dietCheck = sanitizeText(source.dietaryRestrictions, {
            maxLength: 500,
            allowNewlines: false,
            required: false,
            fieldName: "Dietary restrictions"
        });
        if (!dietCheck.valid) {
            return dietCheck;
        }
        dietaryRestrictions = dietCheck.value || "No Restrictions";
    }

    return {
        valid: true,
        value: {
            age,
            weight,
            height,
            goal: goalCheck.value,
            activity,
            dietaryRestrictions
        }
    };
}

function validateCurrentPlanProfile(profile) {
    if (!isPlainObject(profile)) {
        return { valid: false, message: "currentPlan.profile must be an object." };
    }

    const unexpectedKey = hasOnlyAllowedKeys(profile, PROFILE_ALLOWED_KEYS);
    if (unexpectedKey) {
        return { valid: false, message: `currentPlan.profile contains unsupported field '${unexpectedKey}'.` };
    }

    const sanitized = {};

    if (profile.age !== undefined && profile.age !== null) {
        const age = parseStrictNumber(profile.age);
        if (age === null || age < 10 || age > 120) {
            return { valid: false, message: "currentPlan.profile.age must be a valid number between 10 and 120." };
        }
        sanitized.age = age;
    }

    if (profile.weight !== undefined && profile.weight !== null) {
        const weight = parseStrictNumber(profile.weight);
        if (weight === null || weight < 30 || weight > 300) {
            return { valid: false, message: "currentPlan.profile.weight must be a valid number between 30 and 300." };
        }
        sanitized.weight = weight;
    }

    if (profile.height !== undefined && profile.height !== null) {
        const height = parseStrictNumber(profile.height);
        if (height === null || height < 100 || height > 250) {
            return { valid: false, message: "currentPlan.profile.height must be a valid number between 100 and 250." };
        }
        sanitized.height = height;
    }

    if (profile.goal !== undefined && profile.goal !== null) {
        const goalCheck = sanitizeText(profile.goal, {
            maxLength: 200,
            allowNewlines: false,
            required: false,
            fieldName: "currentPlan.profile.goal"
        });
        if (!goalCheck.valid) return goalCheck;
        sanitized.goal = goalCheck.value;
    }

    if (profile.activity !== undefined && profile.activity !== null) {
        const activityCheck = sanitizeText(profile.activity, {
            maxLength: 200,
            allowNewlines: false,
            required: false,
            fieldName: "currentPlan.profile.activity"
        });
        if (!activityCheck.valid) return activityCheck;
        sanitized.activity = activityCheck.value;
    }

    if (profile.dietaryRestrictions !== undefined && profile.dietaryRestrictions !== null) {
        const dietCheck = sanitizeText(profile.dietaryRestrictions, {
            maxLength: 500,
            allowNewlines: false,
            required: false,
            fieldName: "currentPlan.profile.dietaryRestrictions"
        });
        if (!dietCheck.valid) return dietCheck;
        sanitized.dietaryRestrictions = dietCheck.value;
    }

    return { valid: true, value: sanitized };
}

function validateCurrentPlanSummary(summary) {
    if (!isPlainObject(summary)) {
        return { valid: false, message: "currentPlan.summary must be an object." };
    }

    const unexpectedKey = hasOnlyAllowedKeys(summary, SUMMARY_ALLOWED_KEYS);
    if (unexpectedKey) {
        return { valid: false, message: `currentPlan.summary contains unsupported field '${unexpectedKey}'.` };
    }

    const bounds = {
        calories: 20000,
        protein: 2000,
        carbs: 2000,
        fats: 2000,
        waterLiters: 30
    };

    const sanitized = {};
    for (const [key, maxVal] of Object.entries(bounds)) {
        if (summary[key] !== undefined && summary[key] !== null) {
            const num = parseStrictNumber(summary[key]);
            if (num === null || num < 0 || num > maxVal) {
                return {
                    valid: false,
                    message: `currentPlan.summary.${key} must be a valid number between 0 and ${maxVal}.`
                };
            }
            sanitized[key] = num;
        }
    }

    return { valid: true, value: sanitized };
}

function validateMacroOrAmountField(value, fieldName) {
    if (typeof value === "number") {
        if (!Number.isFinite(value) || value < 0 || value > 2000) {
            return { valid: false, message: `${fieldName} must be a valid non-negative number.` };
        }
        return { valid: true, value };
    }
    if (typeof value === "string") {
        return sanitizeText(value, {
            maxLength: 30,
            allowNewlines: false,
            required: false,
            fieldName
        });
    }
    return { valid: false, message: `${fieldName} must be a string or number.` };
}

function validateCurrentPlanMeals(meals) {
    if (!Array.isArray(meals)) {
        return { valid: false, message: "currentPlan.meals must be an array." };
    }

    if (meals.length > MAX_MEALS) {
        return { valid: false, message: `currentPlan.meals must contain ${MAX_MEALS} items or fewer.` };
    }

    const sanitizedMeals = [];
    for (let i = 0; i < meals.length; i++) {
        const meal = meals[i];
        if (!isPlainObject(meal)) {
            return { valid: false, message: `currentPlan.meals[${i}] must be an object.` };
        }

        const unexpectedKey = hasOnlyAllowedKeys(meal, MEAL_ALLOWED_KEYS);
        if (unexpectedKey) {
            return {
                valid: false,
                message: `currentPlan.meals[${i}] contains unsupported field '${unexpectedKey}'.`
            };
        }

        const sanitizedMeal = {};

        if (meal.type !== undefined && meal.type !== null) {
            const typeCheck = sanitizeText(meal.type, {
                maxLength: 60,
                allowNewlines: false,
                required: true,
                fieldName: `currentPlan.meals[${i}].type`
            });
            if (!typeCheck.valid) return typeCheck;
            sanitizedMeal.type = typeCheck.value;
        }

        if (meal.time !== undefined && meal.time !== null) {
            const timeCheck = sanitizeText(meal.time, {
                maxLength: 40,
                allowNewlines: false,
                required: false,
                fieldName: `currentPlan.meals[${i}].time`
            });
            if (!timeCheck.valid) return timeCheck;
            sanitizedMeal.time = timeCheck.value;
        }

        if (meal.name !== undefined && meal.name !== null) {
            const nameCheck = sanitizeText(meal.name, {
                maxLength: 150,
                allowNewlines: false,
                required: true,
                fieldName: `currentPlan.meals[${i}].name`
            });
            if (!nameCheck.valid) return nameCheck;
            sanitizedMeal.name = nameCheck.value;
        }

        if (meal.description !== undefined && meal.description !== null) {
            const descCheck = sanitizeText(meal.description, {
                maxLength: 300,
                allowNewlines: true,
                required: false,
                fieldName: `currentPlan.meals[${i}].description`
            });
            if (!descCheck.valid) return descCheck;
            sanitizedMeal.description = descCheck.value;
        }

        if (meal.calories !== undefined && meal.calories !== null) {
            const calories = parseStrictNumber(meal.calories);
            if (calories === null || calories < 0 || calories > 10000) {
                return {
                    valid: false,
                    message: `currentPlan.meals[${i}].calories must be a valid number between 0 and 10000.`
                };
            }
            sanitizedMeal.calories = calories;
        }

        for (const macroField of ["protein", "carbs", "fats"]) {
            if (meal[macroField] !== undefined && meal[macroField] !== null) {
                const macroCheck = validateMacroOrAmountField(
                    meal[macroField],
                    `currentPlan.meals[${i}].${macroField}`
                );
                if (!macroCheck.valid) return macroCheck;
                sanitizedMeal[macroField] = macroCheck.value;
            }
        }

        if (meal.ingredients !== undefined && meal.ingredients !== null) {
            if (!Array.isArray(meal.ingredients)) {
                return { valid: false, message: `currentPlan.meals[${i}].ingredients must be an array.` };
            }
            if (meal.ingredients.length > MAX_INGREDIENTS_PER_MEAL) {
                return {
                    valid: false,
                    message: `currentPlan.meals[${i}].ingredients must contain ${MAX_INGREDIENTS_PER_MEAL} items or fewer.`
                };
            }
            const sanitizedIngredients = [];
            for (let j = 0; j < meal.ingredients.length; j++) {
                const ingCheck = sanitizeText(meal.ingredients[j], {
                    maxLength: 100,
                    allowNewlines: false,
                    required: false,
                    fieldName: `currentPlan.meals[${i}].ingredients[${j}]`
                });
                if (!ingCheck.valid) return ingCheck;
                if (ingCheck.value) {
                    sanitizedIngredients.push(ingCheck.value);
                }
            }
            sanitizedMeal.ingredients = sanitizedIngredients;
        }

        sanitizedMeals.push(sanitizedMeal);
    }

    return { valid: true, value: sanitizedMeals };
}

function validateCurrentPlan(plan) {
    if (!isPlainObject(plan)) {
        return { valid: false, message: "currentPlan must be an object or null." };
    }

    const unexpectedKey = hasOnlyAllowedKeys(plan, PLAN_ALLOWED_KEYS);
    if (unexpectedKey) {
        return { valid: false, message: `currentPlan contains unsupported field '${unexpectedKey}'.` };
    }

    const sanitizedPlan = {};

    if (plan.id !== undefined && plan.id !== null) {
        if (typeof plan.id === "number") {
            if (!Number.isFinite(plan.id)) {
                return { valid: false, message: "currentPlan.id must be a valid string or finite number." };
            }
            sanitizedPlan.id = String(plan.id);
        } else {
            const idCheck = sanitizeText(plan.id, {
                maxLength: 100,
                allowNewlines: false,
                required: false,
                fieldName: "currentPlan.id"
            });
            if (!idCheck.valid) return idCheck;
            sanitizedPlan.id = idCheck.value;
        }
    }

    if (plan.date !== undefined && plan.date !== null) {
        const dateCheck = sanitizeText(plan.date, {
            maxLength: 100,
            allowNewlines: false,
            required: false,
            fieldName: "currentPlan.date"
        });
        if (!dateCheck.valid) return dateCheck;
        sanitizedPlan.date = dateCheck.value;
    }

    if (plan.profile !== undefined && plan.profile !== null) {
        const profileCheck = validateCurrentPlanProfile(plan.profile);
        if (!profileCheck.valid) return profileCheck;
        sanitizedPlan.profile = profileCheck.value;
    }

    if (plan.summary !== undefined && plan.summary !== null) {
        const summaryCheck = validateCurrentPlanSummary(plan.summary);
        if (!summaryCheck.valid) return summaryCheck;
        sanitizedPlan.summary = summaryCheck.value;
    }

    if (plan.meals !== undefined && plan.meals !== null) {
        const mealsCheck = validateCurrentPlanMeals(plan.meals);
        if (!mealsCheck.valid) return mealsCheck;
        sanitizedPlan.meals = mealsCheck.value;
    }

    if (plan.tips !== undefined && plan.tips !== null) {
        if (!Array.isArray(plan.tips)) {
            return { valid: false, message: "currentPlan.tips must be an array." };
        }
        if (plan.tips.length > MAX_TIPS) {
            return { valid: false, message: `currentPlan.tips must contain ${MAX_TIPS} items or fewer.` };
        }
        const sanitizedTips = [];
        for (let i = 0; i < plan.tips.length; i++) {
            const tipCheck = sanitizeText(plan.tips[i], {
                maxLength: 300,
                allowNewlines: false,
                required: false,
                fieldName: `currentPlan.tips[${i}]`
            });
            if (!tipCheck.valid) return tipCheck;
            if (tipCheck.value) {
                sanitizedTips.push(tipCheck.value);
            }
        }
        sanitizedPlan.tips = sanitizedTips;
    }

    return { valid: true, value: sanitizedPlan };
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

        const textCheck = sanitizeText(msg.text, {
            maxLength: 4000,
            allowNewlines: true,
            required: true,
            fieldName: "Chat message text"
        });
        if (!textCheck.valid) {
            return textCheck;
        }

        sanitizedHistory.push({
            sender,
            text: textCheck.value
        });
    }

    let currentPlan = null;
    if (body.currentPlan !== undefined && body.currentPlan !== null) {
        const planCheck = validateCurrentPlan(body.currentPlan);
        if (!planCheck.valid) {
            return planCheck;
        }
        currentPlan = planCheck.value;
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
