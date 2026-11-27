'use client';

import React, { useState } from 'react';
import { ScrollText, Search, User, Clock, ChevronDown, ChevronRight } from 'lucide-react';
import { clsx } from 'clsx';

interface AuditLogEntry {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  previousState: Record<string, unknown> | null;
  newState: Record<string, unknown> | null;
  performedAt: string | Date;
  performedBy: {
    name: string;
    email: string;
    role: string;
  };
}

export function ReportsClientView({ logs }: { logs: AuditLogEntry[] }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const actions = Array.from(new Set(logs.map((l) => l.action)));

  const filteredLogs = logs.filter((log) => {
    if (actionFilter !== 'ALL' && log.action !== actionFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        log.action.toLowerCase().includes(q) ||
        log.entityType.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q) ||
        log.performedBy.name.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Audit Trail Logs
            </h1>
            <span className="text-xs px-2 py-0.5 rounded font-mono bg-slate-100 text-slate-700 font-semibold border border-slate-200">
              Immutable Ledger
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Catatan historis permanen setiap aktivitas inbound, serah terima kurir, inspeksi QC, dan perpindahan bin disposisi.
          </p>
        </div>

        <div className="px-3.5 py-1.5 rounded-md bg-white border border-slate-200 shadow-xs text-right">
          <span className="text-[10px] font-medium text-slate-500 block uppercase tracking-wider">
            Total Record Log
          </span>
          <span className="text-base font-bold text-slate-900 font-mono">{logs.length}</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-lg border border-slate-200 shadow-xs">
        <div className="flex items-center gap-2">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded border border-slate-200 bg-white text-slate-700"
          >
            <option value="ALL">Semua Aksi ({logs.length})</option>
            {actions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>

        <div className="relative">
          <input
            type="text"
            placeholder="Cari aksi, user, atau entity ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="text-xs pl-7 pr-3 py-1.5 rounded border border-slate-200 bg-white w-64 focus:outline-hidden focus:ring-1 focus:ring-[#0A66C2]"
          />
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2 pointer-events-none" />
        </div>
      </div>

      {/* Log Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4 w-8"></th>
                <th className="py-3 px-4">Waktu</th>
                <th className="py-3 px-4">Aksi</th>
                <th className="py-3 px-4">Entitas</th>
                <th className="py-3 px-4">Petugas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Tidak ada log audit yang cocok.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const isExpanded = expandedId === log.id;
                  return (
                    <React.Fragment key={log.id}>
                      <tr
                        onClick={() => setExpandedId(isExpanded ? null : log.id)}
                        className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4 text-slate-400">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(log.performedAt).toLocaleString('id-ID')}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-mono font-semibold text-[11px] px-2 py-0.5 rounded bg-blue-50 text-[#0A66C2] border border-blue-200">
                            {log.action}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          <span className="font-semibold text-slate-800">{log.entityType}</span>
                          <span className="text-slate-400"> • {log.entityId}</span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="inline-flex items-center gap-1.5">
                            <User className="w-3 h-3 text-slate-400" />
                            <span className="font-medium text-slate-800">{log.performedBy.name}</span>
                            <span className="text-[10px] font-mono text-slate-400">
                              ({log.performedBy.role})
                            </span>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={5} className="px-6 py-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                              <div>
                                <span className="font-semibold text-slate-500 block mb-1">
                                  Previous State:
                                </span>
                                <pre className="p-2.5 rounded bg-white border border-slate-200 font-mono text-slate-700 overflow-x-auto">
                                  {JSON.stringify(log.previousState, null, 2) || 'null'}
                                </pre>
                              </div>
                              <div>
                                <span className="font-semibold text-slate-500 block mb-1">
                                  New State:
                                </span>
                                <pre className="p-2.5 rounded bg-white border border-slate-200 font-mono text-slate-700 overflow-x-auto">
                                  {JSON.stringify(log.newState, null, 2) || 'null'}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
