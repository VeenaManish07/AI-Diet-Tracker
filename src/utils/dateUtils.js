(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});

    const PLAN_EPOCH_ID_REGEX = /^plan_(\d{10,})$/;
    const ISO_WITH_TIMEZONE_REGEX =
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

    const DISPLAY_DATE_OPTIONS = {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    };

    function formatLocalDate(dateObj) {
        if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) {
            return null;
        }
        const formatted = dateObj.toLocaleDateString("en-US", DISPLAY_DATE_OPTIONS);
        if (!formatted || formatted === "Invalid Date") {
            return null;
        }
        return formatted;
    }

    function formatPlanDisplayDate(plan) {
        if (!plan || typeof plan !== "object") {
            return "";
        }

        // A. Prefer UTC epoch embedded in plan_<epochMs> IDs (both AI and fallback plans)
        if (typeof plan.id === "string") {
            const match = PLAN_EPOCH_ID_REGEX.exec(plan.id.trim());
            if (match) {
                const epochMs = Number(match[1]);
                if (Number.isFinite(epochMs)) {
                    const formatted = formatLocalDate(new Date(epochMs));
                    if (formatted) {
                        return formatted;
                    }
                }
            }
        }

        // B. Otherwise parse ISO-8601 timestamps with an explicit timezone (Z or +/-HH:MM)
        if (typeof plan.date === "string") {
            const trimmedDate = plan.date.trim();
            if (ISO_WITH_TIMEZONE_REGEX.test(trimmedDate)) {
                const formatted = formatLocalDate(new Date(trimmedDate));
                if (formatted) {
                    return formatted;
                }
                return "";
            }

            // C. Legacy/custom date string fallback (never return "Invalid Date")
            if (!trimmedDate || trimmedDate.toLowerCase() === "invalid date") {
                return "";
            }
            return plan.date;
        }

        return "";
    }

    DietTracker.utils = DietTracker.utils || {};
    DietTracker.utils.date = {
        formatPlanDisplayDate
    };
})(window);
