import { BranchDto, PaginatedPickingBatches } from "../types";

const getHeaders = () => ({
    "Content-Type": "application/json",
});

const createHttpError = (message: string, status: number): Error & { status: number } =>
    Object.assign(new Error(message), { status });

export const fetchActiveBranches = async (
    signal?: AbortSignal,
    fresh = false
): Promise<BranchDto[]> => {
    try {
        const url = `/api/scm/warehouse-management/consolidation/branches${fresh ? "?fresh=1" : ""}`;
        const response = await fetch(url, { headers: getHeaders(), cache: "no-store", signal });
        if (!response.ok) {
            throw createHttpError(`Branch fetch failed: ${response.status}`, response.status);
        }
        const data = await response.json();
        return Array.isArray(data) ? data : [];
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error;
        throw error;
    }
};

export const fetchConsolidators = async (
    branchId: number,
    page: number = 0,
    size: number = 50,
    status: string = "Picked",
    search: string = "",
    signal?: AbortSignal,
    fresh = false
): Promise<PaginatedPickingBatches | null> => {
    if (!branchId) return null;

    try {
        const params = new URLSearchParams({
            branchId: branchId.toString(),
            page: page.toString(),
            size: size.toString(),
            status: status,
        });

        if (search.trim()) params.append("search", search.trim());
        if (fresh) params.append("fresh", "1");

        const url = `/api/scm/warehouse-management/consolidation/delivery-picking?${params.toString()}`;
        const response = await fetch(url, { headers: getHeaders(), cache: "no-store", signal });

        if (!response.ok) {
            throw createHttpError(`Batch fetch failed: ${response.status}`, response.status);
        }
        const data = await response.json();

        const content = Array.isArray(data) ? data : (data.content || []);

        return {
            content: content,
            totalPages: Number(data.totalPages ?? 1),
            totalElements: Number(data.totalElements ?? content.length),
            number: Number(data.number ?? 0)
        };
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error;
        throw error;
    }
};

// --- ✅ COMPLETE AUDIT ---
export const completeAuditBatch = async (batchId: number): Promise<boolean> => {
    try {
        const url = `/api/scm/warehouse-management/consolidation/audit/complete`;
        const response = await fetch(url, {
            method: "POST",
            headers: getHeaders(),
            body: JSON.stringify({ batchId }),
        });
        return response.ok;
    } catch (error) {
        console.error("Audit Completion Error:", error);
        return false;
    }
};

// --- 🔄 REPICK BATCH (Status Rollback) ---
export const repickBatch = async (batchId: number): Promise<boolean> => {
    try {
        const url = `/api/scm/warehouse-management/consolidation/audit/repick`;
        const response = await fetch(url, {
            method: "POST",
            headers: getHeaders(),
            body: JSON.stringify({ batchId }),
        });
        return response.ok;
    } catch (error) {
        console.error("Repick API Error:", error);
        return false;
    }
};

// --- 🏷️ RFID LOOKUP ---
export const lookupRfidTag = async (rfidTag: string): Promise<number | null> => {
   try {
       const url = `/api/scm/warehouse-management/consolidation/picking/lookup?rfid=${rfidTag}`;
       const response = await fetch(url);
       if (!response.ok) return null;
       const data = await response.json();
       return data?.productId || null;
   } catch {
       return null;
   }
};

// --- 📤 TRANSMIT AUDIT LOG ---
export const transmitAuditLog = async (payload: {
    consolidatorDetailId: number;
    tag: string;
    auditedBy: number;
    status: "Success" | "Failure";
}): Promise<boolean> => {
    try {
        const url = `/api/scm/warehouse-management/consolidation/audit/log`;
        const response = await fetch(url, {
            method: "POST",
            headers: getHeaders(),
            body: JSON.stringify(payload),
        });
        return response.ok;
    } catch {
        return false;
    }
};