import React from 'react';
import { InstructionSelectionProvider } from '@/components/reverse-logistic/instruction-selection';

export default function ReverseLogisticLayout({ children }: { children: React.ReactNode }) {
  return <InstructionSelectionProvider>{children}</InstructionSelectionProvider>;
}
