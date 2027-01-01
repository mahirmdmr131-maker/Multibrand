import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Brand } from '../../types';
import { listMyBrands } from '../../services/apiService';

interface BrandContextValue {
  brands: Brand[];
  selectedBrandId: string; // 'all' or specific brand id
  activeBrand: Brand | null;
  setSelectedBrandId: (id: string) => void;
  refreshBrands: () => Promise<void>;
  getBrand: (id?: string | null) => Brand | undefined;
  matchesSelectedBrand: (itemBrandId?: string | null) => boolean;
}

const BrandContext = createContext<BrandContextValue>({
  brands: [],
  selectedBrandId: 'all',
  activeBrand: null,
  setSelectedBrandId: () => {},
  refreshBrands: async () => {},
  getBrand: () => undefined,
  matchesSelectedBrand: () => true,
});

export const BrandProvider: React.FC<{
  children: React.ReactNode;
  isAuthenticated: boolean;
  externalBrands?: Brand[];
  onBrandsLoaded?: (brands: Brand[]) => void;
}> = ({ children, isAuthenticated, externalBrands, onBrandsLoaded }) => {
  const [brands, setBrands] = useState<Brand[]>(externalBrands || []);
  const [selectedBrandId, setSelectedBrandIdState] = useState<string>(() => {
    if (typeof window === 'undefined') return 'all';
    return localStorage.getItem('am_selected_brand_id') || 'all';
  });

  useEffect(() => {
    if (Array.isArray(externalBrands) && externalBrands.length > 0 && brands.length === 0) {
      setBrands(externalBrands);
    }
  }, [externalBrands]);

  const setSelectedBrandId = useCallback((id: string) => {
    setSelectedBrandIdState(id);
    if (typeof window !== 'undefined') {
      localStorage.setItem('am_selected_brand_id', id);
    }
  }, []);

  const refreshBrands = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const list = await listMyBrands();
      if (Array.isArray(list)) {
        setBrands(list);
        onBrandsLoaded?.(list);
        setSelectedBrandIdState((current) => {
          if (current !== 'all' && !list.some((b) => b.id === current)) {
            if (typeof window !== 'undefined') localStorage.setItem('am_selected_brand_id', 'all');
            return 'all';
          }
          return current;
        });
      }
    } catch {
      // keep existing brand list if server momentarily unreachable
    }
  }, [isAuthenticated, onBrandsLoaded]);

  useEffect(() => {
    refreshBrands();
  }, [refreshBrands]);

  const getBrand = useCallback(
    (id?: string | null) => {
      if (!id) return undefined;
      return brands.find((b) => b.id === id);
    },
    [brands]
  );

  const activeBrand = useMemo(
    () => (selectedBrandId === 'all' ? null : brands.find((b) => b.id === selectedBrandId) || null),
    [brands, selectedBrandId]
  );

  const matchesSelectedBrand = useCallback(
    (itemBrandId?: string | null) => {
      if (selectedBrandId === 'all') return true;
      const effective = itemBrandId || 'amfp';
      return effective === selectedBrandId;
    },
    [selectedBrandId]
  );

  const value = useMemo(
    () => ({
      brands,
      selectedBrandId,
      activeBrand,
      setSelectedBrandId,
      refreshBrands,
      getBrand,
      matchesSelectedBrand,
    }),
    [brands, selectedBrandId, activeBrand, setSelectedBrandId, refreshBrands, getBrand, matchesSelectedBrand]
  );

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
};

export const useBrands = () => useContext(BrandContext);
