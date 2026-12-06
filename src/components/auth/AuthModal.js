(function (global) {
    const React = global.React;
    const { useState, useEffect } = React;
    const e = React.createElement;
    const DietTracker = (global.DietTracker = global.DietTracker || {});
    const { Icon } = DietTracker.components;

    function AuthModal({
        isOpen,
        authState,
        initialMode = "signin",
        onClose,
        onSignIn,
        onSignUp,
        onSignOut,
        onResetPassword,
        onUpdatePassword
    }) {
        const [mode, setMode] = useState(initialMode);
        const [email, setEmail] = useState("");
        const [password, setPassword] = useState("");
        const [confirmPassword, setConfirmPassword] = useState("");
        const [isSubmitting, setIsSubmitting] = useState(false);
        const [errorMsg, setErrorMsg] = useState("");
        const [infoMsg, setInfoMsg] = useState("");

        useEffect(() => {
            if (isOpen) {
                setMode(initialMode);
                setErrorMsg(authState?.authError || "");
                setInfoMsg("");
                setPassword("");
                setConfirmPassword("");
            } else {
                setErrorMsg("");
                setInfoMsg("");
                setPassword("");
                setConfirmPassword("");
            }
        }, [isOpen, initialMode, authState?.authError]);

        if (!isOpen) return null;

        const isChecking = Boolean(authState && authState.checking);
        const isConfigured = Boolean(authState && authState.configured);
        const currentUser = authState?.user || null;
        const isRecoveryMode = mode === "recovery";
        const isForgotMode = mode === "forgot";

        const handleModeSwitch = (nextMode) => {
            setMode(nextMode);
            setErrorMsg("");
            setInfoMsg("");
            setPassword("");
            setConfirmPassword("");
        };

        const handleSubmit = async (event) => {
            event.preventDefault();
            if (isSubmitting) return;

            setErrorMsg("");
            setInfoMsg("");

            if (isRecoveryMode) {
                if (password.length < 6) {
                    setErrorMsg("Password must be at least 6 characters long.");
                    return;
                }
                if (password !== confirmPassword) {
                    setErrorMsg("Passwords do not match.");
                    return;
                }

                setIsSubmitting(true);
                try {
                    const result = await onUpdatePassword(password);
                    setPassword("");
                    setConfirmPassword("");
                    setMode("signin");
                    if (result && result.signOutFailed) {
                        setInfoMsg("Your password has been updated.");
                        setErrorMsg(
                            result.signOutWarning ||
                                "Automatic sign-out failed. Please sign out manually before signing in with another account."
                        );
                    } else {
                        setInfoMsg("Your password has been updated. Please sign in with your new password.");
                    }
                } catch (err) {
                    setErrorMsg(err?.message || "Unable to update password. Please request a new reset link.");
                } finally {
                    setIsSubmitting(false);
                }
                return;
            }

            const trimmedEmail = email.trim();
            if (isForgotMode) {
                if (!trimmedEmail) {
                    setErrorMsg("Please enter your email address.");
                    return;
                }

                setIsSubmitting(true);
                try {
                    await onResetPassword(trimmedEmail);
                    setInfoMsg(
                        "If an account exists for that email, a password reset link has been sent. Please check your inbox."
                    );
                } catch (err) {
                    setErrorMsg(err?.message || "Unable to process password reset request. Please try again.");
                } finally {
                    setIsSubmitting(false);
                }
                return;
            }

            if (!trimmedEmail || !password) {
                setErrorMsg("Please enter both your email and password.");
                return;
            }
            if (mode === "signup" && password.length < 6) {
                setErrorMsg("Password must be at least 6 characters long.");
                return;
            }

            setIsSubmitting(true);
            try {
                if (mode === "signin") {
                    await onSignIn(trimmedEmail, password);
                    setPassword("");
                    onClose();
                } else {
                    const result = await onSignUp(trimmedEmail, password);
                    setPassword("");
                    if (result && result.needsEmailConfirmation) {
                        setInfoMsg(
                            "Account created! Please check your email and click the confirmation link before signing in."
                        );
                    } else {
                        onClose();
                    }
                }
            } catch (err) {
                setErrorMsg(err?.message || "Authentication failed. Please try again.");
            } finally {
                setIsSubmitting(false);
            }
        };

        const handleSignOutClick = async () => {
            if (isSubmitting) return;
            setIsSubmitting(true);
            setErrorMsg("");
            try {
                await onSignOut();
                onClose();
            } catch (err) {
                setErrorMsg(err?.message || "Failed to sign out.");
            } finally {
                setIsSubmitting(false);
            }
        };

        const modalTitle = isRecoveryMode
            ? "Set New Password"
            : isForgotMode
            ? "Reset Password"
            : currentUser
            ? "Account"
            : mode === "signin"
            ? "Sign In"
            : "Create Account";

        return e(
            "div",
            { className: "fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4" },
            e(
                "div",
                { className: "bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4" },
                e(
                    "div",
                    { className: "flex items-center justify-between" },
                    e(
                        "h3",
                        { className: "text-lg font-extrabold text-slate-900 flex items-center space-x-2" },
                        e(Icon, { name: isRecoveryMode || isForgotMode ? "key-round" : "user-check", size: 18, className: "text-emerald-600" }),
                        e("span", null, modalTitle)
                    ),
                    e(
                        "button",
                        {
                            type: "button",
                            onClick: onClose,
                            className: "text-slate-400 hover:text-slate-700"
                        },
                        e(Icon, { name: "x", size: 20 })
                    )
                ),
                currentUser && !isRecoveryMode && !isForgotMode
                    ? e(
                          "div",
                          { className: "space-y-4" },
                          e(
                              "div",
                              { className: "bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-1" },
                              e("p", { className: "text-xs font-bold uppercase tracking-wider text-emerald-700" }, "Signed In As"),
                              e("p", { className: "text-sm font-bold text-slate-900 break-all" }, currentUser.email || "Authenticated User")
                          ),
                          e(
                              "p",
                              { className: "text-xs text-slate-600 leading-relaxed" },
                              "Your nutrition profile and saved diet plans sync securely with your account across sessions."
                          ),
                          infoMsg &&
                              e(
                                  "div",
                                  { className: "text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3" },
                                  infoMsg
                              ),
                          errorMsg &&
                              e(
                                  "div",
                                  { className: "text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3" },
                                  errorMsg
                              ),
                          e(
                              "div",
                              { className: "flex justify-end space-x-2 pt-1" },
                              e(
                                  "button",
                                  {
                                      type: "button",
                                      onClick: handleSignOutClick,
                                      disabled: isSubmitting,
                                      className:
                                          "px-4 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 rounded-xl"
                                  },
                                  isSubmitting ? "Signing Out..." : "Sign Out"
                              ),
                              e(
                                  "button",
                                  {
                                      type: "button",
                                      onClick: onClose,
                                      className: "px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl"
                                  },
                                  "Close"
                              )
                          )
                      )
                    : e(
                          "div",
                          { className: "space-y-4" },
                          !isForgotMode &&
                              !isRecoveryMode &&
                              e(
                                  "div",
                                  { className: "grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl" },
                                  e(
                                      "button",
                                      {
                                          type: "button",
                                          onClick: () => handleModeSwitch("signin"),
                                          className: `py-2 text-xs font-bold rounded-lg transition ${
                                              mode === "signin"
                                                  ? "bg-white text-slate-900 shadow-xs"
                                                  : "text-slate-600 hover:text-slate-900"
                                          }`
                                      },
                                      "Sign In"
                                  ),
                                  e(
                                      "button",
                                      {
                                          type: "button",
                                          onClick: () => handleModeSwitch("signup"),
                                          className: `py-2 text-xs font-bold rounded-lg transition ${
                                              mode === "signup"
                                                  ? "bg-white text-slate-900 shadow-xs"
                                                  : "text-slate-600 hover:text-slate-900"
                                          }`
                                      },
                                      "Create Account"
                                  )
                              ),
                          !isChecking &&
                              !isConfigured &&
                              e(
                                  "div",
                                  { className: "text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3" },
                                  "Authentication is currently unavailable because Supabase configuration is missing on the server."
                              ),
                          errorMsg &&
                              e(
                                  "div",
                                  { className: "text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3" },
                                  errorMsg
                              ),
                          infoMsg &&
                              e(
                                  "div",
                                  { className: "text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3" },
                                  infoMsg
                              ),
                          e(
                              "form",
                              { onSubmit: handleSubmit, className: "space-y-3" },
                              !isRecoveryMode &&
                                  e(
                                      "div",
                                      null,
                                      e(
                                          "label",
                                          { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1" },
                                          "Email"
                                      ),
                                      e("input", {
                                          type: "email",
                                          required: true,
                                          autoComplete: "email",
                                          value: email,
                                          onChange: (event) => setEmail(event.target.value),
                                          placeholder: "you@example.com",
                                          className:
                                              "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                      })
                                  ),
                              !isForgotMode &&
                                  e(
                                      "div",
                                      null,
                                      e(
                                          "div",
                                          { className: "flex items-center justify-between mb-1" },
                                          e(
                                              "label",
                                              { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider" },
                                              isRecoveryMode ? "New Password" : "Password"
                                          ),
                                          mode === "signin" &&
                                              e(
                                                  "button",
                                                  {
                                                      type: "button",
                                                      onClick: () => handleModeSwitch("forgot"),
                                                      className: "text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                                                  },
                                                  "Forgot Password?"
                                              )
                                      ),
                                      e("input", {
                                          type: "password",
                                          required: true,
                                          minLength: 6,
                                          autoComplete: mode === "signin" ? "current-password" : "new-password",
                                          value: password,
                                          onChange: (event) => setPassword(event.target.value),
                                          placeholder: "At least 6 characters",
                                          className:
                                              "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                      })
                                  ),
                              isRecoveryMode &&
                                  e(
                                      "div",
                                      null,
                                      e(
                                          "label",
                                          { className: "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1" },
                                          "Confirm New Password"
                                      ),
                                      e("input", {
                                          type: "password",
                                          required: true,
                                          minLength: 6,
                                          autoComplete: "new-password",
                                          value: confirmPassword,
                                          onChange: (event) => setConfirmPassword(event.target.value),
                                          placeholder: "Re-enter new password",
                                          className:
                                              "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                                      })
                                  ),
                              e(
                                  "div",
                                  { className: "flex items-center justify-between pt-2" },
                                  isForgotMode
                                      ? e(
                                            "button",
                                            {
                                                type: "button",
                                                onClick: () => handleModeSwitch("signin"),
                                                className: "text-xs font-bold text-slate-600 hover:text-slate-900"
                                            },
                                            "Back to Sign In"
                                        )
                                      : e("span"),
                                  e(
                                      "div",
                                      { className: "flex space-x-2" },
                                      e(
                                          "button",
                                          {
                                              type: "button",
                                              onClick: onClose,
                                              className: "px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                                          },
                                          "Cancel"
                                      ),
                                      e(
                                          "button",
                                          {
                                              type: "submit",
                                              disabled: isSubmitting || !isConfigured,
                                              className:
                                                  "px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl"
                                          },
                                          isSubmitting
                                              ? isRecoveryMode
                                                  ? "Updating..."
                                                  : isForgotMode
                                                  ? "Sending..."
                                                  : mode === "signin"
                                                  ? "Signing In..."
                                                  : "Creating Account..."
                                              : isRecoveryMode
                                              ? "Update Password"
                                              : isForgotMode
                                              ? "Send Reset Link"
                                              : mode === "signin"
                                              ? "Sign In"
                                              : "Create Account"
                                      )
                                  )
                              )
                          )
                      )
            )
        );
    }

    DietTracker.components = DietTracker.components || {};
    DietTracker.components.AuthModal = AuthModal;
})(window);
