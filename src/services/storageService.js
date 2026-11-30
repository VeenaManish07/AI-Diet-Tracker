(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { STORAGE_KEYS } = DietTracker.constants;

    function clearLegacyApiKey() {
        try {
            localStorage.removeItem("gemini_user_api_key");
        } catch {
            // Ignore storage access errors
        }
    }

    function getSavedPlans() {
        const storedPlans = localStorage.getItem(STORAGE_KEYS.SAVED_PLANS);
        if (!storedPlans) return null;
        return JSON.parse(storedPlans);
    }

    function savePlans(plans) {
        localStorage.setItem(STORAGE_KEYS.SAVED_PLANS, JSON.stringify(plans));
    }

    DietTracker.services = DietTracker.services || {};
    DietTracker.services.storage = {
        clearLegacyApiKey,
        getSavedPlans,
        savePlans
    };
})(window);
