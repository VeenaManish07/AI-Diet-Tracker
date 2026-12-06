(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const PLAN_EPOCH_ID_REGEX = /^plan_(\d{10,})$/;
    const ISO_WITH_TIMEZONE_REGEX =
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

    function getClient() {
        const client = DietTracker.services?.auth?.getClient?.() || null;
        if (!client) {
            throw new Error("Database service is unavailable.");
        }
        return client;
    }

    async function getAuthenticatedUserId() {
        const supabase = getClient();
        const { data, error } = await supabase.auth.getSession();
        const userId = data?.session?.user?.id || null;
        if (error || !userId) {
            throw new Error("Authenticated user session is required.");
        }
        return userId;
    }

    function stableHash(input) {
        let hash = 2166136261;
        for (let i = 0; i < input.length; i++) {
            hash ^= input.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(16).padStart(8, "0");
    }

    function deriveClientId(plan) {
        if (plan && typeof plan.id === "number" && Number.isFinite(plan.id)) {
            return String(plan.id);
        }
        if (plan && typeof plan.id === "string" && plan.id.trim()) {
            return plan.id.trim().slice(0, 100);
        }
        const signature = JSON.stringify({
            date: plan?.date || "",
            profile: plan?.profile || null,
            summary: plan?.summary || null,
            meals: Array.isArray(plan?.meals) ? plan.meals.map((m) => m?.name || "") : [],
            tips: Array.isArray(plan?.tips) ? plan.tips : []
        });
        return `legacy_${stableHash(signature)}`;
    }

    function derivePlanDateFields(plan, clientId) {
        if (typeof clientId === "string") {
            const match = PLAN_EPOCH_ID_REGEX.exec(clientId);
            if (match) {
                const epochMs = Number(match[1]);
                const dt = new Date(epochMs);
                if (Number.isFinite(epochMs) && !Number.isNaN(dt.getTime())) {
                    return { createdAt: dt.toISOString(), displayDate: null };
                }
            }
        }

        if (plan && typeof plan.date === "string" && plan.date.trim()) {
            const trimmedDate = plan.date.trim();
            if (ISO_WITH_TIMEZONE_REGEX.test(trimmedDate)) {
                const parsedIso = Date.parse(trimmedDate);
                if (Number.isFinite(parsedIso)) {
                    return { createdAt: new Date(parsedIso).toISOString(), displayDate: null };
                }
            }

            const parsedGeneric = Date.parse(trimmedDate);
            if (Number.isFinite(parsedGeneric)) {
                return {
                    createdAt: new Date(parsedGeneric).toISOString(),
                    displayDate: trimmedDate.slice(0, 100)
                };
            }

            return {
                createdAt: new Date().toISOString(),
                displayDate: trimmedDate.slice(0, 100)
            };
        }

        return {
            createdAt: new Date().toISOString(),
            displayDate: null
        };
    }

    function mapRowToPlan(row) {
        if (!row || typeof row !== "object") {
            return null;
        }
        const resolvedDate =
            typeof row.display_date === "string" && row.display_date
                ? row.display_date
                : typeof row.created_at === "string"
                ? row.created_at
                : "";
        return {
            id: String(row.client_id || row.id || ""),
            date: resolvedDate,
            profile: row.profile && typeof row.profile === "object" ? row.profile : {},
            summary: row.summary && typeof row.summary === "object" ? row.summary : {},
            meals: Array.isArray(row.meals) ? row.meals : [],
            tips: Array.isArray(row.tips) ? row.tips : []
        };
    }

    function buildPlanRow(userId, plan, source = "ai") {
        const clientId = deriveClientId(plan);
        const { createdAt, displayDate } = derivePlanDateFields(plan, clientId);
        const safeSource = source === "fallback" || source === "migrated" ? source : "ai";
        return {
            user_id: userId,
            client_id: clientId,
            source: safeSource,
            profile: plan.profile && typeof plan.profile === "object" ? plan.profile : {},
            summary: plan.summary && typeof plan.summary === "object" ? plan.summary : {},
            meals: Array.isArray(plan.meals) ? plan.meals : [],
            tips: Array.isArray(plan.tips) ? plan.tips : [],
            display_date: displayDate,
            created_at: createdAt
        };
    }

    async function getProfile() {
        const userId = await getAuthenticatedUserId();
        const supabase = getClient();
        const { data, error } = await supabase
            .from("profiles")
            .select("age, weight, height, goal, activity, dietary_restriction, custom_diet_note")
            .eq("user_id", userId)
            .maybeSingle();

        if (error) {
            throw new Error(error.message || "Failed to load user profile.");
        }

        if (!data) {
            return null;
        }

        return {
            age: data.age !== null && data.age !== undefined ? String(data.age) : "",
            weight: data.weight !== null && data.weight !== undefined ? String(data.weight) : "",
            height: data.height !== null && data.height !== undefined ? String(data.height) : "",
            goal: data.goal || "",
            activity: data.activity || "",
            dietaryRestriction: data.dietary_restriction || "",
            customDietNote: data.custom_diet_note || ""
        };
    }

    function toBoundedNumberOrNull(rawVal, min, max) {
        if (rawVal === "" || rawVal === null || rawVal === undefined) {
            return null;
        }
        const num = Number(rawVal);
        if (!Number.isFinite(num) || num < min || num > max) {
            return null;
        }
        return num;
    }

    async function upsertProfile(profileFields) {
        const userId = await getAuthenticatedUserId();
        const supabase = getClient();
        const row = {
            user_id: userId,
            age: toBoundedNumberOrNull(profileFields?.age, 10, 120),
            weight: toBoundedNumberOrNull(profileFields?.weight, 30, 300),
            height: toBoundedNumberOrNull(profileFields?.height, 100, 250),
            goal: String(profileFields?.goal || "").trim().slice(0, 200),
            activity: String(profileFields?.activity || "").trim().slice(0, 200),
            dietary_restriction: String(profileFields?.dietaryRestriction || "").trim().slice(0, 200),
            custom_diet_note: String(profileFields?.customDietNote || "").trim().slice(0, 300)
        };

        const { error } = await supabase
            .from("profiles")
            .upsert(row, { onConflict: "user_id" });

        if (error) {
            throw new Error(error.message || "Failed to save user profile.");
        }

        return {
            age: row.age !== null ? String(row.age) : "",
            weight: row.weight !== null ? String(row.weight) : "",
            height: row.height !== null ? String(row.height) : "",
            goal: row.goal,
            activity: row.activity,
            dietaryRestriction: row.dietary_restriction,
            customDietNote: row.custom_diet_note
        };
    }

    async function listPlans() {
        const userId = await getAuthenticatedUserId();
        const supabase = getClient();
        const { data, error } = await supabase
            .from("diet_plans")
            .select("client_id, profile, summary, meals, tips, created_at, display_date")
            .eq("user_id", userId)
            .order("created_at", { ascending: false });

        if (error) {
            throw new Error(error.message || "Failed to load saved diet plans.");
        }

        return Array.isArray(data) ? data.map(mapRowToPlan).filter(Boolean) : [];
    }

    async function savePlan(plan, source = "ai") {
        const userId = await getAuthenticatedUserId();
        const supabase = getClient();
        const row = buildPlanRow(userId, plan, source);

        const { error } = await supabase
            .from("diet_plans")
            .upsert(row, { onConflict: "user_id,client_id" });

        if (error) {
            throw new Error(error.message || "Failed to save diet plan.");
        }

        return mapRowToPlan(row);
    }

    async function deletePlan(clientId) {
        const userId = await getAuthenticatedUserId();
        const normalizedId = String(clientId || "").trim();
        if (!normalizedId) {
            return;
        }
        const supabase = getClient();
        const { error } = await supabase
            .from("diet_plans")
            .delete()
            .eq("user_id", userId)
            .eq("client_id", normalizedId);

        if (error) {
            throw new Error(error.message || "Failed to delete diet plan.");
        }
    }

    async function importLegacyPlans(localPlans) {
        const userId = await getAuthenticatedUserId();
        if (!Array.isArray(localPlans) || localPlans.length === 0) {
            return { attempted: 0 };
        }

        const dedupedByClientId = new Map();
        for (const plan of localPlans) {
            if (!plan || typeof plan !== "object" || !plan.summary || !Array.isArray(plan.meals)) {
                continue;
            }
            const row = buildPlanRow(userId, plan, "migrated");
            if (!dedupedByClientId.has(row.client_id)) {
                dedupedByClientId.set(row.client_id, row);
            }
        }

        const rows = Array.from(dedupedByClientId.values());
        if (rows.length === 0) {
            return { attempted: 0 };
        }

        const supabase = getClient();
        const { error } = await supabase
            .from("diet_plans")
            .upsert(rows, { onConflict: "user_id,client_id", ignoreDuplicates: true });

        if (error) {
            throw new Error(error.message || "Failed to import local diet plans.");
        }

        return { attempted: rows.length };
    }

    DietTracker.services = DietTracker.services || {};
    DietTracker.services.db = {
        deriveClientId,
        mapRowToPlan,
        getProfile,
        upsertProfile,
        listPlans,
        savePlan,
        deletePlan,
        importLegacyPlans
    };
})(window);
