"use client";

import React from "react";
import { Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { WIZARD_STEPS } from "@/app/booking/booking-constants";
import type { WizardStep } from "@/lib/booking/wizard-validation";

export function WizardProgress({
  currentStep,
  onStepClick,
}: {
  currentStep: WizardStep;
  onStepClick: (step: WizardStep) => void;
}) {
  return (
    <div className="border-b border-hairline glass-bar sticky top-0 z-30">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-1 overflow-x-auto py-3">
          {WIZARD_STEPS.map((step, i) => (
            <React.Fragment key={step.num}>
              {i > 0 && <ChevronRight className="h-4 w-4 shrink-0 text-ink-dim/50" />}
              <button
                onClick={() => step.num < currentStep && onStepClick(step.num as WizardStep)}
                className={cn(
                  "relative flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-all duration-300",
                  currentStep === step.num
                    ? "bg-violet-600 text-white"
                    : step.num < currentStep
                    ? "bg-violet-100 text-violet-700 cursor-pointer hover:bg-violet-200"
                    : "bg-fill text-ink-dim/75"
                )}
                disabled={step.num > currentStep}
                aria-current={currentStep === step.num ? "step" : undefined}
              >
                {step.num < currentStep ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <step.icon className="h-3.5 w-3.5" />
                )}
                <span className="sr-only sm:not-sr-only sm:inline">{step.label}</span>
                <span className="sm:hidden" aria-hidden>{step.num}</span>
              </button>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
