(function (global) {
    const React = global.React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});

    function StatusBanner({ message }) {
        if (!message) return null;

        return e(
            "div",
            { className: "bg-emerald-600 text-white text-xs sm:text-sm font-medium py-2 px-4 text-center transition" },
            message
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.StatusBanner = StatusBanner;
})(window);
