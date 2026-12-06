(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { Icon } = DietTracker.components;
    const { formatPlanDisplayDate } = DietTracker.utils.date;

    function DietPlanView({ currentPlan, onNavigate }) {
        if (!currentPlan) {
            return e(
                "div",
                null,
                e(
                    "div",
                    { className: "glass-card rounded-2xl p-10 text-center max-w-lg mx-auto" },
                    e("p", { className: "text-slate-600 font-medium mb-4" }, "No diet plan generated yet."),
                    e(
                        "button",
                        {
                            onClick: () => onNavigate("generator"),
                            className:
                                "px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm transition"
                        },
                        "Create a Plan"
                    )
                )
            );
        }

        const displayDate = formatPlanDisplayDate(currentPlan);

        const macroCards = [
            {
                label: "Daily Calories",
                labelClass: "text-slate-400",
                value: e(
                    React.Fragment,
                    null,
                    currentPlan.summary.calories,
                    " ",
                    e("span", { className: "text-xs font-semibold text-slate-500" }, "kcal")
                ),
                extraClass: ""
            },
            {
                label: "Protein",
                labelClass: "text-emerald-600",
                value: `${currentPlan.summary.protein}g`,
                extraClass: ""
            },
            {
                label: "Carbs",
                labelClass: "text-sky-600",
                value: `${currentPlan.summary.carbs}g`,
                extraClass: ""
            },
            {
                label: "Fats",
                labelClass: "text-amber-600",
                value: `${currentPlan.summary.fats}g`,
                extraClass: ""
            },
            {
                label: "Water Intake",
                labelClass: "text-teal-600",
                value: `${currentPlan.summary.waterLiters}L`,
                extraClass: "col-span-2 lg:col-span-1"
            }
        ];

        return e(
            "div",
            null,
            e(
                "div",
                { className: "space-y-8" },
                e(
                    "div",
                    { className: "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4" },
                    e(
                        "div",
                        null,
                        e(
                            "span",
                            {
                                className:
                                    "inline-block px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 mb-2"
                            },
                            `${currentPlan.profile.goal} • ${currentPlan.profile.dietaryRestrictions || "Standard"}`
                        ),
                        e(
                            "h2",
                            { className: "text-2xl sm:text-3xl font-extrabold text-slate-900" },
                            "Your Daily Nutrition Breakdown"
                        ),
                        displayDate &&
                            e("p", { className: "text-xs text-slate-500 mt-1" }, `Generated on ${displayDate}`)
                    ),
                    e(
                        "div",
                        { className: "flex flex-wrap gap-2" },
                        e(
                            "button",
                            {
                                onClick: () => onNavigate("chat"),
                                className:
                                    "px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-sm font-bold rounded-xl flex items-center space-x-2 transition"
                            },
                            e(Icon, { name: "bot", size: 16 }),
                            e("span", null, "Ask AI Coach")
                        ),
                        e(
                            "button",
                            {
                                onClick: () => onNavigate("grocery"),
                                className:
                                    "px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold rounded-xl flex items-center space-x-2 transition"
                            },
                            e(Icon, { name: "shopping-bag", size: 16 }),
                            e("span", null, "View Grocery List")
                        )
                    )
                ),
                e(
                    "div",
                    { className: "grid grid-cols-2 lg:grid-cols-5 gap-4" },
                    macroCards.map((card) =>
                        e(
                            "div",
                            { key: card.label, className: `glass-card rounded-2xl p-4 ${card.extraClass}`.trim() },
                            e("p", { className: `text-xs font-bold uppercase ${card.labelClass}` }, card.label),
                            e("p", { className: "text-2xl font-extrabold text-slate-900 mt-1" }, card.value)
                        )
                    )
                ),
                e(
                    "div",
                    { className: "grid grid-cols-1 md:grid-cols-2 gap-6" },
                    (currentPlan.meals || []).map((meal, idx) =>
                        e(
                            "div",
                            { key: idx, className: "glass-card rounded-2xl p-6 flex flex-col justify-between" },
                            e(
                                "div",
                                null,
                                e(
                                    "div",
                                    { className: "flex items-center justify-between mb-2" },
                                    e(
                                        "span",
                                        {
                                            className:
                                                "text-xs font-extrabold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg"
                                        },
                                        meal.type
                                    ),
                                    e("span", { className: "text-xs font-semibold text-slate-500" }, meal.time)
                                ),
                                e("h3", { className: "text-lg font-bold text-slate-900" }, meal.name),
                                e("p", { className: "text-sm font-bold text-slate-600 mt-1" }, `${meal.calories} kcal`),
                                e(
                                    "div",
                                    { className: "flex flex-wrap gap-2 mt-3 text-xs font-semibold text-slate-600" },
                                    e("span", { className: "bg-slate-100 px-2.5 py-1 rounded-lg" }, `Protein: ${meal.protein}`),
                                    e("span", { className: "bg-slate-100 px-2.5 py-1 rounded-lg" }, `Carbs: ${meal.carbs}`),
                                    e("span", { className: "bg-slate-100 px-2.5 py-1 rounded-lg" }, `Fats: ${meal.fats}`)
                                )
                            ),
                            meal.ingredients &&
                                meal.ingredients.length > 0 &&
                                e(
                                    "div",
                                    { className: "mt-4 pt-4 border-t border-slate-100" },
                                    e("p", { className: "text-xs font-bold uppercase text-slate-400 mb-2" }, "Ingredients"),
                                    e(
                                        "div",
                                        { className: "flex flex-wrap gap-1.5" },
                                        meal.ingredients.map((ing, i) =>
                                            e(
                                                "span",
                                                {
                                                    key: i,
                                                    className:
                                                        "text-xs bg-emerald-50/70 text-emerald-900 px-2.5 py-0.5 rounded-full border border-emerald-100"
                                                },
                                                ing
                                            )
                                        )
                                    )
                                )
                        )
                    )
                ),
                currentPlan.tips &&
                    currentPlan.tips.length > 0 &&
                    e(
                        "div",
                        { className: "glass-card rounded-2xl p-6" },
                        e(
                            "h3",
                            { className: "text-base font-bold text-slate-900 mb-3 flex items-center space-x-2" },
                            e(Icon, { name: "lightbulb", size: 18, className: "text-amber-500" }),
                            e("span", null, "Coach Tips for Today")
                        ),
                        e(
                            "ul",
                            { className: "space-y-2 text-sm text-slate-600" },
                            currentPlan.tips.map((tip, idx) =>
                                e(
                                    "li",
                                    { key: idx, className: "flex items-start space-x-2" },
                                    e("span", { className: "text-emerald-600 font-bold" }, "•"),
                                    e("span", null, tip)
                                )
                            )
                        )
                    )
            )
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.DietPlanView = DietPlanView;
})(window);
