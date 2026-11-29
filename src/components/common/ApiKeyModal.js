(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { Icon } = DietTracker.components;

    function ApiKeyModal({ isOpen, tempApiKey, onChangeTempApiKey, onClear, onClose, onSave }) {
        if (!isOpen) return null;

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
                        e(Icon, { name: "key", size: 18, className: "text-emerald-600" }),
                        e("span", null, "Gemini API Key")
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
                    "p",
                    { className: "text-xs text-slate-600 leading-relaxed" },
                    "Enter a Gemini API key to generate live AI meal plans and chat responses. Without a key, the app automatically uses its built-in nutrition engine. Your key is stored only in your browser."
                ),
                e(
                    "form",
                    { onSubmit: onSave, className: "space-y-4" },
                    e("input", {
                        type: "password",
                        value: tempApiKey,
                        onChange: (event) => onChangeTempApiKey(event.target.value),
                        placeholder: "AIza...",
                        className:
                            "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    }),
                    e(
                        "div",
                        { className: "flex justify-end space-x-2" },
                        e(
                            "button",
                            {
                                type: "button",
                                onClick: onClear,
                                className: "px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                            },
                            "Clear"
                        ),
                        e(
                            "button",
                            {
                                type: "submit",
                                className: "px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl"
                            },
                            "Save Key"
                        )
                    )
                )
            )
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.ApiKeyModal = ApiKeyModal;
})(window);
