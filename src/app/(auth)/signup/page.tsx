"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, Lock, User, Phone, Eye, EyeOff, ArrowRight, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/context/auth-context";

export default function SignupPage() {
  const router = useRouter();
  const { signup, isLoading, error } = useAuth();
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  const updateField = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const passwordStrength = (pw: string): { label: string; color: string; width: string } => {
    if (pw.length === 0) return { label: "", color: "bg-fill-strong", width: "w-0" };
    if (pw.length < 8) return { label: "Weak", color: "bg-red-500", width: "w-1/4" };
    if (pw.length < 12) return { label: "Fair", color: "bg-yellow-500", width: "w-1/2" };
    const hasUpper = /[A-Z]/.test(pw);
    const hasLower = /[a-z]/.test(pw);
    const hasNum = /[0-9]/.test(pw);
    const hasSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?`~]/.test(pw);
    if (hasUpper && hasLower && hasNum && hasSpecial)
      return { label: "Strong", color: "bg-green-500", width: "w-full" };
    return { label: "Good", color: "bg-blue-500", width: "w-3/4" };
  };

  const strength = passwordStrength(formData.password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError("");

    if (!formData.name.trim()) { setLocalError("Please enter your full name"); return; }
    if (!formData.email.trim()) { setLocalError("Please enter your email"); return; }
    if (!formData.phone.trim()) { setLocalError("Please enter your phone number"); return; }
    if (formData.password.length < 12) { setLocalError("Password must be at least 12 characters"); return; }
    if (!/[A-Z]/.test(formData.password) || !/[a-z]/.test(formData.password) || !/[0-9]/.test(formData.password) || !/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>/?`~]/.test(formData.password)) {
      setLocalError("Password must contain uppercase, lowercase, number, and special character");
      return;
    }
    if (formData.password !== formData.confirmPassword) { setLocalError("Passwords do not match"); return; }
    if (!agreedToTerms) { setLocalError("Please agree to the terms and conditions"); return; }

    const signupSuccess = await signup({
      name: formData.name,
      email: formData.email,
      password: formData.password,
      phone: formData.phone,
    });

    if (signupSuccess && !error) {
      router.push("/account");
    }
  };

  return (
    <div className="flex min-h-[80vh] items-center justify-center bg-fill-subtle px-4 py-12">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="mb-8 text-center">
          <Link href="/" className="inline-block" aria-label="Next Gear Auto home">
            <img src="/images/logo-240.webp" srcSet="/images/logo-240.webp 1x, /images/logo-480.webp 2x" width={240} height={104} alt="Next Gear Auto" className="mx-auto h-20 w-auto" />
          </Link>
          <h1 className="mt-2 text-base font-normal text-ink-dim">Create your account to start booking</h1>
        </div>

        <Card>
          <CardContent className="p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              {(error || localError) && (
                <div className="rounded-lg bg-red-50 p-3 text-sm text-red-600 border border-red-200">
                  {localError || error}
                </div>
              )}

              {/* Name */}
              <div>
                <label htmlFor="name" className="mb-1.5 block text-sm font-medium text-ink-muted">Full Name</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" />
                  <Input id="name" name="name" autoComplete="name" placeholder="John Doe" value={formData.name} onChange={(e) => updateField("name", e.target.value)} className="pl-10" />
                </div>
              </div>

              {/* Email */}
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-ink-muted">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" />
                  <Input id="email" name="email" autoComplete="email" type="email" placeholder="you@example.com" value={formData.email} onChange={(e) => updateField("email", e.target.value)} className="pl-10" />
                </div>
              </div>

              {/* Phone */}
              <div>
                <label htmlFor="phone" className="mb-1.5 block text-sm font-medium text-ink-muted">Phone Number</label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" />
                  <Input id="phone" name="phone" autoComplete="tel" type="tel" placeholder="(555) 123-4567" value={formData.phone} onChange={(e) => updateField("phone", e.target.value)} className="pl-10" />
                </div>
              </div>

              {/* Password */}
              <div>
                <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink-muted">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" />
                  <Input id="password" name="new-password" autoComplete="new-password" type={showPassword ? "text" : "password"} placeholder="Create a password" value={formData.password} onChange={(e) => updateField("password", e.target.value)} className="pl-10 pr-10" />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-dim hover:text-ink-muted" aria-label={showPassword ? "Hide password" : "Show password"}>
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {/* Strength meter */}
                {formData.password && (
                  <div className="mt-2" aria-live="polite">
                    <div className="h-1.5 w-full rounded-full bg-fill-strong">
                      <div className={`h-1.5 rounded-full transition-all ${strength.color} ${strength.width}`} />
                    </div>
                    <p className="mt-1 text-xs text-ink-dim">Password strength: {strength.label}</p>
                    {strength.label !== "Strong" && (
                      <p className="mt-0.5 text-xs text-ink-dim">Min 12 chars with uppercase, lowercase, number &amp; special character</p>
                    )}
                  </div>
                )}
              </div>

              {/* Confirm */}
              <div>
                <label htmlFor="confirmPassword" className="mb-1.5 block text-sm font-medium text-ink-muted">Confirm Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-dim" />
                  <Input id="confirmPassword" name="confirm-password" autoComplete="new-password" type="password" placeholder="Confirm your password" value={formData.confirmPassword} onChange={(e) => updateField("confirmPassword", e.target.value)} className="pl-10" />
                  {formData.confirmPassword && formData.password === formData.confirmPassword && (
                    <Check className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-green-500" />
                  )}
                  {formData.confirmPassword && formData.password !== formData.confirmPassword && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-red-600 text-xs">Mismatch</span>
                  )}
                </div>
                {formData.confirmPassword && (
                  <p className={`mt-1 text-xs ${formData.password === formData.confirmPassword ? "text-green-600" : "text-red-600"}`}>
                    {formData.password === formData.confirmPassword ? "Passwords match" : "Passwords do not match"}
                  </p>
                )}
              </div>

              {/* Terms */}
              <div className="flex items-start gap-2 text-sm">
                <input type="checkbox" id="terms" checked={agreedToTerms} onChange={(e) => setAgreedToTerms(e.target.checked)} className="mt-0.5 rounded border-hairline-strong text-violet-600 focus:ring-violet-500" />
                <label htmlFor="terms" className="text-ink-muted cursor-pointer">
                  I agree to the{" "}
                  <Link href="/terms" className="text-violet-600 hover:text-violet-700">Terms of Service</Link>{" "}
                  and{" "}
                  <Link href="/privacy" className="text-violet-600 hover:text-violet-700">Privacy Policy</Link>
                </label>
              </div>

              <Button type="submit" className="w-full" size="lg" disabled={isLoading}>
                {isLoading && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {isLoading ? "Creating Account..." : "Create Account"}
                {!isLoading && <ArrowRight className="h-4 w-4" />}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-sm text-ink-dim">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-violet-600 hover:text-violet-700">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
