import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  StatusBadge,
  OwnershipBadge,
  TradeTypeBadge,
  GradeBadge,
  DispositionBadge,
} from '@/components/ui/badge';

describe('UI Badges', () => {
  describe('StatusBadge', () => {
    it('harus render label Bahasa Indonesia untuk RECEIVED', () => {
      render(<StatusBadge status="RECEIVED" />);
      expect(screen.getByText('Diterima (Inbound)')).toBeInTheDocument();
    });

    it('harus render label untuk UNDER_INSPECTION', () => {
      render(<StatusBadge status="UNDER_INSPECTION" />);
      expect(screen.getByText('Inspeksi QC')).toBeInTheDocument();
    });

    it('harus render label untuk SETTLED', () => {
      render(<StatusBadge status="SETTLED" />);
      expect(screen.getByText('Selesai (Settled)')).toBeInTheDocument();
    });
  });

  describe('TradeTypeBadge (Istilah Blibli: TD / TC / CC)', () => {
    it('harus render badge TD untuk Trade Discount', () => {
      render(<TradeTypeBadge type="TD" />);
      expect(screen.getByText('TD')).toBeInTheDocument();
    });

    it('harus render badge TC untuk Trade Consignment dengan nama merchant', () => {
      render(<TradeTypeBadge type="TC" merchantName="Anker Official" />);
      expect(screen.getByText('TC')).toBeInTheDocument();
      expect(screen.getByText('(Anker Official)')).toBeInTheDocument();
    });

    it('harus render badge CC untuk Commission marketplace', () => {
      render(<TradeTypeBadge type="CC" merchantName="Ventela Store" />);
      expect(screen.getByText('CC')).toBeInTheDocument();
      expect(screen.getByText('(Ventela Store)')).toBeInTheDocument();
    });
  });

  describe('OwnershipBadge (Legacy Support)', () => {
    it('harus render badge TD (1P) untuk FIRST_PARTY', () => {
      render(<OwnershipBadge type="FIRST_PARTY" />);
      expect(screen.getByText('TD (1P)')).toBeInTheDocument();
    });

    it('harus render badge CC (3P) beserta nama merchant', () => {
      render(<OwnershipBadge type="MERCHANT" merchantName="Toko Sepatu Bagus" />);
      expect(screen.getByText('CC (3P)')).toBeInTheDocument();
      expect(screen.getByText('(Toko Sepatu Bagus)')).toBeInTheDocument();
    });

    it('harus render badge TC (FBB)', () => {
      render(<OwnershipBadge type="FBB" merchantName="Anker Official" />);
      expect(screen.getByText('TC (FBB)')).toBeInTheDocument();
      expect(screen.getByText('(Anker Official)')).toBeInTheDocument();
    });
  });

  describe('GradeBadge', () => {
    it('harus render "Belum di-QC" jika grade null', () => {
      render(<GradeBadge grade={null} />);
      expect(screen.getByText('— Belum di-QC')).toBeInTheDocument();
    });

    it('harus render GRADE A dengan benar', () => {
      render(<GradeBadge grade="GRADE_A" />);
      expect(screen.getByText('GRADE A')).toBeInTheDocument();
    });

    it('harus render GRADE B dengan benar', () => {
      render(<GradeBadge grade="GRADE_B" />);
      expect(screen.getByText('GRADE B')).toBeInTheDocument();
    });

    it('harus render GRADE C dengan benar', () => {
      render(<GradeBadge grade="GRADE_C" />);
      expect(screen.getByText('GRADE C')).toBeInTheDocument();
    });

    it('harus render GRADE D dengan benar', () => {
      render(<GradeBadge grade="GRADE_D" />);
      expect(screen.getByText('GRADE D')).toBeInTheDocument();
    });
  });

  describe('DispositionBadge', () => {
    it('harus render Restock Gudang', () => {
      render(<DispositionBadge action="RESTOCK" />);
      expect(screen.getByText('Restock Gudang')).toBeInTheDocument();
    });

    it('harus render Return to Merchant', () => {
      render(<DispositionBadge action="RETURN_TO_MERCHANT" />);
      expect(screen.getByText('Return to Merchant')).toBeInTheDocument();
    });

    it('harus render Pemusnahan (Scrap)', () => {
      render(<DispositionBadge action="SCRAP" />);
      expect(screen.getByText('Pemusnahan (Scrap)')).toBeInTheDocument();
    });
  });
});
