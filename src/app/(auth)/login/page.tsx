'use client';

import React, { useState } from 'react';
import { signIn } from 'next-auth/react';
import { Warehouse, AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const DEMO_PRESETS = [
  { label: 'Super Admin', email: 'admin@wrms.id', role: 'Full Access' },
  { label: 'Lead Architect', email: 'lead@wrms.id', role: 'Supervision & Audit' },
  { label: 'QC Specialist', email: 'qc@wrms.id', role: 'Grading & Inspection' },
  { label: 'Inbound Operator', email: 'operator@wrms.id', role: 'Scan & RMA Entry' },
];

export default function LoginPage() {
  const [email, setEmail] = useState('operator@wrms.id');
  const [password, setPassword] = useState('Password123!');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const res = await signIn('credentials', {
        email: email.trim(),
        password,
        redirect: false,
      });

      if (!res?.error) {
        // Muat ulang penuh disengaja supaya seluruh halaman memakai sesi baru.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = '/dashboard';
      } else {
        setError('Email atau password salah. Silakan coba lagi.');
      }
    } catch (err) {
      console.error(err);
      setError('Terjadi kendala saat login. Pastikan database aktif.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickFill = (presetEmail: string) => {
    setEmail(presetEmail);
    setPassword('Password123!');
    setError(null);
  };

  return (
    <div className="min-h-screen bg-[#F3F4F6] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg shadow-sm p-6 sm:p-8 space-y-6">
        {/* Header / Brand */}
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-md bg-[#0A66C2] text-white shadow-xs mb-1">
            <Warehouse className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            WRMS Login
          </h1>
          <p className="text-xs text-slate-500">
            Warehouse Return Management System — Blibli Supply Chain
          </p>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="p-3 rounded-md bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-700">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            id="email"
            name="email"
            label="Email Operator"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nama@wrms.id"
            required
            autoComplete="email"
          />

          <Input
            id="password"
            name="password"
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            required
            autoComplete="current-password"
          />

          <Button
            type="submit"
            className="w-full mt-2"
            size="md"
            isLoading={isLoading}
          >
            <span>Masuk ke Dashboard</span>
            <ArrowRight className="w-4 h-4 ml-1.5" />
          </Button>
        </form>

        {/* Quick Fill Presets */}
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-semibold flex items-center gap-1.5 text-slate-700">
              <ShieldCheck className="w-4 h-4 text-[#0A66C2]" />
              Akun Percobaan (1-Klik):
            </span>
            <span className="font-mono text-slate-500 text-[11px]">Password123!</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {DEMO_PRESETS.map((p) => (
              <button
                key={p.email}
                type="button"
                onClick={() => handleQuickFill(p.email)}
                className={`p-2.5 rounded-md text-left transition-all border text-xs ${
                  email === p.email
                    ? 'bg-blue-50 border-[#0A66C2] text-[#0A66C2] font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
                }`}
              >
                <div className="font-semibold text-xs text-slate-900">{p.label}</div>
                <div className="text-[10px] text-slate-500 truncate mt-0.5">{p.email}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Footer Note */}
        <div className="text-center text-[11px] text-slate-400">
          Reverse Logistics Engineering • Clean Architecture
        </div>
      </div>
    </div>
  );
}
