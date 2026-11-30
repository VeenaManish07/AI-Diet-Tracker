(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { DIETARY_OPTIONS, FITNESS_GOALS, ACTIVITY_LEVELS } = DietTracker.constants;
    const { Icon } = DietTracker.components;

    function DietGeneratorForm({
        formData,
        customDietNote,
        isGenerating,
        onInputChange,
        onCustomDietNoteChange,
        onSubmit
    }) {
        return e(
            "div",
            { className: "max-w-2xl mx-auto" },
            e(
                "div",
                { className: "text-center mb-8" },
                e(
                    "h1",
                    { className: "text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight" },
                    "Generate Your AI Diet Plan"
                ),
                e(
                    "p",
                    { className: "text-slate-600 mt-2 text-sm sm:text-base" },
                    "Provide your biometric details and nutrition goals to instantly receive a personalized meal breakdown."
                )
            ),
            e(
                "div",
                { className: "glass-card rounded-2xl p-6 sm:p-8 shadow-xl" },
                e(
                    "form",
                    { onSubmit: onSubmit, className: "space-y-6" },
                    e(
                        "div",
                        { className: "grid grid-cols-1 sm:grid-cols-3 gap-5" },
                        e(
                            "div",
                            null,
                            e(
                                "label",
                                { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5" },
                                "Age (years)"
                            ),
                            e("input", {
                                type: "number",
                                required: true,
                                min: "10",
                                max: "120",
                                placeholder: "Enter your age",
                                value: formData.age,
                                onChange: (event) => onInputChange("age", event.target.value),
                                className:
                                    "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none transition font-semibold text-slate-800 placeholder:font-normal placeholder:text-slate-400"
                            })
                        ),
                        e(
                            "div",
                            null,
                            e(
                                "label",
                                { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5" },
                                "Weight (kg)"
                            ),
                            e("input", {
                                type: "number",
                                required: true,
                                min: "30",
                                max: "300",
                                placeholder: "Enter your weight",
                                value: formData.weight,
                                onChange: (event) => onInputChange("weight", event.target.value),
                                className:
                                    "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none transition font-semibold text-slate-800 placeholder:font-normal placeholder:text-slate-400"
                            })
                        ),
                        e(
                            "div",
                            null,
                            e(
                                "label",
                                { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5" },
                                "Height (cm)"
                            ),
                            e("input", {
                                type: "number",
                                required: true,
                                min: "100",
                                max: "250",
                                placeholder: "Enter your height",
                                value: formData.height,
                                onChange: (event) => onInputChange("height", event.target.value),
                                className:
                                    "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none transition font-semibold text-slate-800 placeholder:font-normal placeholder:text-slate-400"
                            })
                        )
                    ),
                    e(
                        "div",
                        { className: "grid grid-cols-1 sm:grid-cols-2 gap-5" },
                        e(
                            "div",
                            null,
                            e(
                                "label",
                                { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5" },
                                "Fitness Goal"
                            ),
                            e(
                                "select",
                                {
                                    value: formData.goal,
                                    onChange: (event) => onInputChange("goal", event.target.value),
                                    className:
                                        `w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none transition font-semibold ${formData.goal ? "text-slate-800" : "text-slate-400"}`
                                },
                                e("option", { value: "", disabled: true, hidden: true }, "Select your fitness goal"),
                                FITNESS_GOALS.map((goal) => e("option", { key: goal, value: goal }, goal))
                            )
                        ),
                        e(
                            "div",
                            null,
                            e(
                                "label",
                                { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5" },
                                "Activity Level"
                            ),
                            e(
                                "select",
                                {
                                    value: formData.activity,
                                    onChange: (event) => onInputChange("activity", event.target.value),
                                    className:
                                        `w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none transition font-semibold ${formData.activity ? "text-slate-800" : "text-slate-400"}`
                                },
                                e("option", { value: "", disabled: true, hidden: true }, "Select your activity level"),
                                ACTIVITY_LEVELS.map((level) => e("option", { key: level, value: level }, level))
                            )
                        )
                    ),
                    e(
                        "div",
                        null,
                        e(
                            "label",
                            { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5" },
                            "Dietary Restrictions & Preferences"
                        ),
                        e(
                            "select",
                            {
                                value: formData.dietaryRestriction,
                                onChange: (event) => onInputChange("dietaryRestriction", event.target.value),
                                className:
                                    `w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none transition font-semibold mb-3 ${formData.dietaryRestriction ? "text-slate-800" : "text-slate-400"}`
                            },
                            e("option", { value: "", disabled: true, hidden: true }, "Select your dietary preference"),
                            DIETARY_OPTIONS.map((option) => e("option", { key: option, value: option }, option))
                        ),
                        e("input", {
                            type: "text",
                            placeholder: "Optional: Add specific allergies or notes (e.g., Nut-free, Low Sodium)...",
                            value: customDietNote,
                            onChange: (event) => onCustomDietNoteChange(event.target.value),
                            className:
                                "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none transition text-xs sm:text-sm font-medium text-slate-800"
                        })
                    ),
                    e(
                        "button",
                        {
                            type: "submit",
                            disabled: isGenerating,
                            className:
                                "w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold rounded-xl shadow-lg shadow-emerald-200 transition-all flex items-center justify-center space-x-2 text-sm sm:text-base"
                        },
                        e(Icon, {
                            name: isGenerating ? "loader-2" : "sparkles",
                            size: 18,
                            className: isGenerating ? "animate-spin" : ""
                        }),
                        e("span", null, isGenerating ? "Generating Your Plan..." : "Generate Personalized Diet Plan")
                    )
                )
            )
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.DietGeneratorForm = DietGeneratorForm;
})(window);
