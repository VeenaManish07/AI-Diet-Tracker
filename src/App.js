(function (global) {
    const React = global.React;
    const { useState, useEffect, useRef } = React;
    const e = React.createElement;

    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { DEFAULT_FORM_DATA, INITIAL_CHAT_MESSAGE } = DietTracker.constants;
    const { storage, auth, db, dietPlan, coach } = DietTracker.services;
    const { grocery, pdf } = DietTracker.utils;
    const {
        Header,
        StatusBanner,
        ApiKeyModal,
        AuthModal,
        DietGeneratorForm,
        DietPlanView,
        CoachChatView,
        GroceryListView,
        PlanHistoryView
    } = DietTracker.components;

    function App() {
        const [activeTab, setActiveTab] = useState("generator");

        // Backend AI Status & Modal State
        const [backendStatus, setBackendStatus] = useState({
            checking: true,
            reachable: false,
            geminiConfigured: false
        });
        const [showStatusModal, setShowStatusModal] = useState(false);

        // Supabase Auth State
        const [authState, setAuthState] = useState({
            checking: true,
            configured: false,
            isPasswordRecovery: false,
            authError: null,
            user: null,
            session: null
        });
        const [showAuthModal, setShowAuthModal] = useState(false);
        const [authModalMode, setAuthModalMode] = useState("signin");

        // Fluid Form Input State
        const [formData, setFormData] = useState(DEFAULT_FORM_DATA);
        const [customDietNote, setCustomDietNote] = useState("");

        // Application Data State
        const [currentPlan, setCurrentPlan] = useState(null);
        const [savedPlans, setSavedPlans] = useState([]);
        const [isGenerating, setIsGenerating] = useState(false);
        const [statusNotice, setStatusNotice] = useState("");

        // LocalStorage Migration Prompt State
        const [pendingLocalImport, setPendingLocalImport] = useState(null);
        const [isImportingLocal, setIsImportingLocal] = useState(false);

        // Chatbot State
        const [chatMessages, setChatMessages] = useState([INITIAL_CHAT_MESSAGE]);
        const [chatInput, setChatInput] = useState("");
        const [isChatThinking, setIsChatThinking] = useState(false);

        // Grocery Checklist Checked Items State
        const [groceryChecked, setGroceryChecked] = useState({});
        const chatEndRef = useRef(null);
        const noticeTimeoutRef = useRef(null);
        const activeUserIdRef = useRef(null);
        const syncGenerationRef = useRef(0);

        const showTemporaryNotice = (message, durationMs = 3000) => {
            if (noticeTimeoutRef.current) {
                clearTimeout(noticeTimeoutRef.current);
            }
            setStatusNotice(message);
            noticeTimeoutRef.current = setTimeout(() => setStatusNotice(""), durationMs);
        };

        const formatCooldownHint = (retryAfterSeconds) => {
            if (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) {
                return "after a short cooldown";
            }
            if (retryAfterSeconds >= 60) {
                const minutes = Math.ceil(retryAfterSeconds / 60);
                return `in about ${minutes} minute${minutes === 1 ? "" : "s"}`;
            }
            const seconds = Math.ceil(retryAfterSeconds);
            return `in about ${seconds} second${seconds === 1 ? "" : "s"}`;
        };

        const resetPrivateUiState = () => {
            setCurrentPlan(null);
            setSavedPlans([]);
            setFormData(DEFAULT_FORM_DATA);
            setCustomDietNote("");
            setChatMessages([INITIAL_CHAT_MESSAGE]);
            setChatInput("");
            setGroceryChecked({});
            setPendingLocalImport(null);
            setIsImportingLocal(false);
        };

        const refreshBackendStatus = async () => {
            setBackendStatus((prev) => ({ ...prev, checking: true }));
            try {
                const health = await dietPlan.checkBackendHealth();
                setBackendStatus({
                    checking: false,
                    reachable: Boolean(health && health.ok),
                    geminiConfigured: Boolean(health && health.geminiConfigured)
                });
            } catch {
                setBackendStatus({
                    checking: false,
                    reachable: false,
                    geminiConfigured: false
                });
            }
        };

        const loadAccountData = async (userId, expectedGeneration) => {
            if (!db || !userId) return;

            const isStale = () =>
                syncGenerationRef.current !== expectedGeneration || activeUserIdRef.current !== userId;

            const [profileResult, plansResult] = await Promise.allSettled([
                db.getProfile(),
                db.listPlans()
            ]);

            if (isStale()) return;

            if (profileResult.status === "fulfilled" && profileResult.value) {
                const loadedProfile = profileResult.value;
                setFormData({
                    age: loadedProfile.age || "",
                    weight: loadedProfile.weight || "",
                    height: loadedProfile.height || "",
                    goal: loadedProfile.goal || "",
                    activity: loadedProfile.activity || "",
                    dietaryRestriction: loadedProfile.dietaryRestriction || ""
                });
                setCustomDietNote(loadedProfile.customDietNote || "");
            }

            if (plansResult.status === "fulfilled") {
                const cloudPlans = plansResult.value;
                setSavedPlans(cloudPlans);
                setCurrentPlan(cloudPlans[0] || null);
            }

            if (profileResult.status === "rejected" || plansResult.status === "rejected") {
                showTemporaryNotice(
                    "Signed in, but cloud data could not be loaded cleanly. Please try again.",
                    6000
                );
            }

            try {
                const localPlans = storage.getSavedPlans();
                if (
                    !isStale() &&
                    Array.isArray(localPlans) &&
                    localPlans.length > 0 &&
                    !storage.isImportDismissedForUser(userId)
                ) {
                    setPendingLocalImport(localPlans);
                }
            } catch {
                // Ignore malformed local history during import detection
            }
        };

        const handleAuthStateUpdate = (nextAuthState) => {
            const nextUserId = nextAuthState?.user?.id || null;
            const prevUserId = activeUserIdRef.current;

            setAuthState(nextAuthState);

            if (nextAuthState?.isPasswordRecovery) {
                setAuthModalMode("recovery");
                setShowAuthModal(true);
            } else if (nextAuthState?.authError) {
                setAuthModalMode("forgot");
                setShowAuthModal(true);
            }

            if (nextUserId !== prevUserId) {
                activeUserIdRef.current = nextUserId;
                syncGenerationRef.current += 1;
                resetPrivateUiState();
            }
        };

        useEffect(() => {
            storage.clearLegacyApiKey();
            refreshBackendStatus();
            if (auth && typeof auth.initAuth === "function") {
                auth.initAuth((nextAuthState) => handleAuthStateUpdate(nextAuthState));
            }

            try {
                const parsed = storage.getSavedPlans();
                if (!activeUserIdRef.current && Array.isArray(parsed) && parsed.length > 0) {
                    setSavedPlans(parsed);
                    setCurrentPlan(parsed[0]);
                }
            } catch (err) {
                console.error("Failed to parse local history:", err);
            }
        }, []);

        useEffect(() => {
            const userId = authState?.user?.id || null;
            if (!userId || authState?.isPasswordRecovery) {
                return;
            }
            const expectedGeneration = syncGenerationRef.current;
            const timerId = setTimeout(() => {
                if (syncGenerationRef.current === expectedGeneration && activeUserIdRef.current === userId) {
                    void loadAccountData(userId, expectedGeneration);
                }
            }, 0);
            return () => clearTimeout(timerId);
        }, [authState?.user?.id, authState?.isPasswordRecovery]);

        useEffect(() => {
            chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }, [chatMessages, isChatThinking]);

        const applyNewPlan = (newPlan, source = "ai", profileSnapshot = null) => {
            const userIdAtStart = activeUserIdRef.current;
            const genAtStart = syncGenerationRef.current;

            setCurrentPlan(newPlan);
            setGroceryChecked({});
            setSavedPlans((prevPlans) => {
                const updatedHistory = [newPlan, ...prevPlans];
                if (!userIdAtStart) {
                    storage.savePlans(updatedHistory);
                }
                return updatedHistory;
            });
            setIsGenerating(false);
            setActiveTab("plan");

            if (userIdAtStart && db) {
                const isStale = () =>
                    syncGenerationRef.current !== genAtStart || activeUserIdRef.current !== userIdAtStart;

                db.savePlan(newPlan, source)
                    .then(() => {
                        if (isStale() || !profileSnapshot) return null;
                        return db.upsertProfile(profileSnapshot).catch(() => {
                            if (!isStale()) {
                                showTemporaryNotice(
                                    "Plan saved, but profile preferences could not be synced to the cloud.",
                                    5000
                                );
                            }
                        });
                    })
                    .catch(() => {
                        if (!isStale()) {
                            showTemporaryNotice(
                                "Plan generated, but saving to your cloud account failed. Please try again later.",
                                6000
                            );
                        }
                    });
            }
        };

        const handleOpenStatusModal = () => {
            setShowStatusModal(true);
            refreshBackendStatus();
        };

        const handleOpenAuthModal = () => {
            if (authState?.isPasswordRecovery) {
                setAuthModalMode("recovery");
            } else {
                setAuthModalMode("signin");
            }
            setShowAuthModal(true);
        };

        const handleCloseAuthModal = () => {
            setShowAuthModal(false);
            setAuthState((prev) => (prev.authError ? { ...prev, authError: null } : prev));
        };

        const handleSignIn = async (email, password) => {
            await auth.signIn(email, password);
            showTemporaryNotice("Signed in successfully!");
        };

        const handleSignUp = async (email, password) => {
            const result = await auth.signUp(email, password);
            if (!result.needsEmailConfirmation) {
                showTemporaryNotice("Account created and signed in!");
            }
            return result;
        };

        const handleResetPassword = async (email) => {
            return await auth.resetPasswordForEmail(email);
        };

        const handleUpdatePassword = async (newPassword) => {
            await auth.updatePassword(newPassword);
            try {
                await auth.signOut();
            } catch {
                setAuthState((prev) => ({
                    ...prev,
                    isPasswordRecovery: false,
                    authError: null
                }));
                showTemporaryNotice(
                    "Password updated, but automatic sign-out failed. Please sign out manually.",
                    6000
                );
                return {
                    passwordUpdated: true,
                    signOutFailed: true,
                    signOutWarning:
                        "Automatic sign-out failed. Please sign out manually before signing in with another account."
                };
            }
            activeUserIdRef.current = null;
            syncGenerationRef.current += 1;
            resetPrivateUiState();
            setAuthState((prev) => ({
                ...prev,
                checking: false,
                isPasswordRecovery: false,
                authError: null,
                session: null,
                user: null
            }));
            showTemporaryNotice("Password updated successfully. Please sign in.", 5000);
            return { passwordUpdated: true, signOutFailed: false };
        };

        const handleSignOut = async () => {
            await auth.signOut();
            activeUserIdRef.current = null;
            syncGenerationRef.current += 1;
            resetPrivateUiState();
            setAuthState((prev) => ({
                ...prev,
                checking: false,
                isPasswordRecovery: false,
                authError: null,
                session: null,
                user: null
            }));
            showTemporaryNotice("Signed out.");
        };

        const handleConfirmLocalImport = async () => {
            const userId = activeUserIdRef.current;
            const gen = syncGenerationRef.current;
            if (!userId || !db || !Array.isArray(pendingLocalImport) || isImportingLocal) {
                return;
            }

            const plansToImport = pendingLocalImport;
            setIsImportingLocal(true);

            try {
                const { attempted } = await db.importLegacyPlans(plansToImport);
                if (syncGenerationRef.current !== gen || activeUserIdRef.current !== userId) {
                    return;
                }

                storage.clearSavedPlans();
                storage.clearImportDismissed();
                setPendingLocalImport(null);

                const refreshedPlans = await db.listPlans();
                if (syncGenerationRef.current !== gen || activeUserIdRef.current !== userId) {
                    return;
                }

                setSavedPlans(refreshedPlans);
                setCurrentPlan((prev) => prev || refreshedPlans[0] || null);
                showTemporaryNotice(
                    `Imported ${attempted} local plan${attempted === 1 ? "" : "s"} into your account.`,
                    4000
                );
            } catch {
                if (syncGenerationRef.current === gen && activeUserIdRef.current === userId) {
                    showTemporaryNotice(
                        "Failed to import local plans. Your browser data has been kept safe—please retry.",
                        6000
                    );
                }
            } finally {
                if (syncGenerationRef.current === gen && activeUserIdRef.current === userId) {
                    setIsImportingLocal(false);
                }
            }
        };

        const handleDismissLocalImport = () => {
            const userId = activeUserIdRef.current;
            if (userId) {
                storage.dismissImportForUser(userId);
            }
            setPendingLocalImport(null);
            showTemporaryNotice("Local plans left in this browser and will not prompt again on this account.", 4000);
        };

        const handleInputChange = (field, value) => {
            setFormData((prev) => ({ ...prev, [field]: value }));
        };

        const handleGeneratePlan = async (event) => {
            event.preventDefault();

            const rawAge = String(formData.age ?? "").trim();
            const rawWeight = String(formData.weight ?? "").trim();
            const rawHeight = String(formData.height ?? "").trim();

            const age = Number(rawAge);
            const weight = Number(rawWeight);
            const height = Number(rawHeight);

            if (
                !rawAge ||
                !Number.isFinite(age) ||
                age < 10 ||
                age > 120 ||
                !rawWeight ||
                !Number.isFinite(weight) ||
                weight < 30 ||
                weight > 300 ||
                !rawHeight ||
                !Number.isFinite(height) ||
                height < 100 ||
                height > 250
            ) {
                showTemporaryNotice("Please enter valid Age (10–120), Weight (30–300 kg), and Height (100–250 cm).");
                return;
            }

            if (!formData.goal) {
                showTemporaryNotice("Please select your Fitness Goal.");
                return;
            }

            if (!formData.activity) {
                showTemporaryNotice("Please select your Activity Level.");
                return;
            }

            if (!formData.dietaryRestriction) {
                showTemporaryNotice("Please select your Dietary Preference.");
                return;
            }

            const genAtSubmit = syncGenerationRef.current;
            const userIdAtSubmit = activeUserIdRef.current;

            setIsGenerating(true);
            setStatusNotice("");

            const finalDietaryString = customDietNote.trim()
                ? `${formData.dietaryRestriction}, ${customDietNote.trim()}`
                : formData.dietaryRestriction;

            const profileData = {
                age,
                weight,
                height,
                goal: formData.goal,
                activity: formData.activity,
                dietaryRestrictions: finalDietaryString
            };

            const profileSnapshot = {
                age,
                weight,
                height,
                goal: formData.goal,
                activity: formData.activity,
                dietaryRestriction: formData.dietaryRestriction,
                customDietNote: customDietNote.trim()
            };

            try {
                const formattedPlan = await dietPlan.generatePlanWithGemini(profileData);
                if (syncGenerationRef.current !== genAtSubmit || activeUserIdRef.current !== userIdAtSubmit) {
                    setIsGenerating(false);
                    return;
                }
                if (formattedPlan) {
                    applyNewPlan(formattedPlan, "ai", profileSnapshot);
                    return;
                }
            } catch (err) {
                if (syncGenerationRef.current !== genAtSubmit || activeUserIdRef.current !== userIdAtSubmit) {
                    setIsGenerating(false);
                    return;
                }
                if (err?.status === 401 || err?.code === "UNAUTHORIZED") {
                    setIsGenerating(false);
                    setAuthModalMode("signin");
                    setShowAuthModal(true);
                    showTemporaryNotice("Please sign in to generate an AI diet plan.", 5000);
                    return;
                }
                if (err?.code === "AUTH_UNAVAILABLE") {
                    setIsGenerating(false);
                    showTemporaryNotice(
                        "Authentication service is temporarily unavailable. Please try again shortly.",
                        6000
                    );
                    return;
                }
                if (err?.status === 429 || err?.code === "RATE_LIMIT_EXCEEDED") {
                    setIsGenerating(false);
                    const cooldownHint = formatCooldownHint(err.retryAfterSeconds);
                    showTemporaryNotice(
                        `Diet plan generation limit reached. Please try again ${cooldownHint}.`,
                        6000
                    );
                    return;
                }
                if (err?.status === 503 && err?.code === "RATE_LIMIT_UNAVAILABLE") {
                    setIsGenerating(false);
                    showTemporaryNotice(
                        "Diet plan service is temporarily unavailable. Please try again shortly.",
                        6000
                    );
                    return;
                }
                console.warn("Backend diet generation unavailable. Falling back to local engine:", err);
                setStatusNotice("Note: Live AI backend unavailable. Used local AI engine fallback.");
            }

            setTimeout(() => {
                if (syncGenerationRef.current !== genAtSubmit || activeUserIdRef.current !== userIdAtSubmit) {
                    setIsGenerating(false);
                    return;
                }
                const fallbackPlan = dietPlan.generateFallbackPlan(profileData);
                applyNewPlan(fallbackPlan, "fallback", profileSnapshot);
            }, 1000);
        };

        const sendCoachQuestion = async (rawQuestion) => {
            const userText = (rawQuestion || "").trim();
            if (!userText || isChatThinking) return;

            const genAtSend = syncGenerationRef.current;
            const userIdAtSend = activeUserIdRef.current;

            const updatedHistory = [...chatMessages, { sender: "user", text: userText }];
            setChatMessages(updatedHistory);
            setChatInput("");
            setIsChatThinking(true);

            try {
                const replyText = await coach.askCoachWithGemini(updatedHistory, currentPlan);
                if (syncGenerationRef.current !== genAtSend || activeUserIdRef.current !== userIdAtSend) {
                    setIsChatThinking(false);
                    return;
                }
                if (replyText) {
                    setChatMessages((prev) => [...prev, { sender: "ai", text: replyText }]);
                    setIsChatThinking(false);
                    return;
                }
            } catch (err) {
                if (syncGenerationRef.current !== genAtSend || activeUserIdRef.current !== userIdAtSend) {
                    setIsChatThinking(false);
                    return;
                }
                if (err?.status === 401 || err?.code === "UNAUTHORIZED") {
                    setIsChatThinking(false);
                    setAuthModalMode("signin");
                    setShowAuthModal(true);
                    showTemporaryNotice("Please sign in to chat with the AI Nutrition Coach.", 5000);
                    return;
                }
                if (err?.code === "AUTH_UNAVAILABLE") {
                    setIsChatThinking(false);
                    showTemporaryNotice(
                        "Authentication service is temporarily unavailable. Please try again shortly.",
                        6000
                    );
                    return;
                }
                console.warn("Backend chat unavailable. Falling back to local coach:", err);
            }

            setTimeout(() => {
                if (syncGenerationRef.current !== genAtSend || activeUserIdRef.current !== userIdAtSend) {
                    setIsChatThinking(false);
                    return;
                }
                const reply = coach.generateSmartCoachReply(userText, currentPlan);
                setChatMessages((prev) => [...prev, { sender: "ai", text: reply }]);
                setIsChatThinking(false);
            }, 500);
        };

        const handleSendChatMessage = (event) => {
            event.preventDefault();
            sendCoachQuestion(chatInput);
        };

        const handleQuickPromptClick = (promptText) => {
            sendCoachQuestion(promptText);
        };

        const handleClearChat = () => {
            setChatMessages([
                {
                    sender: "ai",
                    text: "Chat cleared! Tap a quick prompt below or ask me any question about your diet plan."
                }
            ]);
        };

        const categorizedGroceries = grocery.categorizeGroceryItems(currentPlan);
        const selectedGroceryCount = currentPlan
            ? grocery.countSelectedGroceries(categorizedGroceries, groceryChecked)
            : 0;

        const toggleGroceryItem = (item) => {
            setGroceryChecked((prev) => ({ ...prev, [item]: !prev[item] }));
        };

        const handleDownloadGroceryPDF = (onlySelected = true) => {
            const result = pdf.exportGroceryPDF({
                currentPlan,
                categorized: categorizedGroceries,
                groceryChecked,
                onlySelected
            });

            if (!result.exported && result.reason === "no-items") {
                showTemporaryNotice("Please select at least one item to download as a PDF!");
                return;
            }

            if (result.exported) {
                showTemporaryNotice(`Downloaded ${result.filename} successfully!`);
            }
        };

        const handleSelectPlanFromHistory = (plan) => {
            setCurrentPlan(plan);
            setGroceryChecked({});
            setActiveTab("plan");
        };

        const handleDeletePlan = async (id, event) => {
            if (event && typeof event.stopPropagation === "function") {
                event.stopPropagation();
            }
            const userId = activeUserIdRef.current;
            const gen = syncGenerationRef.current;

            if (userId && db) {
                try {
                    await db.deletePlan(id);
                    if (syncGenerationRef.current !== gen || activeUserIdRef.current !== userId) {
                        return;
                    }
                } catch {
                    if (syncGenerationRef.current === gen && activeUserIdRef.current === userId) {
                        showTemporaryNotice("Failed to delete plan from cloud. Please try again.", 5000);
                    }
                    return;
                }
            }

            const filtered = savedPlans.filter((plan) => plan.id !== id);
            setSavedPlans(filtered);
            if (!userId) {
                if (filtered.length > 0) {
                    storage.savePlans(filtered);
                } else {
                    storage.clearSavedPlans();
                }
            }
            if (currentPlan?.id === id) {
                setCurrentPlan(filtered[0] || null);
                setGroceryChecked({});
            }
        };

        const showImportPrompt =
            Boolean(authState?.user) &&
            !authState?.isPasswordRecovery &&
            Array.isArray(pendingLocalImport) &&
            pendingLocalImport.length > 0;

        return e(
            "div",
            { className: "min-h-screen flex flex-col bg-slate-50" },
            e(Header, {
                activeTab,
                onSelectTab: setActiveTab,
                backendStatus,
                onOpenStatusModal: handleOpenStatusModal,
                authState,
                onOpenAuthModal: handleOpenAuthModal
            }),
            e(StatusBanner, { message: statusNotice }),
            showImportPrompt &&
                e(
                    "div",
                    {
                        className:
                            "bg-emerald-50 border-b border-emerald-200 px-4 py-3 text-xs sm:text-sm text-emerald-950"
                    },
                    e(
                        "div",
                        {
                            className:
                                "max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                        },
                        e(
                            "span",
                            { className: "font-medium" },
                            `Found ${pendingLocalImport.length} local diet plan${
                                pendingLocalImport.length === 1 ? "" : "s"
                            } in this browser. Import them into your signed-in account (${
                                authState.user.email || "authenticated user"
                            })?`
                        ),
                        e(
                            "div",
                            { className: "flex items-center space-x-2 shrink-0" },
                            e(
                                "button",
                                {
                                    type: "button",
                                    onClick: handleConfirmLocalImport,
                                    disabled: isImportingLocal,
                                    className:
                                        "px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-lg text-xs"
                                },
                                isImportingLocal ? "Importing..." : "Import Plans"
                            ),
                            e(
                                "button",
                                {
                                    type: "button",
                                    onClick: handleDismissLocalImport,
                                    disabled: isImportingLocal,
                                    className:
                                        "px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold rounded-lg text-xs"
                                },
                                "Keep Local Only"
                            )
                        )
                    )
                ),
            e(
                "main",
                { className: "flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8" },
                activeTab === "generator" &&
                e(DietGeneratorForm, {
                    formData,
                    customDietNote,
                    isGenerating,
                    onInputChange: handleInputChange,
                    onCustomDietNoteChange: setCustomDietNote,
                    onSubmit: handleGeneratePlan
                }),
                activeTab === "plan" &&
                e(DietPlanView, {
                    currentPlan,
                    onNavigate: setActiveTab
                }),
                activeTab === "chat" &&
                e(CoachChatView, {
                    currentPlan,
                    chatMessages,
                    chatInput,
                    isChatThinking,
                    chatEndRef,
                    onChatInputChange: setChatInput,
                    onSendMessage: handleSendChatMessage,
                    onQuickPromptClick: handleQuickPromptClick,
                    onClearChat: handleClearChat
                }),
                activeTab === "grocery" &&
                e(GroceryListView, {
                    currentPlan,
                    categorizedGroceries,
                    groceryChecked,
                    selectedGroceryCount,
                    onToggleItem: toggleGroceryItem,
                    onDownloadPDF: handleDownloadGroceryPDF,
                    onGoToGenerator: () => setActiveTab("generator")
                }),
                activeTab === "history" &&
                e(PlanHistoryView, {
                    savedPlans,
                    currentPlan,
                    onSelectPlan: handleSelectPlanFromHistory,
                    onDeletePlan: handleDeletePlan
                })
            ),
            e(ApiKeyModal, {
                isOpen: showStatusModal,
                backendStatus,
                onRefreshStatus: refreshBackendStatus,
                onClose: () => setShowStatusModal(false)
            }),
            e(AuthModal, {
                isOpen: showAuthModal,
                authState,
                initialMode: authModalMode,
                onClose: handleCloseAuthModal,
                onSignIn: handleSignIn,
                onSignUp: handleSignUp,
                onSignOut: handleSignOut,
                onResetPassword: handleResetPassword,
                onUpdatePassword: handleUpdatePassword
            })
        );
    }

    DietTracker.App = App;
    DietTracker.internals = DietTracker.internals || {};
    DietTracker.internals.App = App;
})(window);
