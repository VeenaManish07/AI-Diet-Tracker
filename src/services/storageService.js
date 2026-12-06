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

    function clearSavedPlans() {
        try {
            localStorage.removeItem(STORAGE_KEYS.SAVED_PLANS);
        } catch {
            // Ignore storage access errors
        }
    }

    function computeRawFingerprint(rawValue) {
        let hash = 2166136261;
        for (let i = 0; i < rawValue.length; i++) {
            hash ^= rawValue.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return `${rawValue.length}:${(hash >>> 0).toString(16)}`;
    }

    function getCurrentSavedPlansFingerprint() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.SAVED_PLANS);
            if (!raw) return null;
            return computeRawFingerprint(raw);
        } catch {
            return null;
        }
    }

    function readDismissedMap() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.IMPORT_DISMISSED);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        } catch {
            return {};
        }
    }

    function isImportDismissedForUser(userId) {
        if (!userId) return false;
        const fingerprint = getCurrentSavedPlansFingerprint();
        if (!fingerprint) return false;
        const map = readDismissedMap();
        return map[userId] === fingerprint;
    }

    function dismissImportForUser(userId) {
        if (!userId) return;
        const fingerprint = getCurrentSavedPlansFingerprint();
        if (!fingerprint) return;
        try {
            const map = readDismissedMap();
            map[userId] = fingerprint;
            localStorage.setItem(STORAGE_KEYS.IMPORT_DISMISSED, JSON.stringify(map));
        } catch {
            // Ignore storage access errors
        }
    }

    function clearImportDismissed() {
        try {
            localStorage.removeItem(STORAGE_KEYS.IMPORT_DISMISSED);
        } catch {
            // Ignore storage access errors
        }
    }

    DietTracker.services = DietTracker.services || {};
    DietTracker.services.storage = {
        clearLegacyApiKey,
        getSavedPlans,
        savePlans,
        clearSavedPlans,
        isImportDismissedForUser,
        dismissImportForUser,
        clearImportDismissed
    };
})(window);
