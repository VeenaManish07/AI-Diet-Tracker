(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { QUICK_PROMPTS } = DietTracker.constants;
    const { Icon } = DietTracker.components;

    function CoachChatView({
        currentPlan,
        chatMessages,
        chatInput,
        isChatThinking,
        chatEndRef,
        onChatInputChange,
        onSendMessage,
        onQuickPromptClick,
        onClearChat
    }) {
        return e(
            "div",
            { className: "max-w-3xl mx-auto glass-card rounded-2xl shadow-xl flex flex-col h-[76vh]" },
            e(
                "div",
                { className: "p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-2" },
                e(
                    "div",
                    { className: "flex items-center space-x-3" },
                    e(
                        "div",
                        {
                            className:
                                "w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0"
                        },
                        e(Icon, { name: "bot", size: 22 })
                    ),
                    e(
                        "div",
                        null,
                        e("h2", { className: "font-bold text-slate-900" }, "AI Nutrition Coach"),
                        e(
                            "p",
                            { className: "text-xs text-slate-500" },
                            currentPlan
                                ? `Synced with your ${currentPlan.profile.goal} plan (${currentPlan.summary.calories} kcal • ${currentPlan.profile.dietaryRestrictions})`
                                : "Ask about meal swaps, cravings, or macro adjustments"
                        )
                    )
                ),
                e(
                    "button",
                    {
                        type: "button",
                        onClick: onClearChat,
                        className:
                            "px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition shrink-0",
                        title: "Clear conversation"
                    },
                    "Clear Chat"
                )
            ),
            e(
                "div",
                { className: "flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 custom-scrollbar" },
                chatMessages.map((msg, idx) =>
                    e(
                        "div",
                        { key: idx, className: `flex ${msg.sender === "user" ? "justify-end" : "justify-start"}` },
                        e(
                            "div",
                            {
                                className: `max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                                    msg.sender === "user"
                                        ? "bg-emerald-600 text-white font-medium shadow-xs"
                                        : "bg-slate-100 text-slate-800 border border-slate-200/70"
                                }`
                            },
                            msg.text
                        )
                    )
                ),
                isChatThinking &&
                    e(
                        "div",
                        { className: "flex justify-start" },
                        e(
                            "div",
                            {
                                className:
                                    "bg-slate-100 text-slate-500 rounded-2xl px-4 py-2.5 text-xs font-semibold flex items-center space-x-1.5"
                            },
                            e(Icon, { name: "loader-2", size: 14, className: "animate-spin text-emerald-600" }),
                            e("span", null, "Coach is analyzing your plan...")
                        )
                    ),
                e("div", { ref: chatEndRef })
            ),
            e(
                "div",
                { className: "px-3 sm:px-4 pt-2.5 pb-1.5 border-t border-slate-100 bg-slate-50/70" },
                e(
                    "div",
                    { className: "flex items-center space-x-1.5 mb-1.5" },
                    e(Icon, { name: "sparkles", size: 13, className: "text-emerald-600" }),
                    e(
                        "span",
                        { className: "text-[11px] font-bold uppercase tracking-wider text-slate-400" },
                        "Quick Prompts"
                    )
                ),
                e(
                    "div",
                    { className: "flex flex-wrap gap-1.5 max-h-20 overflow-y-auto custom-scrollbar pb-1" },
                    QUICK_PROMPTS.map((promptText, idx) =>
                        e(
                            "button",
                            {
                                key: idx,
                                type: "button",
                                disabled: isChatThinking,
                                onClick: () => onQuickPromptClick(promptText),
                                className:
                                    "text-xs font-semibold px-3 py-1.5 rounded-full bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-200 hover:border-emerald-300 disabled:opacity-50 transition shadow-2xs"
                            },
                            promptText
                        )
                    )
                )
            ),
            e(
                "form",
                {
                    onSubmit: onSendMessage,
                    className: "p-3 sm:p-4 border-t border-slate-200 bg-white rounded-b-2xl flex items-center space-x-2"
                },
                e("input", {
                    type: "text",
                    value: chatInput,
                    onChange: (event) => onChatInputChange(event.target.value),
                    placeholder: "Ask any nutrition question (e.g., What can I eat instead of quinoa?)...",
                    className:
                        "flex-1 px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                }),
                e(
                    "button",
                    {
                        type: "submit",
                        disabled: isChatThinking || !chatInput.trim(),
                        className:
                            "px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl text-sm flex items-center space-x-1 transition"
                    },
                    e(Icon, { name: "send", size: 16 }),
                    e("span", { className: "hidden sm:inline" }, "Send")
                )
            )
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.CoachChatView = CoachChatView;
})(window);
