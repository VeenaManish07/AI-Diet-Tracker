(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});

    const STORAGE_KEYS = {
        SAVED_PLANS: "ai_diet_plans"
    };

    const API_ENDPOINTS = {
        HEALTH: "/api/health",
        DIET_GENERATE: "/api/diet/generate",
        COACH_CHAT: "/api/coach/chat"
    };

    const DIETARY_OPTIONS = [
        "No Restrictions",
        "Vegetarian",
        "Non-Vegetarian",
        "Eggetarian",
        "Vegan",
        "Keto",
        "High Protein",
        "Gluten-Free",
        "Dairy-Free"
    ];

    const FITNESS_GOALS = [
        "Weight Loss",
        "Muscle Gain",
        "Maintain Weight & Stay Fit",
        "Heart Health & Lower Cholesterol"
    ];

    const ACTIVITY_LEVELS = [
        "Sedentary (Little exercise)",
        "Moderate Exercise (3-4 days/wk)",
        "High Intensity (5-7 days/wk)"
    ];

    const QUICK_PROMPTS = [
        "Explain my current macros & calories",
        "Suggest high-protein meal swaps",
        "Healthy low-calorie snacks for cravings",
        "How can I hit my daily protein target?",
        "Budget-friendly alternatives for my meals",
        "Best meal timing & hydration tips"
    ];

    const NAV_TABS = [
        { id: "generator", label: "Generator", icon: "sparkles" },
        { id: "plan", label: "Diet Plan", icon: "utensils" },
        { id: "chat", label: "AI Coach", icon: "bot" },
        { id: "grocery", label: "Grocery List", icon: "shopping-bag" },
        { id: "history", label: "History", icon: "history" }
    ];

    const DEFAULT_FORM_DATA = {
        age: "26",
        weight: "72",
        height: "178",
        goal: "Weight Loss",
        activity: "Moderate Exercise (3-4 days/wk)",
        dietaryRestriction: "Vegetarian"
    };

    const DEFAULT_INITIAL_PROFILE = {
        age: 26,
        weight: 72,
        height: 178,
        goal: "Weight Loss",
        dietaryRestrictions: "Vegetarian"
    };

    const INITIAL_CHAT_MESSAGE = {
        sender: "ai",
        text: "Hello! I am your AI Health & Nutrition Coach. Tap a quick prompt below or ask me anything about your meal plan, macro targets, swaps, or cravings!"
    };

    DietTracker.constants = {
        STORAGE_KEYS,
        API_ENDPOINTS,
        DIETARY_OPTIONS,
        FITNESS_GOALS,
        ACTIVITY_LEVELS,
        QUICK_PROMPTS,
        NAV_TABS,
        DEFAULT_FORM_DATA,
        DEFAULT_INITIAL_PROFILE,
        INITIAL_CHAT_MESSAGE
    };
})(window);
