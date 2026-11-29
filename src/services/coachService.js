(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { GEMINI_API_BASE_URL } = DietTracker.constants;

    function generateSmartCoachReply(question, currentPlan) {
        const q = question.toLowerCase();
        const goal = currentPlan?.profile?.goal || "overall fitness";
        const weight = currentPlan?.profile?.weight || 70;
        const diet = currentPlan?.profile?.dietaryRestrictions || "Standard";
        const isVeg =
            (diet.toLowerCase().includes("vegetarian") &&
                !diet.toLowerCase().includes("non-vegetarian")) ||
            diet.toLowerCase().includes("vegan");
        const cal = currentPlan?.summary?.calories || 2000;
        const pro = currentPlan?.summary?.protein || 130;
        const carbs = currentPlan?.summary?.carbs || 200;
        const fats = currentPlan?.summary?.fats || 60;
        const water = currentPlan?.summary?.waterLiters || 2.5;
        const meals = currentPlan?.meals || [];

        if (
            q.includes("macro") ||
            q.includes("explain") ||
            q.includes("calorie") ||
            q.includes("breakdown") ||
            q.includes("my plan")
        ) {
            return (
                `Here is how your ${cal} kcal daily target supports your "${goal}" goal (${diet}):\n\n` +
                `• Protein (${pro}g / ${Math.round(((pro * 4) / cal) * 100)}%): Preserves and builds lean muscle tissue while keeping you full longer.\n` +
                `• Carbs (${carbs}g / ${Math.round(((carbs * 4) / cal) * 100)}%): Fuels workouts, brain focus, and daily energy without crashes.\n` +
                `• Healthy Fats (${fats}g / ${Math.round(((fats * 9) / cal) * 100)}%): Supports hormone balance and fat-soluble vitamin absorption.\n` +
                `• Hydration (${water}L): Tailored to your ${weight} kg body weight for optimal metabolism.`
            );
        }

        if (
            q.includes("swap") ||
            q.includes("substitute") ||
            q.includes("replace") ||
            q.includes("alternative") ||
            q.includes("instead")
        ) {
            const mealNames = meals.map((m) => `${m.type}: ${m.name}`).join("\n• ");
            if (isVeg) {
                return (
                    `Smart ${diet} swaps that match your ${pro}g protein target:\n\n` +
                    `• Breakfast: Swap Greek yogurt/toast with scrambled tofu bhurji + multigrain roti, or overnight oats with chia & protein powder.\n` +
                    `• Lunch: Swap quinoa/chickpeas with grilled paneer or soya chunks stir-fry with brown rice.\n` +
                    `• Dinner: Swap lentil curry with moong dal chilla or black bean & veggie bowl.\n\n` +
                    (mealNames ? `Your current meals:\n• ${mealNames}` : "")
                );
            }
            return (
                `Smart swaps tailored to your ${diet} plan (${cal} kcal):\n\n` +
                `• Breakfast: Swap eggs/oats with Greek yogurt parfait + whey/plant protein, or egg-white veggie omelet with whole-wheat toast.\n` +
                `• Lunch: Swap chicken breast with grilled fish, lean turkey, or tofu/paneer bowl.\n` +
                `• Dinner: Swap salmon with grilled chicken thighs, shrimp stir-fry, or lentil & egg curry.\n\n` +
                (mealNames ? `Your current meals:\n• ${mealNames}` : "")
            );
        }

        if (q.includes("protein") || q.includes("muscle") || q.includes("hit my")) {
            const perMeal = Math.round(pro / 4);
            return (
                `To comfortably hit ${pro}g of protein per day:\n\n` +
                `• Aim for ~${perMeal}g of protein in each of your 4 meals instead of loading it all at dinner.\n` +
                (isVeg
                    ? `• Top ${diet} sources: Soya chunks (52g/100g), low-fat paneer (18g/100g), Greek yogurt (10g/100g), lentils/dal, tofu, and whey/plant protein.\n`
                    : `• Top ${diet} sources: Chicken breast (31g/100g), eggs (6g each), fish/salmon (22g/100g), Greek yogurt, cottage cheese/paneer, and whey protein.\n`) +
                `• Pro tip: Eat your protein portion first at every meal to boost satiety.`
            );
        }

        if (
            q.includes("snack") ||
            q.includes("hungry") ||
            q.includes("craving") ||
            q.includes("sweet") ||
            q.includes("night")
        ) {
            return (
                `Best low-calorie, high-satiety snacks that won't derail your ${cal} kcal budget:\n\n` +
                `• Savory crunch (~100 kcal): Roasted makhana (fox nuts), cucumber & carrot sticks with 2 tbsp hummus, or air-popped popcorn.\n` +
                `• Sweet craving (~130 kcal): 150g Greek yogurt with cinnamon & berries, or 1 square (85%) dark chocolate with 5 almonds.\n` +
                `• Hunger check: Drink a full glass of water and wait 10 minutes—mild dehydration often mimics hunger.`
            );
        }

        if (
            q.includes("budget") ||
            q.includes("cheap") ||
            q.includes("cost") ||
            q.includes("affordable") ||
            q.includes("money")
        ) {
            return (
                `How to follow your ${goal} plan on a student/budget-friendly grocery bill:\n\n` +
                `• Swap expensive grains (quinoa) for oats, brown rice, or whole-wheat rotis.\n` +
                `• Swap berries & asparagus for seasonal local vegetables (spinach, carrots, cabbage, bell peppers) and bananas.\n` +
                (isVeg
                    ? `• Best budget proteins: Soya chunks, whole moong/chana, lentils (dal), peanuts, and curd.\n`
                    : `• Best budget proteins: Whole eggs, chicken breast bought in bulk, lentils, and curd.\n`) +
                `• Batch-cook grains and lentils for 2–3 days at once to save both money and prep time.`
            );
        }

        if (
            q.includes("time") ||
            q.includes("timing") ||
            q.includes("when") ||
            q.includes("water") ||
            q.includes("hydrat") ||
            q.includes("workout") ||
            q.includes("pre") ||
            q.includes("post")
        ) {
            return (
                `Optimal meal timing & hydration schedule for your ${goal} plan:\n\n` +
                `• Morning (7:30–8:30 AM): Drink 500ml water on waking, followed by breakfast within 60–90 minutes.\n` +
                `• Pre-Workout (45–60 min before): Have a light carb + protein snack (e.g., banana + handful of almonds or your afternoon smoothie).\n` +
                `• Post-Workout (within 60 min): Eat your highest-protein meal (${meals[1]?.name || "Lunch"}) to maximize recovery.\n` +
                `• Evening: Finish dinner at least 2.5 hours before bed and spread ${water}L of water steadily across the day.`
            );
        }

        if (
            q.includes("weight loss") ||
            q.includes("lose weight") ||
            q.includes("fat loss") ||
            q.includes("plateau")
        ) {
            return (
                `Key habits to accelerate fat loss on your ${cal} kcal plan:\n\n` +
                `• Keep protein high at ${pro}g/day so you lose fat rather than muscle.\n` +
                `• Watch hidden liquid calories (sugary tea/coffee, juices) and cooking oils—measure oils with a teaspoon.\n` +
                `• Add 7,000–10,000 daily steps alongside your workouts to increase calorie burn without spiking hunger.`
            );
        }

        const firstMeal = meals[0]?.name || "a balanced high-protein breakfast";
        return (
            `For your ${goal} goal (${cal} kcal/day, ${diet}):\n\n` +
            `• Daily Targets: ${pro}g protein, ${carbs}g carbs, ${fats}g fats, and ${water}L water.\n` +
            `• Start Strong: Stick with ${firstMeal} to stabilize blood sugar and curb afternoon cravings.\n` +
            `• Need specifics? Ask me about meal swaps, hitting your ${pro}g protein goal, budget groceries, or healthy snacks!`
        );
    }

    async function askCoachWithGemini(updatedHistory, currentPlan, apiKey) {
        const planContext = currentPlan
            ? `Active User Profile & Plan:
- Age: ${currentPlan.profile.age}, Weight: ${currentPlan.profile.weight}kg, Height: ${currentPlan.profile.height}cm
- Goal: ${currentPlan.profile.goal}
- Dietary Preference: ${currentPlan.profile.dietaryRestrictions || "None"}
- Daily Targets: ${currentPlan.summary.calories} kcal, ${currentPlan.summary.protein}g protein, ${currentPlan.summary.carbs}g carbs, ${currentPlan.summary.fats}g fats, ${currentPlan.summary.waterLiters}L water
- Current Meals: ${(currentPlan.meals || [])
                  .map((m) => `${m.type} (${m.name} - ${m.calories} kcal, ${m.protein} protein)`)
                  .join("; ")}`
            : "No active plan generated yet.";

        const systemPrompt = `You are an expert, practical AI Nutritionist and Health Coach. Directly answer the user's specific question using their active diet plan and profile details. Use clear bullet points, exact numbers, and actionable food options. Keep responses concise (under 200 words) and avoid markdown asterisks for bolding so plain text renders cleanly.\n\n${planContext}`;

        const conversationContents = updatedHistory.slice(-6).map((msg) => ({
            role: msg.sender === "user" ? "user" : "model",
            parts: [{ text: msg.text }]
        }));

        const apiUrl = `${GEMINI_API_BASE_URL}?key=${apiKey}`;
        const response = await fetch(apiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: conversationContents,
                systemInstruction: { parts: [{ text: systemPrompt }] }
            })
        });

        if (!response.ok) {
            return null;
        }

        const result = await response.json();
        const replyText = result.candidates?.[0]?.content?.parts?.[0]?.text;
        return replyText ? replyText.replace(/\*\*/g, "") : null;
    }

    DietTracker.services = DietTracker.services || {};
    DietTracker.services.coach = {
        generateSmartCoachReply,
        askCoachWithGemini
    };
})(window);
