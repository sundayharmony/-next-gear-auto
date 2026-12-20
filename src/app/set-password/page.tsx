"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Eye, EyeOff, Check, ArrowRight, CheckCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { csrfFetch } from "@/lib/utils/csrf-fetch";
import { validatePassword } from "@/lib/auth/password-policy";

function SetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const emailFromUrl = searchParams.get("email") || "";
  const tokenFromUrl = searchParams.get("token") || "";

  const [email] = useState(emailFromUrl);
  const [token] = useState(tokenFromUrl);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const passwordStrength = (pw: string): { label: string; color: string; width: string } => {
    if (pw.length === 0) return { label: "", color: "bg-fill-strong", width: "w-0" };
    if (pw.length < 12) return { label: "Too short (min 12)", color: "bg-red-500", width: "w-1/4" };
    const hasUpper = /[A-Z]/.test(pw);
    const hasLower = /[a-z]/.test(pw);
    const hasDigit = /[0-9]/.test(pw);
    const hasSpecial = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(pw);
    const score = [hasUpper, hasLower, hasDigit, hasSpecial].filter(Boolean).length;
    if (score < 4) return { label: "Needs uppercase, lowercase, number & special char", color: "bg-yellow-500", width: "w-1/2" };
    if (pw.length >= 16) return { label: "Strong", color: "bg-green-500", width: "w-full" };
    return { label: "Good", color: "bg-blue-500", width: "w-3/4" };
  };

  const strength = passwordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!email) {
      setError("Email address is missing. Please use the link from your confirmation email.");
      return;
    }
    if (!token) {
      setError("Invalid or missing reset token. Please use the link from your email.");
      return;
    }
    const pwCheck = validatePassword(password);
    if (!pwCheck.valid) {
      setError(pwCheck.message);
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await csrfFetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, token: token || undefined }),
      });

      const result = await res.json().catch(() => null);

      if (!res.ok || !result?.success) {
        if (!result) throw new Error(`HTTP ${res.status}`);
        setError(result.message || "Failed to set password.");
        setIsLoading(false);
        return;
      }

      // Save user to localStorage so they're logged in
      if (result.data) {
        try {
          localStorage.setItem("nga_user", JSON.stringify(result.data));
        } catch {
          // localStorage may be full or disabled — proceed anyway
        }
      }

      setSuccess(true);
      // Redirect to account page after a brief delay
      setTimeout(() => router.push("/account"), 2000);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  if (success) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center bg-fill-subtle px-4 py-12">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
            <CheckCircle className="h-8 w-8 text-green-600" />
          </div>
          <h1 className="text-2xl font-bold text-ink">Password Set!</h1>
          <p className="mt-2 text-ink-dim">Your account is all set. Redirecting you to your dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[80vh] items-center justify-center bg-fill-subtle px-4 py-12">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="mb-8 text-center">
          <Link href="/" className="inline-block" aria-label="Next Gear Auto home">
            <img src="/images/logo-240.webp" srcSet="/images/logo-240.webp 1x, /images/logo-480.webp 2x" width={240} height={104} alt="Next Gear Auto" className="mx-auto h-20 w-auto" />
          </Link>
          <h1 className="mt-2 text-base font-normal text-ink-dim">Set up your account password</h1>
        </div>

        <Card>
          <CardContent className="p-6">
            <div className="mb-4 rounded-lg bg-violet-50 p-3 border border-violet-200">
              <p className="text-sm text-violet-700">
                You booked as <strong>{email}</strong>. Create a password to manage your bookings and speed up future reservations.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-600 border border-red-200">
                  {error}
                </div>
              )}

              {/* Password */}
              <div>
                <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink-muted">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" />
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    aria-describedby="password-requirements"
                    placeholder="Create a password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-10 pr-10 focus-visible:ring-2 focus-visible:ring-violet-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-dim hover:text-ink-muted focus-visible:ring-2 focus-visible:ring-violet-500 rounded outline-none"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p id="password-requirements" className="mt-1 text-xs text-ink-dim">
                  At least 12 characters with uppercase, lowercase, a number and a special character.
                </p>
                {password && (
                  <div className="mt-2" aria-live="polite">
                    <div className="h-1.5 w-full rounded-full bg-fill-strong">
                      <div className={`h-1.5 rounded-full transition-all duration-300 ${strength.color} ${strength.width}`} />
                    </div>
                    <p className="mt-1 text-xs text-ink-dim">Password strength: {strength.label}</p>
                  </div>
                )}
              </div>

              {/* Confirm Password */}
              <div>
                <label htmlFor="confirmPassword" className="mb-1.5 block text-sm font-medium text-ink-muted">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" />
                  <Input
                    id="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Confirm your password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="pl-10 pr-10"
                  />
                  {confirmPassword && password === confirmPassword && (
                    <Check className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-green-500" />
                  )}
                  {confirmPassword && password !== confirmPassword && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-red-600 text-xs">Passwords don't match</span>
                  )}
                </div>
                {confirmPassword && password !== confirmPassword && (
                  <p className="mt-1 text-xs text-red-600">Passwords must match</p>
                )}
              </div>

              <Button type="submit" className="w-full" size="lg" disabled={isLoading}>
                {isLoading && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {isLoading ? "Setting Password..." : "Set My Password"}
                {!isLoading && <ArrowRight className="h-4 w-4" />}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-sm text-ink-dim">
          Already have a password?{" "}
          <Link href="/login" className="font-medium text-violet-600 hover:text-violet-700">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function SetPasswordPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-[80vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-violet-600 border-t-transparent" />
      </div>
    }>
      <SetPasswordForm />
    </Suspense>
  );
}
