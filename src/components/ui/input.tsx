import React, { forwardRef, useId } from 'react';
import { clsx } from 'clsx';
import { Barcode } from 'lucide-react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  isBarcodeScanner?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, hint, isBarcodeScanner = false, id, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id || props.name || generatedId;

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <div className="flex items-center justify-between min-h-[22px]">
            <label
              htmlFor={inputId}
              className="block text-xs font-semibold text-slate-700 truncate"
            >
              {label}
              {props.required && <span className="text-rose-500 ml-0.5">*</span>}
            </label>
            {isBarcodeScanner && (
              <span className="inline-flex items-center gap-1 text-[10px] text-[#0A66C2] font-mono bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200 shrink-0">
                <Barcode className="w-3 h-3" />
                <span>Scanner Ready</span>
              </span>
            )}
          </div>
        )}

        <div className="relative">
          <input
            id={inputId}
            ref={ref}
            className={clsx(
              'w-full h-9 px-3 py-1.5 bg-white border rounded-md text-xs text-slate-900 placeholder-slate-400',
              'focus:outline-none transition-all duration-150',
              isBarcodeScanner && 'font-mono text-[#0A66C2] font-semibold tracking-wide',
              error
                ? 'border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/15'
                : 'border-slate-300 hover:border-slate-400 focus:border-[#0A66C2] focus:ring-2 focus:ring-[#0A66C2]/15',
              className
            )}
            {...props}
          />
        </div>

        {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
        {hint && !error && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
