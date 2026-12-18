import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "./api";
import type { Batch } from "./types";

interface BatchContextValue {
  batches: Batch[];
  selectedBatchId: number | null;
  selectedBatch: Batch | null;
  setSelectedBatchId: (id: number | null) => void;
  refreshBatches: () => Promise<void>;
  loading: boolean;
}

const BatchContext = createContext<BatchContextValue | null>(null);

export function BatchProvider({ children }: { children: React.ReactNode }) {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchId, setSelectedBatchIdState] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshBatches = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.get<Batch[]>("/people/batches");
      setBatches(list);
      setSelectedBatchIdState((prev) => {
        if (prev !== null && list.some((b) => b.id === prev)) {
          return prev;
        }
        const curr = list.find((b) => b.is_current) || list.find((b) => b.is_active) || list[0];
        return curr ? curr.id : null;
      });
    } catch {
      // Ignore transient load error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshBatches();
  }, [refreshBatches]);

  function setSelectedBatchId(id: number | null) {
    setSelectedBatchIdState(id);
  }

  const selectedBatch =
    selectedBatchId !== null ? batches.find((b) => b.id === selectedBatchId) || null : null;

  return (
    <BatchContext.Provider
      value={{
        batches,
        selectedBatchId,
        selectedBatch,
        setSelectedBatchId,
        refreshBatches,
        loading,
      }}
    >
      {children}
    </BatchContext.Provider>
  );
}

export function useBatch() {
  const ctx = useContext(BatchContext);
  if (!ctx) throw new Error("useBatch must be used inside BatchProvider");
  return ctx;
}
