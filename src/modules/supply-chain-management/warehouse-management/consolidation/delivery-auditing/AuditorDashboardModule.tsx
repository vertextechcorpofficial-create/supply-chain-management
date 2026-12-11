"use client";

import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Loader2, ShieldCheck, PackageOpen, RefreshCw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

// Relative imports looking at the files we just created in this folder
import { fetchConsolidators, fetchActiveBranches, completeAuditBatch } from "./providers/fetchProvider";
import { ConsolidatorDto, BranchDto } from "./types";
import { BranchSelector } from "./components/BranchSelector";
import { BatchCard } from "./components/BatchCard";
import ActiveAuditExecutionModule from "./components/ActiveAuditExecutionModule";

export default function AuditorDashboardModule() {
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
                    // Asks for "Picked" status
                    const response = await fetchConsolidators(
                        selectedBranchId,
                        0,
                        50,
                        "Picked",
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

    if (activeBatch) {
        return (
            <ActiveAuditExecutionModule
                batch={activeBatch}
                onClose={() => {
                    setActiveBatch(null);
                    retryBatches(); // Refresh list whenever the modal closes (Repick or Back)
                }}
                onAuditComplete={async () => {
                    const success = await completeAuditBatch(activeBatch.id);
                    if (success) {
                        setActiveBatch(null);
                        retryBatches(); // Keep this for completion
                    } else {
                        console.error("Failed to complete the audit.");
                    }
                }}
            />
        );
    }
    return (
        <div className="p-4 md:p-8 space-y-8 bg-background text-foreground min-h-screen pb-20">
            <div className="flex flex-col md:flex-row justify-between md:items-center gap-6 sticky top-0 z-30 py-4 bg-background/80 backdrop-blur-md">
                <div className="flex items-center gap-5 shrink-0">
                    <div className="p-4 bg-blue-600 rounded-2xl shadow-xl shadow-blue-500/20 shrink-0">
                        <ShieldCheck className="h-8 w-8 text-white stroke-[2.5px]"/>
                    </div>
                    <div className="space-y-0.5 shrink-0">
                        <h2 className="text-3xl md:text-4xl font-black tracking-tighter uppercase italic leading-none whitespace-nowrap">
                            QA <span className="text-blue-500">Auditing</span>
                        </h2>
                        <BranchSelector
                            branches={branches}
                            selectedBranchId={selectedBranchId}
                            onBranchChange={setSelectedBranchId}
                            isLoading={branchesLoading || loading}
                        />
                    </div>
                </div>

                <div className="relative w-full md:w-96 group">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground z-10 opacity-50"/>
                    <Input
                        placeholder="Search Picked Batches..."
                        className="relative pl-12 bg-card/80 border-border/60 h-14 shadow-inner font-black placeholder:font-bold text-lg rounded-2xl focus-visible:ring-blue-500/20 z-10"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
            </div>

            <motion.div layout className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                <AnimatePresence mode="popLayout">
                    {branchError ? (
                        <motion.div key="branch-error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="col-span-full py-32 flex flex-col items-center justify-center gap-4 text-muted-foreground">
                            <PackageOpen className="w-16 h-16 text-destructive/60"/>
                            <h3 className="font-black uppercase tracking-widest text-sm">Failed to Load Branches</h3>
                            <Button variant="outline" size="sm" className="gap-2 font-black uppercase text-[10px] tracking-widest rounded-xl" onClick={retryBranches}>
                                <RefreshCw className="w-3.5 h-3.5" />
                                Retry
                            </Button>
                        </motion.div>
                    ) : branchesLoading || (loading && !selectedBranchId) ? (
                        <motion.div key="loading-branches" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="col-span-full py-32 flex flex-col items-center justify-center text-blue-500">
                            <Loader2 className="w-12 h-12 animate-spin mb-4"/>
                            <h3 className="font-black uppercase tracking-widest text-sm">Fetching Picked Carts...</h3>
                        </motion.div>
                    ) : !selectedBranchId ? (
                        <motion.div key="empty-branch" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="col-span-full py-32 flex flex-col items-center justify-center text-muted-foreground/40">
                            <PackageOpen className="w-20 h-20 mb-4"/>
                            <h3 className="font-black uppercase tracking-widest text-lg">Select Terminal</h3>
                        </motion.div>
                    ) : fetchError ? (
                        <motion.div key="fetch-error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="col-span-full py-32 flex flex-col items-center justify-center gap-4 text-muted-foreground">
                            <RefreshCw className="w-14 h-14 text-destructive/60"/>
                            <h3 className="font-black uppercase tracking-widest text-sm">Failed to Load Audit Batches</h3>
                            <Button variant="outline" size="sm" className="gap-2 font-black uppercase text-[10px] tracking-widest rounded-xl" onClick={retryBatches}>
                                <RefreshCw className="w-3.5 h-3.5" />
                                Retry
                            </Button>
                        </motion.div>
                    ) : loading ? (
                        <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="col-span-full py-32 flex flex-col items-center justify-center text-blue-500">
                            <Loader2 className="w-12 h-12 animate-spin mb-4"/>
                            <h3 className="font-black uppercase tracking-widest text-sm">Fetching Picked Carts...</h3>
                        </motion.div>
                    ) : batches.length === 0 ? (
                        <motion.div key="empty-list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="col-span-full py-32 flex flex-col items-center justify-center text-muted-foreground/40">
                            <ShieldCheck className="w-20 h-20 mb-4"/>
                            <h3 className="font-black uppercase tracking-widest text-lg">No Batches Pending Audit</h3>
                        </motion.div>
                    ) : (
                        batches.map((batch) => (
                            <BatchCard key={batch.id} batch={batch} onClick={setActiveBatch} />
                        ))
                    )}
                </AnimatePresence>
            </motion.div>
        </div>
    );
}