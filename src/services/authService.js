(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { API_ENDPOINTS } = DietTracker.constants;

    let supabaseClient = null;
    let authSubscription = null;
    let authConfigured = false;

    async function fetchAuthConfig() {
        const response = await fetch(API_ENDPOINTS.AUTH_CONFIG, {
            method: "GET",
            headers: { Accept: "application/json" },
            cache: "no-store"
        });

        if (!response.ok) {
            throw new Error(`Auth config HTTP Error: ${response.status}`);
        }

        return await response.json();
    }

    async function initAuth(onSessionChange) {
        if (authSubscription && typeof authSubscription.unsubscribe === "function") {
            authSubscription.unsubscribe();
            authSubscription = null;
        }
        supabaseClient = null;
        authConfigured = false;

        try {
            const config = await fetchAuthConfig();
            if (
                !config ||
                !config.configured ||
                !config.supabaseUrl ||
                !config.supabasePublishableKey ||
                !global.supabase ||
                typeof global.supabase.createClient !== "function"
            ) {
                const state = { checking: false, configured: false, user: null, session: null };
                if (typeof onSessionChange === "function") {
                    onSessionChange(state);
                }
                return state;
            }

            supabaseClient = global.supabase.createClient(
                config.supabaseUrl,
                config.supabasePublishableKey,
                {
                    auth: {
                        persistSession: true,
                        autoRefreshToken: true,
                        detectSessionInUrl: true
                    }
                }
            );
            authConfigured = true;

            const { data: authListener } = supabaseClient.auth.onAuthStateChange((_event, nextSession) => {
                if (typeof onSessionChange === "function") {
                    onSessionChange({
                        checking: false,
                        configured: true,
                        session: nextSession || null,
                        user: nextSession?.user || null
                    });
                }
            });
            authSubscription = authListener?.subscription || null;

            const { data } = await supabaseClient.auth.getSession();
            const initialSession = data?.session || null;
            const state = {
                checking: false,
                configured: true,
                session: initialSession,
                user: initialSession?.user || null
            };
            if (typeof onSessionChange === "function") {
                onSessionChange(state);
            }
            return state;
        } catch {
            const state = { checking: false, configured: false, user: null, session: null };
            if (typeof onSessionChange === "function") {
                onSessionChange(state);
            }
            return state;
        }
    }

    async function signUp(email, password) {
        if (!supabaseClient) {
            throw new Error("Authentication service is unavailable.");
        }
        const trimmedEmail = String(email || "").trim();
        const { data, error } = await supabaseClient.auth.signUp({
            email: trimmedEmail,
            password: String(password || "")
        });

        if (error) {
            throw new Error(error.message || "Unable to create account.");
        }

        const user = data?.user || null;
        const session = data?.session || null;
        return {
            user,
            session,
            needsEmailConfirmation: Boolean(user && !session)
        };
    }

    async function signIn(email, password) {
        if (!supabaseClient) {
            throw new Error("Authentication service is unavailable.");
        }
        const trimmedEmail = String(email || "").trim();
        const { data, error } = await supabaseClient.auth.signInWithPassword({
            email: trimmedEmail,
            password: String(password || "")
        });

        if (error) {
            throw new Error(error.message || "Invalid email or password.");
        }

        return {
            user: data?.user || null,
            session: data?.session || null
        };
    }

    async function signOut() {
        if (!supabaseClient) {
            return;
        }
        const { error } = await supabaseClient.auth.signOut();
        if (error) {
            throw new Error(error.message || "Failed to sign out.");
        }
    }

    async function getAccessToken() {
        if (!supabaseClient) {
            return "";
        }
        try {
            const { data } = await supabaseClient.auth.getSession();
            return data?.session?.access_token || "";
        } catch {
            return "";
        }
    }

    function isConfigured() {
        return authConfigured && Boolean(supabaseClient);
    }

    DietTracker.services = DietTracker.services || {};
    DietTracker.services.auth = {
        initAuth,
        signUp,
        signIn,
        signOut,
        getAccessToken,
        isConfigured
    };
})(window);
