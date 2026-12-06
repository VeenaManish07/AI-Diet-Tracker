(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { Icon } = DietTracker.components;
    const { formatPlanDisplayDate } = DietTracker.utils.date;

    function PlanHistoryView({ savedPlans, currentPlan, onSelectPlan, onDeletePlan }) {
        return e(
            "div",
            { className: "max-w-3xl mx-auto space-y-4" },
            e("h2", { className: "text-2xl font-extrabold text-slate-900 mb-4" }, "Saved Diet Plans"),
            savedPlans.length === 0
                ? e(
                      "div",
                      { className: "glass-card rounded-2xl p-8 text-center text-slate-500 text-sm" },
                      "No saved plans yet."
                  )
                : savedPlans.map((plan) => {
                      const displayDate = formatPlanDisplayDate(plan);
                      return e(
                          "div",
                          {
                              key: plan.id,
                              onClick: () => onSelectPlan(plan),
                              className: `glass-card rounded-2xl p-5 flex items-center justify-between cursor-pointer transition hover:border-emerald-400 ${
                                  currentPlan?.id === plan.id ? "ring-2 ring-emerald-500" : ""
                              }`
                          },
                          e(
                              "div",
                              null,
                              e(
                                  "p",
                                  { className: "font-bold text-slate-900" },
                                  plan.profile.goal,
                                  " • ",
                                  e("span", { className: "text-emerald-700" }, `${plan.summary.calories} kcal`)
                              ),
                              e(
                                  "p",
                                  { className: "text-xs text-slate-500 mt-1" },
                                  displayDate
                                      ? `${plan.profile.dietaryRestrictions || "Standard"} • ${displayDate}`
                                      : plan.profile.dietaryRestrictions || "Standard"
                              )
                          ),
                          e(
                              "button",
                              {
                                  onClick: (event) => onDeletePlan(plan.id, event),
                                  className: "p-2 text-slate-400 hover:text-rose-600 rounded-lg transition",
                                  title: "Delete Plan"
                              },
                              e(Icon, { name: "trash-2", size: 18 })
                          )
                      );
                  })
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.PlanHistoryView = PlanHistoryView;
})(window);
