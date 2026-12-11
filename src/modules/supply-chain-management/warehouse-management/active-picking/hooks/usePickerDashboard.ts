import { useState, useEffect, useCallback } from "react";
import { ConsolidatorDto, BranchDto } from "../types";
import { fetchConsolidators, fetchActiveBranches, completePickingBatch } from "../providers/fetchProvider";

export function usePickerDashboard() {
    const [batches, setBatches] = useState<ConsolidatorDto[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [branches, setBranches] = useState<BranchDto[]>([]);
    const [selectedBranchId, setSelectedBranchId] = useState<number | undefined>(undefined);
    const [activeBatch, setActiveBatch] = useState<ConsolidatorDto | null>(null);
    const [branchesLoading, setBranchesLoading] = useState(true);
    const [branchError, setBranchError] = useState(false);
    const [fetchError, setFetchError] = useState(false);
    const [branchReloadKey, setBranchReloadKey] = useState(0);
    const [batchReloadKey, setBatchReloadKey] = useState(0);

    const currentUserId = 1; // This can be replaced with a more robust user management solution

    useEffect(() => {
        const handler = setTimeout(() => setDebouncedSearch(searchQuery), 500);
        return () => clearTimeout(handler);
    }, [searchQuery]);

    const retryBranches = useCallback(() => {
        setBranchesLoading(true);
        setBranchError(false);
        setBranchReloadKey(prev => prev + 1);
    }, []);

    const retryBatches = useCallback(() => {
        setLoading(true);
        setFetchError(false);
        setBatchReloadKey(prev => prev + 1);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const isManualRefresh = branchReloadKey > 0;

        const timer = setTimeout(() => {
            const run = async () => {
                const attemptFetch = async (attempt: number): Promise<void> => {
                    try {
                        const activeBranches = await fetchActiveBranches(controller.signal, isManualRefresh);
                        if (controller.signal.aborted) return;

                        setBranches(activeBranches);
                        if (activeBranches.length > 0) {
                            setSelectedBranchId(prev => prev !== undefined ? prev : activeBranches[0].id);
                        } else {
                            setLoading(false);
                        }
                    } catch (error) {
                        if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) return;
                        const status = (error as { status?: number })?.status;
                        const maxRetries = status === 429 ? 2 : 1;
                        if (attempt < maxRetries) {
                            const delay = status === 429 ? (attempt === 0 ? 1200 : 2500) : 350;
                            await new Promise(resolve => setTimeout(resolve, delay));
                            if (controller.signal.aborted) return;
                            return attemptFetch(attempt + 1);
                        }
                        setBranches([]);
                        setBranchError(true);
                        setLoading(false);
                    }
                };

                await attemptFetch(0);
                if (!controller.signal.aborted) {
                    setBranchesLoading(false);
                }
            };

            void run();
        }, isManualRefresh ? 0 : 150);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [branchReloadKey]);

    useEffect(() => {
        if (!selectedBranchId) return;

        const controller = new AbortController();
        const isManualRefresh = batchReloadKey > 0;

        const run = async () => {
            await Promise.resolve();
            if (controller.signal.aborted) return;

            setLoading(true);
            setFetchError(false);

            const attemptFetch = async (attempt: number): Promise<void> => {
                try {
                    const response = await fetchConsolidators(
                        selectedBranchId,
                        0,
                        50,
                        "Picking",
                        debouncedSearch,
                        controller.signal,
                        isManualRefresh
                    );
                    if (controller.signal.aborted) return;
                    setBatches(response?.content || []);
                } catch (error) {
                    if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) return;
                    const status = (error as { status?: number })?.status;
                    const maxRetries = status === 429 ? 2 : 1;
                    if (attempt < maxRetries) {
                        const delay = status === 429 ? (attempt === 0 ? 1200 : 2500) : 350;
                        await new Promise(resolve => setTimeout(resolve, delay));
                        if (controller.signal.aborted) return;
                        return attemptFetch(attempt + 1);
                    }
                    setFetchError(true);
                }
            };

            await attemptFetch(0);
            if (!controller.signal.aborted) {
                setLoading(false);
            }
        };

        void run();
        return () => {
            controller.abort();
        };
    }, [selectedBranchId, debouncedSearch, batchReloadKey]);

    const handleBatchCompletion = useCallback(async () => {
        if (!activeBatch) return;
        const success = await completePickingBatch(activeBatch.id);
        if (success) {
            setActiveBatch(null);
            retryBatches();
        } else {
            console.error("Failed to complete the batch. Check backend logs.");
        }
    }, [activeBatch, retryBatches]);

    return {
        batches,
        loading,
        branchesLoading,
        branchError,
        fetchError,
        searchQuery,
        branches,
        selectedBranchId,
        activeBatch,
        currentUserId,
        setSearchQuery,
        setSelectedBranchId,
        setActiveBatch,
        handleBatchCompletion,
        retryBranches,
        retryBatches,
    };
}
