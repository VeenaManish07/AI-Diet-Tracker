(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { API_ENDPOINTS } = DietTracker.constants;

    function formatPlanDate() {
        return new Date().toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        });
    }

    function generateFallbackPlan(profile) {
        const isWeightLoss = profile.goal.toLowerCase().includes("loss");
        const isMuscle = profile.goal.toLowerCase().includes("muscle");

        const calories = isWeightLoss ? 1800 : isMuscle ? 2600 : 2100;
        const protein = isMuscle ? 170 : isWeightLoss ? 135 : 115;
        const carbs = isMuscle ? 275 : isWeightLoss ? 145 : 210;
        const fats = isWeightLoss ? 50 : isMuscle ? 70 : 60;

        const restriction = (profile.dietaryRestrictions || "").toLowerCase();
        const isVeg =
            (restriction.includes("vegetarian") && !restriction.includes("non-vegetarian")) ||
            restriction.includes("vegan");
        const isKeto = restriction.includes("keto");

        return {
            id: "plan_" + Date.now(),
            date: formatPlanDate(),
            profile: { ...profile },
            summary: {
                calories,
                protein,
                carbs,
                fats,
                waterLiters: Math.round(Number(profile.weight || 70) * 0.035 * 10) / 10
            },
            meals: [
                {
                    type: "Breakfast",
                    time: "8:00 AM",
                    name: isVeg
                        ? "Avocado Toast & Greek Yogurt Bowl"
                        : isKeto
                            ? "Spinach & Mushroom Omelet with Avocado"
                            : "Oatmeal Bowl with Berries & Scrambled Eggs",
                    calories: Math.round(calories * 0.25),
                    protein: isVeg ? "22g" : "30g",
                    carbs: isKeto ? "10g" : "45g",
                    fats: "14g",
                    ingredients: isVeg
                        ? ["Whole grain bread", "Avocado", "Greek Yogurt", "Berries", "Chia seeds"]
                        : ["Eggs", "Spinach", "Avocado", "Olive Oil", "Berries"]
                },
                {
                    type: "Lunch",
                    time: "1:00 PM",
                    name: isVeg
                        ? "Quinoa Bowl with Roasted Chickpeas & Tahini"
                        : "Grilled Chicken Quinoa Bowl with Steamed Veggies",
                    calories: Math.round(calories * 0.35),
                    protein: isVeg ? "28g" : "45g",
                    carbs: "55g",
                    fats: "18g",
                    ingredients: isVeg
                        ? ["Quinoa", "Chickpeas", "Cucumber", "Cherry tomatoes", "Tahini dressing"]
                        : ["Chicken breast", "Quinoa", "Broccoli", "Olive oil", "Bell peppers"]
                },
                {
                    type: "Afternoon Snack",
                    time: "4:30 PM",
                    name: "Protein Berry Smoothie & Mixed Almonds",
                    calories: Math.round(calories * 0.15),
                    protein: "20g",
                    carbs: "25g",
                    fats: "10g",
                    ingredients: ["Almond milk", "Plant protein powder", "Frozen berries", "Almonds"]
                },
                {
                    type: "Dinner",
                    time: "7:30 PM",
                    name: isVeg
                        ? "Lentil & Vegetable Curry with Brown Rice"
                        : "Pan-Seared Salmon with Asparagus & Sweet Potato",
                    calories: Math.round(calories * 0.25),
                    protein: isVeg ? "25g" : "40g",
                    carbs: "40g",
                    fats: "16g",
                    ingredients: isVeg
                        ? ["Lentils", "Brown Rice", "Coconut Milk", "Spinach", "Curry Spices"]
                        : ["Salmon fillet", "Asparagus", "Sweet Potato", "Lemon", "Garlic"]
                }
            ],
            tips: [
                "Drink 500ml of fresh water upon waking up to optimize digestion.",
                `Ensure you distribute your target ${protein}g of protein evenly across all 4 meals.`,
                "Finish dinner at least 2.5 hours before sleeping for enhanced metabolic repair."
            ]
        };
    }

    async function checkBackendHealth() {
        const response = await fetch(API_ENDPOINTS.HEALTH, {
            method: "GET",
            headers: { Accept: "application/json" }
        });

        if (!response.ok) {
            throw new Error(`Health check HTTP Error: ${response.status}`);
        }

        return await response.json();
    }

    async function generatePlanWithGemini(profileData) {
        const headers = { "Content-Type": "application/json" };
        const accessToken = DietTracker.services?.auth
            ? await DietTracker.services.auth.getAccessToken()
            : "";
        if (accessToken) {
            headers.Authorization = `Bearer ${accessToken}`;
        }

        const response = await fetch(API_ENDPOINTS.DIET_GENERATE, {
            method: "POST",
            headers,
            body: JSON.stringify(profileData)
        });

        if (!response.ok) {
            let errorMessage = `API HTTP Error: ${response.status}`;
            let errorCode = null;
            try {
                const errPayload = await response.json();
                if (errPayload?.error?.message) {
                    errorMessage = errPayload.error.message;
                }
                if (errPayload?.error?.code) {
                    errorCode = errPayload.error.code;
                }
            } catch {
                // Ignore non-JSON error body
            }

            const error = new Error(errorMessage);
            error.status = response.status;
            if (errorCode) {
                error.code = errorCode;
            }

            const rawRetryAfter = response.headers?.get?.("retry-after");
            const parsedRetryAfter = rawRetryAfter ? Number(rawRetryAfter) : NaN;
            if (Number.isFinite(parsedRetryAfter) && parsedRetryAfter > 0) {
                error.retryAfterSeconds = parsedRetryAfter;
            }

            throw error;
        }

        const data = await response.json();
        if (!data || !data.summary || !Array.isArray(data.meals)) {
            return null;
        }

        return data;
    }

    DietTracker.services = DietTracker.services || {};
    DietTracker.services.dietPlan = {
        checkBackendHealth,
        generateFallbackPlan,
        generatePlanWithGemini
    };
})(window);
