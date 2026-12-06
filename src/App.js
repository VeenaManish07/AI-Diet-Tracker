(function (global) {
    const React = global.React;
    const { useState, useEffect, useRef } = React;
    const e = React.createElement;

    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { DEFAULT_FORM_DATA, INITIAL_CHAT_MESSAGE } = DietTracker.constants;
    const { storage, auth, dietPlan, coach } = DietTracker.services;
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

        // Chatbot State
        const [chatMessages, setChatMessages] = useState([INITIAL_CHAT_MESSAGE]);
        const [chatInput, setChatInput] = useState("");
        const [isChatThinking, setIsChatThinking] = useState(false);

        // Grocery Checklist Checked Items State
        const [groceryChecked, setGroceryChecked] = useState({});
        const chatEndRef = useRef(null);
        const noticeTimeoutRef = useRef(null);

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

        useEffect(() => {
            storage.clearLegacyApiKey();
            refreshBackendStatus();
            if (auth && typeof auth.initAuth === "function") {
                auth.initAuth((nextAuthState) => setAuthState(nextAuthState));
            }

            try {
                const parsed = storage.getSavedPlans();
                if (parsed && parsed.length > 0) {
                    setSavedPlans(parsed);
                    setCurrentPlan(parsed[0]);
                }
                // No saved plans: leave currentPlan null and savedPlans [] so the
                // app shows its empty states and prompts the user to generate a plan.
            } catch (err) {
                console.error("Failed to parse local history:", err);
            }
        }, []);

        useEffect(() => {
            chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }, [chatMessages, isChatThinking]);

        const applyNewPlan = (newPlan) => {
            setCurrentPlan(newPlan);
            setGroceryChecked({});
            const updatedHistory = [newPlan, ...savedPlans];
            setSavedPlans(updatedHistory);
            storage.savePlans(updatedHistory);
            setIsGenerating(false);
            setActiveTab("plan");
        };

        const handleOpenStatusModal = () => {
            setShowStatusModal(true);
            refreshBackendStatus();
        };

        const handleOpenAuthModal = () => {
            setAuthModalMode("signin");
            setShowAuthModal(true);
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

        const handleSignOut = async () => {
            await auth.signOut();
            showTemporaryNotice("Signed out.");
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

            try {
                const formattedPlan = await dietPlan.generatePlanWithGemini(profileData);
                if (formattedPlan) {
                    applyNewPlan(formattedPlan);
                    return;
                }
            } catch (err) {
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
                const fallbackPlan = dietPlan.generateFallbackPlan(profileData);
                applyNewPlan(fallbackPlan);
            }, 1000);
        };

        const sendCoachQuestion = async (rawQuestion) => {
            const userText = (rawQuestion || "").trim();
            if (!userText || isChatThinking) return;

            const updatedHistory = [...chatMessages, { sender: "user", text: userText }];
            setChatMessages(updatedHistory);
            setChatInput("");
            setIsChatThinking(true);

            try {
                const replyText = await coach.askCoachWithGemini(updatedHistory, currentPlan);
                if (replyText) {
                    setChatMessages((prev) => [...prev, { sender: "ai", text: replyText }]);
                    setIsChatThinking(false);
                    return;
                }
            } catch (err) {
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

        const handleDeletePlan = (id, event) => {
            event.stopPropagation();
            const filtered = savedPlans.filter((plan) => plan.id !== id);
            setSavedPlans(filtered);
            storage.savePlans(filtered);
            if (currentPlan?.id === id) {
                setCurrentPlan(filtered[0] || null);
            }
        };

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
                onClose: () => setShowAuthModal(false),
                onSignIn: handleSignIn,
                onSignUp: handleSignUp,
                onSignOut: handleSignOut
            })
        );
    }

    DietTracker.App = App;
})(window);
