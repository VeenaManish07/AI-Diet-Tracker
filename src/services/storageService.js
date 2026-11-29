(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { STORAGE_KEYS } = DietTracker.constants;

    function getApiKey() {
        return localStorage.getItem(STORAGE_KEYS.API_KEY) || "";
    }

    function saveApiKey(key) {
        localStorage.setItem(STORAGE_KEYS.API_KEY, key);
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
        getApiKey,
        saveApiKey,
        getSavedPlans,
        savePlans
    };
})(window);
