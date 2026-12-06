(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { NAV_TABS } = DietTracker.constants;
    const { Icon } = DietTracker.components;

    function Header({ activeTab, onSelectTab, backendStatus, onOpenStatusModal, authState, onOpenAuthModal }) {
        const isAiReady = Boolean(backendStatus && backendStatus.geminiConfigured);
        const isChecking = Boolean(backendStatus && backendStatus.checking);
        const currentUser = authState?.user || null;

        const badgeClass = isChecking
            ? "bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100"
            : isAiReady
            ? "bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100"
            : "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100";

        const badgeLabel = isChecking ? "Checking AI" : isAiReady ? "AI Ready" : "Local Mode";

        const authBadgeClass = currentUser
            ? "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100"
            : "bg-slate-900 border-slate-900 text-white hover:bg-slate-800";

        const authBadgeLabel = currentUser
            ? currentUser.email
                ? currentUser.email.split("@")[0].slice(0, 14)
                : "Account"
            : "Sign In";

        return e(
            "header",
            { className: "bg-white border-b border-slate-200 sticky top-0 z-40" },
            e(
                "div",
                { className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between" },
                e(
                    "div",
                    {
                        className: "flex items-center space-x-3 cursor-pointer",
                        onClick: () => onSelectTab("generator")
                    },
                    e(
                        "div",
                        {
                            className:
                                "w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 flex items-center justify-center text-white shadow-md shadow-emerald-200"
                        },
                        e(Icon, { name: "heart-pulse", size: 22 })
                    ),
                    e(
                        "div",
                        null,
                        e(
                            "span",
                            { className: "font-extrabold text-lg sm:text-xl text-slate-900 tracking-tight" },
                            "AI Diet Tracker"
                        )
                    )
                ),
                e(
                    "nav",
                    { className: "flex items-center space-x-1 sm:space-x-2" },
                    NAV_TABS.map((tab) =>
                        e(
                            "button",
                            {
                                key: tab.id,
                                onClick: () => onSelectTab(tab.id),
                                className: `flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                                    activeTab === tab.id
                                        ? "bg-emerald-600 text-white shadow-sm"
                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                                }`
                            },
                            e(Icon, { name: tab.icon, size: 16 }),
                            e("span", { className: "hidden md:inline" }, tab.label)
                        )
                    ),
                    e(
                        "button",
                        {
                            onClick: onOpenStatusModal,
                            className: `p-2 rounded-xl text-xs font-bold transition flex items-center space-x-1 border ${badgeClass}`,
                            title: "View AI Backend Status"
                        },
                        e(Icon, { name: "server", size: 16 }),
                        e("span", { className: "hidden lg:inline" }, badgeLabel)
                    ),
                    e(
                        "button",
                        {
                            onClick: onOpenAuthModal,
                            className: `px-2.5 py-2 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 border ${authBadgeClass}`,
                            title: currentUser
                                ? `Signed in as ${currentUser.email || "authenticated user"}`
                                : "Sign In or Create Account"
                        },
                        e(Icon, { name: currentUser ? "user-check" : "log-in", size: 15 }),
                        e("span", { className: "hidden sm:inline" }, authBadgeLabel)
                    )
                )
            )
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.Header = Header;
})(window);
