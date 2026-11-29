(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { Icon } = DietTracker.components;

    function GroceryListView({
        currentPlan,
        categorizedGroceries,
        groceryChecked,
        selectedGroceryCount,
        onToggleItem,
        onDownloadPDF,
        onGoToGenerator
    }) {
        return e(
            "div",
            { className: "max-w-3xl mx-auto" },
            !currentPlan
                ? e(
                      "div",
                      { className: "glass-card rounded-2xl p-10 text-center" },
                      e(
                          "p",
                          { className: "text-slate-600 mb-4" },
                          "Generate a diet plan first to build your grocery checklist."
                      ),
                      e(
                          "button",
                          {
                              onClick: onGoToGenerator,
                              className: "px-5 py-2.5 bg-emerald-600 text-white font-bold rounded-xl text-sm"
                          },
                          "Go to Generator"
                      )
                  )
                : e(
                      "div",
                      { className: "glass-card rounded-2xl p-6 sm:p-8 shadow-xl space-y-6" },
                      e(
                          "div",
                          {
                              className:
                                  "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5"
                          },
                          e(
                              "div",
                              null,
                              e("h2", { className: "text-2xl font-extrabold text-slate-900" }, "Smart Grocery List"),
                              e(
                                  "p",
                                  { className: "text-xs text-slate-500 mt-1" },
                                  `${selectedGroceryCount} item${selectedGroceryCount === 1 ? "" : "s"} checked for your ${
                                      currentPlan.profile.goal
                                  } plan`
                              )
                          ),
                          e(
                              "div",
                              { className: "flex flex-wrap gap-2" },
                              e(
                                  "button",
                                  {
                                      onClick: () => onDownloadPDF(true),
                                      className:
                                          "px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center space-x-1.5 transition"
                                  },
                                  e(Icon, { name: "download", size: 15 }),
                                  e("span", null, `PDF (${selectedGroceryCount} Selected)`)
                              ),
                              e(
                                  "button",
                                  {
                                      onClick: () => onDownloadPDF(false),
                                      className:
                                          "px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold rounded-xl flex items-center space-x-1.5 transition"
                                  },
                                  e(Icon, { name: "file-text", size: 15 }),
                                  e("span", null, "Full List PDF")
                              )
                          )
                      ),
                      e(
                          "div",
                          { className: "space-y-6" },
                          Object.entries(categorizedGroceries).map(
                              ([category, items]) =>
                                  items.length > 0 &&
                                  e(
                                      "div",
                                      { key: category },
                                      e(
                                          "h3",
                                          { className: "text-xs font-extrabold uppercase tracking-wider text-emerald-700 mb-3" },
                                          category
                                      ),
                                      e(
                                          "div",
                                          { className: "grid grid-cols-1 sm:grid-cols-2 gap-2.5" },
                                          items.map((item) => {
                                              const checked = !!groceryChecked[item];
                                              return e(
                                                  "label",
                                                  {
                                                      key: item,
                                                      className: `flex items-center space-x-3 p-3 rounded-xl border cursor-pointer transition ${
                                                          checked
                                                              ? "bg-emerald-50/70 border-emerald-200 text-slate-500 line-through"
                                                              : "bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100"
                                                      }`
                                                  },
                                                  e("input", {
                                                      type: "checkbox",
                                                      checked: checked,
                                                      onChange: () => onToggleItem(item),
                                                      className: "w-4 h-4 accent-emerald-600 rounded"
                                                  }),
                                                  e("span", { className: "text-sm font-medium" }, item)
                                              );
                                          })
                                      )
                                  )
                          )
                      )
                  )
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.GroceryListView = GroceryListView;
})(window);
