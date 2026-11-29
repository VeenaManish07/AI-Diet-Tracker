(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});

    const PRODUCE_KEYWORDS = [
        "spinach",
        "avocado",
        "berries",
        "cucumber",
        "tomatoes",
        "broccoli",
        "asparagus",
        "sweet potato",
        "bell peppers",
        "lemon",
        "garlic"
    ];

    const PROTEIN_DAIRY_KEYWORDS = [
        "egg",
        "yogurt",
        "chicken",
        "salmon",
        "milk",
        "protein",
        "cheese"
    ];

    function matchesAnyKeyword(text, keywords) {
        return keywords.some((keyword) => text.includes(keyword));
    }

    function categorizeGroceryItems(plan) {
        if (!plan) return {};

        const produce = new Set();
        const proteinDairy = new Set();
        const pantryGrains = new Set();

        (plan.meals || []).forEach((meal) => {
            (meal.ingredients || []).forEach((ingredient) => {
                const lower = ingredient.toLowerCase();
                if (matchesAnyKeyword(lower, PRODUCE_KEYWORDS)) {
                    produce.add(ingredient);
                } else if (matchesAnyKeyword(lower, PROTEIN_DAIRY_KEYWORDS)) {
                    proteinDairy.add(ingredient);
                } else {
                    pantryGrains.add(ingredient);
                }
            });
        });

        return {
            "Fresh Produce & Veggies": Array.from(produce),
            "Proteins & Dairy": Array.from(proteinDairy),
            "Pantry, Grains & Oils": Array.from(pantryGrains)
        };
    }

    function countSelectedGroceries(categorizedGroceries, groceryChecked) {
        return Object.values(categorizedGroceries)
            .flat()
            .filter((item) => groceryChecked[item]).length;
    }

    DietTracker.utils = DietTracker.utils || {};
    DietTracker.utils.grocery = {
        categorizeGroceryItems,
        countSelectedGroceries
    };
})(window);
