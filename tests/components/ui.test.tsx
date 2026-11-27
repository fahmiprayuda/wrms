import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

describe('UI Base Components', () => {
  describe('Button', () => {
    it('harus render text children', () => {
      render(<Button>Submit Inbound</Button>);
      expect(screen.getByRole('button', { name: /Submit Inbound/i })).toBeInTheDocument();
    });

    it('harus menampilkan indikator loading saat isLoading = true', () => {
      render(<Button isLoading>Simpan</Button>);
      expect(screen.getByText('Memproses...')).toBeInTheDocument();
      expect(screen.getByRole('button')).toBeDisabled();
    });

    it('harus disable button saat disabled = true', () => {
      render(<Button disabled>Nonaktif</Button>);
      expect(screen.getByRole('button')).toBeDisabled();
    });
  });

  describe('Input', () => {
    it('harus render label dengan benar', () => {
      render(<Input label="Nomor Resi / AWB" name="trackingNumber" />);
      expect(screen.getByText('Nomor Resi / AWB')).toBeInTheDocument();
    });

    it('harus render pesan error jika diberikan', () => {
      render(<Input label="SKU Produk" error="SKU tidak ditemukan" />);
      expect(screen.getByText('SKU tidak ditemukan')).toBeInTheDocument();
    });

    it('harus menampilkan badge "Scanner Ready" jika isBarcodeScanner = true', () => {
      render(<Input label="Scan Barcode" isBarcodeScanner />);
      expect(screen.getByText('Scanner Ready')).toBeInTheDocument();
    });
  });
});
