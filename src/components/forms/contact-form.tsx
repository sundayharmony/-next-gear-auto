"use client";

import React, { useState } from "react";
import { Send, CheckCircle, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useForm } from "@/lib/hooks/use-form";
import { emailRule, phoneRule, nameRule } from "@/lib/utils/validation";
import { csrfFetch } from "@/lib/utils/csrf-fetch";
import { readApiJson } from "@/lib/utils/read-api-json";

export function ContactForm() {
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const form = useForm({
    initialValues: {
      name: "",
      email: "",
      phone: "",
      message: "",
    },
    validationRules: {
      name: nameRule,
      email: emailRule,
      phone: { ...phoneRule, required: false },
      message: { required: true, minLength: 10, message: "Please enter at least 10 characters" },
    },
    onSubmit: async (values) => {
      // Prevent double submission
      if (isSubmitting) return;

      setIsSubmitting(true);
      setSubmitError("");
      try {
        setSubmitError("");
        const res = await csrfFetch("/api/contact", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
        });
        const data = await readApiJson(res).catch(() => {
          throw new Error(`Server error (${res.status})`);
        });
        if (!data.success) throw new Error(data.message || "Failed to send");
        setSubmitted(true);
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : "An error occurred. Please try again.");
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  if (submitted) {
    return (
      <div className="flex flex-col items-center py-8 text-center">
        <CheckCircle className="h-12 w-12 text-green-500 mb-3" />
        <h3 className="font-semibold text-ink">Message Sent!</h3>
        <p className="mt-1 text-sm text-ink-dim">We will get back to you within 24 hours.</p>
        <Button variant="outline" className="mt-4" onClick={() => { setSubmitted(false); form.reset(); }}>
          Send Another Message
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={form.handleSubmit} className="space-y-4">
      <p className="text-xs text-ink-dim -mt-1 mb-2">We typically respond within 2-4 hours during business hours.</p>
      <div>
        <label htmlFor="name" className="block text-sm font-medium text-ink-muted mb-1">Full Name *</label>
        <Input {...form.register("name")} id="name" autoComplete="name" placeholder="John Doe" aria-label="Full Name" aria-required="true" />
        {form.errors.name && <p className="mt-1 text-xs text-red-600" role="alert">{form.errors.name}</p>}
      </div>
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-ink-muted mb-1">Email *</label>
        <Input {...form.register("email")} id="email" type="email" autoComplete="email" placeholder="john@example.com" aria-label="Email" aria-required="true" />
        {form.errors.email && <p className="mt-1 text-xs text-red-600" role="alert">{form.errors.email}</p>}
      </div>
      <div>
        <label htmlFor="phone" className="block text-sm font-medium text-ink-muted mb-1">Phone</label>
        <Input {...form.register("phone")} id="phone" type="tel" autoComplete="tel" placeholder="(555) 123-4567" aria-label="Phone" />
        {form.errors.phone && <p className="mt-1 text-xs text-red-600" role="alert">{form.errors.phone}</p>}
      </div>
      <div>
        <label htmlFor="message" className="block text-sm font-medium text-ink-muted mb-1">Message *</label>
        <textarea
          id="message"
          name="message"
          value={form.values.message}
          onChange={(e) => form.setValue("message", e.target.value)}
          onBlur={() => form.setFieldTouched("message")}
          rows={4}
          placeholder="How can we help you?"
          className="w-full rounded-lg border border-hairline px-3 py-2 text-sm text-ink placeholder:text-ink-dim focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 resize-none"
          aria-label="Message"
          aria-required="true"
        />
        {form.errors.message && <p className="mt-1 text-xs text-red-600" role="alert">{form.errors.message}</p>}
      </div>
      <Button type="submit" className="w-full" disabled={form.isSubmitting || isSubmitting}>
        {form.isSubmitting || isSubmitting ? "Sending..." : "Send Message"}
        {!form.isSubmitting && !isSubmitting && <Send className="h-4 w-4 ml-1" />}
      </Button>
      {submitError && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-600 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span>{submitError}</span>
          </div>
          <button onClick={() => setSubmitError("")} className="ml-2 text-red-400 hover:text-red-600 text-xs font-medium">Dismiss</button>
        </div>
      )}
    </form>
  );
}
