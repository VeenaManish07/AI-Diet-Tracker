(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { API_ENDPOINTS } = DietTracker.constants;

    let supabaseClient = null;
    let authSubscription = null;
    let authConfigured = false;
    let inRecoveryFlow = false;
    let pendingUrlAuthError = null;

    function parseParamsString(raw) {
        const result = {};
        if (!raw || typeof raw !== "string") return result;
        const cleaned = raw.replace(/^[?#]/, "");
        if (!cleaned) return result;
        for (const pair of cleaned.split("&")) {
            if (!pair) continue;
            const eqIdx = pair.indexOf("=");
            const key = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
            const val = eqIdx === -1 ? "" : pair.slice(eqIdx + 1);
            try {
                result[decodeURIComponent(key)] = decodeURIComponent(val.replace(/\+/g, " "));
            } catch {
                result[key] = val;
            }
        }
        return result;
    }

    function extractUrlAuthError() {
        const loc = global.location;
        if (!loc) return null;
        const hashParams = parseParamsString(loc.hash || "");
        const searchParams = parseParamsString(loc.search || "");
        const errorCode = hashParams.error_code || searchParams.error_code || "";
        const error = hashParams.error || searchParams.error || "";
        const description = hashParams.error_description || searchParams.error_description || "";

        if (!error && !errorCode) {
            return null;
        }

        if (global.history && typeof global.history.replaceState === "function" && loc.pathname) {
            try {
                global.history.replaceState(null, "", loc.pathname);
            } catch {
                // Ignore history errors
            }
        }

        if (
            errorCode === "otp_expired" ||
            error === "access_denied" ||
            /expired|invalid/i.test(description)
        ) {
            return "This password recovery link is invalid, expired, or has already been used. Please request a new reset link.";
        }

        return description || "Authentication link could not be verified. Please try again.";
    }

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
        inRecoveryFlow = false;
        pendingUrlAuthError = extractUrlAuthError();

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

            const { data: authListener } = supabaseClient.auth.onAuthStateChange((event, nextSession) => {
                if (event === "PASSWORD_RECOVERY") {
                    inRecoveryFlow = true;
                    pendingUrlAuthError = null;
                } else if (event === "SIGNED_OUT" || event === "USER_UPDATED") {
                    inRecoveryFlow = false;
                    pendingUrlAuthError = null;
                }
                if (typeof onSessionChange === "function") {
                    onSessionChange({
                        checking: false,
                        configured: true,
                        event,
                        isPasswordRecovery: inRecoveryFlow,
                        authError: event === "INITIAL_SESSION" ? pendingUrlAuthError : null,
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
                event: "INITIAL_SESSION",
                isPasswordRecovery: inRecoveryFlow,
                authError: pendingUrlAuthError,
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
        pendingUrlAuthError = null;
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
        pendingUrlAuthError = null;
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
        inRecoveryFlow = false;
        pendingUrlAuthError = null;
        if (!supabaseClient) {
            return;
        }
        const { error } = await supabaseClient.auth.signOut();
        if (error) {
            throw new Error(error.message || "Failed to sign out.");
        }
    }

    async function resetPasswordForEmail(email) {
        if (!supabaseClient) {
            throw new Error("Authentication service is unavailable.");
        }
        pendingUrlAuthError = null;
        const trimmedEmail = String(email || "").trim();
        if (!trimmedEmail) {
            throw new Error("Please enter your email address.");
        }

        const origin = global.location?.origin;
        const options = origin && origin !== "null" ? { redirectTo: origin } : undefined;
        const { error } = await supabaseClient.auth.resetPasswordForEmail(trimmedEmail, options);

        if (error) {
            throw new Error(error.message || "Unable to send password reset email.");
        }

        return { ok: true };
    }

    async function updatePassword(newPassword) {
        if (!supabaseClient) {
            throw new Error("Authentication service is unavailable.");
        }
        const passwordStr = String(newPassword || "");
        if (passwordStr.length < 6) {
            throw new Error("Password must be at least 6 characters long.");
        }

        const { data, error } = await supabaseClient.auth.updateUser({
            password: passwordStr
        });

        if (error) {
            const msg = error.message || "Unable to update password.";
            if (/session|expired|invalid|token|auth/i.test(msg)) {
                throw new Error(
                    "Your password recovery link has expired or is no longer valid. Please request a new reset email."
                );
            }
            throw new Error(msg);
        }

        inRecoveryFlow = false;
        return { user: data?.user || null };
    }

    function getClient() {
        return supabaseClient;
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
        resetPasswordForEmail,
        updatePassword,
        getClient,
        getAccessToken,
        isConfigured
    };
})(window);
