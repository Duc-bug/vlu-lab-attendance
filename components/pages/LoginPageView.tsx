"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Building2, Eye, EyeOff, KeyRound, Lock, RefreshCw, UserRound } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedPath = searchParams.get("redirect") || "/";
  const redirectPath = requestedPath.startsWith("/") && !requestedPath.startsWith("//") ? requestedPath : "/";
  const { login } = useAuth();
  const { t } = useLanguage();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      const result = await login(identifier, password);
      if (!result.success) {
        setErrorMessage(result.message || t.login.defaultError);
        return;
      }
      router.push(redirectPath);
    } catch {
      setErrorMessage(t.login.networkError);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="relative grid min-h-screen place-items-center bg-gray-50 px-4 py-8 font-sans text-slate-900">
        <section className="w-full max-w-md rounded-lg border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-4">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-red-700 transition"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              {t.home.backHome}
            </Link>
          </div>

          <header className="mb-6 space-y-3 text-center">
            <div className="mx-auto inline-flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-900">
              <Building2 aria-hidden="true" className="h-4 w-4" />
              {t.login.badge}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t.login.title}</h1>
            <p className="text-sm leading-relaxed text-gray-700">
              {t.login.subtitle}
            </p>
          </header>

          {errorMessage && (
            <div id="login-error" role="alert" className="mb-4 flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 p-3 text-sm font-medium text-rose-900">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" aria-describedby={errorMessage ? "login-error" : undefined}>
            <div>
              <label htmlFor="login-identifier" className="mb-1.5 block text-sm font-medium text-gray-800">
                {t.login.accountLabel}
              </label>
              <div className="relative">
                <UserRound aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
                <input
                  id="login-identifier"
                  type="text"
                  autoComplete="username"
                  required
                  maxLength={190}
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  placeholder={t.login.accountPlaceholder}
                  className="min-h-11 w-full rounded-md border border-gray-300 bg-white py-2 pl-10 pr-3 text-base text-gray-900 placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-1"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium text-gray-800">{t.login.passwordLabel}</label>
              <div className="relative">
                <Lock aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  maxLength={128}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={t.login.passwordPlaceholder}
                  className="min-h-11 w-full rounded-md border border-gray-300 bg-white py-2 pl-10 pr-11 text-base text-gray-900 placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-1"
                />
                <button
                  type="button"
                  aria-label={showPassword ? t.passwordDialog.hidePassword : t.passwordDialog.showPassword}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700"
                >
                  {showPassword ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-red-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-red-800 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
            >
              {isSubmitting ? <RefreshCw aria-hidden="true" className="h-4 w-4 animate-spin" /> : <KeyRound aria-hidden="true" className="h-4 w-4" />}
              {isSubmitting ? t.login.submitting : t.login.submit}
            </button>

            <div className="pt-2 text-center space-y-2.5">
              <div className="text-xs text-gray-600">
                {t.login.noAccount}{" "}
                <Link
                  href="/register"
                  className="font-semibold text-red-700 hover:text-red-800 hover:underline transition"
                >
                  {t.login.registerLink}
                </Link>
              </div>

              <div>
                <Link
                  href="/"
                  className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-gray-500 hover:text-red-700 transition"
                >
                  <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
                  {t.home.backHome}
                </Link>
              </div>
            </div>
          </form>
        </section>
    </main>
  );
}

export default function LoginPageView() {
  const { t } = useLanguage();
  return (
    <Suspense fallback={<div className="grid min-h-screen place-items-center bg-gray-50 p-4 text-sm text-gray-700" role="status">{t.login.loading}</div>}>
      <LoginFormContent />
    </Suspense>
  );
}
