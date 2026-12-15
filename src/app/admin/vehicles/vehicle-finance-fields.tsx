"use client";

import { Wallet } from "lucide-react";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import type { VehicleFormState } from "./vehicle-form-defaults";
import { Affix, Field, FormSection, num } from "./vehicle-form-ui";

export function VehicleFinanceFields({
  form,
  setForm,
  idPrefix,
}: {
  form: VehicleFormState;
  setForm: (form: VehicleFormState) => void;
  idPrefix: string;
}) {
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <FormSection icon={Wallet} title="Costs & financing" description="Private. Used for finances and owner payouts.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Purchase price" htmlFor={id("purchase")}>
          <Affix prefix="$">
            <Input
              id={id("purchase")}
              type="number"
              inputMode="decimal"
              value={form.purchasePrice || 0}
              onChange={(e) => setForm({ ...form, purchasePrice: num(e.target.value) })}
              min="0"
              step="100"
            />
          </Affix>
        </Field>
        <Field label="Monthly insurance" htmlFor={id("insurance")} hint="The weekly owner payout tracker prorates this Mon–Sun.">
          <Affix prefix="$" suffix="/mo">
            <Input
              id={id("insurance")}
              type="number"
              inputMode="decimal"
              value={form.monthlyInsurance || 0}
              onChange={(e) => setForm({ ...form, monthlyInsurance: num(e.target.value) })}
              min="0"
              step="0.01"
            />
          </Affix>
        </Field>
      </div>

      <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-gray-900">Financed</p>
            <p className="text-xs text-gray-500">
              {form.isFinanced ? "Monthly loan payment is tracked in Finances." : "Turn on to track a monthly loan payment."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!!form.isFinanced}
            aria-label="Vehicle is financed"
            onClick={() => setForm({ ...form, isFinanced: !form.isFinanced })}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              form.isFinanced ? "bg-purple-600" : "bg-gray-300"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                form.isFinanced ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>

        {form.isFinanced && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Monthly payment" htmlFor={id("payment")}>
              <Affix prefix="$">
                <Input
                  id={id("payment")}
                  type="number"
                  inputMode="decimal"
                  value={form.monthlyPayment || 0}
                  onChange={(e) => setForm({ ...form, monthlyPayment: num(e.target.value) })}
                  min="0"
                  step="0.01"
                />
              </Affix>
            </Field>
            <Field label="Due day of month" htmlFor={id("payday")}>
              <Input
                id={id("payday")}
                type="number"
                inputMode="numeric"
                value={form.paymentDayOfMonth ?? 1}
                onChange={(e) => setForm({ ...form, paymentDayOfMonth: Math.min(31, Math.max(1, num(e.target.value, 1))) })}
                min="1"
                max="31"
              />
            </Field>
            <Field label="Loan start">
              <DatePicker value={form.financingStartDate || ""} onChange={(val) => setForm({ ...form, financingStartDate: val })} />
            </Field>
          </div>
        )}
      </div>
    </FormSection>
  );
}
