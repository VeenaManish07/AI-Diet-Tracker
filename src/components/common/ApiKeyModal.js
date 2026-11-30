(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { Icon } = DietTracker.components;

    function ApiKeyModal({ isOpen, backendStatus, onRefreshStatus, onClose }) {
        if (!isOpen) return null;

        const isChecking = Boolean(backendStatus && backendStatus.checking);
        const isReachable = Boolean(backendStatus && backendStatus.reachable);
        const isGeminiReady = Boolean(backendStatus && backendStatus.geminiConfigured);

        const statusBadgeClass = isChecking
            ? "bg-slate-100 text-slate-700"
            : isGeminiReady
            ? "bg-emerald-100 text-emerald-800"
            : "bg-amber-100 text-amber-800";

        const statusTitle = isChecking
            ? "Checking backend connection..."
            : isGeminiReady
            ? "Server Gemini AI Active"
            : isReachable
            ? "Backend Online (Local Fallback Mode)"
            : "Offline / Local Fallback Mode";

        const statusDescription = isChecking
            ? "Verifying /api/health availability..."
            : isGeminiReady
            ? "Diet generation and AI coaching are powered securely by the backend server using server-side Gemini credentials."
            : isReachable
            ? "The backend API is reachable, but GEMINI_API_KEY is not configured on the server yet. The app automatically uses its built-in local nutrition engine."
            : "Backend endpoints are currently unreachable. The app automatically uses its built-in local nutrition and coaching engine.";

        return e(
            "div",
            { className: "fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4" },
            e(
                "div",
                { className: "bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4" },
                e(
                    "div",
                    { className: "flex items-center justify-between" },
                    e(
                        "h3",
                        { className: "text-lg font-extrabold text-slate-900 flex items-center space-x-2" },
                        e(Icon, { name: "server", size: 18, className: "text-emerald-600" }),
                        e("span", null, "AI Engine Status")
                    ),
                    e(
                        "button",
                        {
                            onClick: onClose,
                            className: "text-slate-400 hover:text-slate-700"
                        },
                        e(Icon, { name: "x", size: 20 })
                    )
                ),
                e(
                    "div",
                    { className: `inline-flex items-center space-x-2 px-3 py-1.5 rounded-xl text-xs font-bold ${statusBadgeClass}` },
                    e(Icon, {
                        name: isChecking ? "loader-2" : isGeminiReady ? "check-circle-2" : "alert-circle",
                        size: 14,
                        className: isChecking ? "animate-spin" : ""
                    }),
                    e("span", null, statusTitle)
                ),
                e(
                    "p",
                    { className: "text-xs text-slate-600 leading-relaxed" },
                    statusDescription
                ),
                e(
                    "p",
                    { className: "text-[11px] text-slate-500 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3" },
                    "No browser API key is needed. All Gemini API requests are handled server-side to protect credentials."
                ),
                e(
                    "div",
                    { className: "flex justify-end space-x-2 pt-1" },
                    e(
                        "button",
                        {
                            type: "button",
                            onClick: onRefreshStatus,
                            disabled: isChecking,
                            className:
                                "px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50 rounded-xl"
                        },
                        isChecking ? "Checking..." : "Refresh Status"
                    ),
                    e(
                        "button",
                        {
                            type: "button",
                            onClick: onClose,
                            className: "px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl"
                        },
                        "Close"
                    )
                )
            )
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.ApiKeyModal = ApiKeyModal;
})(window);
