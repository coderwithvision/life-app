import React, { createContext, useContext } from 'react';

/** The currency symbol chosen in Settings (e.g. "₹"), available to any screen without passing props around. */
const CurrencyContext = createContext<string>('$');

export const CurrencyProvider = ({ symbol, children }: { symbol: string; children: React.ReactNode }) => (
  <CurrencyContext.Provider value={symbol || '$'}>{children}</CurrencyContext.Provider>
);

export const useCurrencySymbol = () => useContext(CurrencyContext);
